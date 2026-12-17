// Driver for the official Ulanzi TC002 firmware.
// API: https://github.com/UlanziTechnology/Ulanzi-U-Clock-TC002/tree/main/protocol
//
// Limits of this firmware that shape the driver:
//  - text is ASCII only (0x20-0x7E), font height 5 or 10, no blink, no background colour
//  - pushing content does not switch apps: we call switchDiyApp (firmware V1.1.0+)
//  - no notifications, indicators, sound, power or current-app readback
import { request } from '../http.js'
import { toAscii } from '../utils.js'

const WIDTH = 52
const HEIGHT = 16

// Large (10 px) font, measured on a TC002 (firmware 2.0.4): digits 6 px, colon 2 px, 1 px apart
const PLUS_W = 6 // a 6x6 "+" with 2-pixel-thick bars
const PLUS_GAP = 2

/** Width in pixels of a time in the large font, or 0 if it has characters we have not measured. */
export function largeTextWidth(text, spacing = 1) {
	if (!/^[0-9:]+$/.test(text)) return 0
	let w = 0
	for (const ch of text) w += ch === ':' ? 2 : 6
	return w + (text.length - 1) * spacing
}

export class Tc002StockDriver {
	id = 'tc002stock'
	label = 'TC002 stock firmware'
	capabilities = {
		notify: true, // emulated: message app + switch back to the clock afterwards
		indicators: false,
		power: false,
		sound: false,
		moodlight: false,
		currentApp: false,
		background: false,
		blink: false,
		buttonCallback: false,
		keyEvent: true,
	}
	matrix = { width: WIDTH, height: HEIGHT }

	constructor(target) {
		this.target = target
		this.notifyTimer = null
	}

	call(method, path, body) {
		return request(this.target, method, path, body)
	}

	buildContent(c) {
		const fontHeight = c.font === 'small' ? 5 : 10
		const align = c.align === 'start' ? 'left' : c.align === 'end' ? 'right' : 'center'
		const color = c.color ?? '#FFFFFF'
		let content = toAscii(c.text)
		let rect = c.textRect
		const draw = []

		// The large font drops a leading "+" (overtime, e.g. "+03:33"): send only the digits
		// and draw the "+" ourselves as a 6x6 cross, centred together with the time.
		let textAlign = align
		let charSpacing
		// A time too wide for its space (e.g. "100:02:05") loses the gaps between characters
		if (fontHeight === 10 && largeTextWidth(content) > (rect?.[2] ?? WIDTH)) charSpacing = 0
		if (fontHeight === 10 && /^\+\d/.test(content)) {
			content = content.slice(1)
			const base = rect ?? [0, 0, WIDTH, HEIGHT]
			// The 10-row digits sit vertically centred in the rect; centre the 6x6 "+" on them
			const digitsTop = base[1] + Math.floor((base[3] - 10) / 2)
			const plusY = digitsTop + 2
			let textW = largeTextWidth(content)
			if (textW > 0 && PLUS_W + PLUS_GAP + textW > base[2]) {
				// e.g. "+01:02:05": drop the 1 px gaps between characters so it fits
				charSpacing = 0
				textW = largeTextWidth(content, 0)
			}
			const total = PLUS_W + PLUS_GAP + textW
			let plusX = base[0] + 1 // fallback: the left margin
			if (textW > 0 && total <= base[2]) {
				// Times are digits and colons, so we know their width: centre "+ 02:33" as a group
				plusX = base[0] + Math.floor((base[2] - total) / 2)
				const textX = plusX + PLUS_W + PLUS_GAP
				rect = [textX, base[1], base[0] + base[2] - textX, base[3]]
				textAlign = 'left'
			} else {
				rect = [base[0] + PLUS_W + 1, base[1], base[2] - PLUS_W - 1, base[3]]
			}
			draw.push(
				{ df: [plusX, plusY + 2, 6, 2, color] }, // horizontal bar
				{ df: [plusX + 2, plusY, 2, 6, color] }, // vertical bar
			)
		}

		const body = {
			text: [
				{
					content,
					fontHeight,
					align: textAlign,
					valign: 'middle',
					color,
					...(rect ? { rect } : {}),
					...(charSpacing !== undefined ? { charSpacing } : {}),
				},
			],
		}
		if (c.overlay) {
			// One bitmap command for the whole strip: values are 0x00RRGGBB, length w*h
			const o = c.overlay
			body.draw = [{ db: [o.x, o.y, o.w, o.h, o.pixels] }, ...draw]
		} else if (draw.length) {
			body.draw = draw
		}
		if (!c.overlay && typeof c.progress === 'number' && c.progress >= 0) {
			const pct = Math.max(0, Math.min(100, c.progress))
			const len = Math.round((WIDTH * pct) / 100)
			body.draw = [...draw, { dl: [0, HEIGHT - 1, WIDTH - 1, HEIGHT - 1, '#202020'] }]
			if (len > 0) body.draw.push({ dl: [0, HEIGHT - 1, len - 1, HEIGHT - 1, c.progressColor ?? '#00FF00'] })
		}
		return body
	}

	async probe() {
		return this.mapState(await this.call('GET', '/getBase'))
	}

	async poll() {
		return this.mapState(await this.call('GET', '/getBase'))
	}

	mapState(base = {}) {
		return {
			firmware: this.label,
			version: base.appVer ?? '',
			board: 'TC002',
			ip: base.ip ?? '',
			mac: base.mac ?? '',
			hostname: base.devSn ?? '',
			currentApp: '',
			power: null,
			brightness: null,
			rssi: null,
			battery: null,
			indicators: null,
		}
	}

	async showScreen(app, content, { switchTo = false } = {}) {
		await this.call('POST', `/api/custom?name=${encodeURIComponent(app)}`, this.buildContent(content))
		if (switchTo) await this.switchApp(app)
	}

	async removeApp(app) {
		await this.call('POST', `/api/custom?name=${encodeURIComponent(app)}`, {})
	}

	/** Custom app by name, or "tools:1" style for a built-in app (see TC002 protocol §2.3). */
	async switchApp(name) {
		const m = /^(social|calendar|diy|tools):(\d+)$/.exec(name)
		if (m) {
			await this.call('POST', '/switchApp', { type: m[1], index: Number(m[2]) })
		} else {
			await this.call('POST', `/api/switchDiyApp?name=${encodeURIComponent(name)}`)
		}
	}

	async keyEvent(key, event = 'shortPress') {
		await this.call('POST', '/keyEvent', { event, key, source: 'pc' })
	}

	async next() {
		await this.keyEvent('right')
	}

	async previous() {
		await this.keyEvent('left')
	}

	/**
	 * No notification API on this firmware: show the message in its own custom app,
	 * then (unless held) return to the given app after the duration.
	 */
	async notify(content) {
		const app = content.app || 'companionmsg'
		clearTimeout(this.notifyTimer)
		await this.showScreen(app, content, { switchTo: true })
		if (!content.hold) {
			const ms = content.durationMs > 0 ? content.durationMs : 7000
			const returnTo = content.returnTo || 'tools:1'
			this.notifyTimer = setTimeout(() => {
				this.switchApp(returnTo).catch(() => {})
			}, ms)
		}
	}

	/** Something else was brought to the front: do not switch back after the message. */
	cancelNotifyReturn() {
		clearTimeout(this.notifyTimer)
	}

	async dismissNotification(_name, returnTo = 'tools:1') {
		clearTimeout(this.notifyTimer)
		await this.switchApp(returnTo)
	}

	/** Sets the "high" brightness preset to the requested percent and selects it. */
	async setBrightness(percent) {
		const high = Math.max(7, Math.min(100, Math.round(percent)))
		const mid = Math.max(6, Math.min(high - 1, Math.round(high / 2)))
		await this.call('POST', '/setConfig', { brightness: { level: 'high', low: 5, mid, high } })
	}

	async setBrightnessLevel(level) {
		await this.call('POST', '/setConfig', { brightness: { level } })
	}

	async setCarousel(seconds) {
		await this.call('POST', '/setConfig', { carouselSpeed: Math.max(0, Math.round(seconds)) })
	}

	async raw(method, path, body) {
		return this.call(method, path, body)
	}

	destroy() {
		clearTimeout(this.notifyTimer)
	}
}
