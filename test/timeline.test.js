import { test } from 'node:test'
import assert from 'node:assert/strict'
import { timelineLayout, squareStates, renderTimeline, COLORS } from '../src/timeline.js'

const rgb = ([r, g, b]) => (r << 16) | (g << 8) | b
const at = (o, x, y) => o.pixels[(y - o.y) * o.w + x]
const DIM_RED = rgb([0x45, 0x00, 0x03]) // red-600 at 30%

test('layout on the TC002 (52x16) and TC001 (32x8)', () => {
	const t = timelineLayout(52, 16)
	assert.equal(t.barW, 37)
	assert.equal(t.squaresX, 38)
	assert.equal(t.barY, 14)
	assert.deepEqual(t.textRect, [0, 0, 52, 14])
	const s = timelineLayout(32, 8)
	assert.equal(s.barW, 17)
	assert.equal(s.barY, 6)
	assert.equal(s.textRect, null)
})

test('last five seconds squares', () => {
	assert.deepEqual(squareStates(10000, true), ['future', 'future', 'future', 'future', 'future'])
	assert.deepEqual(squareStates(4500, true), ['now', 'future', 'future', 'future', 'future'])
	assert.deepEqual(squareStates(3500, true), ['past', 'now', 'future', 'future', 'future'])
	assert.deepEqual(squareStates(500, true), ['past', 'past', 'past', 'past', 'now'])
	assert.deepEqual(squareStates(-1500, true), Array(5).fill('dim'))
	assert.deepEqual(squareStates(-2500, true), Array(5).fill('flash'))
	assert.deepEqual(squareStates(-2500, false), Array(5).fill('dim'), 'no flashing while paused')
})

test('2-pixel bar: elapsed dimmed, remaining bright, no playhead', () => {
	const o = renderTimeline({ width: 52, height: 16, leftMs: 30000, totalMs: 60000, running: true })
	assert.deepEqual([o.x, o.y, o.w, o.h], [0, 14, 52, 2])
	assert.equal(o.pixels.length, 52 * 2)
	for (const y of [14, 15]) {
		assert.equal(at(o, 36, y), rgb(COLORS.red600), 'right end is full red')
		assert.equal(at(o, 0, y), rgb([0x0d, 0x26, 0x4d]), 'left end is dimmed blue')
	}
	const colours = new Set(o.pixels)
	assert.ok(![...colours].includes(0xfb2c36), 'no playhead colour')
	assert.equal(at(o, 37, 14), 0, 'gap before the squares')
	assert.equal(at(o, 38, 14), rgb(COLORS.red600), 'first square, future')
})

test('current second is white; overtime dims the whole bar and squares', () => {
	const o = renderTimeline({ width: 52, height: 16, leftMs: 4500, totalMs: 60000, running: true })
	assert.equal(at(o, 38, 15), rgb(COLORS.white))
	assert.equal(at(o, 41, 15), rgb(COLORS.red600))

	const over = renderTimeline({ width: 52, height: 16, leftMs: -1000, totalMs: 60000, running: true })
	assert.equal(at(over, 36, 14), DIM_RED, 'bar fully dimmed')
	assert.equal(at(over, 38, 14), DIM_RED, 'squares dim')
})

test('TC001: same 2-pixel strip on the bottom rows', () => {
	const o = renderTimeline({ width: 32, height: 8, leftMs: 60000, totalMs: 60000, running: true })
	assert.deepEqual([o.y, o.h], [6, 2])
	assert.equal(at(o, 0, 6), rgb(COLORS.blue500))
	assert.equal(at(o, 16, 7), rgb(COLORS.red600))
})

test('nothing to draw without a duration', () => {
	assert.equal(renderTimeline({ width: 52, height: 16, leftMs: 0, totalMs: 0, running: true }), null)
})

test('wrap-up bar: zones over the whole duration, elapsed turns dim grey from the left', async () => {
	const { wrapupZones, renderWrapupBar } = await import('../src/timeline.js')
	// 100 s over 10 px: yellow at 30 s = last 3 px, red at 10 s = last px
	assert.deepEqual(
		wrapupZones(10, 100000, 30000, 10000).join(' '),
		'green green green green green green green orange orange red',
	)
	assert.deepEqual(wrapupZones(4, 100000, 0, 0), ['green', 'green', 'green', 'green'])
	const bar = renderWrapupBar({ width: 10, height: 16, leftMs: 60000, totalMs: 100000, yellowMs: 30000, redMs: 10000 })
	assert.deepEqual([bar.x, bar.y, bar.w, bar.h], [0, 14, 10, 2])
	assert.deepEqual(bar.pixels.slice(0, 5), [0x0a0a0a, 0x0a0a0a, 0x0a0a0a, 0x0a0a0a, 0x4caf50])
	assert.equal(bar.pixels[19], 0xe01010)
	const over = renderWrapupBar({ width: 10, height: 16, leftMs: -2000, totalMs: 100000 })
	assert.ok(over.pixels.every((c) => c === 0xe01010))
	assert.equal(renderWrapupBar({ width: 10, height: 16, leftMs: 0, totalMs: 0 }), null)
	// TC001 (8 rows): one row, on the bottom line
	const short = renderWrapupBar({ width: 32, height: 8, leftMs: 60000, totalMs: 100000 })
	assert.deepEqual([short.y, short.h, short.pixels.length], [7, 1, 32])
	const tall = renderWrapupBar({ width: 52, height: 16, leftMs: 60000, totalMs: 100000 })
	assert.deepEqual([tall.y, tall.h, tall.pixels.length], [14, 2, 104])
})
