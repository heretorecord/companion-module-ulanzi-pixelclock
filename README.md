# companion-module-ulanzi-pixelclock

[Bitfocus Companion](https://bitfocus.io/companion) module for the Ulanzi TC001 and TC002 pixel clocks: stage timer, live text from Companion variables (Rundown Studio and Stagetimer.io built in), messages, tally indicators and display control.

Works with **AWTRIX NG** on the TC001 and TC002, and with the **stock Ulanzi firmware** on the TC002.
See [HELP.md](./companion/HELP.md) for what each firmware supports.

## Development

```sh
yarn install
yarn test        # unit, driver and full-instance tests against mock clocks
yarn lint
yarn package     # builds ulanzi-pixelclock-x.y.z.tgz
```

### No hardware? Use the mock clock

```sh
yarn mock --ng              # AWTRIX NG, TC001 (32x8)
yarn mock --ng --tc002      # AWTRIX NG, TC002 (52x16)
yarn mock --stock           # Ulanzi stock TC002
yarn mock --ng --port 8081  # another port
```

Point a Companion connection at `127.0.0.1` with the mock's port. Every request is logged to the terminal.

### Layout

| Path                        | What                                                                 |
| --------------------------- | -------------------------------------------------------------------- |
| `main.js`                   | Instance: connection, polling, timer loop, live text, button webhook |
| `src/drivers/awtrixng.js`   | AWTRIX NG HTTP API (`/api/v1/...`)                                   |
| `src/drivers/tc002stock.js` | Ulanzi stock TC002 HTTP API                                          |
| `src/timer.js`              | Stage timer engine                                                   |
| `src/live.js`               | Variable-driven live text with colour thresholds                     |
| `src/screen.js`             | Push queue: one request in flight per app, newest content wins       |
| `test/instance/`            | Runs the real `main.js` with a fake `@companion-module/base`         |

### API references

- AWTRIX NG: <https://blueforcer.github.io/awtrix-ng/> ([OpenAPI](https://github.com/Blueforcer/awtrix-ng/blob/main/docs/api/openapi.yaml))
- TC002 stock: <https://github.com/UlanziTechnology/Ulanzi-U-Clock-TC002/tree/main/protocol>
