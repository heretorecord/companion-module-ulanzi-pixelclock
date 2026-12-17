import { combineRgb } from '@companion-module/base'
import { withDefaults } from './actions.js'

const SHOWING = combineRgb(0, 50, 140)

const LEVEL_CHOICES = [
	{ id: 'normal', label: 'Normal' },
	{ id: 'warning', label: 'Warning' },
	{ id: 'critical', label: 'Critical' },
	{ id: 'overtime', label: 'Overtime' },
]

export function getFeedbacks(self, caps) {
	const feedbacks = {
		connected: {
			type: 'boolean',
			name: 'Clock connected',
			defaultStyle: { bgcolor: combineRgb(0, 120, 0), color: combineRgb(255, 255, 255) },
			options: [],
			callback: () => self.connected,
		},
		timer_state: {
			type: 'boolean',
			name: 'Generic Timer: state',
			defaultStyle: { bgcolor: combineRgb(0, 150, 0), color: combineRgb(255, 255, 255) },
			options: [
				{
					type: 'dropdown',
					id: 'state',
					label: 'State',
					default: 'running',
					choices: [
						{ id: 'running', label: 'Running' },
						{ id: 'paused', label: 'Paused' },
						{ id: 'stopped', label: 'Stopped' },
					],
				},
			],
			callback: (fb) => self.timer.state === fb.options.state,
		},
		timer_level: {
			type: 'boolean',
			name: 'Generic Timer: warning level',
			defaultStyle: { color: combineRgb(255, 60, 60) },
			options: [{ type: 'dropdown', id: 'level', label: 'Level', default: 'overtime', choices: LEVEL_CHOICES }],
			callback: (fb) => self.timer.state !== 'stopped' && self.timer.level() === fb.options.level,
		},
		live_level: {
			type: 'boolean',
			name: 'Live text: warning level',
			description: 'The level of what the text app follows (Rundown Studio, Stagetimer.io or live text)',
			defaultStyle: { color: combineRgb(255, 60, 60) },
			options: [
				{ type: 'dropdown', id: 'level', label: 'Level', default: 'overtime', choices: LEVEL_CHOICES },
				{
					type: 'dropdown',
					id: 'source',
					label: 'Only while it follows',
					default: 'any',
					choices: [
						{ id: 'any', label: 'Anything' },
						{ id: 'speaker', label: 'Speaker Timer' },
						{ id: 'rundown', label: 'Rundown Studio' },
						{ id: 'stagetimer', label: 'Stagetimer.io' },
						{ id: 'live', label: 'Live text' },
					],
				},
				{ type: 'textinput', id: 'app', label: 'App name (blank = text app)', default: '' },
			],
			callback: (fb) => {
				const app = (fb.options.app || '').trim() || self.textApp
				if (fb.options.source !== 'any' && self.appTags.get(app)?.kind !== fb.options.source) return false
				return self.live.bindings.has(app) && self.liveLevels[app] === fb.options.level
			},
		},
		on_clock: {
			type: 'boolean',
			name: 'Showing on the clock',
			description: 'What is on the clock right now, as far as Companion knows',
			defaultStyle: { bgcolor: SHOWING, color: combineRgb(255, 255, 255) },
			options: [
				{
					type: 'dropdown',
					id: 'what',
					label: 'What',
					default: 'timer',
					choices: [
						{ id: 'timer', label: 'Generic Timer' },
						{ id: 'speaker', label: 'Speaker Timer' },
						{ id: 'rundown', label: 'Rundown Studio' },
						{ id: 'stagetimer', label: 'Stagetimer.io' },
						{ id: 'time_of_day', label: 'Time of day' },
						{ id: 'message', label: 'A message' },
						{ id: 'live', label: 'Live text' },
						{ id: 'text', label: 'Text' },
						{ id: 'app', label: 'An app, by name' },
					],
				},
				{
					type: 'dropdown',
					id: 'show',
					label: 'Showing',
					default: 'any',
					choices: [
						{ id: 'any', label: 'Anything' },
						{ id: 'timeleft', label: 'Time left' },
						{ id: 'title', label: 'Current title / name' },
						{ id: 'next_title', label: 'Next title / name' },
						{ id: 'timeelapsed_mmss', label: 'Time elapsed (Rundown Studio)' },
						{ id: 'message', label: 'Current message (Stagetimer.io)' },
						{ id: 'timeofday', label: 'Time of day' },
					],
					isVisible: (o) => o.what === 'rundown' || o.what === 'stagetimer',
				},
				{
					type: 'dropdown',
					id: 'format',
					label: 'Format',
					default: 'any',
					choices: [
						{ id: 'any', label: 'Any' },
						{ id: '24', label: '24 hour' },
						{ id: '12', label: '12 hour' },
					],
					isVisible: (o) => o.what === 'time_of_day',
				},
				{
					type: 'textinput',
					id: 'text',
					label: 'Text (blank = any)',
					default: '',
					isVisible: (o) => o.what === 'message' || o.what === 'app',
				},
			],
			callback: (fb) => showingMatches(self.showing(), fb.options),
		},
	}

	if (caps.currentApp) {
		feedbacks.current_app = {
			type: 'boolean',
			name: 'Display: app on screen',
			defaultStyle: { bgcolor: combineRgb(0, 0, 200), color: combineRgb(255, 255, 255) },
			options: [{ type: 'textinput', id: 'app', label: 'App name', default: 'Time' }],
			callback: (fb) =>
				(self.deviceState.currentApp || '').toLowerCase() === (fb.options.app || '').trim().toLowerCase(),
		}
	}

	if (caps.power) {
		feedbacks.power = {
			type: 'boolean',
			name: 'Display: power on',
			defaultStyle: { bgcolor: combineRgb(0, 120, 0), color: combineRgb(255, 255, 255) },
			options: [],
			callback: () => self.deviceState.power === true,
		}
	}

	if (caps.indicators) {
		feedbacks.indicator = {
			type: 'boolean',
			name: 'Tally: corner indicator on',
			defaultStyle: { bgcolor: combineRgb(255, 0, 0), color: combineRgb(255, 255, 255) },
			options: [
				{
					type: 'dropdown',
					id: 'id',
					label: 'Indicator',
					default: '1',
					choices: [
						{ id: '1', label: '1 (top)' },
						{ id: '2', label: '2 (middle)' },
						{ id: '3', label: '3 (bottom)' },
					],
				},
			],
			callback: (fb) => indicatorOn(self.deviceState.indicators, Number(fb.options.id)),
		}
	}

	if (caps.buttonCallback) {
		feedbacks.button_pressed = {
			type: 'boolean',
			name: 'Clock button held down',
			description: 'Needs "Enable clock button events"',
			defaultStyle: { bgcolor: combineRgb(255, 255, 0), color: combineRgb(0, 0, 0) },
			options: [
				{
					type: 'dropdown',
					id: 'button',
					label: 'Button',
					default: 'middle',
					choices: [
						{ id: 'left', label: 'Left' },
						{ id: 'middle', label: 'Middle (select)' },
						{ id: 'right', label: 'Right' },
						{ id: 'knob', label: 'Knob (TC002)' },
					],
				},
			],
			callback: (fb) => !!self.buttons[fb.options.button],
		}
	}

	return withDefaults(feedbacks)
}

/**
 * The device state reports indicators; accept both an array ([{on|color},...], index 0 = id 1)
 * and an object keyed by id, since the exact shape is not pinned down in the API docs.
 */
export function indicatorOn(indicators, id) {
	if (!indicators) return false
	const entry = Array.isArray(indicators) ? indicators[id - 1] : (indicators[id] ?? indicators[String(id)])
	if (!entry) return false
	if (typeof entry === 'boolean') return entry
	if ('on' in entry) return !!entry.on
	if ('enabled' in entry) return !!entry.enabled
	const c = entry.color
	return !!c && c !== '#000000' && c !== 0
}

/** Does what is on the clock match the feedback options? Pure, for testing. */
export function showingMatches(showing, o) {
	if (!showing) return false
	const same = (a, b) =>
		String(a ?? '')
			.trim()
			.toLowerCase() ===
		String(b ?? '')
			.trim()
			.toLowerCase()
	if (o.what === 'app') return !!showing.app && (!String(o.text ?? '').trim() || same(showing.app, o.text))
	if (showing.kind !== o.what) return false
	switch (o.what) {
		case 'rundown':
		case 'stagetimer':
			if (!o.show || o.show === 'any') return true
			if (o.show === 'timeleft') return String(showing.show ?? '').startsWith('timeleft')
			return showing.show === o.show
		case 'time_of_day':
			if (!o.format || o.format === 'any') return true
			return (o.format === '24') === String(showing.format ?? '').startsWith('H')
		case 'message':
			return !String(o.text ?? '').trim() || same(showing.text, o.text)
		default:
			return true
	}
}
