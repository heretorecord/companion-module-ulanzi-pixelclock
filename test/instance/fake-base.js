// Minimal stand-in for @companion-module/base so main.js can run without Companion.
// Loaded in place of the real package by register.js (instance tests only).

export const InstanceStatus = {
	Ok: 'ok',
	Connecting: 'connecting',
	Disconnected: 'disconnected',
	ConnectionFailure: 'connection_failure',
	BadConfig: 'bad_config',
	UnknownError: 'unknown_error',
	UnknownWarning: 'unknown_warning',
}

export const Regex = { HOSTNAME: '/.*/' }

export const combineRgb = (r, g, b) => ((r & 0xff) << 16) | ((g & 0xff) << 8) | (b & 0xff)

export class InstanceBase {
	constructor(id) {
		this.id = id
		this._label = 'ulanzi-pixelclock'
		this.actions = {}
		this.feedbacks = {}
		this.variableDefs = []
		this.presets = {}
		this.values = {}
		this.status = null
		this.logs = []
		this.feedbackChecks = []
		this._external = {} // "label:name" -> value, for $(label:name)
		this.actionInstances = new Map() // instance id -> { actionId, options (raw) }
		this.nextInstance = 1
	}
	get externalVariables() {
		return this._external
	}
	/** Changing variables makes Companion re-send the options of actions that use them. */
	set externalVariables(v) {
		this._external = v
		this.refreshSubscriptions()
	}
	get label() {
		return this._label
	}
	setActionDefinitions(a) {
		this.actions = a
	}
	setFeedbackDefinitions(f) {
		this.feedbacks = f
	}
	setVariableDefinitions(v) {
		this.variableDefs = v
	}
	setPresetDefinitions(p) {
		this.presets = p
	}
	saveConfig(config) {
		this.savedConfig = config
	}
	setVariableValues(v) {
		Object.assign(this.values, v)
		this.refreshSubscriptions()
	}

	/**
	 * Like Companion 5 for this module: every text field arrives with its variables filled in,
	 * and actions on buttons get subscribe() with fresh options when a variable changes.
	 */
	async parsedOptions(def, options) {
		const opts = { ...options }
		for (const field of def.options ?? []) {
			if (field.type === 'textinput' && typeof opts[field.id] === 'string') {
				opts[field.id] = await this.parseVariablesInString(opts[field.id])
			}
		}
		return opts
	}

	refreshSubscriptions() {
		if (this.refreshing) return
		this.refreshing = true
		queueMicrotask(async () => {
			this.refreshing = false
			for (const [id, inst] of this.actionInstances) {
				const def = this.actions[inst.actionId]
				if (def?.subscribe)
					def.subscribe({ id, actionId: inst.actionId, options: await this.parsedOptions(def, inst.options) }, this)
			}
		})
	}
	updateStatus(status, message) {
		this.status = status
		this.statusMessage = message
	}
	log(level, msg) {
		this.logs.push(`${level}: ${msg}`)
	}
	checkFeedbacks(...ids) {
		this.feedbackChecks.push(...ids)
	}
	async parseVariablesInString(text) {
		return String(text).replace(/\$\(([^:)]+):([^)]+)\)/g, (_, label, name) => {
			if (label === this._label) return String(this.values[name] ?? '')
			return String(this.externalVariables[`${label}:${name}`] ?? '')
		})
	}

	/**
	 * Test helper: run an action like Companion would. Like Companion, only the options given
	 * are passed (no defaults filled in), so missing-option bugs show up in tests. Each call is
	 * a new action on a button unless an instance id is given (a button pressed again).
	 */
	async runAction(actionId, options = {}, instanceId = `a${this.nextInstance++}`) {
		const def = this.actions[actionId]
		if (!def) throw new Error(`No action ${actionId}`)
		if (!this.actionInstances.has(instanceId)) {
			this.actionInstances.set(instanceId, { actionId, options: { ...options } })
			if (def.subscribe)
				def.subscribe({ id: instanceId, actionId, options: await this.parsedOptions(def, options) }, this)
		}
		await def.callback({ id: instanceId, actionId, options: await this.parsedOptions(def, options) }, this)
	}

	/** Test helper: press a preset's first down action, with exactly the preset's options. */
	async pressPreset(presetId) {
		const step = this.presets[presetId].steps[0]
		for (const [i, a] of step.down.entries()) await this.runAction(a.actionId, a.options, `preset:${presetId}:${i}`)
	}

	/** Test helper: evaluate a boolean feedback. */
	feedback(feedbackId, options = {}) {
		const def = this.feedbacks[feedbackId]
		if (!def) throw new Error(`No feedback ${feedbackId}`)
		return def.callback({ feedbackId, options: { ...options } }, this)
	}
}

export let EntrypointClass = null
export function runEntrypoint(cls) {
	EntrypointClass = cls
	globalThis.__ENTRYPOINT__ = cls
}
