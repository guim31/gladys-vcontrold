// -----------------------------------------------------------------------------
// Which vcontrold command plays which role.
//
// Every vito.xml names its commands its own way, but the openv examples and
// the community files share the usual names (getTempA, getTempKist...). A role
// takes the first of its candidates the boiler's `commands` list offers. The
// role keys are feature keys: frozen once published.
//
// On top of the roles, the user lists extra read commands: their kind comes
// from their first reply (a temperature, hours, a count, or a text) and is
// kept in /data, so a device never changes shape from one start to the next.
// -----------------------------------------------------------------------------

import { UNIT_KIND } from './vcontrold/values.js';

export const KIND = {
  TEMPERATURE: 'temperature',
  HOURS: 'hours',
  COUNTER: 'counter',
  BINARY: 'binary',
  MODE: 'mode',
  SETPOINT_HOT_WATER: 'setpoint_hot_water',
  SETPOINT_ROOM: 'setpoint_room',
  TEXT: 'text',
};

/**
 * Write bounds of the setpoints, in °C. Narrower than what a Vitotronic
 * accepts on purpose: a mistyped value from a scene must stay harmless
 * (hot water above 60 °C scalds, a room below 10 °C freezes the pipes).
 */
export const SETPOINT_RANGE = {
  [KIND.SETPOINT_HOT_WATER]: { min: 10, max: 60 },
  [KIND.SETPOINT_ROOM]: { min: 10, max: 30 },
};

export const ROLES = [
  {
    key: 'outdoor_temperature',
    kind: KIND.TEMPERATURE,
    commands: ['getTempA', 'getTempAtp', 'getTempAged'],
  },
  { key: 'boiler_temperature', kind: KIND.TEMPERATURE, commands: ['getTempKist', 'getTempKtp'] },
  {
    key: 'supply_temperature',
    kind: KIND.TEMPERATURE,
    commands: ['getTempVListM1', 'getTempVListM2', 'getTempVList'],
  },
  {
    key: 'hot_water_temperature',
    kind: KIND.TEMPERATURE,
    commands: ['getTempWWist', 'getTempStp'],
  },
  { key: 'burner', kind: KIND.BINARY, commands: ['getBrennerStatus'] },
  { key: 'burner_hours', kind: KIND.HOURS, commands: ['getBrennerStunden1', 'getBrennerStunden'] },
  { key: 'burner_starts', kind: KIND.COUNTER, commands: ['getBrennerStarts'] },
  {
    key: 'operating_mode',
    kind: KIND.MODE,
    commands: ['getBetriebArtM1', 'getBetriebArt', 'getBetriebsart', 'getBetriebsArtM1'],
  },
  { key: 'hot_water_setpoint', kind: KIND.SETPOINT_HOT_WATER, commands: ['getTempWWsoll'] },
  {
    key: 'room_setpoint',
    kind: KIND.SETPOINT_ROOM,
    commands: ['getTempRaumNorSollM1', 'getTempRaumNorSoll'],
  },
];

export const ROLE_KEYS = ROLES.map((role) => role.key);

export const isSetpoint = (kind) => kind === KIND.SETPOINT_HOT_WATER || kind === KIND.SETPOINT_ROOM;

/** The feature key of an extra command (frozen once published). */
export const extraKey = (command) => `cmd_${command}`;

/** The write command of a read command, by the vito.xml convention: getX / setX. */
export const setterOf = (command) => (/^get/.test(command) ? `set${command.slice(3)}` : null);

/**
 * The commands to read, from the boiler's command list and the config.
 * @param {Set<string>} available the names `commands` listed
 * @param {{ default_commands: boolean, extra_commands: string[] }} config
 * @returns {{ roles: Record<string, { command: string, kind: string, setter: string | null }>,
 *   extras: string[], missing: string[] }}
 */
export function selectCommands(available, config) {
  const roles = {};
  const used = new Set();
  if (config.default_commands) {
    for (const role of ROLES) {
      const command = role.commands.find((candidate) => available.has(candidate));
      if (!command) {
        continue;
      }
      const setter = isSetpoint(role.kind) ? setterOf(command) : null;
      roles[role.key] = {
        command,
        kind: role.kind,
        setter: setter && available.has(setter) ? setter : null,
      };
      used.add(command);
    }
  }
  const extras = [];
  const missing = [];
  for (const command of config.extra_commands) {
    if (used.has(command)) {
      continue;
    }
    if (available.has(command)) {
      extras.push(command);
    } else {
      missing.push(command);
    }
  }
  return { roles, extras, missing };
}

/**
 * The kind of an extra command from its first value.
 * @param {{ number: number | null, kind: string }} value parsed reply
 */
export function classifyExtra(value) {
  if (value.number === null) {
    return KIND.TEXT;
  }
  if (value.kind === UNIT_KIND.TEMPERATURE) {
    return KIND.TEMPERATURE;
  }
  if (value.kind === UNIT_KIND.HOURS) {
    return KIND.HOURS;
  }
  // A `calc` value (`23.000000 `) may hold decimals next time: only an
  // integer print (enum, icalc) is a counter.
  if (
    value.kind === UNIT_KIND.NONE &&
    !value.decimal &&
    Number.isInteger(value.number) &&
    value.number >= 0
  ) {
    return KIND.COUNTER;
  }
  // "45 %", "620 l/h", "1.4": shown as they read.
  return KIND.TEXT;
}
