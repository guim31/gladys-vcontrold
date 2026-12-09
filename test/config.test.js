import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_CONFIG,
  isConfigured,
  isReadCommand,
  normalizeConfig,
  normalizeHost,
  parseCommandList,
  pollPeriodMs,
} from '../src/config.js';

test('defaults', () => {
  const config = normalizeConfig();
  assert.deepEqual(config, { ...DEFAULT_CONFIG, extra_commands: [] });
  assert.equal(isConfigured(config), false);
  assert.equal(pollPeriodMs(config), 2 * 60 * 1000);
});

test('the host, as people paste it', () => {
  assert.equal(normalizeHost(' 192.0.2.10 '), '192.0.2.10');
  assert.equal(normalizeHost('192.0.2.10:3002'), '192.0.2.10');
  assert.equal(normalizeHost('tcp://raspberrypi.local:3002/'), 'raspberrypi.local');
  assert.equal(normalizeHost('2001:db8::5'), '2001:db8::5');
  assert.equal(normalizeHost('[2001:db8::5]:3002'), '2001:db8::5');
  assert.equal(normalizeHost(undefined), '');
});

test('numbers and booleans typed as strings, out of range values', () => {
  const config = normalizeConfig({
    host: 'vito.local',
    port: '70000',
    poll_interval: '0',
    allow_write: 'true',
    default_commands: 'false',
    language: 'it',
  });
  assert.equal(config.port, 3002);
  assert.equal(config.poll_interval, 1);
  assert.equal(config.allow_write, true);
  assert.equal(config.default_commands, false);
  assert.equal(config.language, 'fr');
  assert.equal(normalizeConfig({ poll_interval: 600 }).poll_interval, 60);
});

test('extra commands: read commands only, no duplicates, 20 at most', () => {
  assert.deepEqual(
    parseCommandList('getTempAbgas, getVolStrom;getTempAbgas\nsetTempWWsoll 60 rm -rf'),
    ['getTempAbgas', 'getVolStrom', 'rm'],
  );
  assert.equal(isReadCommand('setTempWWsoll'), false);
  assert.equal(isReadCommand('getTempA'), true);
  assert.deepEqual(parseCommandList(''), []);
  // The commands of vcontrold itself are not boiler reads.
  assert.deepEqual(parseCommandList('reload raw quit rawData commands getTempA'), ['getTempA']);
  const many = Array.from({ length: 30 }, (_, i) => `getX${i}`).join(' ');
  assert.equal(parseCommandList(many).length, 20);
});
