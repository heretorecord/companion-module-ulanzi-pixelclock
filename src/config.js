import { Regex } from '@companion-module/base'

export const DEFAULTS = {
	host: '',
	port: 80,
	firmware: 'auto',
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

export function getConfigFields() {
	return [
		{
			type: 'static-text',
			id: 'info',
			width: 12,
			label: 'Information',
			value:
				'Works with the Ulanzi TC001 and TC002 running <b>AWTRIX NG</b>, and with the TC002 on its <b>stock Ulanzi firmware</b>. ' +
				'The stock TC002 firmware has fewer features: no notifications, indicators, sound or blinking, and ASCII text only.',
		},
		{
			type: 'textinput',
			id: 'host',
			label: 'Clock IP address or hostname',
			width: 8,
			default: DEFAULTS.host,
			regex: Regex.HOSTNAME,
		},
		{
			type: 'number',
			id: 'port',
			label: 'HTTP port',
			width: 4,
			min: 1,
			max: 65535,
			default: DEFAULTS.port,
		},
		{
			type: 'dropdown',
			id: 'firmware',
			label: 'Firmware',
			width: 6,
			default: DEFAULTS.firmware,
			choices: [
				{ id: 'auto', label: 'Detect automatically' },
				{ id: 'awtrixng', label: 'AWTRIX NG (TC001 / TC002)' },
				{ id: 'tc002stock', label: 'Ulanzi stock firmware (TC002)' },
			],
		},
		{
			type: 'number',
			id: 'pollInterval',
			label: 'Status poll interval (seconds)',
			width: 6,
			min: 1,
			max: 60,
			default: DEFAULTS.pollInterval,
		},
		{
			type: 'textinput',
			id: 'user',
			label: 'Username (AWTRIX NG, only if HTTP auth is enabled)',
			width: 6,
			default: DEFAULTS.user,
		},
		{
			type: 'secret-text',
			id: 'pass',
			label: 'Password',
			width: 6,
			default: DEFAULTS.pass,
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
		},
		{
			type: 'textinput',
			id: 'companionUrl',
			label: 'Companion address for clock button events (AWTRIX NG)',
			tooltip:
				'e.g. http://192.168.1.10:8000 — the address the clock can reach Companion on. Use the "Enable button events" action to register it on the clock.',
			width: 6,
			default: DEFAULTS.companionUrl,
		},
		{
			type: 'static-text',
			id: 'advanced',
			width: 12,
			label: 'App names',
			value: 'Names of the apps this module creates on the clock (letters, numbers, - and _ only).',
		},
		{
			type: 'textinput',
			id: 'timerApp',
			label: 'Generic Timer app',
			width: 4,
			default: DEFAULTS.timerApp,
		},
		{
			type: 'textinput',
			id: 'textApp',
			label: 'Text app',
			width: 4,
			default: DEFAULTS.textApp,
		},
		{
			type: 'textinput',
			id: 'messageApp',
			label: 'Message app (stock TC002)',
			width: 4,
			default: DEFAULTS.messageApp,
		},
		{
			type: 'textinput',
			id: 'returnApp',
			label: 'Return to after a message (stock TC002)',
			tooltip: 'A custom app name, or a built-in as type:index, e.g. tools:1 for the clock.',
			width: 6,
			default: DEFAULTS.returnApp,
		},
	]
}
