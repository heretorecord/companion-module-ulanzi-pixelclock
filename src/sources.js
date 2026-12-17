// Show-control apps whose Companion modules this module can follow. Each entry maps our
// generic display (time left, titles, timeline bar) onto that module's variables.

export const SOURCES = {
	rundown: {
		actionId: 'live_rundown',
		name: 'Rundown Studio',
		defaultLabel: 'rundown-studio',
		item: 'cue',
		// currentcue_timeleft_ms is "+213955" in overtime
		overtimeSign: '+',
		leftMs: 'currentcue_timeleft_ms',
		totalMs: 'currentcue_duration_ms',
		state: { variable: 'rundown_state', running: 'Running' },
		texts: {
			timeelapsed_mmss: { label: 'Current cue: time elapsed (mm:ss)', variable: 'currentcue_timeelapsed_mmss' },
			title: { label: 'Current cue: title', variable: 'currentcue_title', scroll: true },
			next_title: { label: 'Next cue: title', variable: 'nextcue_title', scroll: true },
			timeofday: { label: 'Time of day', variable: 'timeofday' },
		},
	},
	stagetimer: {
		actionId: 'live_stagetimer',
		name: 'Stagetimer.io',
		defaultBar: 'wrapup',
		defaultLabel: 'stagetimer',
		item: 'timer',
		// currentTimerRemainingAsMs is a plain number, negative in overtime, rounded up to whole seconds
		overtimeSign: '-',
		leftMs: 'currentTimerRemainingAsMs',
		totalMs: 'currentTimerDurationAsMs',
		state: { variable: 'running', running: 'true' },
		texts: {
			title: { label: 'Current timer: name', variable: 'currentTimerName', scroll: true },
			next_title: { label: 'Next timer: name', variable: 'nextTimerName', scroll: true },
			message: { label: 'Current message', variable: 'currentMessageText', scroll: true },
			timeofday: { label: 'Time of day', variable: 'timeOfDay' },
		},
	},
}
