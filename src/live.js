// Live text: keep an app on the clock in sync with Companion variables,
// or show a Speaker Timer computed from them. Re-evaluated on an interval;
// the ScreenQueue only sends when the rendered result actually changes.
import { levelFor, parseNumericish, formatTime, parseDuration } from './utils.js'
import { renderWrapupBar, timelineLayout } from './timeline.js'

const TICK_TIMEOUT_MS = 2000

/**
 * @typedef {object} LiveBinding
 * @property {string} app
 * @property {string} [textTpl]
 * @property {() => string} [textFn]  computed text, used instead of textTpl
 * @property {string} [valueTpl]    numeric value used for colour thresholds
 * @property {number} [warnAt]
 * @property {number} [critAt]
 * @property {object} colors        { normal, warning, critical, overtime }
 * @property {string} [progressTpl] 0-100
 * @property {string} [font]
 * @property {boolean} [blinkOvertime]
 * @property {{yellowSec?: number, redSec?: number}} [timeline]  wrap-up bar zones (Speaker Timer)
 * @property {{durationTpl: string, elapsedTpl: string, durationUnit: 'time'|'ms', elapsedUnit: 'time'|'ms', second?: 'elapsed'|'left', format: 'auto'|'mmss'|'hhmmss'}} [speakerTimer]
 *           Speaker Timer: time left = duration - elapsed, shown with the wrap-up bar
 */

/**
 * A duration, elapsed or time-left value: "5:00", "1:30:00", "90" (seconds), or milliseconds.
 * NaN if unreadable. With signed (time left), a leading "-" or "+" means over time and gives
 * a negative number: "-12000" and "+00:12" are both 12 s over.
 */
export function readSpeakerTimerValue(str, unit = 'time', signed = false) {
	let s = String(str ?? '').trim()
	let over = false
	if (/^[+-]/.test(s)) {
		over = signed
		s = s.slice(1).trim()
	}
	if (s === '') return NaN
	const v = unit === 'ms' ? (/^\d+(\.\d+)?$/.test(s) ? Math.round(parseFloat(s)) : NaN) : parseDuration(s)
	return over && Number.isFinite(v) ? -v : v
}

/**
 * Read a value where overtime is marked by a leading sign: "+" ("+12" = 12 s over) or "-".
 * Returns a number that is negative in overtime.
 */
export function signedValue(str, overtimeSign = '-') {
	const s = String(str ?? '').trim()
	const v = parseNumericish(s.replace(/^\+/, ''))
	if (Number.isNaN(v)) return NaN
	if (overtimeSign === '+') return s.startsWith('+') && v !== 0 ? -Math.abs(v) : Math.abs(v)
	return v
}

/**
 * Time left (ms, negative when over), counting 00:03, 00:02, 00:01, 00:00, +00:01, +00:02 …
 * Counting down, seconds round up (so 00:00 starts exactly at zero). 00:00 then stays for one
 * full second, and overtime starts at +00:01.
 */
export function formatTimeLeft(ms, format = 'mmss') {
	const over = isOvertime(ms)
	const secs = over ? Math.floor(-ms / 1000) : Math.max(0, Math.ceil(ms / 1000))
	// 'auto': mm:ss under an hour, h:mm:ss from an hour
	const fmt = format === 'auto' ? (secs >= 3600 ? 'auto' : 'mmss') : format
	return (over ? '+' : '') + formatTime(secs * 1000, fmt, 'down')
}

/** Over time once a full second has passed zero, i.e. when "+00:01" shows. */
export function isOvertime(ms) {
	return ms <= -1000
}

/**
 * Pure: turn evaluated template strings into screen content + level.
 * @param {object} [extra]  { value: seconds (overrides valueStr), timeline: {leftMs, totalMs, running}, matrix }
 */
export function renderLive(binding, text, valueStr, progressStr, extra = {}) {
	const sign = binding.overtimeSign ?? '-'
	let level = 'normal'
	if (typeof extra.value === 'number') {
		if (!Number.isNaN(extra.value)) level = levelFor(extra.value, binding.warnAt ?? 0, binding.critAt ?? 0)
	} else if (binding.valueTpl) {
		const v = signedValue(valueStr, sign)
		if (!Number.isNaN(v)) level = levelFor(v, binding.warnAt ?? 0, binding.critAt ?? 0)
	} else if (new RegExp(`^\\s*\\${sign}\\d`).test(text)) {
		level = 'overtime' // "-0:12" / "+00:12" style text means over time
	}

	const content = {
		text,
		color: binding.colors[level] ?? binding.colors.normal,
		scroll: binding.scroll ?? false,
	}
	if (binding.font) content.font = binding.font
	if (level === 'overtime' && binding.blinkOvertime) content.blinkMs = 1000
	if (binding.timeline && extra.timeline && extra.matrix) {
		const overlay = renderWrapupBar({
			...extra.matrix,
			...extra.timeline,
			yellowMs: (binding.timeline.yellowSec ?? 0) * 1000,
			redMs: (binding.timeline.redSec ?? 0) * 1000,
		})
		if (overlay) {
			content.overlay = overlay
			const rect = timelineLayout(extra.matrix.width, extra.matrix.height).textRect
			if (rect) content.textRect = rect
		}
	} else if (binding.progressTpl) {
		const p = parseFloat(progressStr)
		if (Number.isFinite(p)) {
			content.progress = Math.max(0, Math.min(100, p))
			content.progressColor = content.color
		}
	}
	return { content, level }
}

export class LiveManager {
	/**
	 * @param {(s: string) => Promise<string>} parse  Companion variable parser
	 * @param {(binding: LiveBinding, result: {content: object, level: string}) => void} onRender
	 */
	constructor(parse, onRender, getMatrix = () => ({ width: 32, height: 8 })) {
		this.parse = parse
		this.onRender = onRender
		this.getMatrix = getMatrix
		/** @type {Map<string, LiveBinding>} */
		this.bindings = new Map()
		this.interval = null
		this.busy = false
	}

	start(intervalMs) {
		this.stopLoop()
		this.interval = setInterval(() => this.tick(), Math.max(100, intervalMs))
	}

	stopLoop() {
		clearInterval(this.interval)
		this.interval = null
	}

	set(binding) {
		this.bindings.set(binding.app, binding)
		return this.evaluate(binding)
	}

	remove(app) {
		return this.bindings.delete(app)
	}

	/**
	 * Companion sends an action's options again, with fresh variable values, whenever they
	 * change. Update the binding that action started (if it is still on) and redraw.
	 */
	refreshFrom(actionInstanceId, fields) {
		if (!actionInstanceId) return
		for (const b of this.bindings.values()) {
			if (b.actionInstanceId !== actionInstanceId) continue
			Object.assign(b, fields)
			this.evaluate(b).catch(() => {})
		}
	}

	async evaluate(b) {
		const [text, value, progress] = await Promise.all([
			b.textFn ? Promise.resolve(b.textFn()) : this.parse(b.textTpl ?? ''),
			b.valueTpl ? this.parse(b.valueTpl) : Promise.resolve(''),
			b.progressTpl ? this.parse(b.progressTpl) : Promise.resolve(''),
		])
		const extra = {}
		let shown = text
		if (b.speakerTimer) {
			const [durRaw, elRaw] = await Promise.all([
				this.parse(b.speakerTimer.durationTpl),
				this.parse(b.speakerTimer.elapsedTpl),
			])
			const totalMs = readSpeakerTimerValue(durRaw, b.speakerTimer.durationUnit)
			const second = readSpeakerTimerValue(elRaw, b.speakerTimer.elapsedUnit, b.speakerTimer.second === 'left')
			if (Number.isFinite(totalMs)) {
				// Blank or unreadable = not started: the full duration is left
				let leftMs = totalMs
				if (Number.isFinite(second)) leftMs = b.speakerTimer.second === 'left' ? second : totalMs - second
				shown = formatTimeLeft(leftMs, b.speakerTimer.format)
				extra.value = isOvertime(leftMs) ? leftMs / 1000 : Math.max(0, leftMs) / 1000
				extra.timeline = { leftMs, totalMs, running: true }
				extra.matrix = this.getMatrix()
				extra.speakerTimer = { totalMs, leftMs, elapsedMs: totalMs - leftMs }
			} else {
				shown = '--:--'
				extra.speakerTimer = { totalMs: NaN, leftMs: NaN, elapsedMs: NaN }
			}
		}
		if (this.bindings.get(b.app) !== b) return // replaced or removed meanwhile
		const result = renderLive(b, shown, value, progress, extra)
		if (extra.speakerTimer) result.speakerTimer = extra.speakerTimer // for the speaker_* variables
		this.onRender(b, result)
	}

	async tick() {
		if (this.busy || this.bindings.size === 0) return
		this.busy = true
		let timer
		try {
			// Never let one slow or lost variable lookup stop the updates for good
			const timeout = new Promise((resolve) => (timer = setTimeout(resolve, TICK_TIMEOUT_MS)))
			await Promise.race([Promise.all([...this.bindings.values()].map((b) => this.evaluate(b))), timeout])
		} catch {
			// a parse failure for one tick is not worth surfacing
		} finally {
			clearTimeout(timer)
			this.busy = false
		}
	}

	destroy() {
		this.stopLoop()
		this.bindings.clear()
	}
}
