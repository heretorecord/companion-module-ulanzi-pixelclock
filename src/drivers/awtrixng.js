// Driver for AWTRIX NG (TC001 and TC002). API: https://blueforcer.github.io/awtrix-ng/
import { request } from '../http.js'

const HOLD_MS = 24 * 3600 * 1000 // "stay on screen": longer than any show

export class AwtrixNgDriver {
	id = 'awtrixng'
	label = 'AWTRIX NG'
	capabilities = {
		notify: true,
		indicators: true,
		power: true,
		sound: true,
		moodlight: true,
		currentApp: true,
		background: true,
		blink: true,
		buttonCallback: true,
		keyEvent: false,
	}
	matrix = { width: 32, height: 8 }

	/** @param {{host:string, port?:number, user?:string, pass?:string}} target */
	constructor(target) {
		this.target = target
	}

	call(method, path, body) {
		return request(this.target, method, path, body)
	}

	/** Build a pushed-app / notification body from our generic screen content. */
	buildContent(c) {
		const body = { text: c.text ?? '' }
		if (c.color) body.textColor = c.color
		if (c.background) body.backgroundColor = c.background
		if (c.blinkMs > 0) body.textBlinkMs = c.blinkMs
		if (c.align) body.textAlign = c.align
		if (c.font) body.font = c.font
		if (c.icon) body.icon = c.icon
		if (c.overlay) {
			// AWTRIX NG uses native panel coordinates; base64 RGB888 keeps the payload small
			const o = c.overlay
			const bytes = Buffer.alloc(o.w * o.h * 3)
			o.pixels.forEach((p, i) => {
				bytes[i * 3] = (p >> 16) & 0xff
				bytes[i * 3 + 1] = (p >> 8) & 0xff
				bytes[i * 3 + 2] = p & 0xff
			})
			body.draw = [['bitmap', o.x, o.y, o.w, o.h, bytes.toString('base64')]]
		} else if (typeof c.progress === 'number' && c.progress >= 0) {
			body.progress = Math.max(0, Math.min(100, Math.round(c.progress)))
			if (c.progressColor) body.progressColor = c.progressColor
		}
		if (c.scroll === false) body.scroll = { mode: 'static' }
		if (c.durationMs > 0) body.durationMs = c.durationMs
		else if (c.hold) body.durationMs = HOLD_MS
		return body
	}

	async probe() {
		const dev = await this.call('GET', '/api/v1/device')
		if (dev?.boardType === 'tc002') this.matrix = { width: 52, height: 16 }
		return this.mapState(dev)
	}

	async poll() {
		return this.mapState(await this.call('GET', '/api/v1/device'))
	}

	mapState(dev = {}) {
		return {
			firmware: this.label,
			version: dev.version ?? '',
			board: dev.boardType === 'tc002' ? 'TC002' : 'TC001 / ESP32',
			ip: dev.ipAddress ?? '',
			mac: dev.macAddress ?? '',
			hostname: dev.hostname ?? '',
			currentApp: dev.currentApp ?? '',
			power: dev.matrixPower ?? null,
			brightness: dev.brightness ?? null,
			rssi: dev.wifiRssi ?? null,
			battery: dev.batteryPercent ?? null,
			indicators: dev.indicators ?? null,
		}
	}

	/** Create/update a pushed app and optionally bring it on screen. */
	async showScreen(app, content, { switchTo = false } = {}) {
		await this.call('PUT', `/api/v1/apps/pushed/${encodeURIComponent(app)}`, this.buildContent(content))
		if (switchTo) await this.switchApp(app)
	}

	async removeApp(app) {
		await this.call('DELETE', `/api/v1/apps/${encodeURIComponent(app)}`)
	}

	async switchApp(name) {
		await this.call('PUT', '/api/v1/apps/active', { name, fast: true })
	}

	async next() {
		await this.call('POST', '/api/v1/apps/next')
	}

	async previous() {
		await this.call('POST', '/api/v1/apps/previous')
	}

	/**
	 * @param {object} content  screen content plus: name, hold, interrupt, wakeup, sound
	 */
	async notify(content) {
		const body = this.buildContent({ ...content, hold: false })
		if (content.name) body.name = content.name
		if (content.hold) body.hold = true
		if (content.interrupt) body.stack = false
		if (content.wakeup) body.wakeup = true
		if (content.sound) body.sound = content.sound
		await this.call('POST', '/api/v1/notifications', body)
	}

	async dismissNotification(name) {
		const path = name ? `/api/v1/notifications/${encodeURIComponent(name)}` : '/api/v1/notifications/active'
		try {
			await this.call('DELETE', path)
		} catch (e) {
			if (e.status !== 404) throw e // nothing with that name queued: fine
		}
	}

	/** @param {number} percent 0-100 */
	async setBrightness(percent) {
		const raw = Math.round((Math.max(0, Math.min(100, percent)) / 100) * 255)
		await this.call('PATCH', '/api/v1/settings', { autoBrightness: false, brightness: raw })
	}

	async setAutoBrightness(on) {
		await this.call('PATCH', '/api/v1/settings', { autoBrightness: !!on })
	}

	async setPower(on) {
		await this.call('PATCH', '/api/v1/display', { power: !!on })
	}

	async setIndicator(id, color, { blinkMs = 0, fadeMs = 0 } = {}) {
		if (!color) {
			await this.call('DELETE', `/api/v1/indicators/${id}`)
			return
		}
		const body = { color }
		if (blinkMs > 0) body.blinkMs = blinkMs
		if (fadeMs > 0) body.fadeMs = fadeMs
		await this.call('PUT', `/api/v1/indicators/${id}`, body)
	}

	async playSound(sound) {
		await this.call('POST', '/api/v1/audio/play', sound)
	}

	async stopSound() {
		await this.call('POST', '/api/v1/audio/stop', {})
	}

	async setMoodlight(color, brightness) {
		if (!color) {
			await this.call('DELETE', '/api/v1/display/moodlight')
			return
		}
		const body = { color }
		if (brightness !== undefined) body.brightness = brightness
		await this.call('PUT', '/api/v1/display/moodlight', body)
	}

	async setAutoTransition(on) {
		await this.call('PATCH', '/api/v1/settings', { autoTransition: !!on })
	}

	async setButtonCallback(url) {
		await this.call('PUT', '/api/v1/system', { buttonCallback: url ?? '' })
	}

	async reboot() {
		await this.call('POST', '/api/v1/device/reboot')
	}

	async raw(method, path, body) {
		return this.call(method, path, body)
	}
}
