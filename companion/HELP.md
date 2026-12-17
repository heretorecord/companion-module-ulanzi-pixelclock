## Ulanzi Pixel Clock (TC001 / TC002)

Turn an Ulanzi pixel clock into a Generic Timer, Speaker Timer, confidence monitor and message display.

### Supported clocks and firmware

| Clock | Firmware                                             | Support                                                 |
| ----- | ---------------------------------------------------- | ------------------------------------------------------- |
| TC001 | [AWTRIX NG](https://blueforcer.github.io/awtrix-ng/) | Full                                                    |
| TC002 | AWTRIX NG                                            | Full, plus knob events                                  |
| TC002 | Ulanzi stock firmware (V1.1.0 or newer)              | Basic: timer, text, messages, brightness, app switching |
| TC001 | Ulanzi stock firmware                                | Not supported (no local API). Flash AWTRIX NG.          |

AWTRIX 3 is discontinued and its API differs from AWTRIX NG, so it is not supported.

### Setup

1. Put the clock on the same network as Companion and note its IP address.
   - AWTRIX NG shows it when it starts, or open `http://awtrixng-xxxxxx.local`.
   - Stock TC002: Ulanzi Studio's device page, or your router's DHCP list.
2. Add this connection and pick **Firmware on the clock** first: AWTRIX NG or Ulanzi stock firmware (TC002 only). The rest of the settings appear once you've chosen, showing only what that firmware uses.
3. Enter the IP address.
4. AWTRIX NG only: if you turned on HTTP authentication on the clock, enter the username and password.

If you pick the wrong firmware, the connection status says which firmware the clock actually runs. Connections made with older versions that were set to detect automatically check once and save the answer.

### Generic Timer

The timer runs inside Companion and is drawn on the clock, so it works the same on both firmwares.

- **Generic Timer: Start**: count down from a duration (`5:00`, `1:30:00`, `90`, `10m`) or count up.
- **Generic Timer: Load**: set it up paused so `10:00` is on screen, then start it on cue.
- **Generic Timer: Pause / Resume / Reset**, **Add / remove time**, **Stop**.
- **Generic Timer: Appearance and warnings**: format, the warning and critical thresholds and their colours, overtime colour, optional blinking in overtime (AWTRIX NG, off by default), a progress bar (a simple bar, or a 2-pixel blue → red gradient with five squares for the last five seconds), text before the time, and a sound at zero (AWTRIX NG).

Variables: `timer_display`, `timer_state`, `timer_level`, `timer_remaining_s`, `timer_elapsed_s`.
Feedbacks: timer state and warning level, so your buttons change colour with the clock.

### Button colours

The presets follow one rule: each section has its own dark colour (teal Clock, grey Display, blue Generic Timer, amber Messages, purple Speaker Timer), and a button lights up in the brighter version of that colour while what it shows is on the clock. Text is always white. Tally buttons are the one exception: they light up red or green, like the tally itself.

Build your own with the **Showing on the clock** feedback: the Generic Timer, the Speaker Timer, the time of day (12 or 24 hour), a message (by text), live text or any app by name. Companion only knows what it put on the clock. On the stock TC002, changing apps with the clock's own buttons isn't seen. AWTRIX NG reports its current app, so that is.

On the stock TC002 a message now returns to whatever was on screen before it, such as the timer, instead of the clock face.

### Speaker Timer

**Speaker Timer: Show on the clock** shows the time left from a **duration** and either the **elapsed** time or the **time left** (pick which with "That value is"). A time left that is negative, or starts with +, counts as over. Type them in (`5:00`, `1:30:00`, `300` seconds) or use variables from any module. Pick milliseconds if your variables are in ms.

- The time is white, orange from the yellow wrap-up (default 60 s), red from the red wrap-up (default 15 s), then red `+00:01`, `+00:02` once over.
- A bar along the bottom empties from left to right: green, orange, red. The elapsed part stays as a very dim grey, and the whole bar turns red once over.

The **Speaker Timer** presets work out of the box: elapsed comes from this module's own timer, which **START**, **PAUSE / RESUME** and **RESET** control without showing it. To follow another app instead, edit the SPEAKER TIMER button and put its variables in Duration and Elapsed. **HIDE** takes it off the clock; the time keeps counting, so pressing SPEAKER TIMER again shows it where it is now.

Variables while a Speaker Timer is on the clock (empty otherwise):

- `speaker_display`: the time as shown, e.g. `04:59` or `+00:12`
- `speaker_level`: `normal`, `warning` (yellow wrap-up), `critical` (red wrap-up) or `overtime`
- `speaker_duration_ms`, `speaker_elapsed_ms`, `speaker_remaining_ms`: in milliseconds; remaining is negative once over

### Time of day

**Clock: Show time of day** shows the time from the Companion computer's clock, in 24 or 12 hour format, with or without seconds, in your colour.
Presets: **Clock → TIME OF DAY 24H / 12H**. Hide it with **HIDE** (or _Text: Hide live text_).
It uses the text app, so it takes turns with live text and the Speaker Timer rather than running alongside them.

### Live text from any variable

**Text: Live text** keeps the clock in sync with any Companion variables, for example
`$(internal:time_hms)`. You can colour it by a numeric value with thresholds. The text is checked
every _Live text refresh_ ms (connection config), and only changes are sent to the clock.

### Messages

**Message: Show a message** shows a message for a set time.

- AWTRIX NG: a real notification over the current app, with blink, sound, "show even when the display is off" and named messages you can hide one by one.
- Stock TC002: the message is shown in its own app, then the clock goes back to the app set in _Return to after a message_ (default `tools:1`, the clock face).

### Tally (AWTRIX NG)

**Tally: Corner indicator** controls the three small lights on the right edge of the display
(1 top, 2 middle, 3 bottom), steady, blinking or breathing.

### Clock buttons in Companion (AWTRIX NG)

1. In the connection config, enter the address the clock can reach Companion on, e.g. `http://192.168.1.10:8000`.
2. Run the action **Advanced: Enable / disable clock button events** once.

The clock's buttons (and the knob on the TC002) then update the `button_*`, `last_button`, `last_knob_turn` and `knob_total` variables and the _Clock button held down_ feedback. Use them in triggers, for example to start the timer from the clock's middle button.
To stop the buttons also changing apps on the clock, turn on _Block buttons_ (`blockNavigation`) in the AWTRIX NG settings.

### Keeping the timer on screen

- AWTRIX NG: the timer and text apps stay on screen until you change app. To stop the clock rotating through its own apps, use **Display: Automatic app rotation → off**.
- Stock TC002: use **Display: Built-in app carousel → 0** so the built-in apps do not take over.

### Stock TC002 limitations

Text is ASCII only (accents are removed and other characters dropped), with font height 5 (small) or 10 (large).
There is no blinking, background colour, sound, indicators, power control or current-app readback.

### App names

The module creates its own apps on the clock: `companiontimer`, `companiontext` and `companionmsg` (stock TC002 messages).
You can rename them in the connection config. Use **Text: Show text** or the live text actions with a different
_App name_ to keep several screens.
