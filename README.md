# Viessmann vcontrold for Gladys Assistant

Reads a **Viessmann boiler** in local, without the Viessmann cloud, through
[vcontrold](https://github.com/openv/vcontrold) (openv project) and an
**Optolink** adapter, and brings it into [Gladys Assistant](https://gladysassistant.com).

> **Developed without the hardware: feedback welcome.** Tested against a real
> vcontrold built from its sources and talking to the boiler simulator of the
> openv project, not against a boiler.

For the Viessmann **cloud** (ViCare API), see
[`bertrandda/gladys-viessmann`](https://github.com/bertrandda/gladys-viessmann):
this integration is the local way, with no account and no cloud.

## Features

- One device, the boiler: outdoor, boiler, supply and hot water temperatures,
  burner on/off, burner hours and starts, operating mode, hot water and room
  setpoints, found under their usual `vito.xml` names.
- Any other read command of your `vito.xml` as an extra feature, typed by its
  first answer (temperature, hours, counter, text).
- Setpoints writable from Gladys once allowed (off by default), within safe
  bounds: hot water 10 to 60 °C, room 10 to 30 °C; every write is read back.
- Dashboard widget **Boiler**: temperatures, burner, mode, setpoints, hot water
  setpoint −1 / +1 °C.
- Scene triggers **Boiler unreachable** (vcontrold or Optolink) and **Boiler
  readable again**; scene action **Read a boiler value** (any read command,
  its value for the next actions).
- Actions **Test the connection** and **List the commands**.
- Texts in English, French, German and Spanish.

## Requirements

- A Viessmann boiler with a Vitotronic controller and an Optolink adapter.
- vcontrold running with the `vcontrold.xml` / `vito.xml` of the boiler,
  reachable from Gladys on TCP port 3002.
- Gladys 5.1 or later.

## Installation

In Gladys: **Integrations → Install from GitHub**, address
`https://github.com/guim31/gladys-vcontrold`. Then enter the address of
vcontrold in the **Configuration** tab and add the boiler from the
**Discovery** tab. The full guide is in [`docs/en.md`](docs/en.md)
([fr](docs/fr.md), [de](docs/de.md), [es](docs/es.md)).

## How it works

- Every refresh interval (2 minutes by default), the container opens one TCP
  session with vcontrold, sends the read commands one per line, reads the
  answers up to the `vctrld>` prompt, then says `quit`: vcontrold holds the
  Optolink for the whole session, so sessions are short and never overlap,
  and other clients (vclient, scripts) get their turn.
- At discovery, `commands` lists what the boiler's `vito.xml` offers and
  `device` gives its model; the first known command of each role is kept.
- An `ERR:` answer marks one command as failing; when every command fails,
  the Optolink is the problem, and when vcontrold does not answer, the
  server is. Two failed cycles in a row fire **Boiler unreachable**.
- The device is published with `should_poll: false`: the container polls.

## Limitations

- One vcontrold server, so one boiler, per integration.
- Command names and units come from your `vito.xml`: the usual names of the
  openv examples are recognized, others go through **Extra commands**.
- Only the hot water setpoint and the normal room setpoint of circuit 1 are
  writable.
- Developed without a boiler (see above).

## Development

Node.js 22+, ESM, no build step. The only runtime dependency is
[`@gladysassistant/integration-sdk`](https://github.com/GladysAssistant/integration-sdk-js).

```bash
npm install
npm test              # node --test: fake Gladys (SDK) + fake vcontrold on 127.0.0.1
npm run lint
npm run format:check
npx github:GladysAssistant/integration-store .   # store validator
```

```
index.js                  SDK wiring (src/app.js registers the handlers)
src/app.js                handlers: discovery, setpoints, actions, widget, lifecycle
src/boiler.js             discovery, refresh cycle, writes, triggers, actions
src/poller.js             the container's own refresh timer
src/devices.js            boiler -> Gladys device, features and states
src/roles.js              which vcontrold command plays which role
src/widgets.js            "Boiler" dashboard widget
src/vcontrold/client.js   vcontrold TCP protocol, one session at a time
src/vcontrold/values.js   parsing of commands, device line and values
src/i18n.js               every text, in four languages
src/store.js              JSON file under /data (kinds of the extra commands)
test/                     node --test; fixtures/vcontrold: real vcontrold answers
```

`test/gladys-rules.test.js` checks every discovered device against the
category/type table extracted from the Gladys core.

Releases are made by the **Release** workflow (Actions → Release); never edit
the versions by hand. See [`CLAUDE.md`](CLAUDE.md) for the project rules.

## Credits

- [vcontrold](https://github.com/openv/vcontrold) and the
  [openv](https://github.com/openv/openv/wiki) community (GPL-3.0): the
  protocol is read from `vcontrold.c`, `unit.c` and `prompt.h`, never copied.
  The replies in `test/fixtures/vcontrold/p300-vsim.json` were captured from
  vcontrold built from its sources, with its `xml/300` example files, talking
  to its `vsim` simulator.
- [`bertrandda/gladys-viessmann`](https://github.com/bertrandda/gladys-viessmann)
  for the Viessmann cloud side.
- Cover: the Viessmann logo from
  [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Viessmann-logo.svg)
  (public domain), shown in white.

## Disclaimer

This project is not affiliated with, endorsed or sponsored by Viessmann.
"Viessmann", "Vitotronic" and "Optolink" are trademarks of their owners.

## License

[Apache-2.0](LICENSE).
