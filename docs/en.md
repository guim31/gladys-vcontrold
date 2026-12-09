# Viessmann vcontrold

Reads your **Viessmann boiler** in local, without the Viessmann cloud, through
[vcontrold](https://github.com/openv/vcontrold) (openv project) and an **Optolink** adapter: outdoor, boiler, supply
and hot water temperatures, burner state, hours and starts, operating mode, hot water and room setpoints. The setpoints
can be changed from Gladys once you allow it. Any other read command of your `vito.xml` can be added.

> **Developed without the hardware: feedback welcome.** The integration was tested against a real vcontrold, built from
> its sources and talking to the boiler simulator of the openv project, not against a boiler. If something is missing or
> wrong with yours, open an issue on GitHub.
>
> This integration is not affiliated with Viessmann. For the Viessmann cloud (ViCare), see the `gladys-viessmann`
> integration instead.

## Requirements

- A Viessmann boiler with a Vitotronic controller and its **Optolink** port (the infrared port of the front panel).
- An **Optolink adapter** (USB or serial) on a computer near the boiler, often a Raspberry Pi.
- **vcontrold** installed and running on that computer, with the `vcontrold.xml` and `vito.xml` of your boiler (device
  ID, commands). The [openv wiki](https://github.com/openv/openv/wiki) explains the setup.
- Gladys **5.1** or later, on a machine that reaches the vcontrold computer on TCP port 3002.

Check vcontrold first, from any computer of the network: `telnet <address> 3002`, then type `getTempA`. A temperature
such as `12.500000 Grad Celsius` means everything is ready. By default vcontrold listens on every interface; if your
`vcontrold.xml` has `<listen>localhost</listen>`, remove it (or put the address of the network card) so that Gladys can
connect.

## Configuration

1. Install the integration (Integrations → Install from GitHub, address
   `https://github.com/guim31/gladys-vcontrold`).
2. In its **Configuration** tab, fill in:
   - **vcontrold address**: IP address or host name of the computer running vcontrold;
   - **Port**: 3002, unless your `vcontrold.xml` says otherwise;
   - **Refresh interval**: 2 minutes by default (1 to 60);
   - **Read the usual values**: on by default (see the table below);
   - **Extra commands**: other read commands of your `vito.xml`, separated by commas (`getTempAbgas, getVolStrom`);
   - **Allow changing the setpoints**: off by default;
   - **Language of names and texts**: French by default.
3. Press **Test the connection**: the answer gives the boiler model, the number of read commands and the outdoor
   temperature. **List the commands** shows the read commands of your boiler (all of them in the logs of the
   integration).
4. In the **Discovery** tab, add the boiler to Gladys.

## Devices

One device, the boiler, named after the model vcontrold reports (`Viessmann V200KW2`). Each feature exists only if
your `vito.xml` has one of its commands, tried in this order:

| Feature               | vcontrold commands                                                       | Gladys type              |
| --------------------- | ------------------------------------------------------------------------ | ------------------------ |
| Outdoor temperature   | `getTempA`, `getTempAtp`, `getTempAged`                                  | Temperature (°C)         |
| Boiler temperature    | `getTempKist`, `getTempKtp`                                              | Temperature (°C)         |
| Supply temperature    | `getTempVListM1`, `getTempVListM2`, `getTempVList`                       | Temperature (°C)         |
| Hot water temperature | `getTempWWist`, `getTempStp`                                             | Temperature (°C)         |
| Burner                | `getBrennerStatus`                                                       | On/off (above 0 is on)   |
| Burner hours          | `getBrennerStunden1`, `getBrennerStunden`                                | Duration (hours)         |
| Burner starts         | `getBrennerStarts`                                                       | Counter                  |
| Operating mode        | `getBetriebArtM1`, `getBetriebArt`, `getBetriebsart`, `getBetriebsArtM1` | Text                     |
| Hot water setpoint    | `getTempWWsoll` (writes with `setTempWWsoll`)                            | Hot water setpoint (°C)  |
| Room setpoint         | `getTempRaumNorSollM1`, `getTempRaumNorSoll` (writes with `set…`)        | Thermostat setpoint (°C) |

An **extra command** becomes a feature named after it (`getTempAbgas` → `TempAbgas`), typed by its first answer: a
temperature in °C, hours, a whole number (counter), or a text for anything else (`620 l/h`, `45 %`). Commands starting
with `set` are never read.

The values are read every refresh interval, in one short vcontrold session closed at once, so that other programs
(vclient, scripts) can use the Optolink between two readings.

## Changing the setpoints

Writing is **off by default**: the setpoints are then read-only. Turn on **Allow changing the setpoints**, then accept
the **Update** proposed in the Discovery tab: the setpoints become adjustable from the device, scenes and the widget.

- Hot water: **10 to 60 °C**, whole degrees. Above 60 °C, water scalds; a higher value has to be set on the boiler.
- Room (normal, heating circuit 1): **10 to 30 °C**, whole degrees.

Each value is written with the `set…` command of your `vito.xml`, then read back: the boiler's answer is what Gladys
shows. A value outside the range, or refused by the boiler, shows an error and changes nothing.

## Widget

The **Boiler** widget shows the outdoor, boiler, hot water and supply temperatures, then whether vcontrold answers,
the burner, the mode, the burner hours and the setpoints. When writing is allowed, two buttons lower or raise the hot
water setpoint by one degree; a widget setting hides them.

## Scene triggers and actions

- **Boiler unreachable** (trigger): two readings in a row failed. The `reason` variable says why: `vcontrold` (the
  server does not answer) or `optolink` (vcontrold answers but cannot read the boiler). A filter keeps one of them.
- **Boiler readable again** (trigger): the boiler answers again; `down_minutes` gives the outage duration.
- **Read a boiler value** (action): runs one read command of vcontrold (`getTempAbgas`…) and gives the following
  actions its `value` (number), `text` (value and unit) and `unit`. Commands starting with `set`, and the commands of
  vcontrold itself (`reload`, `raw`…), are refused.

## Scene examples

- Notify me when the boiler cannot be read: trigger **Boiler unreachable**, action "Send a message" with
  `{{triggerEvent.data.reason}}`.
- Every morning, read `getTempAbgas` with **Read a boiler value**, then send yourself the flue gas temperature.
- During holidays, lower the hot water setpoint with the usual "Control a device" action (writing allowed).

## Troubleshooting

- **"vcontrold does not answer"**: wrong address or port, vcontrold stopped, a firewall, or vcontrold listening on
  `localhost` only.
- **"Something answers at this address, but not vcontrold"**: the port is another service's.
- **"vcontrold answers but cannot read the boiler"**: the Optolink adapter is unplugged or not seen by vcontrold, or
  the device ID of `vcontrold.xml` does not match the boiler.
- **A feature is missing**: your `vito.xml` names the command otherwise. Use **List the commands**, then add it to
  **Extra commands**.
- The logs of the integration say which command fails, once, and when it answers again.

## Limits

- One vcontrold server, so one boiler, per integration.
- The command names and their units come from your `vito.xml`: the integration relies on the usual names of the openv
  examples.
- Only the hot water setpoint and the normal room setpoint of circuit 1 can be written; the rest is read-only.
- Developed without the hardware: tested against the real vcontrold and its simulator, not against a boiler.
