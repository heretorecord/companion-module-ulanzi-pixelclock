export function getVariables(caps) {
	const vars = [
		{ variableId: 'firmware', name: 'Firmware type' },
		{ variableId: 'version', name: 'Firmware version' },
		{ variableId: 'board', name: 'Clock model' },
		{ variableId: 'ip', name: 'IP address' },
		{ variableId: 'mac', name: 'MAC address' },
		{ variableId: 'hostname', name: 'Hostname / serial' },

		{ variableId: 'timer_display', name: 'Generic Timer: display text' },
		{ variableId: 'timer_state', name: 'Generic Timer: state (running / paused / stopped)' },
		{ variableId: 'timer_level', name: 'Generic Timer: level (normal / warning / critical / overtime)' },
		{ variableId: 'timer_mode', name: 'Generic Timer: mode (down / up)' },
		{ variableId: 'timer_remaining_s', name: 'Generic Timer: seconds left (negative in overtime)' },
		{ variableId: 'timer_elapsed_s', name: 'Generic Timer: seconds elapsed' },

		{ variableId: 'speaker_display', name: 'Speaker Timer: display text (04:58, +00:12 when over)' },
		{ variableId: 'speaker_level', name: 'Speaker Timer: level (normal / warning / critical / overtime)' },
		{ variableId: 'speaker_duration_ms', name: 'Speaker Timer: duration (ms)' },
		{ variableId: 'speaker_elapsed_ms', name: 'Speaker Timer: elapsed (ms, past the duration when over)' },
		{ variableId: 'speaker_remaining_ms', name: 'Speaker Timer: time left (ms, negative when over)' },

		{ variableId: 'live_text', name: 'Live text: last text sent' },
		{ variableId: 'live_level', name: 'Live text: level' },
	]

	if (caps.currentApp) vars.push({ variableId: 'current_app', name: 'App on screen' })
	if (caps.power) {
		vars.push(
			{ variableId: 'power', name: 'Display power (on / off)' },
			{ variableId: 'brightness', name: 'Brightness (0-255)' },
			{ variableId: 'wifi_rssi', name: 'Wi-Fi signal (dBm)' },
			{ variableId: 'battery', name: 'Battery (%)' },
		)
	}
	if (caps.buttonCallback) {
		vars.push(
			{ variableId: 'callback_url', name: 'Button event URL the clock is given' },
			{ variableId: 'last_button', name: 'Last button pressed' },
			{ variableId: 'button_left', name: 'Left button held (1/0)' },
			{ variableId: 'button_middle', name: 'Middle button held (1/0)' },
			{ variableId: 'button_right', name: 'Right button held (1/0)' },
			{ variableId: 'button_knob', name: 'Knob held (1/0, TC002)' },
			{ variableId: 'last_knob_turn', name: 'Last knob turn in clicks (TC002)' },
			{ variableId: 'knob_total', name: 'Knob position, sum of all turns (TC002)' },
		)
	}
	return vars
}
