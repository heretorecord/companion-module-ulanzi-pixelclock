import { test } from 'node:test'
import assert from 'node:assert/strict'
import { toHex, toAscii, parseDuration, formatTime, levelFor, sanitizeAppName, formatClock } from '../src/utils.js'
import { GenericTimer } from '../src/generic-timer.js'
import { renderLive, signedValue, formatTimeLeft, isOvertime } from '../src/live.js'
import { ScreenQueue } from '../src/screen.js'
import { indicatorOn } from '../src/feedbacks.js'

test('toHex', () => {
	assert.equal(toHex(0xff0000), '#FF0000')
	assert.equal(toHex(0), '#000000')
	assert.equal(toHex('#00ff00'), '#00FF00')
	assert.equal(toHex('0000ff'), '#0000FF')
	assert.equal(toHex(''), undefined)
})

test('toAscii folds and strips', () => {
	assert.equal(toAscii('Café – “ok” 20°'), 'Cafe - "ok" 20*')
	assert.equal(toAscii('日本 OK 🎉'), ' OK ')
})

test('sanitizeAppName', () => {
	assert.equal(sanitizeAppName('my app!'), 'myapp')
	assert.equal(sanitizeAppName('', 'fallback'), 'fallback')
	assert.equal(sanitizeAppName('x'.repeat(40)).length, 32)
})

test('parseDuration', () => {
	assert.equal(parseDuration('5:00'), 300000)
	assert.equal(parseDuration('1:02:03'), 3723000)
	assert.equal(parseDuration('90'), 90000)
	assert.equal(parseDuration('1h30m'), 5400000)
	assert.equal(parseDuration('45s'), 45000)
	assert.equal(parseDuration('2m 30s'), 150000)
	assert.ok(Number.isNaN(parseDuration('abc')))
	assert.ok(Number.isNaN(parseDuration('1:75')))
})

test('formatTime', () => {
	assert.equal(formatTime(300000), '5:00')
	assert.equal(formatTime(299001), '5:00') // countdown rounds up
	assert.equal(formatTime(299001, 'auto', 'down'), '4:59')
	assert.equal(formatTime(3723000), '1:02:03')
	assert.equal(formatTime(3723000, 'mmss'), '62:03')
	assert.equal(formatTime(65000, 'hhmmss'), '00:01:05')
	assert.equal(formatTime(65000, 'ss'), '65')
	assert.equal(formatTime(-12000), '-0:12')
	assert.equal(formatTime(-400), '0:00') // no "-0:00"
})

test('levelFor', () => {
	assert.equal(levelFor(120, 60, 10), 'normal')
	assert.equal(levelFor(60, 60, 10), 'warning')
	assert.equal(levelFor(5, 60, 10), 'critical')
	assert.equal(levelFor(-1, 60, 10), 'overtime')
	assert.equal(levelFor(5, 0, 0), 'normal')
})

test('GenericTimer countdown, levels, overtime, end event', () => {
	let t = 0
	const timer = new GenericTimer(() => t)
	timer.style.warnSec = 60
	timer.style.critSec = 10
	timer.start('down', 70000)
	assert.equal(timer.render().display, '1:10')
	assert.equal(timer.level(), 'normal')

	t = 15000
	assert.equal(timer.render().display, '0:55')
	assert.equal(timer.level(), 'warning')

	t = 65000
	assert.equal(timer.level(), 'critical')
	assert.equal(timer.checkEnded(), false)

	t = 70000
	assert.equal(timer.checkEnded(), true)
	assert.equal(timer.checkEnded(), false, 'fires once')

	t = 82000
	const r = timer.render()
	assert.equal(r.display, '-0:12')
	assert.equal(r.level, 'overtime')
	assert.equal(r.content.blinkMs, undefined, 'no blinking by default')
	timer.style.blinkOvertime = true
	assert.equal(timer.render().content.blinkMs, 1000, 'blinks when turned on')
	assert.equal(r.remainingSec, -12)
})

test('GenericTimer pause, resume, adjust, hold at zero', () => {
	let t = 0
	const timer = new GenericTimer(() => t)
	timer.start('down', 60000)
	t = 10000
	timer.pause()
	t = 50000
	assert.equal(timer.render().display, '0:50', 'paused time does not count')
	timer.resume()
	t = 60000
	assert.equal(timer.render().display, '0:40')
	timer.adjust(60000)
	assert.equal(timer.render().display, '1:40')
	timer.adjust(-120000)
	assert.equal(timer.durationMs, 0)

	timer.style.overtime = 'hold'
	timer.start('down', 1000)
	t += 5000
	assert.equal(timer.render().display, '0:00')
})

test('GenericTimer load paused and count up', () => {
	let t = 0
	const timer = new GenericTimer(() => t)
	timer.set('down', 600000)
	t = 30000
	assert.equal(timer.state, 'paused')
	assert.equal(timer.render().display, '10:00')

	timer.start('up', 0)
	t += 75000
	assert.equal(timer.render().display, '1:15')
	assert.equal(timer.level(), 'normal')
})

test('GenericTimer progress bar', () => {
	let t = 0
	const timer = new GenericTimer(() => t)
	timer.style.progress = 'simple'
	timer.start('down', 100000)
	t = 25000
	assert.equal(Math.round(timer.render().content.progress), 75)
})

test('signedValue handles "+" overtime', () => {
	assert.equal(signedValue('+12', '+'), -12)
	assert.equal(signedValue('12', '+'), 12)
	assert.equal(signedValue('+00:12', '+'), -12)
	assert.equal(signedValue('-12', '-'), -12)
	assert.equal(signedValue('-0:12', '-'), -12)
	assert.ok(Number.isNaN(signedValue('', '+')))
})

test('renderLive colours by threshold and overtime', () => {
	const b = {
		valueTpl: 'x',
		warnAt: 60,
		critAt: 10,
		overtimeSign: '+',
		blinkOvertime: true,
		colors: { normal: '#FFFFFF', warning: '#FFC000', critical: '#FF0000', overtime: '#FF00FF' },
	}
	assert.equal(renderLive(b, '05:00', '300', '').level, 'normal')
	assert.equal(renderLive(b, '00:45', '45', '').content.color, '#FFC000')
	assert.equal(renderLive(b, '00:05', '5', '').level, 'critical')
	const over = renderLive(b, '+00:12', '+12', '')
	assert.equal(over.level, 'overtime')
	assert.equal(over.content.color, '#FF00FF')
	assert.equal(over.content.blinkMs, 1000)

	// Without a value template the text sign decides
	const b2 = { colors: b.colors, overtimeSign: '-' }
	assert.equal(renderLive(b2, '-0:03', '', '').level, 'overtime')
	assert.equal(renderLive(b2, '0:03', '', '').level, 'normal')
})

test('ScreenQueue coalesces and dedupes', async () => {
	const sent = []
	let release
	const q = new ScreenQueue(
		(app, content) =>
			new Promise((r) => {
				sent.push(content.text)
				release = r
			}),
	)
	q.push('a', { text: '1' })
	q.push('a', { text: '2' })
	q.push('a', { text: '3' })
	assert.deepEqual(sent, ['1'], 'one in flight')
	release()
	await new Promise((r) => setImmediate(r))
	assert.deepEqual(sent, ['1', '3'], 'only the newest pending is sent')
	release()
	await new Promise((r) => setImmediate(r))
	q.push('a', { text: '3' })
	assert.deepEqual(sent, ['1', '3'], 'identical content skipped')
	q.push('a', { text: '3' }, { switchTo: true })
	assert.deepEqual(sent, ['1', '3', '3'], 'switchTo always sends')
	release()
})

test('indicatorOn reads the device state array', () => {
	const inds = [
		{ on: true, color: '#FF0000' },
		{ on: false, color: '#00FF00' },
	]
	assert.equal(indicatorOn(inds, 1), true)
	assert.equal(indicatorOn(inds, 2), false)
	assert.equal(indicatorOn(inds, 3), false)
	assert.equal(indicatorOn(null, 1), false)
})

test('ScreenQueue cancel waits for the request in flight and drops pending', async () => {
	const sent = []
	let release
	const q = new ScreenQueue(
		(app, content) =>
			new Promise((r) => {
				sent.push(content.text)
				release = r
			}),
	)
	q.push('a', { text: '1' })
	q.push('a', { text: '2' })
	let cancelled = false
	const c = q.cancel('a').then(() => (cancelled = true))
	await new Promise((r) => setImmediate(r))
	assert.equal(cancelled, false, 'still waiting for the request in flight')
	release()
	await c
	assert.deepEqual(sent, ['1'], 'pending update was dropped')
})

test('formatClock', () => {
	const d = new Date(2026, 11, 15, 14, 5, 9)
	assert.equal(formatClock(d, 'HH:mm:ss'), '14:05:09')
	assert.equal(formatClock(d, 'HH:mm'), '14:05')
	assert.equal(formatClock(d, 'h:mm:ss'), '2:05:09')
	assert.equal(formatClock(d, 'h:mm a'), '2:05PM')
	assert.equal(formatClock(new Date(2026, 0, 1, 0, 7, 0), 'h:mm a'), '12:07AM')
	assert.equal(formatClock(new Date(2026, 0, 1, 9, 7, 3), 'HH:mm:ss'), '09:07:03')
})

test('formatTimeLeft counts down, with "+" in overtime', () => {
	assert.equal(formatTimeLeft(270000), '04:30')
	assert.equal(formatTimeLeft(7400), '00:08') // rounds up while counting down
	assert.equal(formatTimeLeft(-7400), '+00:07')
	assert.equal(formatTimeLeft(-400), '00:00') // first second past zero is still 00:00
	assert.equal(formatTimeLeft(-3725000, 'hhmmss'), '+01:02:05')
	assert.equal(formatTimeLeft(3900000), '65:00') // total minutes
})

test('countdown: 00:03 00:02 00:01 00:00 white, then +00:01 +00:02 red', () => {
	// Sample in the middle of each displayed second
	const seq = [2500, 1500, 500, -500, -1500, -2500].map((ms) => [formatTimeLeft(ms), isOvertime(ms)])
	assert.deepEqual(seq, [
		['00:03', false],
		['00:02', false],
		['00:01', false],
		['00:00', false],
		['+00:01', true],
		['+00:02', true],
	])
	// Edges: 00:00 starts exactly at zero, +00:01 exactly one second later
	assert.equal(formatTimeLeft(1), '00:01')
	assert.equal(formatTimeLeft(0), '00:00')
	assert.equal(formatTimeLeft(-999), '00:00')
	assert.equal(formatTimeLeft(-1000), '+00:01')
})

test('GenericTimer stays white until overtime by default', () => {
	let t = 0
	const timer = new GenericTimer(() => t)
	timer.start('down', 60000)
	t = 55000
	assert.equal(timer.level(), 'normal', '5 s left is still white')
	assert.equal(timer.render().content.color, '#FFFFFF')
	t = 61500
	assert.equal(timer.level(), 'overtime')
})

test('formatTimeLeft auto: mm:ss under an hour, h:mm:ss from an hour', () => {
	assert.equal(formatTimeLeft(270000, 'auto'), '04:30')
	assert.equal(formatTimeLeft(3599000, 'auto'), '59:59')
	assert.equal(formatTimeLeft(3600000, 'auto'), '1:00:00')
	assert.equal(formatTimeLeft(3725000, 'auto'), '1:02:05')
	assert.equal(formatTimeLeft(-3725000, 'auto'), '+1:02:05')
	assert.equal(formatTimeLeft(-1500, 'auto'), '+00:01')
	assert.equal(formatTimeLeft(3725000, 'hhmmss'), '01:02:05')
})

test('showingMatches', async () => {
	const { showingMatches } = await import('../src/feedbacks.js')
	assert.equal(showingMatches(null, { what: 'timer' }), false)
	assert.equal(showingMatches({ kind: 'timer', app: 't' }, { what: 'timer' }), true)
	assert.equal(showingMatches({ kind: 'speaker', app: 'companiontext' }, { what: 'speaker' }), true)
	assert.equal(showingMatches({ kind: 'speaker' }, { what: 'live' }), false)
	assert.equal(showingMatches({ kind: 'time_of_day', format: 'h:mm a' }, { what: 'time_of_day', format: '12' }), true)
	assert.equal(showingMatches({ kind: 'message', text: 'Wrap up' }, { what: 'message', text: 'WRAP UP' }), true)
	assert.equal(showingMatches({ kind: 'text', app: 'companiontext' }, { what: 'app', text: 'companiontext' }), true)
})

test('readSpeakerTimerValue', async () => {
	const { readSpeakerTimerValue } = await import('../src/live.js')
	assert.equal(readSpeakerTimerValue('5:00'), 300000)
	assert.equal(readSpeakerTimerValue('1:30:00'), 5400000)
	assert.equal(readSpeakerTimerValue('90'), 90000)
	assert.equal(readSpeakerTimerValue('+01:15'), 75000)
	assert.equal(readSpeakerTimerValue('300000', 'ms'), 300000)
	assert.ok(Number.isNaN(readSpeakerTimerValue('', 'time')))
	assert.ok(Number.isNaN(readSpeakerTimerValue('abc')))
	// time left: a leading sign means over time
	assert.equal(readSpeakerTimerValue('-12000', 'ms', true), -12000)
	assert.equal(readSpeakerTimerValue('+00:12', 'time', true), -12000)
	assert.equal(readSpeakerTimerValue('120000', 'ms', true), 120000)
})

test('LiveManager: a lost variable lookup does not stop the updates', async () => {
	const { LiveManager } = await import('../src/live.js')
	let calls = 0
	const renders = []
	const parse = () => {
		calls++
		if (calls === 2) return new Promise(() => {}) // the first tick's lookup never answers
		return Promise.resolve(`v${calls}`)
	}
	const live = new LiveManager(parse, (_b, r) => renders.push(r.content.text))
	await live.set({ app: 'a', textTpl: '$(x:y)', colors: { normal: '#FFFFFF' } })
	live.start(100)
	await new Promise((r) => setTimeout(r, 2600))
	live.destroy()
	assert.ok(renders.length >= 3, `kept updating after the lost lookup (${renders.length} renders)`)
})

test('config isVisible rules work on their own, as in the Companion UI', async () => {
	const { getConfigFields } = await import('../src/config.js')
	const shown = (firmware) =>
		getConfigFields()
			.filter((f) => {
				if (!f.isVisible) return true
				// Companion sends the function as source text and rebuilds it without this file's scope
				const fn = new Function(`return (${f.isVisible.toString()})`)()
				return fn({ firmware })
			})
			.map((f) => f.id)
	assert.ok(shown('').includes('infoChoose'))
	assert.ok(!shown('').includes('host'))
	assert.ok(shown('awtrixng').includes('user') && !shown('awtrixng').includes('messageApp'))
	assert.ok(shown('tc002stock').includes('messageApp') && !shown('tc002stock').includes('user'))
})
