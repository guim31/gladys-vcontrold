// -----------------------------------------------------------------------------
// One Gladys device per vcontrold server: the boiler. Its features come from
// the command profile (src/roles.js), its states from a reading.
//
// Pure functions: no I/O, no SDK call besides gladys.externalIds.
//
// Choices worth knowing (Gladys core constraints):
// - the device is polled by the container (src/poller.js), never by the core:
//   `should_poll: false`, the refresh interval is minutes;
// - the burner is an `input/binary` (on/off), whatever its vito.xml unit (a
//   0/1/2 status, or the modulation in % on some boilers: above 0 is on);
// - the burner hours are a `duration` in hours, the starts a counter;
// - the setpoints are the Gladys "target temperature" features, read-only
//   unless the user allows writing in the configuration; their min/max are
//   the write bounds of src/roles.js;
// - min/max are set on every feature, text ones included (0/0): without them
//   "Add to Gladys" fails with a 422.
// -----------------------------------------------------------------------------

import {
  DEVICE_FEATURE_CATEGORIES as CATEGORIES,
  DEVICE_FEATURE_TYPES as TYPES,
  DEVICE_FEATURE_UNITS as UNITS,
} from '@gladysassistant/integration-sdk';
import { FEATURE_NAMES, MODE_ALIASES, MODE_TEXTS, pick } from './i18n.js';
import { KIND, ROLES, SETPOINT_RANGE, extraKey } from './roles.js';
import { formatNumber } from './vcontrold/values.js';

/** Device type namespace of the external ids (never renamed). */
export const DEVICE_TYPE = 'boiler';
/** One vcontrold server per integration: a fixed id, whatever its address. */
export const PLATFORM_ID = 'vcontrold';

// Wide enough for any boiler reading, flue gas included; display bounds only.
const TEMPERATURE_RANGE = { min: -50, max: 250 };
const HOURS_MAX = 1_000_000;
const COUNTER_MAX = 100_000_000;
const TEXT_MAX = 100;

export const deviceIds = (gladys) => gladys.externalIds(DEVICE_TYPE, PLATFORM_ID);

/** "Viessmann VScotHO1", or "Viessmann" when vcontrold did not say. */
export function deviceName(info) {
  const model = String(info?.model ?? '').trim();
  return model ? `Viessmann ${model}`.slice(0, 60) : 'Viessmann';
}

const common = (ids, key, name) => ({ name, external_id: ids.feature(key) });

/** The Gladys feature of one profile entry. */
function feature(ids, key, name, kind, writable) {
  const base = common(ids, key, name);
  switch (kind) {
    case KIND.TEMPERATURE:
      return {
        ...base,
        category: CATEGORIES.TEMPERATURE_SENSOR,
        type: TYPES.SENSOR.DECIMAL,
        unit: UNITS.CELSIUS,
        ...TEMPERATURE_RANGE,
        read_only: true,
        has_feedback: false,
        keep_history: true,
      };
    case KIND.HOURS:
      return {
        ...base,
        category: CATEGORIES.DURATION,
        type: TYPES.DURATION.DECIMAL,
        unit: UNITS.HOURS,
        min: 0,
        max: HOURS_MAX,
        read_only: true,
        has_feedback: false,
        keep_history: true,
      };
    case KIND.COUNTER:
      return {
        ...base,
        category: CATEGORIES.COUNTER_SENSOR,
        type: TYPES.SENSOR.INTEGER,
        min: 0,
        max: COUNTER_MAX,
        read_only: true,
        has_feedback: false,
        keep_history: true,
      };
    case KIND.BINARY:
      return {
        ...base,
        category: CATEGORIES.INPUT,
        type: TYPES.SENSOR.BINARY,
        min: 0,
        max: 1,
        read_only: true,
        has_feedback: false,
        keep_history: true,
      };
    case KIND.SETPOINT_HOT_WATER:
      return {
        ...base,
        category: CATEGORIES.WATER_HEATER,
        type: TYPES.WATER_HEATER.TARGET_TEMPERATURE,
        unit: UNITS.CELSIUS,
        ...SETPOINT_RANGE[kind],
        read_only: !writable,
        has_feedback: true,
        keep_history: true,
      };
    case KIND.SETPOINT_ROOM:
      return {
        ...base,
        category: CATEGORIES.THERMOSTAT,
        type: TYPES.THERMOSTAT.TARGET_TEMPERATURE,
        unit: UNITS.CELSIUS,
        ...SETPOINT_RANGE[kind],
        read_only: !writable,
        has_feedback: true,
        keep_history: true,
      };
    default:
      // MODE, TEXT: read-only texts.
      return {
        ...base,
        category: CATEGORIES.TEXT,
        type: TYPES.TEXT.TEXT,
        min: 0,
        max: 0,
        read_only: true,
        has_feedback: false,
        keep_history: false,
      };
  }
}

/**
 * Every feature of the boiler: [key, command, kind, feature].
 * @param {object} gladys
 * @param {{ roles: object, extras: Record<string, { kind: string }> }} profile
 * @param {{ language: string, allow_write: boolean }} config
 */
export function featureEntries(gladys, profile, config) {
  const ids = deviceIds(gladys);
  const names = pick(FEATURE_NAMES, config.language);
  const entries = [];
  for (const role of ROLES) {
    const entry = profile.roles[role.key];
    if (entry) {
      const writable = Boolean(config.allow_write && entry.setter);
      entries.push({
        key: role.key,
        command: entry.command,
        kind: entry.kind,
        feature: feature(ids, role.key, names[role.key], entry.kind, writable),
      });
    }
  }
  const taken = new Set(entries.map(({ feature: f }) => f.name));
  for (const [command, { kind }] of Object.entries(profile.extras)) {
    if (!kind) {
      continue; // not classified yet: its first reply decides
    }
    // The command name: "getTempAbgas" shows as "TempAbgas", unique on the device.
    let name = command.replace(/^get/, '') || command;
    if (taken.has(name)) {
      name = command;
    }
    taken.add(name);
    entries.push({
      key: extraKey(command),
      command,
      kind,
      feature: feature(ids, extraKey(command), name.slice(0, 40), kind, false),
    });
  }
  return entries;
}

/**
 * The device Gladys discovers.
 * @param {object} gladys
 * @param {{ model: string, id: string, protocol: string } | null} info
 * @param {object} profile
 * @param {object} config
 */
export function buildDevice(gladys, info, profile, config) {
  return {
    name: deviceName(info),
    external_id: deviceIds(gladys).device,
    // The container reads the boiler on its own timer (src/poller.js).
    should_poll: false,
    params: [
      { name: 'vcontrold_device_id', value: info?.id || '-' },
      { name: 'protocol', value: info?.protocol || '-' },
    ],
    features: featureEntries(gladys, profile, config).map((entry) => entry.feature),
  };
}

/** The readable text of an operating mode. */
export function modeText(text, language) {
  const code = MODE_ALIASES[text.trim().toLowerCase()];
  return code ? pick(MODE_TEXTS, language)[code] : text;
}

/**
 * The state of one feature from its parsed value, or null (nothing to publish).
 * @param {string} kind
 * @param {{ number: number | null, text: string }} value
 * @param {string} language
 * @returns {number | { text: string } | null}
 */
export function stateOf(kind, value, language) {
  const { number } = value;
  switch (kind) {
    case KIND.TEMPERATURE:
    case KIND.SETPOINT_HOT_WATER:
    case KIND.SETPOINT_ROOM:
      return number === null ? null : Math.round(number * 10) / 10;
    case KIND.HOURS:
      return number === null || number < 0 ? null : Math.round(number * 10) / 10;
    case KIND.COUNTER:
      return number === null || number < 0 ? null : Math.round(number);
    case KIND.BINARY:
      return number === null ? null : number > 0 ? 1 : 0;
    case KIND.MODE: {
      const text = modeText(value.text, language);
      return text ? { text: text.slice(0, TEXT_MAX) } : null;
    }
    default: {
      const text = number === null ? value.text : value.text || formatNumber(number);
      return text ? { text: text.slice(0, TEXT_MAX) } : null;
    }
  }
}

/**
 * Every state of the boiler, in the publishStates format.
 * @param {object} gladys
 * @param {object} profile
 * @param {object} config
 * @param {Map<string, { value: object } | { error: string }>} reading command -> result
 */
export function buildStates(gladys, profile, config, reading) {
  const states = [];
  for (const { command, kind, feature: f } of featureEntries(gladys, profile, config)) {
    const result = reading.get(command);
    if (!result?.value) {
      continue;
    }
    const state = stateOf(kind, result.value, config.language);
    if (state === null) {
      continue;
    }
    states.push(
      typeof state === 'number'
        ? { device_feature_external_id: f.external_id, state }
        : { device_feature_external_id: f.external_id, text: state.text },
    );
  }
  return states;
}
