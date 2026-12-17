// Generic Timer: runs inside the module and renders to the clock.
import { formatTime, levelFor } from './utils.js'
import { renderTimeline, timelineLayout } from './timeline.js'

export const TIMER_STATES = ['stopped', 'running', 'paused']

export class GenericTimer {
	constructor(now = () => Date.now()) {
		this.now = now
		this.mode = 'down' // 'down' | 'up'
		this.durationMs = 0
		this.state = 'stopped'
		this.startedAt = 0 // wall time when last (re)started
		this.accumulatedMs = 0 // elapsed before the last start
		this.endFired = false
		this.style = {
			format: 'auto',
			warnSec: 0, // warning colours off: white until overtime
			critSec: 0,
			overtime: 'count', // 'count' | 'hold'
			colors: { normal: '#FFFFFF', warning: '#FFC000', critical: '#FF0000', overtime: '#FF0000' },
			blinkOvertime: false,
			progress: 'none', // 'none' | 'simple' | 'timeline'
			prefix: '',
		}
	}

	elapsedMs() {
		return this.accumulatedMs + (this.state === 'running' ? this.now() - this.startedAt : 0)
	}

	/** Remaining for countdowns (negative in overtime); elapsed for count up. */
	valueMs() {
		if (this.mode === 'up') return this.elapsedMs()
		const remaining = this.durationMs - this.elapsedMs()
		if (remaining < 0 && this.style.overtime === 'hold') return 0
		return remaining
	}

	start(mode, durationMs) {
		this.mode = mode
		this.durationMs = Math.max(0, durationMs || 0)
		this.accumulatedMs = 0
		this.startedAt = this.now()
		this.state = 'running'
		this.endFired = false
	}

	/** Load without starting, so the operator can show "10:00" and start on cue. */
	set(mode, durationMs) {
		this.start(mode, durationMs)
		this.state = 'paused'
	}

	pause() {
		if (this.state !== 'running') return
		this.accumulatedMs = this.elapsedMs()
		this.state = 'paused'
	}

	resume() {
		if (this.state !== 'paused') return
		this.startedAt = this.now()
		this.state = 'running'
	}

	toggle() {
		if (this.state === 'running') this.pause()
		else if (this.state === 'paused') this.resume()
	}

	reset() {
		this.accumulatedMs = 0
		this.startedAt = this.now()
		this.endFired = false
		if (this.state === 'running') return
		this.state = this.state === 'stopped' ? 'stopped' : 'paused'
	}

	stop() {
		this.state = 'stopped'
		this.accumulatedMs = 0
		this.endFired = false
	}

	/** Add (or with a negative value, remove) time. Countdown: more time left. Count up: more elapsed. */
	adjust(deltaMs) {
		if (this.mode === 'down') {
			this.durationMs = Math.max(0, this.durationMs + deltaMs)
			if (this.durationMs - this.elapsedMs() > 0) this.endFired = false
		} else {
			this.accumulatedMs = Math.max(0, this.accumulatedMs + deltaMs)
		}
	}

	/** Returns true exactly once when a countdown crosses zero. */
	checkEnded() {
		if (this.mode !== 'down' || this.state !== 'running' || this.endFired) return false
		if (this.durationMs - this.elapsedMs() <= 0) {
			this.endFired = true
			return true
		}
		return false
	}

	level() {
		if (this.mode === 'up') return 'normal'
		const raw = this.durationMs - this.elapsedMs()
		return levelFor(Math.ceil(raw / 1000), this.style.warnSec, this.style.critSec)
	}

	/**
	 * Everything the module needs: display content plus variable values.
	 * @param {{width:number, height:number}} [matrix]  needed for the timeline bar
	 */
	render(matrix) {
		const value = this.valueMs()
		const display = formatTime(value, this.style.format, this.mode === 'down' ? 'up' : 'down')
		const level = this.level()
		const content = {
			text: this.style.prefix ? `${this.style.prefix}${display}` : display,
			color: this.style.colors[level] ?? '#FFFFFF',
			scroll: false,
		}
		if (level === 'overtime' && this.style.blinkOvertime && this.state === 'running') content.blinkMs = 1000
		const countdown = this.mode === 'down' && this.durationMs > 0
		if (countdown && this.style.progress === 'timeline' && matrix) {
			content.overlay = renderTimeline({
				...matrix,
				leftMs: this.durationMs - this.elapsedMs(),
				totalMs: this.durationMs,
				running: this.state === 'running',
			})
			const rect = timelineLayout(matrix.width, matrix.height).textRect
			if (rect) content.textRect = rect
		} else if (countdown && (this.style.progress === 'simple' || this.style.progress === true)) {
			content.progress = Math.max(0, Math.min(100, (Math.max(0, value) / this.durationMs) * 100))
			content.progressColor = content.color
		}
		return {
			content,
			display,
			level,
			state: this.state,
			mode: this.mode,
			remainingSec: this.mode === 'down' ? Math.ceil((this.durationMs - this.elapsedMs()) / 1000) : null,
			elapsedSec: Math.floor(this.elapsedMs() / 1000),
		}
	}
}
