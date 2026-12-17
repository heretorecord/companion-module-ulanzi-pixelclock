import { toHex, parseDuration, sanitizeAppName, formatClock } from './utils.js'
import { SOURCES } from './sources.js'
import { WRAPUP_COLORS } from './timeline.js'

const rgbInt = ([r, g, b]) => (r << 16) | (g << 8) | b

const UNIT_CHOICES = [
	{ id: 'time', label: 'Seconds (times like 5:00 always work)' },
	{ id: 'ms', label: 'Milliseconds' },
]

const WHITE = 0xffffff
const AMBER = 0xffc000
const RED = 0xff0000
const BLACK = 0x000000

const FONT_CHOICES = [
	{ id: 'small', label: 'Small' },
	{ id: 'large', label: 'Large' },
]
const ALIGN_CHOICES = [
	{ id: 'center', label: 'Center' },
	{ id: 'start', label: 'Left' },
	{ id: 'end', label: 'Right' },
]

/** Options shared by "show text" and "notification". */
function contentOptions(caps, { defaultColor = WHITE } = {}) {
	const opts = [
		{ type: 'textinput', id: 'text', label: 'Text', default: '', useVariables: true },
		{ type: 'colorpicker', id: 'color', label: 'Text colour', default: defaultColor },
	]
	if (caps.background) {
		opts.push({ type: 'colorpicker', id: 'background', label: 'Background colour', default: BLACK })
	}
	if (caps.blink) {
		opts.push({ type: 'checkbox', id: 'blink', label: 'Blink', default: false })
	}
	opts.push(
		{
			type: 'dropdown',
			id: 'font',
			label: caps.background ? 'Font' : 'Font (small = 5px, large = 10px)',
			default: caps.background ? 'small' : 'large',
			choices: FONT_CHOICES,
		},
		{ type: 'dropdown', id: 'align', label: 'Align', default: 'center', choices: ALIGN_CHOICES },
	)
	if (caps.background) {
		opts.push({
			type: 'textinput',
			id: 'icon',
			label: 'Icon (AWTRIX icon ID or URL, optional)',
			default: '',
			useVariables: true,
		})
	}
	return opts
}

async function buildContent(o, context) {
	const c = {
		text: await context.parseVariablesInString(o.text ?? ''),
		color: toHex(o.color),
		font: o.font,
		align: o.align,
	}
	if (o.background !== undefined && o.background !== BLACK) c.background = toHex(o.background)
	if (o.blink) c.blinkMs = 1000
	if (o.icon) c.icon = (await context.parseVariablesInString(o.icon)).trim() || undefined
	return c
}

export function getActions(self, caps) {
	const run = (name, fn) => async (action, context) => {
		if (!self.driver) {
			self.log('warn', `${name}: not connected to a clock`)
			return
		}
		try {
			await fn(action.options, context, action)
		} catch (e) {
			self.log('error', `${name} failed: ${e.message}`)
		}
	}

	const durationOption = (id, label, def) => ({
		type: 'textinput',
		id,
		label,
		default: def,
		tooltip: 'mm:ss, hh:mm:ss, seconds, or 1h30m / 5m / 45s',
		useVariables: true,
	})

	const parseDurationOpt = async (value, context) => {
		const ms = parseDuration(await context.parseVariablesInString(value ?? ''))
		if (Number.isNaN(ms)) throw new Error(`"${value}" is not a duration`)
		return ms
	}

	// Timer actions work without a connection: the timer runs in the module.
	const timerRun = (fn) => async (action, context) => {
		try {
			await fn(action.options, context)
		} catch (e) {
			self.log('error', `Generic Timer: ${e.message}`)
		}
		self.updateTimerVars(true)
	}

	/** "Show on the clock" action for a show-control app (Rundown Studio, Stagetimer.io, ...). */
	const sourceAction = (src, key) => {
		const countdown = (o) => String(o.show ?? 'timeleft_auto').startsWith('timeleft')
		const wrapup = (o) => countdown(o) && (o.bar ?? src.defaultBar ?? 'timeline') === 'wrapup'
		const ownLevels = (o) => countdown(o) && !wrapup(o)
		return {
			name: `${src.name}: Show on the clock`,
			description: `Follows the ${src.name} module. Needs a ${src.name} connection in this Companion; enter its connection label.`,
			options: [
				{ type: 'textinput', id: 'label', label: `${src.name} connection label`, default: src.defaultLabel },
				{
					type: 'dropdown',
					id: 'show',
					label: 'Show',
					default: 'timeleft_auto',
					choices: [
						{ id: 'timeleft_auto', label: `Current ${src.item}: time left (mm:ss, h:mm:ss from an hour)` },
						{ id: 'timeleft_mmss', label: `Current ${src.item}: time left (mm:ss)` },
						{ id: 'timeleft_hhmmss', label: `Current ${src.item}: time left (hh:mm:ss)` },
						...Object.entries(src.texts).map(([id, t]) => ({ id, label: t.label })),
					],
				},
				{
					type: 'number',
					id: 'warnAt',
					label: 'Warning at (seconds left, 0 = off)',
					default: 0,
					min: 0,
					max: 86400,
					isVisible: ownLevels,
				},
				{
					type: 'number',
					id: 'critAt',
					label: 'Critical at (seconds left, 0 = off)',
					default: 0,
					min: 0,
					max: 86400,
					isVisible: ownLevels,
				},
				{ type: 'colorpicker', id: 'normal', label: 'Normal colour', default: WHITE },
				{ type: 'colorpicker', id: 'warning', label: 'Warning colour', default: AMBER, isVisible: ownLevels },
				{ type: 'colorpicker', id: 'critical', label: 'Critical colour', default: RED, isVisible: ownLevels },
				{ type: 'colorpicker', id: 'overtime', label: 'Overtime colour', default: RED, isVisible: countdown },
				...(caps.blink
					? [
							{
								type: 'checkbox',
								id: 'blinkOvertime',
								label: 'Blink in overtime',
								default: false,
								isVisible: countdown,
							},
						]
					: []),
				{
					type: 'dropdown',
					id: 'bar',
					label: 'Progress',
					default: src.defaultBar ?? 'timeline',
					choices: [
						{ id: 'wrapup', label: 'Stagetimer.io style (green, orange, red wrap-up)' },
						{ id: 'timeline', label: 'Rundown Studio style (gradient bar, last 5 seconds)' },
						{ id: 'simple', label: 'Simple bar' },
						{ id: 'none', label: 'None' },
					],
					isVisible: countdown,
				},
				{
					type: 'number',
					id: 'yellowAt',
					label: 'Yellow wrap-up: bar and text turn orange (seconds left, 0 = off)',
					tooltip: 'Match the wrap-up times of your timer; Companion cannot read them',
					default: 60,
					min: 0,
					max: 86400,
					isVisible: wrapup,
				},
				{
					type: 'number',
					id: 'redAt',
					label: 'Red wrap-up: bar and text turn red (seconds left, 0 = off)',
					tooltip: 'Match the wrap-up times of your timer; Companion cannot read them',
					default: 15,
					min: 0,
					max: 86400,
					isVisible: wrapup,
				},
				{
					type: 'textinput',
					id: 'app',
					label: 'App name',
					default: '',
					tooltip: 'Blank = the text app from the config',
				},
			],
			callback: run(src.name, async (o) => {
				const label = (o.label || src.defaultLabel).trim()
				const v = (name) => `$(${label}:${name})`
				const isCountdown = countdown(o)
				const textDef = src.texts[o.show]
				const app = sanitizeAppName(o.app, self.textApp)
				self.queue.reset(app)
				self.tagApp(app, { kind: key, show: o.show })
				await self.live.set({
					app,
					textTpl: textDef ? v(textDef.variable) : '',
					// Time left is built from the ms value: "+00:12" and the overtime colour when over
					timeText: isCountdown
						? {
								msTpl: v(src.leftMs),
								format: { timeleft_auto: 'auto', timeleft_hhmmss: 'hhmmss' }[o.show] ?? 'mmss',
							}
						: undefined,
					// Stagetimer.io style: the text follows the bar's wrap-up zones and colours
					warnAt: Number(wrapup(o) ? o.yellowAt : o.warnAt) || 0,
					critAt: Number(wrapup(o) ? o.redAt : o.critAt) || 0,
					colors: {
						normal: toHex(o.normal),
						warning: wrapup(o) ? toHex(rgbInt(WRAPUP_COLORS.orange)) : toHex(o.warning),
						critical: wrapup(o) ? toHex(rgbInt(WRAPUP_COLORS.red)) : toHex(o.critical),
						overtime: toHex(o.overtime),
					},
					blinkOvertime: !!o.blinkOvertime,
					progressRatioTpl: isCountdown && o.bar === 'simple' ? [v(src.leftMs), v(src.totalMs)] : undefined,
					timeline:
						isCountdown && (o.bar === 'timeline' || o.bar === 'wrapup')
							? {
									style: o.bar === 'wrapup' ? 'wrapup' : 'rundown',
									yellowSec: Number(o.yellowAt) || 0,
									redSec: Number(o.redAt) || 0,
									leftTpl: v(src.leftMs),
									totalTpl: v(src.totalMs),
									stateTpl: v(src.state.variable),
									runningValue: src.state.running,
								}
							: undefined,
					overtimeSign: src.overtimeSign,
					font: caps.background ? 'small' : 'large',
					scroll: textDef?.scroll ? undefined : false,
					switchPending: true,
				})
			}),
		}
	}

	/** The parts of a Speaker Timer binding that come from the options (updated live). */
	const speakerFields = (o) => ({
		speaker: {
			durationTpl: String(o.duration ?? '5:00'),
			elapsedTpl: String(o.elapsed ?? ''),
			durationUnit: o.durationUnit === 'ms' ? 'ms' : 'time',
			elapsedUnit: o.elapsedUnit === 'ms' ? 'ms' : 'time',
			second: o.second === 'left' ? 'left' : 'elapsed',
			format: o.format || 'auto',
		},
		timeline: { style: 'wrapup', yellowSec: Number(o.yellowAt ?? 60) || 0, redSec: Number(o.redAt ?? 15) || 0 },
		warnAt: Number(o.yellowAt ?? 60) || 0,
		critAt: Number(o.redAt ?? 15) || 0,
		colors: {
			normal: toHex(o.normal ?? WHITE),
			warning: toHex(rgbInt(WRAPUP_COLORS.orange)),
			critical: toHex(rgbInt(WRAPUP_COLORS.red)),
			overtime: toHex(o.overtime ?? RED),
		},
	})

	/** The parts of a live text binding that come from the options (updated live). */
	const liveTextFields = (o) => ({
		textTpl: String(o.text ?? ''),
		valueTpl: String(o.value ?? '').trim() || undefined,
		progressTpl: String(o.progress ?? '').trim() || undefined,
	})

	const actions = {
		// ---------------- Generic timer ----------------
		timer_start: {
			name: 'Generic Timer: Start',
			options: [
				{
					type: 'dropdown',
					id: 'mode',
					label: 'Mode',
					default: 'down',
					choices: [
						{ id: 'down', label: 'Count down' },
						{ id: 'up', label: 'Count up' },
					],
				},
				{ ...durationOption('duration', 'Duration', '5:00'), isVisible: (o) => o.mode === 'down' },
				{ type: 'checkbox', id: 'show', label: 'Show on the clock', default: true },
			],
			callback: timerRun(async (o, context) => {
				const ms = o.mode === 'down' ? await parseDurationOpt(o.duration, context) : 0
				self.timer.start(o.mode, ms)
				if (o.show) self.showTimer()
			}),
		},
		timer_set: {
			name: 'Generic Timer: Load (paused, ready to start)',
			options: [
				{
					type: 'dropdown',
					id: 'mode',
					label: 'Mode',
					default: 'down',
					choices: [
						{ id: 'down', label: 'Count down' },
						{ id: 'up', label: 'Count up' },
					],
				},
				{ ...durationOption('duration', 'Duration', '5:00'), isVisible: (o) => o.mode === 'down' },
				{ type: 'checkbox', id: 'show', label: 'Show on the clock', default: true },
			],
			callback: timerRun(async (o, context) => {
				const ms = o.mode === 'down' ? await parseDurationOpt(o.duration, context) : 0
				self.timer.set(o.mode, ms)
				if (o.show) self.showTimer()
			}),
		},
		timer_control: {
			name: 'Generic Timer: Pause / Resume / Reset',
			options: [
				{
					type: 'dropdown',
					id: 'op',
					label: 'Action',
					default: 'toggle',
					choices: [
						{ id: 'toggle', label: 'Pause / resume toggle' },
						{ id: 'pause', label: 'Pause' },
						{ id: 'resume', label: 'Resume' },
						{ id: 'reset', label: 'Reset to start value' },
					],
				},
			],
			callback: timerRun(async (o) => {
				self.timer[o.op]()
			}),
		},
		timer_stop: {
			name: 'Generic Timer: Stop',
			options: [{ type: 'checkbox', id: 'hide', label: 'Remove it from the clock', default: true }],
			callback: timerRun(async (o) => {
				self.timer.stop()
				if (o.hide && self.driver) await self.hideTimer()
			}),
		},
		timer_adjust: {
			name: 'Generic Timer: Add / remove time',
			options: [
				{
					type: 'dropdown',
					id: 'dir',
					label: 'Direction',
					default: 'add',
					choices: [
						{ id: 'add', label: 'Add time' },
						{ id: 'sub', label: 'Remove time' },
					],
				},
				durationOption('amount', 'Amount', '1:00'),
			],
			callback: timerRun(async (o, context) => {
				const ms = await parseDurationOpt(o.amount, context)
				self.timer.adjust(o.dir === 'sub' ? -ms : ms)
			}),
		},
		timer_visibility: {
			name: 'Generic Timer: Show / hide on the clock',
			options: [
				{
					type: 'dropdown',
					id: 'show',
					label: 'Action',
					default: 'show',
					choices: [
						{ id: 'show', label: 'Show (bring to front)' },
						{ id: 'hide', label: 'Hide (remove from the clock)' },
					],
				},
			],
			callback: run('Generic Timer show/hide', async (o) => {
				if (o.show === 'show') self.showTimer()
				else await self.hideTimer()
			}),
		},
		timer_style: {
			name: 'Generic Timer: Appearance and warnings',
			description: 'Applies to the running timer and every timer started afterwards',
			options: [
				{
					type: 'dropdown',
					id: 'format',
					label: 'Format',
					default: 'auto',
					choices: [
						{ id: 'auto', label: 'Auto (m:ss, h:mm:ss over an hour)' },
						{ id: 'mmss', label: 'mm:ss (total minutes)' },
						{ id: 'hhmmss', label: 'hh:mm:ss' },
						{ id: 'ss', label: 'Seconds' },
					],
				},
				{ type: 'number', id: 'warnSec', label: 'Warning at (seconds left, 0 = off)', default: 0, min: 0, max: 86400 },
				{
					type: 'number',
					id: 'critSec',
					label: 'Critical at (seconds left, 0 = off)',
					default: 0,
					min: 0,
					max: 86400,
				},
				{ type: 'colorpicker', id: 'normal', label: 'Normal colour', default: WHITE },
				{ type: 'colorpicker', id: 'warning', label: 'Warning colour', default: AMBER },
				{ type: 'colorpicker', id: 'critical', label: 'Critical colour', default: RED },
				{ type: 'colorpicker', id: 'overtime', label: 'Overtime colour', default: RED },
				{
					type: 'dropdown',
					id: 'overtimeMode',
					label: 'At zero',
					default: 'count',
					choices: [
						{ id: 'count', label: 'Keep counting (-0:12)' },
						{ id: 'hold', label: 'Stop at 0:00' },
					],
				},
				...(caps.blink ? [{ type: 'checkbox', id: 'blinkOvertime', label: 'Blink in overtime', default: false }] : []),
				{
					type: 'dropdown',
					id: 'progress',
					label: 'Progress',
					default: 'none',
					choices: [
						{ id: 'timeline', label: 'Rundown Studio timeline (gradient, playhead, last 5 seconds)' },
						{ id: 'simple', label: 'Simple bar' },
						{ id: 'none', label: 'None' },
					],
				},
				{ type: 'textinput', id: 'prefix', label: 'Text before the time (optional)', default: '' },
				...(caps.sound
					? [
							{
								type: 'textinput',
								id: 'endSound',
								label: 'Sound at zero (name of a stored melody/MP3, blank = none)',
								default: '',
							},
						]
					: []),
			],
			callback: timerRun(async (o) => {
				self.timer.style = {
					format: o.format,
					warnSec: Number(o.warnSec) || 0,
					critSec: Number(o.critSec) || 0,
					overtime: o.overtimeMode,
					colors: {
						normal: toHex(o.normal),
						warning: toHex(o.warning),
						critical: toHex(o.critical),
						overtime: toHex(o.overtime),
					},
					blinkOvertime: !!o.blinkOvertime,
					progress: o.progress === true ? 'simple' : o.progress || 'none',
					prefix: o.prefix ?? '',
				}
				self.timer.endAction = { sound: (o.endSound ?? '').trim() || null }
			}),
		},

		// ---------------- Text ----------------
		show_text: {
			name: 'Text: Show text',
			description: 'Shows text once. Use "Live text" to follow a variable.',
			options: [
				...contentOptions(caps),
				{
					type: 'textinput',
					id: 'app',
					label: 'App name',
					default: '',
					tooltip: 'Blank = the text app from the config',
				},
				{ type: 'checkbox', id: 'switchTo', label: 'Bring it to the front', default: true },
			],
			callback: run('Show text', async (o, context) => {
				const app = sanitizeAppName(o.app, self.textApp)
				self.live.remove(app) // a static text replaces a live binding on the same app
				self.tagApp(app, { kind: 'text' })
				self.queue.push(app, { ...(await buildContent(o, context)), hold: true }, { switchTo: o.switchTo, force: true })
			}),
		},
		live_text_start: {
			name: 'Text: Live text (follows variables)',
			description:
				'Keeps the clock in sync with Companion variables, e.g. $(rundown-studio:currentcue_timeleft_mmss). Colours change with the thresholds; a value starting with the overtime sign counts as overtime.',
			options: [
				{
					type: 'textinput',
					id: 'text',
					label: 'Text',
					default: '$(rundown-studio:currentcue_timeleft_mmss)',
					useVariables: true,
				},
				{
					type: 'textinput',
					id: 'value',
					label: 'Value for colour thresholds (optional)',
					default: '$(rundown-studio:currentcue_timeleft_ss)',
					tooltip: 'A number, or a time like -1:23. Below 0 = overtime colour.',
					useVariables: true,
				},
				{
					type: 'dropdown',
					id: 'overtimeSign',
					label: 'Overtime is marked with a leading',
					default: '+',
					choices: [
						{ id: '+', label: '+ (Rundown Studio: +00:12)' },
						{ id: '-', label: '- (-0:12)' },
					],
				},
				{ type: 'number', id: 'warnAt', label: 'Warning at or below (0 = off)', default: 0, min: 0, max: 999999 },
				{ type: 'number', id: 'critAt', label: 'Critical at or below (0 = off)', default: 0, min: 0, max: 999999 },
				{ type: 'colorpicker', id: 'normal', label: 'Normal colour', default: WHITE },
				{ type: 'colorpicker', id: 'warning', label: 'Warning colour', default: AMBER },
				{ type: 'colorpicker', id: 'critical', label: 'Critical colour', default: RED },
				{ type: 'colorpicker', id: 'overtime', label: 'Overtime colour', default: RED },
				...(caps.blink ? [{ type: 'checkbox', id: 'blinkOvertime', label: 'Blink in overtime', default: false }] : []),
				{
					type: 'textinput',
					id: 'progress',
					label: 'Progress bar 0-100 (optional)',
					default: '',
					useVariables: true,
				},
				{
					type: 'dropdown',
					id: 'font',
					label: 'Font',
					default: caps.background ? 'small' : 'large',
					choices: FONT_CHOICES,
				},
				{
					type: 'checkbox',
					id: 'scroll',
					label: 'Scroll text that does not fit',
					default: false,
				},
				{
					type: 'textinput',
					id: 'app',
					label: 'App name',
					default: '',
					tooltip: 'Blank = the text app from the config',
				},
			],
			subscribe: (action) => self.live.refreshFrom(action.id, liveTextFields(action.options)),
			callback: run('Live text', async (o, _context, action) => {
				const app = sanitizeAppName(o.app, self.textApp)
				self.queue.reset(app)
				self.tagApp(app, { kind: 'live' })
				await self.live.set({
					app,
					actionInstanceId: action.id,
					...liveTextFields(o),
					warnAt: Number(o.warnAt) || 0,
					critAt: Number(o.critAt) || 0,
					colors: {
						normal: toHex(o.normal),
						warning: toHex(o.warning),
						critical: toHex(o.critical),
						overtime: toHex(o.overtime),
					},
					blinkOvertime: !!o.blinkOvertime,
					overtimeSign: o.overtimeSign ?? '+',
					font: o.font,
					scroll: o.scroll ? undefined : false,
					switchPending: true,
				})
			}),
		},
		...Object.fromEntries(Object.entries(SOURCES).map(([key, src]) => [src.actionId, sourceAction(src, key)])),
		speaker_timer: {
			name: 'Speaker Timer: Show on the clock',
			description:
				'Time left = duration - elapsed, with a bar that empties left to right. Both accept variables, e.g. from another module.',
			options: [
				{
					type: 'textinput',
					id: 'duration',
					label: 'Duration',
					default: '5:00',
					useVariables: true,
					tooltip: 'e.g. 5:00, 1:30:00, 300, or a variable',
				},
				{
					type: 'dropdown',
					id: 'durationUnit',
					label: 'Duration numbers are',
					default: 'time',
					choices: UNIT_CHOICES,
				},
				{
					type: 'textinput',
					id: 'elapsed',
					label: 'Elapsed or time left',
					default: '0',
					useVariables: true,
					tooltip:
						'e.g. 1:15, 75, or a variable. Blank = not started. Time left may be negative (or start with +) once over.',
				},
				{
					type: 'dropdown',
					id: 'second',
					label: 'That value is',
					default: 'elapsed',
					choices: [
						{ id: 'elapsed', label: 'Elapsed (counts up), e.g. Rundown Studio' },
						{ id: 'left', label: 'Time left (counts down), e.g. Stagetimer.io' },
					],
				},
				{
					type: 'dropdown',
					id: 'elapsedUnit',
					label: 'Its numbers are',
					default: 'time',
					choices: UNIT_CHOICES,
				},
				{
					type: 'dropdown',
					id: 'format',
					label: 'Format',
					default: 'auto',
					choices: [
						{ id: 'auto', label: 'mm:ss, h:mm:ss from an hour' },
						{ id: 'mmss', label: 'mm:ss' },
						{ id: 'hhmmss', label: 'hh:mm:ss' },
					],
				},
				{
					type: 'number',
					id: 'yellowAt',
					label: 'Yellow wrap-up: bar and text turn orange (seconds left, 0 = off)',
					default: 60,
					min: 0,
					max: 86400,
				},
				{
					type: 'number',
					id: 'redAt',
					label: 'Red wrap-up: bar and text turn red (seconds left, 0 = off)',
					default: 15,
					min: 0,
					max: 86400,
				},
				{ type: 'colorpicker', id: 'normal', label: 'Normal colour', default: WHITE },
				{ type: 'colorpicker', id: 'overtime', label: 'Overtime colour', default: RED },
				{
					type: 'textinput',
					id: 'app',
					label: 'App name',
					default: '',
					tooltip: 'Blank = the text app from the config',
				},
			],
			// Companion fills the variables in before the module sees them, and calls subscribe
			// with fresh values whenever they change: that is how the clock follows them.
			subscribe: (action) => self.live.refreshFrom(action.id, speakerFields(action.options)),
			callback: run('Speaker Timer', async (o, _context, action) => {
				const app = sanitizeAppName(o.app, self.textApp)
				self.queue.reset(app)
				self.tagApp(app, { kind: 'speaker' })
				await self.live.set({
					app,
					actionInstanceId: action.id,
					...speakerFields(o),
					overtimeSign: '+',
					font: caps.background ? 'small' : 'large',
					scroll: false,
					switchPending: true,
				})
			}),
		},
		time_of_day: {
			name: 'Clock: Show time of day',
			description: 'The time from the Companion computer\'s clock. Stop it with "Text: Stop live text".',
			options: [
				{
					type: 'dropdown',
					id: 'format',
					label: 'Format',
					default: 'HH:mm:ss',
					choices: [
						{ id: 'HH:mm:ss', label: '24 hour with seconds (14:05:09)' },
						{ id: 'HH:mm', label: '24 hour (14:05)' },
						{ id: 'h:mm:ss', label: '12 hour with seconds (2:05:09)' },
						{ id: 'h:mm', label: '12 hour (2:05)' },
						{ id: 'h:mm a', label: '12 hour with AM/PM (2:05PM)' },
					],
				},
				{ type: 'colorpicker', id: 'color', label: 'Colour', default: WHITE },
				{
					type: 'dropdown',
					id: 'font',
					label: 'Font',
					default: caps.background ? 'small' : 'large',
					choices: FONT_CHOICES,
				},
				{
					type: 'textinput',
					id: 'app',
					label: 'App name',
					default: '',
					tooltip: 'Blank = the text app from the config',
				},
			],
			callback: run('Time of day', async (o) => {
				const app = sanitizeAppName(o.app, self.textApp)
				const format = o.format
				self.queue.reset(app)
				self.tagApp(app, { kind: 'time_of_day', format })
				await self.live.set({
					app,
					textFn: () => formatClock(new Date(), format),
					colors: { normal: toHex(o.color) },
					font: o.font,
					scroll: false,
					switchPending: true,
				})
			}),
		},
		live_text_stop: {
			name: 'Text: Stop live text',
			options: [
				{
					type: 'textinput',
					id: 'app',
					label: 'App name',
					default: '',
					tooltip: 'Blank = the text app from the config',
				},
				{ type: 'checkbox', id: 'remove', label: 'Remove it from the clock', default: true },
			],
			callback: run('Stop live text', async (o) => {
				const app = sanitizeAppName(o.app, self.textApp)
				self.live.remove(app)
				if (o.remove) await self.removeApp(app)
				else self.forgetApp(app)
			}),
		},
		remove_app: {
			name: 'Text: Remove an app from the clock',
			options: [{ type: 'textinput', id: 'app', label: 'App name', default: '', useVariables: true }],
			callback: run('Remove app', async (o, context) => {
				const app = sanitizeAppName(await context.parseVariablesInString(o.app), self.textApp)
				await self.removeApp(app)
			}),
		},

		// ---------------- Messages ----------------
		notify: {
			name: 'Message: Show a message',
			description: caps.indicators
				? 'An AWTRIX notification: shows over the current app, then returns.'
				: 'Shows the message in its own app, then switches back (stock TC002 has no notifications).',
			options: [
				...contentOptions(caps, { defaultColor: WHITE }),
				{ type: 'number', id: 'duration', label: 'Show for (seconds)', default: 10, min: 1, max: 3600 },
				{ type: 'checkbox', id: 'hold', label: 'Stay until dismissed', default: false },
				...(caps.indicators
					? [
							{
								type: 'checkbox',
								id: 'interrupt',
								label: 'Replace the current message (instead of queuing)',
								default: true,
							},
							{ type: 'checkbox', id: 'wakeup', label: 'Show even when the display is off', default: true },
							{
								type: 'textinput',
								id: 'name',
								label: 'Name (to dismiss this message by name, optional)',
								default: '',
							},
						]
					: []),
				...(caps.sound
					? [{ type: 'textinput', id: 'sound', label: 'Sound (stored melody/MP3 name, optional)', default: '' }]
					: []),
			],
			callback: run('Message', async (o, context) => {
				const content = await buildContent(o, context)
				content.scroll = undefined // messages may scroll
				const ms = o.hold ? Infinity : (Number(o.duration) || 10) * 1000
				// Stock TC002: return to whatever was on screen (not just the clock face)
				const emulated = !caps.indicators
				const returnTo = emulated && self.onScreen ? self.onScreen : self.config.returnApp
				await self.driver.notify({
					...content,
					durationMs: (Number(o.duration) || 10) * 1000,
					hold: !!o.hold,
					interrupt: !!o.interrupt,
					wakeup: !!o.wakeup,
					name: (o.name ?? '').trim() || undefined,
					sound: (o.sound ?? '').trim() || undefined,
					app: self.messageApp,
					returnTo,
				})
				self.messageShown(content.text, ms, emulated ? returnTo : undefined)
			}),
		},
		dismiss: {
			name: 'Message: Dismiss',
			options: caps.indicators
				? [{ type: 'textinput', id: 'name', label: 'Name (blank = the one on screen)', default: '' }]
				: [],
			callback: run('Dismiss', async (o) => {
				const emulated = !caps.indicators
				const returnTo = emulated && self.onScreen ? self.onScreen : self.config.returnApp
				await self.driver.dismissNotification((o.name ?? '').trim() || undefined, returnTo)
				self.messageGone(emulated ? returnTo : undefined)
			}),
		},

		// ---------------- Display ----------------
		switch_app: {
			name: 'Display: Switch to app',
			options: [
				{
					type: 'textinput',
					id: 'app',
					label: caps.currentApp
						? 'App name (e.g. Time, Date)'
						: 'Custom app name, or built-in as type:index (tools:1 = clock)',
					default: caps.currentApp ? 'Time' : 'tools:1',
					useVariables: true,
				},
			],
			callback: run('Switch app', async (o, context) => {
				const app = (await context.parseVariablesInString(o.app)).trim()
				await self.driver.switchApp(app)
				self.setOnScreen(app)
			}),
		},
		app_nav: {
			name: 'Display: Next / previous app',
			options: [
				{
					type: 'dropdown',
					id: 'dir',
					label: 'Direction',
					default: 'next',
					choices: [
						{ id: 'next', label: 'Next' },
						{ id: 'previous', label: 'Previous' },
					],
				},
			],
			callback: run('App navigation', async (o) => {
				await self.driver[o.dir]()
				self.setOnScreen(null) // not known which app that is
			}),
		},
		brightness: {
			name: 'Display: Brightness',
			options: [{ type: 'number', id: 'percent', label: 'Brightness (%)', default: 50, min: 0, max: 100, range: true }],
			callback: run('Brightness', async (o) => {
				await self.driver.setBrightness(Number(o.percent))
			}),
		},
		raw: {
			name: 'Advanced: Send an API request',
			options: [
				{
					type: 'dropdown',
					id: 'method',
					label: 'Method',
					default: 'POST',
					choices: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].map((m) => ({ id: m, label: m })),
				},
				{ type: 'textinput', id: 'path', label: 'Path', default: caps.indicators ? '/api/v1/apps/next' : '/getBase' },
				{ type: 'textinput', id: 'body', label: 'JSON body (optional)', default: '', useVariables: true },
			],
			callback: run('API request', async (o, context) => {
				const bodyStr = (await context.parseVariablesInString(o.body ?? '')).trim()
				const body = bodyStr ? JSON.parse(bodyStr) : undefined
				const path = o.path.startsWith('/') ? o.path : `/${o.path}`
				const res = await self.driver.raw(o.method, path, body)
				self.log('info', `${o.method} ${path} → ${typeof res === 'string' ? res : JSON.stringify(res)}`)
			}),
		},
	}

	if (caps.power) {
		actions.power = {
			name: 'Display: Power',
			options: [
				{
					type: 'dropdown',
					id: 'state',
					label: 'State',
					default: 'toggle',
					choices: [
						{ id: 'on', label: 'On' },
						{ id: 'off', label: 'Off' },
						{ id: 'toggle', label: 'Toggle' },
					],
				},
			],
			callback: run('Power', async (o) => {
				const on = o.state === 'toggle' ? self.deviceState.power === false : o.state === 'on'
				await self.driver.setPower(on)
				self.deviceState.power = on
				self.setVars({ power: on ? 'on' : 'off' })
				self.checkFeedbacks('power')
			}),
		}
		actions.auto_brightness = {
			name: 'Display: Automatic brightness',
			options: [{ type: 'checkbox', id: 'on', label: 'On', default: true }],
			callback: run('Auto brightness', async (o) => self.driver.setAutoBrightness(o.on)),
		}
		actions.auto_transition = {
			name: 'Display: Automatic app rotation',
			description: 'Off = apps change only by button or Companion. Saved on the clock.',
			options: [{ type: 'checkbox', id: 'on', label: 'Rotate apps automatically', default: false }],
			callback: run('Auto transition', async (o) => self.driver.setAutoTransition(o.on)),
		}
		actions.reboot = {
			name: 'Advanced: Reboot the clock',
			options: [],
			callback: run('Reboot', async () => self.driver.reboot()),
		}
	}

	if (caps.indicators) {
		actions.indicator = {
			name: 'Tally: Corner indicator',
			description: 'Three small lights on the right edge: 1 top, 2 middle, 3 bottom',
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
				{ type: 'checkbox', id: 'off', label: 'Turn off', default: false },
				{ type: 'colorpicker', id: 'color', label: 'Colour', default: RED, isVisible: (o) => !o.off },
				{
					type: 'dropdown',
					id: 'effect',
					label: 'Effect',
					default: 'steady',
					choices: [
						{ id: 'steady', label: 'Steady' },
						{ id: 'blink', label: 'Blink' },
						{ id: 'fade', label: 'Breathe' },
					],
					isVisible: (o) => !o.off,
				},
				{
					type: 'number',
					id: 'speed',
					label: 'Blink / breathe period (ms)',
					default: 500,
					min: 50,
					max: 65535,
					isVisible: (o) => !o.off && o.effect !== 'steady',
				},
			],
			callback: run('Indicator', async (o) => {
				await self.driver.setIndicator(Number(o.id), o.off ? null : toHex(o.color), {
					blinkMs: o.effect === 'blink' ? Number(o.speed) : 0,
					fadeMs: o.effect === 'fade' ? Number(o.speed) : 0,
				})
				self.poll()
			}),
		}
	}

	if (caps.moodlight) {
		actions.moodlight = {
			name: 'Display: Mood light (whole panel one colour)',
			options: [
				{ type: 'checkbox', id: 'off', label: 'Turn off', default: false },
				{ type: 'colorpicker', id: 'color', label: 'Colour', default: RED, isVisible: (o) => !o.off },
				{
					type: 'number',
					id: 'brightness',
					label: 'Brightness (0-255)',
					default: 120,
					min: 0,
					max: 255,
					isVisible: (o) => !o.off,
				},
			],
			callback: run('Mood light', async (o) => {
				await self.driver.setMoodlight(o.off ? null : toHex(o.color), Number(o.brightness))
			}),
		}
	}

	if (caps.sound) {
		actions.sound = {
			name: 'Sound: Play / stop',
			options: [
				{ type: 'checkbox', id: 'stop', label: 'Stop what is playing', default: false },
				{
					type: 'textinput',
					id: 'name',
					label: 'Stored melody or MP3 name',
					default: 'ding',
					isVisible: (o) => !o.stop,
				},
			],
			callback: run('Sound', async (o) => {
				if (o.stop) await self.driver.stopSound()
				else await self.driver.playSound(o.name.trim())
			}),
		}
	}

	if (caps.buttonCallback) {
		actions.button_events = {
			name: 'Advanced: Enable / disable clock button events',
			description:
				'Sets the clock to send its button (and TC002 knob) presses to Companion. Needs the Companion address in the connection config.',
			options: [{ type: 'checkbox', id: 'on', label: 'Enable', default: true }],
			callback: run('Button events', async (o) => {
				const url = self.callbackUrl()
				if (o.on && !url) throw new Error('Set the Companion address in the connection config first')
				await self.driver.setButtonCallback(o.on ? url : '')
				self.log('info', o.on ? `Clock buttons now report to ${url}` : 'Clock button events disabled')
			}),
		}
	}

	if (caps.keyEvent) {
		actions.key_event = {
			name: 'Display: Simulate a button / knob',
			options: [
				{
					type: 'dropdown',
					id: 'key',
					label: 'Button',
					default: 'middle',
					choices: [
						{ id: 'left', label: 'Left' },
						{ id: 'middle', label: 'Middle' },
						{ id: 'right', label: 'Right' },
						{ id: 'knob', label: 'Knob' },
					],
				},
				{
					type: 'dropdown',
					id: 'event',
					label: 'Event',
					default: 'shortPress',
					choices: [
						{ id: 'shortPress', label: 'Short press' },
						{ id: 'longPress', label: 'Long press' },
						{ id: 'cw', label: 'Turn clockwise (knob)' },
						{ id: 'ccw', label: 'Turn counter-clockwise (knob)' },
					],
				},
			],
			callback: run('Key event', async (o) => self.driver.keyEvent(o.key, o.event)),
		}
		actions.brightness_level = {
			name: 'Display: Brightness preset (low / mid / high)',
			options: [
				{
					type: 'dropdown',
					id: 'level',
					label: 'Level',
					default: 'high',
					choices: [
						{ id: 'low', label: 'Low' },
						{ id: 'mid', label: 'Mid' },
						{ id: 'high', label: 'High' },
					],
				},
			],
			callback: run('Brightness level', async (o) => self.driver.setBrightnessLevel(o.level)),
		}
		actions.carousel = {
			name: 'Display: Built-in app carousel',
			description: 'Seconds per built-in app, 0 = off (keeps your timer or text on screen)',
			options: [{ type: 'number', id: 'seconds', label: 'Seconds (0 = off)', default: 0, min: 0, max: 3600 }],
			callback: run('Carousel', async (o) => self.driver.setCarousel(Number(o.seconds))),
		}
	}

	return withDefaults(actions)
}

/**
 * Companion passes only the options a button has stored. Presets that set a few options, and
 * buttons saved before an option existed, would otherwise see undefined (e.g. an empty overtime
 * colour, which the clock draws as white). Fill every missing option with its declared default.
 */
export function withDefaults(actions) {
	for (const def of Object.values(actions)) {
		const defaults = {}
		for (const opt of def.options ?? []) if ('default' in opt) defaults[opt.id] = opt.default
		const fill = (action) => {
			const options = { ...defaults }
			for (const [k, v] of Object.entries(action.options ?? {})) if (v !== undefined) options[k] = v
			return { ...action, options }
		}
		const callback = def.callback
		def.callback = (action, context) => callback(fill(action), context)
		if (def.subscribe) {
			const subscribe = def.subscribe
			def.subscribe = (action, context) => subscribe(fill(action), context)
		}
	}
	return actions
}
