import { InstanceBase, InstanceStatus, runEntrypoint } from '@companion-module/base'
import { getConfigFields, DEFAULTS, FIRMWARE_LABEL } from './src/config.js'
import { createDriver, detectFirmware } from './src/drivers/index.js'
import { ScreenQueue } from './src/screen.js'
import { GenericTimer } from './src/generic-timer.js'
import { LiveManager } from './src/live.js'
import { getActions } from './src/actions.js'
import { getFeedbacks } from './src/feedbacks.js'
import { getVariables } from './src/variables.js'
import { getPresets } from './src/presets.js'
import { upgradeScripts } from './src/upgrades.js'
import { sanitizeAppName } from './src/utils.js'

const TIMER_TICK_MS = 100
const RECONNECT_MS = 5000

class PixelClockInstance extends InstanceBase {
	constructor(internal) {
		super(internal)
		this.driver = null
		this.connected = false
		this.deviceState = {}
		this.variableCache = {}
		this.buttons = { left: false, middle: false, right: false, knob: false }
		this.knobTotal = 0
		this.timerShown = false
		this.timerRender = null
		this.liveLevels = {}
		this.onScreen = null // app this module last brought to the front (or the clock reported)
		this.appTags = new Map() // app -> what it shows: { kind: 'timer' | 'speaker' | 'live' | ..., ... }
		this.message = null // { text, until } while a message is on the clock
		this.lastErrorLog = 0
	}

	async init(config) {
		this.config = { ...DEFAULTS, ...config }

		this.genericTimer = new GenericTimer()
		this.queue = new ScreenQueue(
			async (app, content, opts) => {
				if (!this.driver) return
				await this.driver.showScreen(app, content, opts)
				if (opts.switchTo) this.setOnScreen(app)
			},
			(e) => this.logError('Push failed', e),
		)
		this.live = new LiveManager(
			(s) => this.parseVars(s),
			(binding, result) => this.onLiveRender(binding, result),
			() => this.driver?.matrix ?? { width: 32, height: 8 },
		)

		this.timerInterval = setInterval(() => this.timerTick(), TIMER_TICK_MS)
		this.defineAll()
		await this.connect()
	}

	async destroy() {
		clearInterval(this.timerInterval)
		clearInterval(this.pollTimer)
		clearTimeout(this.reconnectTimer)
		clearTimeout(this.messageTimer)
		this.live?.destroy()
		this.driver?.destroy?.()
		this.driver = null
	}

	async configUpdated(config) {
		await this.destroyConnection()
		this.config = { ...DEFAULTS, ...config }
		this.queue.reset()
		this.timerInterval = setInterval(() => this.timerTick(), TIMER_TICK_MS)
		await this.connect()
	}

	async destroyConnection() {
		clearInterval(this.timerInterval)
		clearInterval(this.pollTimer)
		clearTimeout(this.reconnectTimer)
		this.live.stopLoop()
		this.driver?.destroy?.()
		this.driver = null
		this.connected = false
	}

	getConfigFields() {
		return getConfigFields()
	}

	// ---------- app names ----------

	get timerApp() {
		return sanitizeAppName(this.config.timerApp, DEFAULTS.timerApp)
	}
	get textApp() {
		return sanitizeAppName(this.config.textApp, DEFAULTS.textApp)
	}
	get messageApp() {
		return sanitizeAppName(this.config.messageApp, DEFAULTS.messageApp)
	}

	// ---------- connection ----------

	get target() {
		return {
			host: (this.config.host || '').trim(),
			port: this.config.port,
			user: this.config.user,
			pass: this.config.pass,
		}
	}

	async connect() {
		clearTimeout(this.reconnectTimer)
		if (!['awtrixng', 'tc002stock', 'auto'].includes(this.config.firmware)) {
			this.updateStatus(InstanceStatus.BadConfig, 'Choose the firmware on the clock')
			return
		}
		if (!this.target.host) {
			this.updateStatus(InstanceStatus.BadConfig, 'Enter the clock IP address')
			return
		}

		this.updateStatus(InstanceStatus.Connecting)
		if (this.config.firmware === 'auto') {
			// A connection made before the firmware had to be chosen: detect it once and save it
			const found = await detectFirmware(this.target)
			if (!found) {
				this.updateStatus(InstanceStatus.ConnectionFailure, 'No AWTRIX NG or TC002 found at this address')
				this.reconnectTimer = setTimeout(() => this.connect(), RECONNECT_MS)
				return
			}
			this.config = { ...this.config, firmware: found }
			this.saveConfig(this.config)
		}
		const driver = createDriver(this.config.firmware, this.target)

		this.driver = driver
		try {
			this.applyDeviceState(await driver.probe())
			this.connected = true
			this.updateStatus(InstanceStatus.Ok)
			this.log('info', `Connected: ${driver.label} ${this.deviceState.version} on ${this.deviceState.board}`)
		} catch (e) {
			this.connected = false
			if (e.status === 401) {
				this.updateStatus(InstanceStatus.BadConfig, 'Wrong username or password')
			} else {
				// Answering, but as the other firmware? Say so instead of a bare HTTP error
				const found = await detectFirmware(this.target)
				if (found && found !== this.config.firmware) {
					this.updateStatus(
						InstanceStatus.BadConfig,
						`This clock runs ${FIRMWARE_LABEL[found]}: change "Firmware on the clock"`,
					)
				} else {
					this.updateStatus(InstanceStatus.ConnectionFailure, e.message)
				}
			}
		}

		// Capabilities may differ from the last driver: redefine everything
		this.defineAll()
		this.live.start(this.config.liveRefresh)
		this.startPolling()
	}

	startPolling() {
		clearInterval(this.pollTimer)
		const ms = Math.max(1, Number(this.config.pollInterval) || 5) * 1000
		this.pollTimer = setInterval(() => this.poll(), ms)
	}

	async poll() {
		if (!this.driver) return
		try {
			this.applyDeviceState(await this.driver.poll())
			if (!this.connected) {
				this.connected = true
				this.updateStatus(InstanceStatus.Ok)
				this.queue.reset() // the clock may have rebooted: resend everything
				this.checkFeedbacks('connected')
			}
		} catch (e) {
			if (this.connected) {
				this.connected = false
				this.updateStatus(InstanceStatus.ConnectionFailure, e.message)
				this.checkFeedbacks('connected')
			}
		}
	}

	applyDeviceState(state) {
		const prev = this.deviceState
		this.deviceState = state
		this.setVars({
			firmware: state.firmware,
			version: state.version,
			board: state.board,
			ip: state.ip,
			mac: state.mac,
			hostname: state.hostname,
			current_app: state.currentApp,
			power: state.power === null ? '' : state.power ? 'on' : 'off',
			brightness: state.brightness ?? '',
			wifi_rssi: state.rssi ?? '',
			battery: state.battery ?? '',
		})
		// AWTRIX NG reports the app on screen: follow it, e.g. after the clock's own buttons
		if (state.currentApp && prev.currentApp !== state.currentApp) this.setOnScreen(state.currentApp)
		if (
			prev.currentApp !== state.currentApp ||
			prev.power !== state.power ||
			JSON.stringify(prev.indicators) !== JSON.stringify(state.indicators)
		) {
			this.checkFeedbacks('current_app', 'power', 'indicator')
		}
	}

	/**
	 * Parse variables for live text. This module's own variables (e.g. the elapsed time for
	 * the Speaker Timer) come straight from our cache, so they are never stale or slow.
	 */
	async parseVars(text) {
		const own = this.label
		const local = String(text ?? '').replace(/\$\(([^:)]+):([^)]+)\)/g, (m, label, name) =>
			label === own && name in this.variableCache ? String(this.variableCache[name]) : m,
		)
		return local.includes('$(') ? this.parseVariablesInString(local) : local
	}

	logError(prefix, e) {
		// Throttle: a disconnected clock would otherwise log on every timer tick
		const now = Date.now()
		if (now - this.lastErrorLog < 5000) return
		this.lastErrorLog = now
		this.log('warn', `${prefix}: ${e?.message ?? e}`)
	}

	// ---------- variables ----------

	setVars(values) {
		const changed = {}
		for (const [k, v] of Object.entries(values)) {
			const val = v === undefined || v === null ? '' : v
			if (this.variableCache[k] !== val) {
				this.variableCache[k] = val
				changed[k] = val
			}
		}
		if (Object.keys(changed).length) this.setVariableValues(changed)
	}

	defineAll() {
		const caps = this.driver?.capabilities ?? {}
		this.setActionDefinitions(getActions(this, caps))
		this.setFeedbackDefinitions(getFeedbacks(this, caps))
		this.setVariableDefinitions(getVariables(caps))
		this.setPresetDefinitions(getPresets(caps))
		this.variableCache = {}
		this.setVars({ callback_url: this.callbackUrl() })
		if (this.deviceState.firmware) this.applyDeviceState(this.deviceState)
		this.updateTimerVars(true)
	}

	// ---------- Generic Timer ----------

	timerTick() {
		if (this.genericTimer.checkEnded()) this.onTimerEnd()
		this.updateTimerVars(false)
	}

	updateTimerVars(force) {
		const r = this.genericTimer.render(this.driver?.matrix)
		const prev = this.timerRender
		this.timerRender = r
		if (force || !prev || prev.display !== r.display || prev.state !== r.state || prev.level !== r.level) {
			this.setVars({
				timer_display: r.display,
				timer_state: r.state,
				timer_level: r.level,
				timer_mode: r.mode,
				timer_remaining_s: r.remainingSec ?? '',
				timer_elapsed_s: r.elapsedSec,
			})
		}
		if (force || !prev || prev.state !== r.state || prev.level !== r.level) {
			this.checkFeedbacks('timer_state', 'timer_level')
		}
		if (this.timerShown && this.driver && this.connected) {
			this.queue.push(this.timerApp, { ...r.content, hold: true })
		}
	}

	showTimer() {
		this.timerShown = true
		this.tagApp(this.timerApp, { kind: 'timer' })
		const r = this.genericTimer.render(this.driver?.matrix)
		this.queue.push(this.timerApp, { ...r.content, hold: true }, { switchTo: true })
	}

	async hideTimer() {
		this.timerShown = false
		await this.queue.cancel(this.timerApp)
		await this.driver?.removeApp(this.timerApp)
		this.forgetApp(this.timerApp)
	}

	/** Stop pushing to an app and remove it from the clock. */
	async removeApp(app) {
		this.live.remove(app)
		await this.queue.cancel(app)
		await this.driver?.removeApp(app)
		this.forgetApp(app)
	}

	// ---------- what is on the clock ----------

	/** Record what an app shows (for the "Showing on the clock" feedback). */
	tagApp(app, tag) {
		this.appTags.set(app, tag)
		this.checkFeedbacks('on_clock', 'live_level')
	}

	/** speaker_* variables; empty when no Speaker Timer is running. */
	setSpeakerVars(result) {
		const ms = (v) => (Number.isFinite(v) ? Math.round(v) : '')
		const t = result?.speakerTimer
		this.setVars({
			speaker_display: t ? result.content.text : '',
			speaker_level: t && Number.isFinite(t.leftMs) ? result.level : '',
			speaker_duration_ms: ms(t?.totalMs),
			speaker_elapsed_ms: ms(t?.elapsedMs),
			speaker_remaining_ms: ms(t?.leftMs),
		})
	}

	forgetApp(app) {
		if (this.appTags.get(app)?.kind === 'speaker') this.setSpeakerVars(null)
		this.appTags.delete(app)
		if (this.onScreen === app) this.onScreen = null
		this.checkFeedbacks('on_clock', 'live_level')
	}

	setOnScreen(app) {
		// Stock TC002: bringing something else to the front ends the emulated message
		if (this.message && this.driver?.cancelNotifyReturn) {
			this.driver.cancelNotifyReturn()
			clearTimeout(this.messageTimer)
			this.message = null
			this.checkFeedbacks('on_clock')
		}
		if (this.onScreen === app) return
		this.onScreen = app
		this.checkFeedbacks('on_clock')
	}

	/** A message is on the clock for ms (Infinity = until dismissed); afterwards the screen is back to `after`. */
	messageShown(text, ms, after) {
		clearTimeout(this.messageTimer)
		this.message = { text: String(text ?? ''), until: Date.now() + ms }
		this.checkFeedbacks('on_clock')
		if (Number.isFinite(ms)) this.messageTimer = setTimeout(() => this.messageGone(after), ms)
	}

	messageGone(after) {
		clearTimeout(this.messageTimer)
		this.message = null
		if (after !== undefined) this.onScreen = after
		this.checkFeedbacks('on_clock')
	}

	/** What is on the clock now, as far as this module knows. */
	showing() {
		if (this.message && Date.now() < this.message.until) return { kind: 'message', text: this.message.text }
		if (!this.onScreen) return null
		return { ...(this.appTags.get(this.onScreen) ?? { kind: 'app' }), app: this.onScreen }
	}

	onTimerEnd() {
		const end = this.genericTimer.endAction ?? {}
		if (end.sound && this.driver?.capabilities.sound) {
			this.driver.playSound(end.sound).catch((e) => this.logError('End sound failed', e))
		}
	}

	// ---------- live text ----------

	onLiveRender(binding, result) {
		if (result.speakerTimer) this.setSpeakerVars(result)
		if (!this.driver || !this.connected) return
		this.queue.push(binding.app, { ...result.content, hold: true }, { switchTo: binding.switchPending })
		binding.switchPending = false
		if (this.liveLevels[binding.app] !== result.level) {
			this.liveLevels[binding.app] = result.level
			this.setVars({ live_level: result.level, live_text: result.content.text })
			this.checkFeedbacks('live_level')
		} else {
			this.setVars({ live_text: result.content.text })
		}
	}

	// ---------- clock buttons (AWTRIX NG buttonCallback) ----------

	callbackUrl() {
		const base = (this.config?.companionUrl || '').trim().replace(/\/+$/, '')
		if (!base) return ''
		return `${base}/instance/${encodeURIComponent(this.label)}/button`
	}

	handleHttpRequest(request) {
		if (request.path !== '/button' || request.method !== 'POST') {
			return { status: 404, body: 'Not found' }
		}
		let evt
		try {
			evt = JSON.parse(request.body || '{}')
		} catch {
			return { status: 400, body: 'Invalid JSON' }
		}
		const button = String(evt.button ?? '')
		if (!['left', 'middle', 'right', 'knob'].includes(button)) return { status: 400, body: 'Unknown button' }

		if (typeof evt.turn === 'number') {
			this.knobTotal += evt.turn
			this.setVars({ last_knob_turn: evt.turn, knob_total: this.knobTotal, last_button: 'knob_turn' })
		} else {
			this.buttons[button] = !!evt.state
			const vals = { [`button_${button}`]: evt.state ? 1 : 0 }
			if (evt.state) vals.last_button = button
			this.setVars(vals)
			this.checkFeedbacks('button_pressed')
		}
		return { status: 200, body: 'ok' }
	}
}

runEntrypoint(PixelClockInstance, upgradeScripts)
