// Progress bars drawn pixel by pixel along the bottom of the clock.
//
// Gradient bar (Generic Timer, "Gradient bar with the last 5 seconds"):
//  - a 2-pixel blue → red gradient bar; the elapsed part is darkened by 70% (no playhead pin)
//  - five "last 5 seconds" squares: bright red until their second, white during it,
//    dim afterwards; in overtime all dim, flashing white every other second while running
// Pure functions: no Companion or network dependencies.

// Bar colours
export const COLORS = {
	blue500: [0x2b, 0x7f, 0xff],
	red600: [0xe7, 0x00, 0x0b],
	white: [0xff, 0xff, 0xff],
}
const ELAPSED_DIM = 0.3 // bg-black/70 overlay
const PAST_DIM = 0.3 // bg-red-600/30

const rgb = ([r, g, b]) => (r << 16) | (g << 8) | b
const scale = ([r, g, b], f) => [Math.round(r * f), Math.round(g * f), Math.round(b * f)]
const lerp = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t))

/**
 * Where everything goes: a 2-pixel bar along the bottom with five 2x2 squares at its right
 * end; the text uses the rows above it.
 */
export function timelineLayout(width, height) {
	const sq = 2
	const gap = 1
	const squaresW = 5 * sq + 4 * gap
	const barW = width - squaresW - gap
	return {
		width,
		height,
		sq,
		gap,
		barX: 0,
		barW,
		barY: height - 2,
		barH: 2,
		squaresX: barW + gap,
		textRect: height >= 16 ? [0, 0, width, height - 2] : null,
	}
}

/** State of each of the five "last seconds" squares. */
export function squareStates(leftMs, running) {
	const overtime = leftMs <= 0
	const flash = running ? overtime && Math.ceil(leftMs / 1000) % 2 === 0 : false
	return [5000, 4000, 3000, 2000, 1000].map((ms) => {
		if (overtime) return flash ? 'flash' : 'dim'
		if (leftMs <= ms - 1000) return 'past'
		if (leftMs <= ms) return 'now'
		return 'future'
	})
}

/**
 * Render the bottom strip.
 * @param {{width:number, height:number, leftMs:number, totalMs:number, running:boolean}} p
 * @returns {{x:number, y:number, w:number, h:number, pixels:number[]} | null}  0xRRGGBB, row by row
 */
export function renderTimeline({ width, height, leftMs, totalMs, running }) {
	if (!(totalMs > 0) || !Number.isFinite(leftMs)) return null
	const L = timelineLayout(width, height)
	const px = new Array(width * L.barH).fill(0)
	const set = (x, y, color) => {
		if (x >= 0 && x < width && y >= L.barY && y < height) px[(y - L.barY) * width + x] = rgb(color)
	}

	// Bar: gradient, the elapsed part darkened
	const pct = Math.min(1, Math.max(0, 1 - leftMs / totalMs))
	const elapsed = Math.round(pct * L.barW)
	for (let i = 0; i < L.barW; i++) {
		let c = lerp(COLORS.blue500, COLORS.red600, L.barW > 1 ? i / (L.barW - 1) : 1)
		if (i < elapsed) c = scale(c, ELAPSED_DIM)
		for (let y = L.barY; y < height; y++) set(L.barX + i, y, c)
	}

	// Last five seconds: 2x2 squares; the current second (and the overtime flash) is white
	squareStates(leftMs, running).forEach((state, k) => {
		const sx = L.squaresX + k * (L.sq + L.gap)
		let c = COLORS.red600
		if (state === 'past' || state === 'dim') c = scale(COLORS.red600, PAST_DIM)
		if (state === 'now' || state === 'flash') c = COLORS.white
		for (let dy = 0; dy < L.sq; dy++) for (let dx = 0; dx < L.sq; dx++) set(sx + dx, L.barY + dy, c)
	})

	return { x: 0, y: L.barY, w: width, h: L.barH, pixels: px }
}

// Wrap-up bar (Speaker Timer): one bar laid out over the whole duration, green, then orange for the
// yellow wrap-up and red for the red wrap-up; the elapsed part turns a dim grey from the left.
export const WRAPUP_COLORS = {
	green: [0x4c, 0xaf, 0x50],
	orange: [0xff, 0x80, 0x10],
	red: [0xe0, 0x10, 0x10],
	// Elapsed part: a very dim grey, so the bar's full length stays visible (LEDs show
	// low values brighter than a screen does)
	track: [0x0a, 0x0a, 0x0a],
}

/** Colour zone of each column of a width-px bar: 'green' | 'orange' | 'red'. */
export function wrapupZones(width, totalMs, yellowMs = 0, redMs = 0) {
	return Array.from({ length: width }, (_, i) => {
		const left = totalMs * (1 - (i + 0.5) / width) // time left at the middle of this column
		if (redMs > 0 && left <= redMs) return 'red'
		if (yellowMs > 0 && left <= yellowMs) return 'orange'
		return 'green'
	})
}

/**
 * Render the wrap-up bar along the bottom (full width, 2 pixels high).
 * In overtime the whole bar is red.
 * @param {{width:number, height:number, leftMs:number, totalMs:number, yellowMs?:number, redMs?:number}} p
 */
export function renderWrapupBar({ width, height, leftMs, totalMs, yellowMs = 0, redMs = 0 }) {
	if (!(totalMs > 0) || !Number.isFinite(leftMs)) return null
	const L = timelineLayout(width, height)
	const zones = wrapupZones(width, totalMs, yellowMs, redMs)
	const overtime = leftMs <= -1000
	const elapsed = overtime ? 0 : Math.round(Math.min(1, Math.max(0, 1 - leftMs / totalMs)) * width)
	const row = zones.map((z, i) => {
		if (overtime) return rgb(WRAPUP_COLORS.red)
		return rgb(i < elapsed ? WRAPUP_COLORS.track : WRAPUP_COLORS[z])
	})
	// Short screens (TC001, 8 rows) get a 1-pixel bar so the time keeps most of the height
	const h = height >= 16 ? L.barH : 1
	return { x: 0, y: height - h, w: width, h, pixels: Array.from({ length: h }, () => row).flat() }
}
