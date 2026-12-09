// -----------------------------------------------------------------------------
// Integration configuration.
//
// Filled in by the user in Gladys from the `config_schema` of
// `gladys-assistant-integration.json`; this module provides the defaults and
// normalizes the received object, so the rest of the code never deals with
// `undefined` or with a number typed as a string.
// -----------------------------------------------------------------------------

/** The languages of the Gladys interface: feature names, messages, widget. */
export const LANGUAGES = ['en', 'fr', 'de', 'es'];

/** Refresh interval bounds, in minutes. */
export const POLL_MINUTES = { min: 1, max: 60, default: 2 };

/** At most this many extra commands: each one is one more Optolink read per cycle. */
export const MAX_EXTRA_COMMANDS = 20;

// Defaults: they MUST stay consistent with the `default` values of the
// manifest `config_schema` (checked by test/manifest.test.js).
export const DEFAULT_CONFIG = {
  host: '',
  port: 3002,
  poll_interval: POLL_MINUTES.default, // minutes
  default_commands: true,
  extra_commands: '',
  allow_write: false,
  language: 'fr',
};

// A vcontrold command name, as vito.xml defines them (getTempA, getTempWWsoll...).
const COMMAND_NAME = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;

// vcontrold matches its own commands by prefix (`strstr(line, "raw") == line`):
// a line starting with one of these never reaches the vito.xml, and some
// change the server (`reload`) or the session (`raw`, `quit`, `close`).
const BUILT_IN =
  /^(help|quit|debug|unit|reload|raw|close|commands|protocol|device|version|detail)/i;

/** True for a command that only reads: a vito.xml name, not `set…`, not a vcontrold one. */
export const isReadCommand = (name) =>
  typeof name === 'string' &&
  COMMAND_NAME.test(name) &&
  !/^set/i.test(name) &&
  !BUILT_IN.test(name);

/**
 * The extra commands typed by the user: separated by commas, semicolons,
 * spaces or new lines; the write commands (`set…`) and malformed names are
 * dropped, duplicates too.
 * @param {unknown} raw
 */
export function parseCommandList(raw) {
  const names = String(raw ?? '')
    .split(/[\s,;]+/)
    .map((name) => name.trim())
    .filter(isReadCommand);
  return [...new Set(names)].slice(0, MAX_EXTRA_COMMANDS);
}

const toBoolean = (value, fallback) => {
  if (value === true || value === 'true' || value === 1 || value === '1') {
    return true;
  }
  if (value === false || value === 'false' || value === 0 || value === '0') {
    return false;
  }
  return fallback;
};

/**
 * "192.0.2.10", "raspberrypi.local", "2001:db8::5", or a pasted
 * "host:3002", "tcp://host", "[2001:db8::5]:3002": the bare host.
 * @param {unknown} raw
 */
export function normalizeHost(raw) {
  const host = String(raw ?? '')
    .trim()
    .replace(/^[a-z]+:\/\//i, '')
    .replace(/\/.*$/, '');
  const bracketed = host.match(/^\[([^\]]*)\](?::\d*)?$/);
  if (bracketed) {
    return bracketed[1];
  }
  // One colon: a port to drop. More: a bare IPv6 address, kept whole.
  return (host.match(/:/g) ?? []).length === 1 ? host.replace(/:\d*$/, '') : host;
}

/**
 * Merge the user config with the defaults.
 * @param {Record<string, unknown>} [raw] config returned by the SDK
 */
export function normalizeConfig(raw = {}) {
  const minutes = Math.round(Number(raw.poll_interval ?? DEFAULT_CONFIG.poll_interval));
  const port = Math.round(Number(raw.port ?? DEFAULT_CONFIG.port));
  return {
    host: normalizeHost(raw.host),
    port: Number.isInteger(port) && port >= 1 && port <= 65535 ? port : DEFAULT_CONFIG.port,
    poll_interval: Number.isFinite(minutes)
      ? Math.min(POLL_MINUTES.max, Math.max(POLL_MINUTES.min, minutes))
      : DEFAULT_CONFIG.poll_interval,
    default_commands: toBoolean(raw.default_commands, DEFAULT_CONFIG.default_commands),
    extra_commands: parseCommandList(raw.extra_commands),
    allow_write: toBoolean(raw.allow_write, DEFAULT_CONFIG.allow_write),
    language: LANGUAGES.includes(raw.language) ? raw.language : DEFAULT_CONFIG.language,
  };
}

/** The integration can only reach vcontrold once the host is set. */
export function isConfigured(config) {
  return Boolean(config.host);
}

/** The refresh period, in milliseconds. */
export const pollPeriodMs = (config) => config.poll_interval * 60 * 1000;
