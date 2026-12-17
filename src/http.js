// Small fetch wrapper shared by both drivers (Node 22 has fetch built in).

export class HttpError extends Error {
	constructor(status, message, body) {
		super(message)
		this.status = status
		this.body = body
	}
}

/**
 * @param {{host: string, port?: number, user?: string, pass?: string}} target
 * @param {string} method
 * @param {string} path  must start with '/'
 * @param {any} [body]   objects are sent as JSON, strings as-is
 * @param {{timeoutMs?: number, contentType?: string}} [opts]
 */
export async function request(target, method, path, body, opts = {}) {
	const port = Number(target.port) || 80
	const url = `http://${target.host}${port === 80 ? '' : `:${port}`}${path}`

	const headers = {}
	if (target.user) {
		headers['Authorization'] = 'Basic ' + Buffer.from(`${target.user}:${target.pass ?? ''}`).toString('base64')
	}

	let payload
	if (body !== undefined && body !== null) {
		if (typeof body === 'string') {
			payload = body
			headers['Content-Type'] = opts.contentType ?? 'text/plain'
		} else {
			payload = JSON.stringify(body)
			headers['Content-Type'] = 'application/json'
		}
	}

	const res = await fetch(url, {
		method,
		headers,
		body: payload,
		signal: AbortSignal.timeout(opts.timeoutMs ?? 3000),
		// The stock TC002 answers unknown paths with a 301 to its web UI: never follow it
		redirect: 'manual',
	})

	const text = await res.text()
	let data = text
	try {
		data = text ? JSON.parse(text) : null
	} catch {
		// not JSON, keep the text
	}

	if (!res.ok) {
		const msg = data?.error?.message ?? data?.message ?? (typeof data === 'string' && data ? data : res.statusText)
		const field = data?.error?.field ? ` (field: ${data.error.field})` : ''
		throw new HttpError(res.status, `HTTP ${res.status} ${method} ${path}: ${msg}${field}`, data)
	}
	return data
}
