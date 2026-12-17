import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { createMockClock } from './mock-clock.js'
import { createDriver, detectFirmware } from '../src/drivers/index.js'
import { largeTextWidth, Tc002StockDriver } from '../src/drivers/tc002stock.js'

const listen = (server) => new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)))

let ng, stock, ngPort, stockPort

before(async () => {
	ng = createMockClock({ flavour: 'ng', board: 'tc002', quiet: true })
	stock = createMockClock({ flavour: 'stock', quiet: true })
	ngPort = await listen(ng.server)
	stockPort = await listen(stock.server)
})

after(() => {
	ng.server.close()
	stock.server.close()
})

test('detects both firmwares', async () => {
	assert.equal(await detectFirmware({ host: '127.0.0.1', port: ngPort }), 'awtrixng')
	assert.equal(await detectFirmware({ host: '127.0.0.1', port: stockPort }), 'tc002stock')
	assert.equal(await detectFirmware({ host: '127.0.0.1', port: 1 }), null)
	assert.equal(createDriver('', { host: 'x' }), null, 'no firmware chosen: no driver')
})

test('AWTRIX NG: probe, pushed app, switch, notification, indicator', async () => {
	const d = await createDriver('awtrixng', { host: '127.0.0.1', port: ngPort })
	const info = await d.probe()
	assert.equal(info.board, 'TC002')
	assert.deepEqual(d.matrix, { width: 52, height: 16 })

	await d.showScreen(
		'companiontimer',
		{ text: '4:59', color: '#FFC000', scroll: false, hold: true, progress: 50, progressColor: '#FFC000' },
		{ switchTo: true },
	)
	const pushed = ng.state.pushed.companiontimer
	assert.equal(pushed.text, '4:59')
	assert.equal(pushed.textColor, '#FFC000')
	assert.deepEqual(pushed.scroll, { mode: 'static' })
	assert.equal(pushed.progress, 50)
	assert.equal(pushed.durationMs, 24 * 3600 * 1000)
	assert.equal(ng.state.currentApp, 'companiontimer')

	await d.notify({ text: 'WRAP UP', color: '#FFC000', durationMs: 10000, interrupt: true, wakeup: true, blinkMs: 1000 })
	const n = ng.state.notifications.at(-1)
	assert.equal(n.stack, false)
	assert.equal(n.wakeup, true)
	assert.equal(n.textBlinkMs, 1000)
	assert.equal(n.durationMs, 10000)
	assert.equal(n.hold, undefined)

	await d.setIndicator(1, '#FF0000', { blinkMs: 500 })
	assert.equal(ng.state.indicators[0].on, true)
	await d.setIndicator(1, null)
	assert.equal(ng.state.indicators[0].on, false)

	await d.setBrightness(100)
	assert.equal(ng.state.settings.brightness, 255)
})

test('AWTRIX NG: surfaces API errors', async () => {
	const d = await createDriver('awtrixng', { host: '127.0.0.1', port: ngPort })
	await assert.rejects(() => d.raw('GET', '/nope'), /HTTP 404/)
})

test('TC002 stock: ASCII text, progress line, switch, emulated message', async () => {
	const d = await createDriver('tc002stock', { host: '127.0.0.1', port: stockPort })
	const info = await d.probe()
	assert.equal(info.version, 'V1.4.0')

	await d.showScreen('companiontimer', { text: 'Café 5:00', color: '#FFFFFF', progress: 50 }, { switchTo: true })
	const app = stock.state.custom.companiontimer
	assert.equal(app.text[0].content, 'Cafe 5:00')
	assert.equal(app.text[0].fontHeight, 10)
	assert.equal(app.text[0].align, 'center')
	assert.deepEqual(app.draw[1].dl, [0, 15, 25, 15, '#00FF00'])
	assert.equal(stock.state.currentApp, 'companiontimer')

	await d.notify({ text: 'STANDBY', app: 'companionmsg', durationMs: 50, returnTo: 'tools:1' })
	assert.equal(stock.state.currentApp, 'companionmsg')
	await new Promise((r) => setTimeout(r, 120))
	const last = stock.state.requests.at(-1)
	assert.equal(last.path, '/switchApp')
	assert.deepEqual(last.body, { type: 'tools', index: 1 })

	await d.removeApp('companiontimer')
	assert.equal(stock.state.custom.companiontimer, undefined)

	await d.setBrightness(80)
	const cfg = stock.state.requests.at(-1).body.brightness
	assert.ok(cfg.low < cfg.mid && cfg.mid < cfg.high, 'brightness presets stay ascending')
	d.destroy()
})

test('TC002 stock: overtime "+" sits next to the time', () => {
	assert.equal(largeTextWidth('02:33'), 30) // measured on the clock
	assert.equal(largeTextWidth('Hello'), 0)
	const d = new Tc002StockDriver({ host: 'x' })

	const b = d.buildContent({ text: '+02:33', color: '#FF0000', font: 'large' })
	assert.equal(b.text[0].content, '02:33')
	assert.deepEqual(b.text[0].rect, [15, 0, 37, 16]) // plus at 7-12, 2 px gap, time from 15
	// 6x6, 2-pixel bars, centred on the digits (rows 3-12): bars on rows 7-8
	assert.deepEqual(b.draw, [{ df: [7, 7, 6, 2, '#FF0000'] }, { df: [9, 5, 2, 6, '#FF0000'] }])

	// h:mm:ss from an hour fits with normal spacing: "+1:02:05" = 6 + 2 + 40 = 48 px
	const h = d.buildContent({ text: '+1:02:05', color: '#FF0000', font: 'large' })
	assert.equal(h.text[0].content, '1:02:05')
	assert.equal(h.text[0].charSpacing, undefined)
	assert.deepEqual(h.draw[0], { df: [2, 7, 6, 2, '#FF0000'] })

	// "+01:02:05" would be 55 px: the gaps go, 6 + 2 + 40 = 48 px, still centred
	const w = d.buildContent({ text: '+01:02:05', color: '#FF0000', font: 'large' })
	assert.equal(w.text[0].content, '01:02:05')
	assert.equal(w.text[0].charSpacing, 0)
	assert.deepEqual(w.text[0].rect, [10, 0, 42, 16])
	assert.deepEqual(w.draw[0], { df: [2, 7, 6, 2, '#FF0000'] })

	// Without "+", 8-digit times fit (47 px) and keep their spacing
	assert.equal(d.buildContent({ text: '01:02:05', font: 'large' }).text[0].charSpacing, undefined)

	// No "+" handling for normal times or the small font
	assert.equal(d.buildContent({ text: '02:33', font: 'large' }).draw, undefined)
	assert.equal(d.buildContent({ text: '+02:33', font: 'small' }).text[0].content, '+02:33')
})
