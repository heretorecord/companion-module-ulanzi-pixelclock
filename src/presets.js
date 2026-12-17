import { combineRgb } from '@companion-module/base'

// Companion rewrites $(<anything>:var) in presets to this connection's label.
const V = (name) => `$(ulanzi-pixelclock:${name})`

const WHITE = combineRgb(255, 255, 255)

// One rule for every preset: each section has a dark colour, and a button lights up in the
// brighter version of it while what it shows is on the clock. White text, size 14, nothing else.
const TINT = {
	Clock: { idle: combineRgb(0x0f, 0x3b, 0x40), lit: combineRgb(0x1e, 0x8c, 0x96) },
	Display: { idle: combineRgb(0x2a, 0x2a, 0x30), lit: combineRgb(0x5a, 0x5a, 0x66) },
	'Generic Timer': { idle: combineRgb(0x14, 0x27, 0x5a), lit: combineRgb(0x2f, 0x5b, 0xd0) },
	Messages: { idle: combineRgb(0x3d, 0x2a, 0x08), lit: combineRgb(0xb0, 0x7a, 0x10) },
	'Speaker Timer': { idle: combineRgb(0x2e, 0x17, 0x45), lit: combineRgb(0x7a, 0x3f, 0xc0) },
	Tally: { idle: combineRgb(0x2a, 0x2a, 0x30), lit: combineRgb(0x5a, 0x5a, 0x66) },
}

/**
 * A preset button in its section's colours.
 * @param {string} category  section (preset category), also picks the colours
 * @param {object} [opts]  lit: on_clock options (lights the button while that is on the clock)
 */
function button(category, name, text, down, { lit, feedbacks = [], size = '14' } = {}) {
	const tint = TINT[category]
	return {
		type: 'button',
		category,
		name,
		style: { text, size, color: WHITE, bgcolor: tint.idle },
		steps: [{ down, up: [] }],
		feedbacks: [...(lit ? [{ feedbackId: 'on_clock', options: lit, style: { bgcolor: tint.lit } }] : []), ...feedbacks],
	}
}

export function getPresets(caps) {
	const presets = {}
	const add = (id, p) => (presets[id] = p)

	// ---------- Clock ----------
	const font = caps.background ? 'small' : 'large'
	add(
		'tod_24',
		button(
			'Clock',
			'Time of day, 24 hour (14:05:09)',
			'TIME\\n24H',
			[{ actionId: 'time_of_day', options: { format: 'HH:mm:ss', color: WHITE, font, app: '' } }],
			{ lit: { what: 'time_of_day', format: '24' } },
		),
	)
	add(
		'tod_12',
		button(
			'Clock',
			'Time of day, 12 hour (2:05:09)',
			'TIME\\n12H',
			[{ actionId: 'time_of_day', options: { format: 'h:mm:ss', color: WHITE, font, app: '' } }],
			{ lit: { what: 'time_of_day', format: '12' } },
		),
	)
	add(
		'tod_stop',
		button('Clock', 'Stop showing the time of day', 'TIME\\nOFF', [
			{ actionId: 'live_text_stop', options: { app: '', remove: true } },
		]),
	)

	// ---------- Display ----------
	for (const pct of [10, 50, 100]) {
		add(
			`bright_${pct}`,
			button('Display', `Brightness ${pct}%`, `LIGHT\\n${pct}%`, [
				{ actionId: 'brightness', options: { percent: pct } },
			]),
		)
	}
	add('app_prev', button('Display', 'Previous app', '◀\\nAPP', [{ actionId: 'app_nav', options: { dir: 'previous' } }]))
	add('app_next', button('Display', 'Next app', 'APP\\n▶', [{ actionId: 'app_nav', options: { dir: 'next' } }]))
	if (caps.power) {
		add(
			'power_toggle',
			button('Display', 'Display power toggle', 'POWER', [{ actionId: 'power', options: { state: 'toggle' } }], {
				feedbacks: [{ feedbackId: 'power', options: {}, style: { bgcolor: TINT.Display.lit } }],
			}),
		)
	}

	// ---------- Generic Timer ----------
	for (const min of [1, 5, 10, 15, 30]) {
		add(
			`timer_start_${min}`,
			button('Generic Timer', `Start ${min} minute countdown`, `${min}:00`, [
				{ actionId: 'timer_start', options: { mode: 'down', duration: `${min}:00`, show: true } },
			]),
		)
	}
	add(
		'timer_count_up',
		button('Generic Timer', 'Start counting up', 'COUNT\\nUP', [
			{ actionId: 'timer_start', options: { mode: 'up', duration: '0', show: true } },
		]),
	)
	add(
		'timer_toggle',
		button(
			'Generic Timer',
			'Pause / resume (shows the time)',
			V('timer_display'),
			[{ actionId: 'timer_control', options: { op: 'toggle' } }],
			{ size: '18', lit: { what: 'timer' } },
		),
	)
	add(
		'timer_reset',
		button('Generic Timer', 'Reset', 'RESET', [{ actionId: 'timer_control', options: { op: 'reset' } }]),
	)
	add(
		'timer_add_1',
		button('Generic Timer', 'Add one minute', '+1:00', [
			{ actionId: 'timer_adjust', options: { dir: 'add', amount: '1:00' } },
		]),
	)
	add(
		'timer_sub_1',
		button('Generic Timer', 'Remove one minute', '−1:00', [
			{ actionId: 'timer_adjust', options: { dir: 'sub', amount: '1:00' } },
		]),
	)
	add(
		'timer_stop',
		button('Generic Timer', 'Stop and remove from the clock', 'STOP', [
			{ actionId: 'timer_stop', options: { hide: true } },
		]),
	)

	// ---------- Messages ----------
	// [id, button label, text on the clock, colour on the clock]
	const messages = [
		['standby', 'STAND\\nBY', 'STANDBY', combineRgb(255, 255, 255)],
		['wrap', 'WRAP\\nUP', 'WRAP UP', combineRgb(255, 192, 0)],
		['live', 'LIVE', 'LIVE', combineRgb(255, 0, 0)],
		['speed', 'SPEED\\nUP', 'SPEED UP', combineRgb(255, 192, 0)],
	]
	for (const [id, label, text, textColor] of messages) {
		add(
			`msg_${id}`,
			button(
				'Messages',
				`Message: ${text}`,
				label,
				[
					{
						actionId: 'notify',
						options: {
							text,
							color: textColor,
							duration: 10,
							hold: false,
							interrupt: true,
							wakeup: true,
							blink: id === 'live' || id === 'wrap',
							font: caps.background ? 'small' : 'large',
							align: 'center',
						},
					},
				],
				{ lit: { what: 'message', text } },
			),
		)
	}
	add(
		'msg_dismiss',
		button('Messages', 'Dismiss the message', 'CLEAR', [{ actionId: 'dismiss', options: { name: '' } }]),
	)

	// ---------- Speaker Timer ----------
	// Duration and elapsed accept variables. Out of the box, elapsed comes from this
	// module's own timer (counting up), so START / PAUSE / RESET here drive it.
	add(
		'speaker_show',
		button(
			'Speaker Timer',
			'Show the Speaker Timer on the clock (duration 5:00, elapsed from START)',
			'SPKR\\nTIMER',
			[
				{
					actionId: 'speaker_timer',
					options: {
						duration: '5:00',
						durationUnit: 'time',
						elapsed: V('timer_elapsed_s'),
						second: 'elapsed',
						elapsedUnit: 'time',
						format: 'auto',
						yellowAt: 60,
						redAt: 15,
						normal: WHITE,
						overtime: combineRgb(255, 0, 0),
						app: '',
					},
				},
			],
			{ lit: { what: 'speaker' } },
		),
	)
	add(
		'speaker_start',
		button('Speaker Timer', 'Start counting the elapsed time from zero', 'START', [
			{ actionId: 'timer_start', options: { mode: 'up', duration: '0', show: false } },
		]),
	)
	add(
		'speaker_pause',
		button('Speaker Timer', 'Pause / resume the elapsed time', 'PAUSE', [
			{ actionId: 'timer_control', options: { op: 'toggle' } },
		]),
	)
	add(
		'speaker_reset',
		button('Speaker Timer', 'Reset the elapsed time to zero', 'RESET', [
			{ actionId: 'timer_control', options: { op: 'reset' } },
		]),
	)
	add(
		'speaker_stop',
		button('Speaker Timer', 'Stop and remove the Speaker Timer from the clock', 'STOP', [
			{ actionId: 'live_text_stop', options: { app: '', remove: true } },
			{ actionId: 'timer_stop', options: { hide: false } },
		]),
	)

	// ---------- Tally (AWTRIX NG) ----------
	// The one exception to the section colours: a tally button lights in its tally colour.
	if (caps.indicators) {
		const tally = [
			['red', 'PGM', combineRgb(255, 0, 0)],
			['green', 'PVW', combineRgb(0, 255, 0)],
		]
		for (const [id, text, color] of tally) {
			add(
				`tally_${id}`,
				button(
					'Tally',
					`Indicator 1 ${id}`,
					`TALLY\\n${text}`,
					[{ actionId: 'indicator', options: { id: '1', off: false, color, effect: 'steady', speed: 500 } }],
					{
						feedbacks: [
							{
								feedbackId: 'indicator',
								options: { id: '1' },
								style: { bgcolor: id === 'red' ? combineRgb(200, 0, 0) : combineRgb(0, 140, 0) },
							},
						],
					},
				),
			)
		}
		add(
			'tally_off',
			button('Tally', 'Indicator 1 off', 'TALLY\\nOFF', [
				{
					actionId: 'indicator',
					options: { id: '1', off: true, color: combineRgb(255, 0, 0), effect: 'steady', speed: 500 },
				},
			]),
		)
	}

	return presets
}
