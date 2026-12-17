// Pure helpers: no Companion or network dependencies, so they are unit tested.

/** Companion colorpicker number (0xRRGGBB) or string → "#RRGGBB" */
export function toHex(color) {
	if (color === undefined || color === null || color === '') return undefined
	if (typeof color === 'string') {
		const s = color.trim().replace(/^#/, '')
		if (/^[0-9a-fA-F]{6}$/.test(s)) return '#' + s.toUpperCase()
		const n = Number(s)
		if (Number.isFinite(n)) return toHex(n)
		return undefined
	}
	const n = Math.max(0, Math.min(0xffffff, Math.round(Number(color))))
	return '#' + n.toString(16).padStart(6, '0').toUpperCase()
}

/** The TC002 stock text renderer only draws 0x20–0x7E. Fold what we can, drop the rest. */
export function toAscii(text) {
	return String(text ?? '')
		.normalize('NFKD')
		.replace(/[̀-ͯ]/g, '') // strip accents: é → e
		.replace(/[‘’]/g, "'")
		.replace(/[“”]/g, '"')
		.replace(/[–—]/g, '-')
		.replace(/°/g, '*')
		.replace(/[^\x20-\x7E]/g, '')
}

/** App names must match ^[A-Za-z0-9_-]{1,32}$ on AWTRIX NG; we use the same rule for the TC002. */
export function sanitizeAppName(name, fallback = 'companion') {
	const s = String(name ?? '')
		.replace(/[^A-Za-z0-9_-]/g, '')
		.slice(0, 32)
	return s || fallback
}

/** "1:30", "01:30:00", "90", "5m", "1h30m", "45s" → milliseconds. Returns NaN if unparseable. */
export function parseDuration(input) {
	const s = String(input ?? '')
		.trim()
		.toLowerCase()
	if (s === '') return NaN
	if (/^-?\d+(\.\d+)?$/.test(s)) return Math.round(parseFloat(s) * 1000) // bare number = seconds

	if (/^\d+(:\d{1,2}){1,2}$/.test(s)) {
		const parts = s.split(':').map(Number)
		if (parts.slice(1).some((p) => p >= 60)) return NaN
		let secs = 0
		for (const p of parts) secs = secs * 60 + p
		return secs * 1000
	}

	const re = /(\d+(?:\.\d+)?)\s*(h|m|s)/g
	let total = 0
	let matched = ''
	let m
	while ((m = re.exec(s)) !== null) {
		const v = parseFloat(m[1])
		total += m[2] === 'h' ? v * 3600 : m[2] === 'm' ? v * 60 : v
		matched += m[0]
	}
	if (matched.replace(/\s/g, '') !== s.replace(/\s/g, '')) return NaN
	return Math.round(total * 1000)
}

/**
 * Format a millisecond value for the display. Negative values get a leading "-".
 * Counting down we round up (10.2s left shows 0:11) so 0:00 appears exactly at zero.
 * @param {number} ms
 * @param {'auto'|'mmss'|'hhmmss'|'ss'} format
 * @param {'up'|'down'} rounding  'up' = ceil (countdowns), 'down' = floor (count up)
 */
export function formatTime(ms, format = 'auto', rounding = 'up') {
	const neg = ms < 0
	const abs = Math.abs(ms)
	let total = rounding === 'up' && !neg ? Math.ceil(abs / 1000) : Math.floor(abs / 1000)
	if (rounding === 'up' && neg) total = Math.floor(abs / 1000)
	const h = Math.floor(total / 3600)
	const m = Math.floor((total % 3600) / 60)
	const sec = total % 60
	const p2 = (n) => String(n).padStart(2, '0')

	let out
	switch (format) {
		case 'ss':
			out = String(total)
			break
		case 'mmss':
			out = `${p2(Math.floor(total / 60))}:${p2(sec)}`
			break
		case 'hhmmss':
			out = `${p2(h)}:${p2(m)}:${p2(sec)}`
			break
		case 'auto':
		default:
			out = h > 0 ? `${h}:${p2(m)}:${p2(sec)}` : `${m}:${p2(sec)}`
	}
	return (neg && total > 0 ? '-' : '') + out
}

/** Pick a threshold colour level for a remaining-time value (seconds). */
export function levelFor(remainingSec, warnSec, critSec) {
	if (remainingSec < 0) return 'overtime'
	if (critSec > 0 && remainingSec <= critSec) return 'critical'
	if (warnSec > 0 && remainingSec <= warnSec) return 'warning'
	return 'normal'
}

/** Parse "-1:23", "-83", "83000" etc. into a number. Times (with ':') are returned in seconds. */
export function parseNumericish(value) {
	const s = String(value ?? '').trim()
	if (s === '') return NaN
	if (s.includes(':')) {
		const neg = s.startsWith('-')
		const ms = parseDuration(s.replace(/^[-+]/, ''))
		if (Number.isNaN(ms)) return NaN
		return (neg ? -ms : ms) / 1000
	}
	return parseFloat(s)
}

/**
 * Time of day for the display.
 * @param {Date} d
 * @param {'HH:mm'|'HH:mm:ss'|'h:mm'|'h:mm:ss'|'h:mm a'} format  24 h, or 12 h ('a' adds AM/PM)
 */
export function formatClock(d, format = 'HH:mm') {
	const p2 = (n) => String(n).padStart(2, '0')
	const H = d.getHours()
	const h12 = H % 12 || 12
	const m = p2(d.getMinutes())
	const s = p2(d.getSeconds())
	switch (format) {
		case 'HH:mm:ss':
			return `${p2(H)}:${m}:${s}`
		case 'h:mm':
			return `${h12}:${m}`
		case 'h:mm:ss':
			return `${h12}:${m}:${s}`
		case 'h:mm a':
			return `${h12}:${m}${H < 12 ? 'AM' : 'PM'}`
		case 'HH:mm':
		default:
			return `${p2(H)}:${m}`
	}
}
