// node --import ./test/instance/register.js : resolve @companion-module/base to the fake.
// eslint-disable-next-line n/no-unsupported-features/node-builtins -- test-only loader hook
import { register } from 'node:module'

register(
	'data:text/javascript,' +
		encodeURIComponent(`
const fake = ${JSON.stringify(new URL('./fake-base.js', import.meta.url).href)};
export async function resolve(specifier, context, next) {
	if (specifier === '@companion-module/base') return { url: fake, shortCircuit: true };
	return next(specifier, context);
}`),
)
