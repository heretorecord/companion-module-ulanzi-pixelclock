import { Regex } from '@companion-module/base'

export const DEFAULTS = {
	host: '',
	port: 80,
	firmware: '', // the user chooses; 'auto' is only kept for connections made before
	user: '',
	pass: '',
	pollInterval: 5,
	liveRefresh: 250,
	timerApp: 'companiontimer',
	textApp: 'companiontext',
	messageApp: 'companionmsg',
	returnApp: 'tools:1',
	companionUrl: '',
}

export const FIRMWARE_LABEL = {
	awtrixng: 'AWTRIX NG',
	tc002stock: 'the Ulanzi stock firmware',
}

const ng = (o) => o.firmware === 'awtrixng'
const stock = (o) => o.firmware === 'tc002stock'
// Companion's UI runs each isVisible on its own (it is sent as source text), so each
// one must be self-contained: no calls to other functions in this file.
const chosen = (o) => o.firmware === 'awtrixng' || o.firmware === 'tc002stock'

export function getConfigFields() {
	return [
		{
			type: 'dropdown',
			id: 'firmware',
			label: 'Firmware on the clock',
			width: 12,
			default: DEFAULTS.firmware,
			choices: [
				{ id: '', label: 'Choose…' },
				{ id: 'awtrixng', label: 'AWTRIX NG (TC001 or TC002)' },
				{ id: 'tc002stock', label: 'Ulanzi stock firmware (TC002)' },
			],
		},
		{
			type: 'static-text',
			id: 'infoChoose',
			width: 12,
			label: '',
			value: 'Choose the firmware your clock runs. The settings for it appear below.',
			isVisible: (o) => o.firmware !== 'awtrixng' && o.firmware !== 'tc002stock',
		},
		{
			type: 'static-text',
			id: 'infoStock',
			width: 12,
			label: '',
			value:
				'The stock firmware has fewer features than AWTRIX NG: no notifications (messages use their own app), no indicators, sound or blinking, and ASCII text only.',
			isVisible: stock,
		},

		// ---- Connection
		{
			type: 'textinput',
			id: 'host',
			label: 'Clock IP address or hostname',
			width: 8,
			default: DEFAULTS.host,
			regex: Regex.HOSTNAME,
			isVisible: chosen,
		},
		{
			type: 'number',
			id: 'port',
			label: 'HTTP port',
			width: 4,
			min: 1,
			max: 65535,
			default: DEFAULTS.port,
			isVisible: chosen,
		},
		{
			type: 'textinput',
			id: 'user',
			label: 'Username (only if HTTP auth is on)',
			width: 6,
			default: DEFAULTS.user,
			isVisible: ng,
		},
		{
			type: 'secret-text',
			id: 'pass',
			label: 'Password',
			width: 6,
			default: DEFAULTS.pass,
			isVisible: ng,
		},
		{
			type: 'number',
			id: 'pollInterval',
			label: 'Status poll interval (seconds)',
			width: 6,
			min: 1,
			max: 60,
			default: DEFAULTS.pollInterval,
			isVisible: chosen,
		},
		{
			type: 'number',
			id: 'liveRefresh',
			label: 'Live text refresh (ms)',
			tooltip: 'How often live text is re-evaluated. Only changes are sent to the clock.',
			width: 6,
			min: 100,
			max: 5000,
			default: DEFAULTS.liveRefresh,
			isVisible: chosen,
		},
		{
			type: 'textinput',
			id: 'companionUrl',
			label: 'Companion address for clock button events',
			tooltip:
				'e.g. http://192.168.1.10:8000, the address the clock can reach Companion on. Use the "Enable button events" action to register it on the clock.',
			width: 12,
			default: DEFAULTS.companionUrl,
			isVisible: ng,
		},

		// ---- App names
		{
			type: 'static-text',
			id: 'advanced',
			width: 12,
			label: 'App names',
			value: 'Names of the apps this module creates on the clock (letters, numbers, - and _ only).',
			isVisible: chosen,
		},
		{
			type: 'textinput',
			id: 'timerApp',
			label: 'Generic Timer app',
			width: 6,
			default: DEFAULTS.timerApp,
			isVisible: chosen,
		},
		{
			type: 'textinput',
			id: 'textApp',
			label: 'Text app',
			width: 6,
			default: DEFAULTS.textApp,
			isVisible: chosen,
		},
		{
			type: 'textinput',
			id: 'messageApp',
			label: 'Message app',
			width: 6,
			default: DEFAULTS.messageApp,
			isVisible: stock,
		},
		{
			type: 'textinput',
			id: 'returnApp',
			label: 'Return to after a message',
			tooltip:
				'Used when nothing of this module was on screen before the message. A custom app name, or a built-in as type:index, e.g. tools:1 for the clock.',
			width: 6,
			default: DEFAULTS.returnApp,
			isVisible: stock,
		},
	]
}
