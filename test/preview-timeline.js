// Draw the clock screen with the timeline in the terminal (true-colour), e.g.
//   node test/preview-timeline.js 52 16 30000 60000
// args: width height leftMs totalMs [paused]
import { renderTimeline } from '../src/timeline.js'

const [w = 52, h = 16, left = 30000, total = 60000] = process.argv.slice(2, 6).map(Number)
const running = process.argv[6] !== 'paused'
const o = renderTimeline({ width: w, height: h, leftMs: left, totalMs: total, running })
const row = (y) => {
	let s = ''
	for (let x = 0; x < w; x++) {
		const p = o && y >= o.y ? o.pixels[(y - o.y) * o.w + x] : 0
		s += `\x1b[48;2;${(p >> 16) & 255};${(p >> 8) & 255};${p & 255}m  `
	}
	return s + '\x1b[0m'
}
for (let y = 0; y < h; y++) console.log(row(y))
