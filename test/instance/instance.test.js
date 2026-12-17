// Runs the real main.js against the mock clocks, with a fake @companion-module/base.
// Run via: yarn test   (uses --import ./test/instance/register.js)
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { createMockClock } from '../mock-clock.js'

await import('../../main.js')
const Instance = globalThis.__ENTRYPOINT__

const listen = (server) => new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)))
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

const instances = []
const servers = []
after(async () => {
	for (const i of instances) await i.destroy()
	for (const s of servers) s.close()
})

async function setup(flavour, board) {
	const mock = createMockClock({ flavour, board, quiet: true })
	const port = await listen(mock.server)
	servers.push(mock.server)
	const inst = new Instance('test')
	instances.push(inst)
	await inst.init({ host: '127.0.0.1', port, firmware: 'auto', companionUrl: 'http://10.0.0.5:8000', liveRefresh: 100 })
	return { inst, mock }
}

test('AWTRIX NG (TC002): connects, defines everything, runs a stage timer', async () => {
	const { inst, mock } = await setup('ng', 'tc002')
	assert.equal(inst.status, 'ok', inst.statusMessage)
	assert.equal(inst.values.firmware, 'AWTRIX NG')
	assert.equal(inst.values.board, 'TC002')
	for (const id of ['indicator', 'power', 'sound', 'button_events', 'live_rundown', 'timer_start', 'notify'])
		assert.ok(inst.actions[id], `action ${id}`)
	assert.ok(Object.keys(inst.presets).length > 20)

	await inst.runAction('timer_style', { warnSec: 60, critSec: 10, progress: 'simple' })
	await inst.runAction('timer_start', { mode: 'down', duration: '5:00', show: true })
	await wait(250)
	assert.equal(mock.state.currentApp, 'companiontimer')
	assert.equal(mock.state.pushed.companiontimer.text, '5:00')
	assert.equal(mock.state.pushed.companiontimer.progress, 100)
	assert.equal(inst.values.timer_state, 'running')
	assert.equal(inst.feedback('timer_state', { state: 'running' }), true)

	await inst.runAction('timer_adjust', { dir: 'sub', amount: '4:55' })
	await wait(250)
	assert.equal(inst.values.timer_level, 'critical')
	assert.equal(mock.state.pushed.companiontimer.textColor, '#FF0000')

	await inst.runAction('timer_control', { op: 'pause' })
	assert.equal(inst.values.timer_state, 'paused')

	await inst.runAction('timer_stop', { hide: true })
	await wait(50)
	assert.equal(mock.state.pushed.companiontimer, undefined)
})

test('AWTRIX NG: Rundown Studio live text follows variables, "+" means overtime', async () => {
	const { inst, mock } = await setup('ng', 'esp32')
	inst.externalVariables = {
		'rundown-studio:currentcue_timeleft_mmss': '04:30',
		'rundown-studio:currentcue_timeleft_ss': '270',
		'rundown-studio:currentcue_timeleft_ms': '270000',
		'rundown-studio:currentcue_duration_ms': '300000',
	}
	await inst.runAction('live_rundown', { show: 'timeleft_mmss', bar: 'simple' })
	await wait(200)
	assert.equal(mock.state.currentApp, 'companiontext')
	assert.equal(mock.state.pushed.companiontext.text, '04:30')
	assert.equal(mock.state.pushed.companiontext.textColor, '#FFFFFF')
	assert.equal(mock.state.pushed.companiontext.progress, 90)

	inst.externalVariables['rundown-studio:currentcue_timeleft_mmss'] = '00:07' // the module adds the "+" itself
	inst.externalVariables['rundown-studio:currentcue_timeleft_ss'] = '+7'
	inst.externalVariables['rundown-studio:currentcue_timeleft_ms'] = '+7000'
	await wait(300)
	const app = mock.state.pushed.companiontext
	assert.equal(app.text, '+00:07')
	assert.equal(app.textColor, '#FF0000')
	assert.equal(app.textBlinkMs, undefined, 'overtime does not blink by default')
	assert.equal(app.progress, 0)
	assert.equal(inst.values.live_level, 'overtime')
	assert.equal(inst.feedback('live_level', { level: 'overtime' }), true)

	await inst.runAction('live_text_stop', { remove: true })
	await wait(50)
	assert.equal(mock.state.pushed.companiontext, undefined)
})

test('AWTRIX NG: messages, tally, button webhook', async () => {
	const { inst, mock } = await setup('ng', 'tc002')
	await inst.runAction('notify', { text: 'WRAP UP', color: 0xffc000, duration: 5, blink: true, interrupt: true })
	const n = mock.state.notifications.at(-1)
	assert.equal(n.text, 'WRAP UP')
	assert.equal(n.textColor, '#FFC000')
	assert.equal(n.durationMs, 5000)
	assert.equal(n.stack, false)

	await inst.runAction('indicator', { id: '2', color: 0x00ff00, effect: 'blink', speed: 400 })
	assert.deepEqual(mock.state.indicators[1], { on: true, color: '#00FF00', blinkMs: 400, fadeMs: 0 })
	await inst.poll()
	assert.equal(inst.feedback('indicator', { id: '2' }), true)

	await inst.runAction('button_events', { on: true })
	assert.equal(mock.state.system.buttonCallback, 'http://10.0.0.5:8000/instance/ulanzi-pixelclock/button')

	let res = inst.handleHttpRequest({
		path: '/button',
		method: 'POST',
		body: '{"button":"middle","state":true,"uid":"x"}',
	})
	assert.equal(res.status, 200)
	assert.equal(inst.values.button_middle, 1)
	assert.equal(inst.feedback('button_pressed', { button: 'middle' }), true)
	inst.handleHttpRequest({ path: '/button', method: 'POST', body: '{"button":"middle","state":false}' })
	assert.equal(inst.feedback('button_pressed', { button: 'middle' }), false)
	inst.handleHttpRequest({ path: '/button', method: 'POST', body: '{"button":"knob","turn":-3}' })
	assert.equal(inst.values.knob_total, -3)
	res = inst.handleHttpRequest({ path: '/nope', method: 'GET' })
	assert.equal(res.status, 404)
})

test('Stock TC002: limited actions, timer and messages still work', async () => {
	const { inst, mock } = await setup('stock')
	assert.equal(inst.status, 'ok', inst.statusMessage)
	assert.equal(inst.values.firmware, 'TC002 stock firmware')
	assert.equal(inst.actions.indicator, undefined, 'no indicators on stock firmware')
	assert.ok(inst.actions.key_event)
	assert.ok(inst.actions.carousel)

	await inst.runAction('timer_start', { mode: 'down', duration: '10:00', show: true })
	await wait(250)
	assert.equal(mock.state.currentApp, 'companiontimer')
	assert.equal(mock.state.custom.companiontimer.text[0].content, '10:00')

	await inst.runAction('notify', { text: 'STANDBY', duration: 1 })
	assert.equal(mock.state.currentApp, 'companionmsg')
	assert.equal(mock.state.custom.companionmsg.text[0].content, 'STANDBY')

	await inst.runAction('timer_stop', { hide: true })
})

test('No host configured: bad config status, timer still usable', async () => {
	const inst = new Instance('test')
	instances.push(inst)
	await inst.init({ host: '' })
	assert.equal(inst.status, 'bad_config')
	await inst.runAction('timer_start', { mode: 'down', duration: '1:00', show: false })
	assert.equal(inst.values.timer_display, '1:00')
})

test('Time of day shows the current time and keeps updating', async () => {
	const { inst, mock } = await setup('stock')
	await inst.runAction('time_of_day', { format: 'HH:mm:ss' })
	await wait(250)
	assert.equal(mock.state.currentApp, 'companiontext')
	const shown = mock.state.custom.companiontext.text[0].content
	assert.match(shown, /^\d{2}:\d{2}:\d{2}$/)
	await wait(1100)
	assert.notEqual(mock.state.custom.companiontext.text[0].content, shown, 'updates every second')
	assert.ok(inst.presets.tod_24 && inst.presets.tod_12 && inst.presets.tod_stop)
	await inst.runAction('live_text_stop', { remove: true })
	await wait(50)
	assert.equal(mock.state.custom.companiontext, undefined)
})

test('Stock TC002: Rundown Studio timeline bar under the time', async () => {
	const { inst, mock } = await setup('stock')
	inst.externalVariables = {
		'rundown-studio:currentcue_timeleft_mmss': '00:30',
		'rundown-studio:currentcue_timeleft_ss': '30',
		'rundown-studio:currentcue_timeleft_ms': '30000',
		'rundown-studio:currentcue_duration_ms': '60000',
		'rundown-studio:rundown_state': 'Running',
	}
	await inst.runAction('live_rundown', { show: 'timeleft_mmss' }) // default progress: timeline
	await wait(200)
	const app = mock.state.custom.companiontext
	assert.equal(app.text[0].content, '00:30')
	assert.deepEqual(app.text[0].rect, [0, 0, 52, 14], 'text sits above the bar')
	const [x, y, w, h, pixels] = app.draw[0].db
	assert.deepEqual([x, y, w, h], [0, 14, 52, 2])
	assert.equal(pixels.length, 104)

	// AWTRIX NG gets the same strip as a base64 bitmap
	const ng = await setup('ng', 'tc002')
	ng.inst.externalVariables = inst.externalVariables
	await ng.inst.runAction('live_rundown', { show: 'timeleft_mmss' })
	await wait(200)
	const cmd = ng.mock.state.pushed.companiontext.draw[0]
	assert.deepEqual(cmd.slice(0, 5), ['bitmap', 0, 14, 52, 2])
	assert.equal(Buffer.from(cmd[5], 'base64').length, 52 * 2 * 3)
})

test('CUE TIME LEFT preset on the stock TC002: "+" and red in overtime', async () => {
	const { inst, mock } = await setup('stock')
	inst.externalVariables = {
		'rundown-studio:currentcue_timeleft_ms': '+213955',
		'rundown-studio:currentcue_timeleft_mmss': '+03:33',
		'rundown-studio:currentcue_timeleft_ss': '+213',
		'rundown-studio:currentcue_duration_ms': '60000',
		'rundown-studio:rundown_state': 'Running',
	}
	await inst.runAction('live_rundown', { label: 'rundown-studio', show: 'timeleft_auto', bar: 'timeline', app: '' })
	await wait(200)
	const app = mock.state.custom.companiontext
	const t = app.text[0]
	assert.equal(t.content, '03:33', 'digits only: the large font drops the "+"')
	assert.equal(t.color, '#FF0000', 'overtime colour from the default, not white')
	assert.deepEqual(t.rect, [15, 0, 37, 14], '"+ 03:33" centred as a group')
	assert.equal(t.align, 'left')
	assert.ok(app.draw[0].db, 'timeline bar still drawn')
	assert.deepEqual(
		app.draw.slice(1),
		[{ df: [7, 6, 6, 2, '#FF0000'] }, { df: [9, 4, 2, 6, '#FF0000'] }],
		'red "+" drawn as a cross',
	)
})

test('CUE TIME LEFT preset: white through 00:00, red from +00:01', async () => {
	const { inst, mock } = await setup('stock')
	const show = async (ms) => {
		const sign = ms < 0 ? '+' : ''
		inst.externalVariables = {
			'rundown-studio:currentcue_timeleft_ms': sign + Math.abs(ms),
			'rundown-studio:currentcue_duration_ms': '60000',
			'rundown-studio:rundown_state': 'Running',
		}
		await wait(150)
		const app = mock.state.custom.companiontext
		const plus = (app.draw ?? []).some((d) => d.df)
		return `${plus ? '+' : ''}${app.text[0].content} ${app.text[0].color}`
	}
	inst.externalVariables = {
		'rundown-studio:currentcue_timeleft_ms': '5000',
		'rundown-studio:currentcue_duration_ms': '60000',
	}
	await inst.runAction('live_rundown', { label: 'rundown-studio', show: 'timeleft_auto', bar: 'timeline', app: '' })
	assert.equal(await show(5000), '00:05 #FFFFFF', 'no amber/red warning before overtime')
	assert.equal(await show(500), '00:01 #FFFFFF')
	assert.equal(await show(-500), '00:00 #FFFFFF')
	assert.equal(await show(-1500), '+00:01 #FF0000')
	assert.equal(await show(-2500), '+00:02 #FF0000')
})

test('Stagetimer.io presets: same countdown, "+" and red from +00:01, timeline, names', async () => {
	const { inst, mock } = await setup('stock')
	assert.ok(inst.actions.live_stagetimer, 'Stagetimer.io action defined')
	const vars = (ms) => ({
		'stagetimer:currentTimerRemainingAsMs': String(ms), // negative in overtime, whole seconds
		'stagetimer:currentTimerDurationAsMs': '300000',
		'stagetimer:running': 'true',
		'stagetimer:currentTimerName': 'Keynote',
		'stagetimer:nextTimerName': 'Q&A',
		'stagetimer:currentMessageText': 'Wrap up please',
	})
	const show = async (ms) => {
		inst.externalVariables = vars(ms)
		await wait(150)
		const app = mock.state.custom.companiontext
		const plus = (app.draw ?? []).some((d) => d.df)
		return `${plus ? '+' : ''}${app.text[0].content} ${app.text[0].color}`
	}
	inst.externalVariables = vars(3000)
	await inst.runAction('live_stagetimer', {
		label: 'stagetimer',
		show: 'timeleft_auto',
		bar: 'wrapup',
		yellowAt: 60,
		redAt: 15,
		app: '',
	})
	// last 15 s are the red wrap-up (the preset's default)
	assert.equal(await show(2000), '00:02 #E01010')
	assert.equal(await show(1000), '00:01 #E01010')
	assert.equal(await show(0), '00:00 #E01010')
	assert.equal(await show(-1000), '+00:01 #FF0000')
	assert.equal(await show(-2000), '+00:02 #FF0000')
	assert.equal(await show(-3725000), '+1:02:05 #FF0000')
	const bar = () => mock.state.custom.companiontext.draw[0].db
	assert.ok(
		bar()[4]
			.slice(0, 52)
			.every((c) => c === 0xe01010),
		'overtime: whole bar red',
	)
	await show(150000) // half way: left half cleared, then green, orange (last 60 s), red (last 15 s)
	const row = bar()[4].slice(0, 52)
	assert.deepEqual([bar()[0], bar()[1], bar()[2], bar()[3]], [0, 14, 52, 2])
	assert.equal(row[25], 0x0a0a0a, 'elapsed part: dim grey')
	assert.equal(row[26], 0x4caf50, 'green')
	assert.equal(row[45], 0xff8010, 'orange from 60 s left')
	assert.equal(row[51], 0xe01010, 'red from 15 s left')
	assert.equal(await show(150000), '02:30 #FFFFFF', 'white before the wrap-up')
	assert.equal(await show(60000), '01:00 #FF8010', 'orange with the yellow wrap-up')
	assert.equal(await show(15000), '00:15 #E01010', 'red with the red wrap-up')
	assert.equal(await show(0), '00:00 #E01010')
	assert.equal(await show(-1000), '+00:01 #FF0000', 'overtime colour')

	await inst.runAction('live_stagetimer', { label: 'stagetimer', show: 'title', app: '' })
	await wait(150)
	assert.equal(mock.state.custom.companiontext.text[0].content, 'Keynote')
	await inst.runAction('live_stagetimer', { label: 'stagetimer', show: 'message', app: '' })
	await wait(150)
	assert.equal(mock.state.custom.companiontext.text[0].content, 'Wrap up please')
	await inst.runAction('live_text_stop', { app: '', remove: true })
	await wait(50)
	assert.equal(mock.state.custom.companiontext, undefined)
})

test('Feedbacks: background = what is on the clock, text colour = state', async () => {
	const { inst } = await setup('stock')
	const on = (options) => inst.feedback('on_clock', options)
	inst.externalVariables = {
		'rundown-studio:currentcue_timeleft_ms': '+5000', // overtime
		'rundown-studio:currentcue_duration_ms': '60000',
		'rundown-studio:rundown_state': 'Running',
		'stagetimer:currentTimerRemainingAsMs': '90000',
		'stagetimer:currentTimerDurationAsMs': '300000',
		'stagetimer:running': 'true',
	}

	await inst.runAction('live_rundown', { label: 'rundown-studio', show: 'timeleft_auto', bar: 'timeline', app: '' })
	await wait(150)
	assert.equal(on({ what: 'rundown', show: 'timeleft' }), true, 'cue time left is on the clock')
	assert.equal(on({ what: 'rundown', show: 'title' }), false)
	assert.equal(on({ what: 'stagetimer', show: 'timeleft' }), false, 'not Stagetimer.io')
	assert.equal(inst.feedback('live_level', { level: 'overtime', source: 'rundown' }), true)
	assert.equal(inst.feedback('live_level', { level: 'overtime', source: 'stagetimer' }), false, 'levels per source')

	await inst.runAction('live_stagetimer', {
		label: 'stagetimer',
		show: 'timeleft_auto',
		bar: 'wrapup',
		yellowAt: 60,
		redAt: 15,
		app: '',
	})
	await wait(150)
	assert.equal(on({ what: 'stagetimer', show: 'timeleft' }), true)
	assert.equal(on({ what: 'rundown', show: 'timeleft' }), false, 'replaced')
	assert.equal(inst.feedback('live_level', { level: 'overtime', source: 'rundown' }), false)

	await inst.pressPreset('timer_start_5')
	await wait(150)
	assert.equal(on({ what: 'timer' }), true, 'Generic Timer in front')
	assert.equal(on({ what: 'stagetimer' }), false, 'Stagetimer.io still followed, but behind')

	await inst.pressPreset('msg_wrap')
	assert.equal(on({ what: 'message', text: 'WRAP UP' }), true)
	assert.equal(on({ what: 'message', text: 'LIVE' }), false)
	assert.equal(on({ what: 'timer' }), false, 'the message covers it')
	await inst.pressPreset('msg_dismiss')
	assert.equal(on({ what: 'message' }), false)
	assert.equal(on({ what: 'timer' }), true, 'stock TC002 returns to the timer, not the clock face')

	await inst.pressPreset('tod_12')
	await wait(150)
	assert.equal(on({ what: 'time_of_day', format: '12' }), true)
	assert.equal(on({ what: 'time_of_day', format: '24' }), false)
	await inst.pressPreset('tod_stop')
	assert.equal(on({ what: 'time_of_day' }), false)

	await inst.pressPreset('timer_stop')
	assert.equal(on({ what: 'timer' }), false)
})

test('Stock TC002: pressing another button during a message ends it, no switch back later', async () => {
	const { inst } = await setup('stock')
	await inst.runAction('notify', { text: 'HI', duration: 1 })
	assert.equal(inst.feedback('on_clock', { what: 'message' }), true)
	await inst.pressPreset('timer_start_1')
	await wait(150)
	assert.equal(inst.feedback('on_clock', { what: 'message' }), false)
	assert.equal(inst.feedback('on_clock', { what: 'timer' }), true)
	await wait(1100)
	assert.equal(inst.feedback('on_clock', { what: 'timer' }), true, 'still the timer after the message time')
})

test('Speaker Timer: duration - elapsed, wrap-up bar and colours, variables, presets', async () => {
	const { inst, mock } = await setup('stock')
	const app = () => mock.state.custom.companiontext
	const shown = () => {
		const a = app()
		const plus = (a.draw ?? []).some((d) => d.df)
		return `${plus ? '+' : ''}${a.text[0].content} ${a.text[0].color}`
	}
	const bar = () => app().draw[0].db[4].slice(0, 52)

	// From variables, in milliseconds (e.g. another module's duration and elapsed)
	inst.externalVariables = { 'show:dur': '300000', 'show:el': '150000' }
	await inst.runAction('speaker_timer', {
		duration: '$(show:dur)',
		durationUnit: 'ms',
		elapsed: '$(show:el)',
		elapsedUnit: 'ms',
	})
	await wait(150)
	assert.equal(shown(), '02:30 #FFFFFF')
	assert.equal(bar()[25], 0x0a0a0a, 'left half elapsed: dim grey')
	assert.equal(bar()[26], 0x4caf50, 'then green')
	assert.equal(inst.feedback('on_clock', { what: 'speaker' }), true)

	inst.externalVariables = { 'show:dur': '300000', 'show:el': '240000' }
	await wait(150)
	assert.equal(shown(), '01:00 #FF8010', 'yellow wrap-up')
	inst.externalVariables = { 'show:dur': '300000', 'show:el': '300000' }
	await wait(150)
	assert.equal(shown(), '00:00 #E01010', 'red wrap-up')
	assert.equal(inst.feedback('live_level', { level: 'critical', source: 'speaker' }), true)
	inst.externalVariables = { 'show:dur': '300000', 'show:el': '301000' }
	await wait(150)
	assert.equal(shown(), '+00:01 #FF0000', 'overtime')
	assert.ok(
		bar().every((c) => c === 0xe01010),
		'whole bar red',
	)

	// Mixed units, followed live without pressing again: duration in ms, elapsed in seconds
	inst.externalVariables = { 'show:dur': '600000', 'show:el': '30' }
	await inst.runAction('speaker_timer', {
		duration: '$(show:dur)',
		durationUnit: 'ms',
		elapsed: '$(show:el)',
		elapsedUnit: 'time',
	})
	await wait(150)
	assert.equal(shown(), '09:30 #FFFFFF')
	inst.externalVariables = { 'show:dur': '600000', 'show:el': '31' }
	await wait(250)
	assert.equal(shown(), '09:29 #FFFFFF', 'follows the variable without pressing again')

	// Time left instead of elapsed, e.g. Stagetimer.io: duration and remaining in ms, negative when over
	inst.externalVariables = {
		'stagetimer:currentTimerDurationAsMs': '300000',
		'stagetimer:currentTimerRemainingAsMs': '120000',
	}
	await inst.runAction('speaker_timer', {
		duration: '$(stagetimer:currentTimerDurationAsMs)',
		durationUnit: 'ms',
		elapsed: '$(stagetimer:currentTimerRemainingAsMs)',
		second: 'left',
		elapsedUnit: 'ms',
	})
	await wait(150)
	assert.equal(shown(), '02:00 #FFFFFF')
	assert.equal(bar()[30], 0x0a0a0a, '3 of 5 minutes elapsed: the left 60% (31 px) is dim grey')
	assert.equal(bar()[31], 0x4caf50)
	inst.externalVariables = {
		'stagetimer:currentTimerDurationAsMs': '300000',
		'stagetimer:currentTimerRemainingAsMs': '-12000',
	}
	await wait(150)
	assert.equal(shown(), '+00:12 #FF0000', 'negative time left = over')

	// Typed values: times or seconds
	await inst.runAction('speaker_timer', { duration: '10:00', elapsed: '90' })
	await wait(150)
	assert.equal(shown(), '08:30 #FFFFFF')

	// Presets: elapsed from this module's own count-up timer
	await inst.pressPreset('speaker_show')
	await wait(150)
	assert.equal(shown(), '05:00 #FFFFFF', 'not started: full duration')
	await inst.pressPreset('speaker_start')
	inst.timer.adjust(62000) // pretend 62 s have passed
	await wait(250)
	assert.equal(shown(), '03:58 #FFFFFF')
	assert.equal(mock.state.custom.companiontimer, undefined, 'the elapsed timer stays off the clock')
	await inst.pressPreset('speaker_stop')
	await wait(50)
	assert.equal(app(), undefined)
	assert.equal(inst.timer.state, 'stopped')
})
