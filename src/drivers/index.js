import { AwtrixNgDriver } from './awtrixng.js'
import { Tc002StockDriver } from './tc002stock.js'
import { request } from '../http.js'

/**
 * Pick the driver from config, or detect it: AWTRIX NG answers /api/v1/version
 * (401 still means NG, just with auth on), the stock TC002 answers /getBase.
 */
export async function createDriver(firmware, target) {
	if (firmware === 'awtrixng') return new AwtrixNgDriver(target)
	if (firmware === 'tc002stock') return new Tc002StockDriver(target)

	try {
		const v = await request(target, 'GET', '/api/v1/version', undefined, { timeoutMs: 2500 })
		if (typeof v?.version === 'string') return new AwtrixNgDriver(target)
	} catch (e) {
		if (e.status === 401) return new AwtrixNgDriver(target)
	}
	try {
		const b = await request(target, 'GET', '/getBase', undefined, { timeoutMs: 2500 })
		if (b && typeof b === 'object' && ('mac' in b || 'appVer' in b)) return new Tc002StockDriver(target)
	} catch {
		// fall through
	}
	return null
}

export { AwtrixNgDriver, Tc002StockDriver }
