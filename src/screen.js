// Coalescing push queue: one request in flight per app, the newest content wins.
// A timer ticking faster than the clock answers never builds a backlog.

export class ScreenQueue {
	/** @param {(app: string, content: object, opts: object) => Promise<void>} send */
	constructor(send, onError) {
		this.send = send
		this.onError = onError
		this.slots = new Map() // app -> { inflight, pending, last }
	}

	/** Push content to an app. Skips identical content unless force is set. */
	push(app, content, opts = {}) {
		const slot = this.slots.get(app) ?? { inflight: false, pending: null, last: null }
		this.slots.set(app, slot)

		const key = JSON.stringify(content)
		if (!opts.force && !opts.switchTo && key === slot.last && !slot.pending) return

		// A pending switch must not be lost when newer content replaces it
		const switchTo = !!opts.switchTo || !!slot.pending?.opts.switchTo
		slot.pending = { content, key, opts: { ...opts, switchTo } }
		if (!slot.inflight) slot.running = this.drain(app, slot)
	}

	/**
	 * Drop anything pending for an app and wait for the request in flight, so a
	 * following delete cannot be overtaken by a late update that re-creates the app.
	 */
	async cancel(app) {
		const slot = this.slots.get(app)
		this.slots.delete(app)
		if (!slot) return
		slot.pending = null
		await slot.running
	}

	async drain(app, slot) {
		while (slot.pending) {
			const { content, key, opts } = slot.pending
			slot.pending = null
			slot.inflight = true
			try {
				await this.send(app, content, opts)
				slot.last = key
			} catch (e) {
				slot.last = null // retry the next update even if unchanged
				this.onError?.(e, app)
			} finally {
				slot.inflight = false
			}
		}
	}

	/** Forget what was sent, e.g. after a reconnect, so the next push goes out. */
	reset(app) {
		if (app) this.slots.delete(app)
		else this.slots.clear()
	}
}
