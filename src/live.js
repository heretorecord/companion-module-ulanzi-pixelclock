// Live text: keep an app on the clock in sync with Companion variables,
// e.g. $(rundown-studio:currentcue_timeleft_mmss). Re-evaluated on an interval;
// the ScreenQueue only sends when the rendered result actually changes.
import { levelFor, parseNumericish, formatTime, parseDuration } from './utils.js'
import { renderTimeline, renderWrapupBar, timelineLayout } from './timeline.js'

const TICK_TIMEOUT_MS = 2000

/**
 * @typedef {object} LiveBinding
 * @property {string} app
 * @property {string} [textTpl]
 * @property {() => string} [textFn]  computed text, used instead of textTpl
 * @property {string} [valueTpl]    numeric value used for colour thresholds
 * @property {{msTpl: string, format: 'auto'|'mmss'|'hhmmss'}} [timeText]
 *           build the text from a time-left value in ms: "+" and the overtime colour when over
 * @property {number} [warnAt]
 * @property {number} [critAt]
 * @property {object} colors        { normal, warning, critical, overtime }
 * @property {string} [progressTpl] 0-100
 * @property {[string, string]} [progressRatioTpl] numerator / denominator templates, shown as a percentage
 * @property {string} [font]
 * @property {boolean} [blinkOvertime]
 * @property {{leftTpl: string, totalTpl: string, stateTpl?: string, runningValue?: string, style?: 'rundown'|'wrapup', yellowSec?: number, redSec?: number}} [timeline]
 *           Rundown Studio style progress bar: time left and total in ms, and whether it is running
 * @property {{durationTpl: string, elapsedTpl: string, durationUnit: 'time'|'ms', elapsedUnit: 'time'|'ms', second?: 'elapsed'|'left', format: 'auto'|'mmss'|'hhmmss'}} [speaker]
 *           Speaker Timer: time left = duration - elapsed, shown with the wrap-up bar
 */

/**
 * A duration, elapsed or time-left value: "5:00", "1:30:00", "90" (seconds), or milliseconds.
 * NaN if unreadable. With signed (time left), a leading "-" or "+" means over time and gives
 * a negative number: Stagetimer.io writes -12000, Rundown Studio +00:12.
 */
export function readSpeakerValue(str, unit = 'time', signed = false) {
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
 * Read a value where overtime is marked by a leading sign. Rundown Studio uses "+"
 * ("+12" = 12 s over); others use "-". Returns a number that is negative in overtime.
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
	// 'auto': mm:ss under an hour (like Rundown Studio), h:mm:ss from an hour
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
		const draw = binding.timeline.style === 'wrapup' ? renderWrapupBar : renderTimeline
		const overlay = draw({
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
	} else if (binding.progressTpl || binding.progressRatioTpl) {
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
		const [text, value, progressRaw, num, den] = await Promise.all([
			b.textFn ? Promise.resolve(b.textFn()) : this.parse(b.textTpl ?? ''),
			b.valueTpl ? this.parse(b.valueTpl) : Promise.resolve(''),
			b.progressTpl ? this.parse(b.progressTpl) : Promise.resolve(''),
			b.progressRatioTpl ? this.parse(b.progressRatioTpl[0]) : Promise.resolve(''),
			b.progressRatioTpl ? this.parse(b.progressRatioTpl[1]) : Promise.resolve(''),
		])
		let progress = progressRaw
		if (b.progressRatioTpl) {
			// e.g. time left / duration: overtime ("-…") reads as an empty bar
			const n = signedValue(num, b.overtimeSign ?? '-')
			const d = signedValue(den, '-')
			progress = Number.isFinite(n) && Number.isFinite(d) && d > 0 ? String(Math.max(0, (n / d) * 100)) : ''
		}
		const extra = {}
		let shown = text
		if (b.timeText) {
			const ms = signedValue(await this.parse(b.timeText.msTpl), b.overtimeSign ?? '-')
			if (Number.isFinite(ms)) {
				shown = formatTimeLeft(ms, b.timeText.format)
				// Overtime (red) only from +00:01; until then the value counts as 0 or more
				extra.value = isOvertime(ms) ? ms / 1000 : Math.max(0, ms) / 1000
			}
		}
		if (b.speaker) {
			const [durRaw, elRaw] = await Promise.all([this.parse(b.speaker.durationTpl), this.parse(b.speaker.elapsedTpl)])
			const totalMs = readSpeakerValue(durRaw, b.speaker.durationUnit)
			const second = readSpeakerValue(elRaw, b.speaker.elapsedUnit, b.speaker.second === 'left')
			if (Number.isFinite(totalMs)) {
				// Blank or unreadable = not started: the full duration is left
				let leftMs = totalMs
				if (Number.isFinite(second)) leftMs = b.speaker.second === 'left' ? second : totalMs - second
				shown = formatTimeLeft(leftMs, b.speaker.format)
				extra.value = isOvertime(leftMs) ? leftMs / 1000 : Math.max(0, leftMs) / 1000
				extra.timeline = { leftMs, totalMs, running: true }
				extra.matrix = this.getMatrix()
			} else {
				shown = '--:--'
			}
		} else if (b.timeline) {
			const [left, total, state] = await Promise.all([
				this.parse(b.timeline.leftTpl),
				this.parse(b.timeline.totalTpl),
				b.timeline.stateTpl ? this.parse(b.timeline.stateTpl) : Promise.resolve(''),
			])
			extra.timeline = {
				leftMs: signedValue(left, b.overtimeSign ?? '-'),
				totalMs: signedValue(total, '-'),
				running: b.timeline.stateTpl
					? state.trim().toLowerCase() === (b.timeline.runningValue ?? 'running').toLowerCase()
					: true,
			}
			extra.matrix = this.getMatrix()
		}
		if (this.bindings.get(b.app) !== b) return // replaced or removed meanwhile
		this.onRender(b, renderLive(b, shown, value, progress, extra))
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
