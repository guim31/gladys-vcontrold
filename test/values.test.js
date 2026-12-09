// -----------------------------------------------------------------------------
// Reading what vcontrold says: the replies come from the real vcontrold
// (test/fixtures/vcontrold/p300-vsim.json) and from its source (unit.c).
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { errorOf } from '../src/vcontrold/client.js';
import {
  UNIT_KIND,
  isWriteAccepted,
  parseCommands,
  parseDevice,
  parseValue,
  unitKind,
} from '../src/vcontrold/values.js';
import { REAL } from './helpers/fakeVcontrold.js';

test('the commands list of the real vcontrold', () => {
  const commands = parseCommands(REAL.commands);
  assert.equal(commands.length, 18);
  assert.deepEqual(
    commands.find((c) => c.name === 'getTempA'),
    {
      name: 'getTempA',
      description: 'Ermittle die Aussentemperatur in Grad C',
    },
  );
  // "get: Testabfrage, Adresse eingeben" is a command too.
  assert.ok(commands.some((c) => c.name === 'get'));
  assert.deepEqual(parseCommands(''), []);
  assert.deepEqual(parseCommands(REAL.errors.unknown), []);
});

test('the device line', () => {
  assert.deepEqual(parseDevice(REAL.device), { model: 'VScotHO1', id: '20CB', protocol: 'P300' });
  assert.equal(parseDevice('ERR: command unknown\n'), null);
});

test('values: calc units, enumerations, icalc hexadecimal, texts', () => {
  assert.deepEqual(parseValue(REAL.replies.getTempA), {
    number: 26.299999,
    unit: 'Grad Celsius',
    kind: UNIT_KIND.TEMPERATURE,
    text: '26.3 Grad Celsius',
    decimal: true,
  });
  assert.equal(parseValue(REAL.replies.getTempWWist).number, 0);
  // A unit without entity: "%f %s" leaves a trailing space.
  assert.deepEqual(parseValue('23456.000000 \n'), {
    number: 23456,
    unit: '',
    kind: UNIT_KIND.NONE,
    text: '23456',
    decimal: true,
  });
  assert.equal(parseValue('-12.500000 Grad Celsius\n').number, -12.5);
  assert.equal(parseValue('8123.450195 Stunden\n').kind, UNIT_KIND.HOURS);
  assert.equal(parseValue('45.000000 %\n').text, '45 %');
  assert.equal(parseValue('1\n').number, 1);
  assert.equal(parseValue('01 \n').number, 1);
  assert.deepEqual(parseValue('H+WW\n'), {
    number: null,
    unit: '',
    kind: UNIT_KIND.NONE,
    text: 'H+WW',
    decimal: false,
  });
  // icalc prints hexadecimal: %02X, %04X, %08X.
  assert.equal(parseValue('0A \n').number, 10);
  assert.equal(parseValue('0012 \n').number, 18);
  assert.equal(parseValue('0000FFFF \n').number, 65535);
  assert.equal(parseValue('01 \n').decimal, false);
});

test('unit kinds', () => {
  assert.equal(unitKind('Grad Celsius'), UNIT_KIND.TEMPERATURE);
  assert.equal(unitKind('°C'), UNIT_KIND.TEMPERATURE);
  assert.equal(unitKind('Stunden'), UNIT_KIND.HOURS);
  assert.equal(unitKind('h'), UNIT_KIND.HOURS);
  assert.equal(unitKind(''), UNIT_KIND.NONE);
  assert.equal(unitKind('l/h'), UNIT_KIND.OTHER);
});

test('errors: the ERR: lines of the real vcontrold', () => {
  assert.equal(errorOf(REAL.errors.unknown), 'command unknown');
  assert.equal(errorOf(REAL.errors.readTimeout), '<RECV: read timeout');
  assert.equal(errorOf(REAL.errors.openFailed), '<RECV: read timeout');
  assert.equal(errorOf(REAL.replies.getTempA), null);
});

test('write replies', () => {
  assert.ok(isWriteAccepted('OK\n'));
  assert.ok(isWriteAccepted(''));
  assert.ok(!isWriteAccepted('SYNC (NOT OK)\n'));
  assert.ok(!isWriteAccepted('NOT OK\n'));
});
