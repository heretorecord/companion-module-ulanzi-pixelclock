// A fake clock for developing without hardware.
//   node test/mock-clock.js --ng    [--port 8080] [--tc002]   AWTRIX NG (TC001, or TC002 with --tc002)
//   node test/mock-clock.js --stock [--port 8080]             Ulanzi stock TC002 firmware
// Point the Companion connection at 127.0.0.1 and the chosen port.
// Every request is logged; GET /__requests returns the log as JSON.
import http from 'node:http'

export function createMockClock({ flavour = 'ng', board = 'esp32', quiet = false } = {}) {
	const state = {
		requests: [],
		pushed: {},
		currentApp: 'Time',
		power: true,
		brightness: 120,
		indicators: [
			{ on: false, color: '#000000', blinkMs: 0, fadeMs: 0 },
			{ on: false, color: '#000000', blinkMs: 0, fadeMs: 0 },
			{ on: false, color: '#000000', blinkMs: 0, fadeMs: 0 },
		],
		settings: { brightness: 120, autoBrightness: false, autoTransition: true },
		system: { buttonCallback: '' },
		notifications: [],
		custom: {},
	}

	const server = http.createServer((req, res) => {
		let raw = ''
		req.on('data', (c) => (raw += c))
		req.on('end', () => {
			const url = new URL(req.url, 'http://x')
			let body = raw
			try {
				body = raw ? JSON.parse(raw) : undefined
			} catch {
				// keep raw
			}
			if (url.pathname !== '/__requests') {
				state.requests.push({ method: req.method, path: url.pathname + url.search, body })
				if (!quiet) console.log(req.method, url.pathname + url.search, raw)
			}

			const send = (status, data) => {
				res.writeHead(status, { 'Content-Type': 'application/json' })
				res.end(JSON.stringify(data))
			}
			const ok = () => send(200, { ok: true })

			if (url.pathname === '/__requests') return send(200, state.requests)
			const route = `${req.method} ${url.pathname}`

			if (flavour === 'ng') {
				const pushed = /^\/api\/v1\/apps\/pushed\/([A-Za-z0-9_-]{1,32})$/.exec(url.pathname)
				const app = /^\/api\/v1\/apps\/([A-Za-z0-9_-]{1,32})$/.exec(url.pathname)
				const ind = /^\/api\/v1\/indicators\/([1-3])$/.exec(url.pathname)
				const notif = /^\/api\/v1\/notifications\/(.+)$/.exec(url.pathname)

				if (route === 'GET /api/v1/version') return send(200, { version: '1.3.0' })
				if (route === 'GET /api/v1/device')
					return send(200, {
						version: '1.3.0',
						boardType: board === 'tc002' ? 'tc002' : 'awtrixng',
						ipAddress: '127.0.0.1',
						macAddress: 'A4:CF:12:0B:3C:7D',
						hostname: 'awtrixng-0b3c7d',
						wifiRssi: -52,
						batteryPercent: 88,
						brightness: state.settings.brightness,
						matrixPower: state.power,
						currentApp: state.currentApp,
						indicators: state.indicators,
					})
				if (pushed && req.method === 'PUT') {
					if (!body || typeof body !== 'object' || Object.keys(body).length === 0)
						return send(422, { error: { code: 'validationFailed', message: 'body required' } })
					state.pushed[pushed[1]] = body
					return ok()
				}
				if (app && req.method === 'DELETE') {
					delete state.pushed[app[1]]
					return ok()
				}
				if (route === 'PUT /api/v1/apps/active') {
					state.currentApp = body.name
					return ok()
				}
				if (route === 'POST /api/v1/apps/next' || route === 'POST /api/v1/apps/previous') return ok()
				if (route === 'POST /api/v1/notifications') {
					state.notifications.push(body)
					return ok()
				}
				if (notif && req.method === 'DELETE') return ok()
				if (route === 'PATCH /api/v1/settings') {
					Object.assign(state.settings, body)
					return send(200, state.settings)
				}
				if (route === 'PATCH /api/v1/display') {
					if (typeof body.power === 'boolean') state.power = body.power
					return ok()
				}
				if (ind && req.method === 'PUT') {
					state.indicators[ind[1] - 1] = {
						on: !!body.color,
						color: body.color,
						blinkMs: body.blinkMs ?? 0,
						fadeMs: body.fadeMs ?? 0,
					}
					return ok()
				}
				if (ind && req.method === 'DELETE') {
					state.indicators[ind[1] - 1].on = false
					return ok()
				}
				if (route === 'PUT /api/v1/system') {
					Object.assign(state.system, body)
					return ok()
				}
				if (url.pathname.startsWith('/api/v1/')) return ok()
				return send(404, { error: { code: 'notFound', message: 'unknown route' } })
			}

			// stock TC002
			if (route === 'GET /getBase')
				return send(200, {
					devSn: 'TC002MOCK',
					ssid: 'Mock',
					ip: '127.0.0.1',
					mac: 'a1b2c3d4e5f6',
					mcuVer: 'V0.0.1',
					appVer: 'V1.4.0',
				})
			if (route === 'POST /api/custom') {
				const name = url.searchParams.get('name')
				if (!body || Object.keys(body).length === 0) delete state.custom[name]
				else state.custom[name] = body
				return send(200, { code: 200, message: 'ok' })
			}
			if (route === 'POST /api/switchDiyApp') {
				const name = url.searchParams.get('name')
				if (!state.custom[name]) return send(404, { code: 404, message: 'app not found' })
				state.currentApp = name
				return send(200, { code: 200, message: 'ok' })
			}
			if (route === 'POST /switchApp') return send(200, { code: 200, message: 'app switched', data: body })
			if (route === 'POST /keyEvent') return send(200, { code: 200, message: 'event accepted' })
			if (route === 'POST /setConfig') return send(200, { code: 200, message: 'Settings saved successfully' })
			// Like the real TC002 (appVer 2.0.4): unknown paths redirect to the web UI
			res.writeHead(301, { Location: '/settings/general' })
			return res.end()
		})
	})

	return { server, state }
}

if (import.meta.url === `file://${process.argv[1]}`) {
	const args = process.argv.slice(2)
	const flavour = args.includes('--stock') ? 'stock' : 'ng'
	const board = args.includes('--tc002') || flavour === 'stock' ? 'tc002' : 'esp32'
	const portIdx = args.indexOf('--port')
	const port = portIdx >= 0 ? Number(args[portIdx + 1]) : 8080
	const { server } = createMockClock({ flavour, board })
	server.listen(port, () =>
		console.log(`Mock ${flavour === 'ng' ? `AWTRIX NG (${board})` : 'TC002 stock'} clock on http://127.0.0.1:${port}`),
	)
}
