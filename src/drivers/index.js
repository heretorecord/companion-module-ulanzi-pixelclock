import { AwtrixNgDriver } from './awtrixng.js'
import { Tc002StockDriver } from './tc002stock.js'
import { request } from '../http.js'

/** The driver for the firmware the user chose, or null for an unknown one. */
export function createDriver(firmware, target) {
	if (firmware === 'awtrixng') return new AwtrixNgDriver(target)
	if (firmware === 'tc002stock') return new Tc002StockDriver(target)
	return null
}

/**
 * Which firmware answers at this address: AWTRIX NG answers /api/v1/version (401 still
 * means NG, just with auth on), the stock TC002 answers /getBase. Null if neither.
 * @returns {Promise<'awtrixng'|'tc002stock'|null>}
 */
export async function detectFirmware(target) {
	try {
		const v = await request(target, 'GET', '/api/v1/version', undefined, { timeoutMs: 2500 })
		if (typeof v?.version === 'string') return 'awtrixng'
	} catch (e) {
		if (e.status === 401) return 'awtrixng'
	}
	try {
		const b = await request(target, 'GET', '/getBase', undefined, { timeoutMs: 2500 })
		if (b && typeof b === 'object' && ('mac' in b || 'appVer' in b)) return 'tc002stock'
	} catch {
		// fall through
	}
	return null
}

export { AwtrixNgDriver, Tc002StockDriver }
