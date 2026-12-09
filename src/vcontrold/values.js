// -----------------------------------------------------------------------------
// What vcontrold says, read: the `commands` list, the `device` line, values.
//
// Pure functions, no I/O. The formats come from vcontrold.c and unit.c:
// - `commands`: one `name: description` line per command of the vito.xml
//   defined for the connected boiler;
// - `device`: `VScotHO1 (ID=20CB) (Protocol=P300)`;
// - a value with a `calc` unit: `%f %s`, so `26.299999 Grad Celsius`, or
//   `1.000000 ` when the unit has no entity;
// - a value with an `icalc` unit: hexadecimal, `01 ` (bit status, 0 or 1 alike);
// - an enumeration: its text (`H+WW`, `NORM`, `0`), a write: `OK`.
// -----------------------------------------------------------------------------

/** What a unit (vito.xml `entity`) measures. */
export const UNIT_KIND = {
  TEMPERATURE: 'temperature',
  HOURS: 'hours',
  NONE: 'none',
  OTHER: 'other',
};

/**
 * The `commands` reply: the command names and their descriptions.
 * @param {string} reply
 * @returns {{ name: string, description: string }[]}
 */
export function parseCommands(reply) {
  const commands = [];
  const seen = new Set();
  for (const line of reply.split('\n')) {
    const match = line.match(/^([A-Za-z][\w-]*):\s?(.*)$/);
    if (match && match[1] !== 'ERR' && !seen.has(match[1])) {
      seen.add(match[1]);
      commands.push({ name: match[1], description: match[2].trim() });
    }
  }
  return commands;
}

/**
 * The `device` reply: the boiler model, its id and the protocol.
 * @param {string} reply
 * @returns {{ model: string, id: string, protocol: string } | null}
 */
export function parseDevice(reply) {
  const line = reply.split('\n').find((candidate) => candidate.trim() !== '') ?? '';
  const match = line.match(/^\s*(.*?)\s*\(ID=([^)]*)\)\s*\(Protocol=([^)]*)\)/);
  if (!match) {
    return null;
  }
  return { model: match[1], id: match[2].trim(), protocol: match[3].trim() };
}

/** The kind of a vito.xml entity: "Grad Celsius", "Stunden", "%", "". */
export function unitKind(unit) {
  const text = String(unit ?? '').trim();
  if (text === '') {
    return UNIT_KIND.NONE;
  }
  if (/celsius|^°\s?c$|^grad$/i.test(text)) {
    return UNIT_KIND.TEMPERATURE;
  }
  if (/^(stunden|std\.?|h|hours?|heures?|horas?)$/i.test(text)) {
    return UNIT_KIND.HOURS;
  }
  return UNIT_KIND.OTHER;
}

/** A number as people write it: at most two decimals, no trailing zeros. */
export const formatNumber = (number) => String(Math.round(number * 100) / 100);

/**
 * One value reply (no `ERR:` in it: the caller checked).
 * @param {string} reply
 * @returns {{ number: number | null, unit: string, kind: string, text: string, decimal: boolean }}
 *   text: the value as shown to a person (`26.3 Grad Celsius`, `H+WW`);
 *   decimal: a `calc` value (`%f`), which may hold decimals even when whole
 */
export function parseValue(reply) {
  const text = reply
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join(' ');
  const result = (number, unit, decimal) => ({
    number,
    unit,
    kind: unitKind(unit),
    text: unit ? `${formatNumber(number)} ${unit}` : formatNumber(number),
    decimal,
  });
  // `calc`: "%f %s", always with a decimal point.
  const float = text.match(/^(-?\d+\.\d+)(?:\s+(.*))?$/);
  if (float) {
    return result(Number(float[1]), (float[2] ?? '').trim(), true);
  }
  // `icalc`: "%02X %s", "%04X %s" or "%08X %s", hexadecimal.
  const hex = text.match(/^([0-9A-F]{2}|[0-9A-F]{4}|[0-9A-F]{8})(?:\s+(.*))?$/);
  if (hex) {
    return result(parseInt(hex[1], 16), (hex[2] ?? '').trim(), false);
  }
  // An enumeration whose text is a number ("0", "1", "2" of the ReturnStatus).
  const integer = text.match(/^-?\d+$/);
  if (integer) {
    return result(Number(text), '', false);
  }
  return { number: null, unit: '', kind: UNIT_KIND.NONE, text, decimal: false };
}

/** True when a write reply says the boiler took it. */
export function isWriteAccepted(reply) {
  const text = reply.trim();
  // `OK` from the SetReturnStatus enum; some vito.xml give no feedback at all.
  return text === '' || /^OK$/i.test(text);
}
