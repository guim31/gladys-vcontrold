// -----------------------------------------------------------------------------
// The integration end to end: the SDK's fake Gladys, the fake vcontrold.
// Discovery, the refresh by the container's own timer (no onPoll needed),
// the setpoints and their refusals, the connection triggers, the actions.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { HEARTBEAT_MS, PROFILE_FILE, TRIGGERS } from '../src/boiler.js';
import { MESSAGES } from '../src/i18n.js';
import { calc } from './helpers/fakeVcontrold.js';
import {
  MINUTE,
  addBoiler,
  createWorld,
  cycle,
  device,
  featureId,
  featureOf,
} from './helpers/world.js';

async function world(t, options) {
  const w = await createWorld(options);
  t.after(() => w.close());
  return w;
}

test('discovery: one session, one device with the default features', async (t) => {
  const w = await world(t);
  assert.equal(w.vcontrold.sessions.length, 1);
  const [lines] = w.vcontrold.sessions;
  assert.deepEqual(lines.slice(0, 2), ['commands', 'device']);
  assert.equal(w.fake.discoveredDevices.length, 1);
  const boiler = device(w);
  assert.equal(boiler.name, 'Viessmann V200KW2');
  assert.equal(boiler.external_id, w.gladys.externalIds('boiler', 'vcontrold').device);
  assert.equal(boiler.should_poll, false);
  assert.equal(boiler.poll_frequency, undefined);
  assert.deepEqual(
    boiler.features.map((f) => f.name),
    [
      'Température extérieure',
      'Température chaudière',
      'Température de départ',
      'Température eau chaude',
      'Brûleur',
      'Heures de brûleur',
      'Démarrages du brûleur',
      'Mode de fonctionnement',
      'Consigne eau chaude',
      'Consigne ambiante',
    ],
  );
  // Writing is off by default: the setpoints are read-only.
  assert.equal(featureOf(w, 'hot_water_setpoint').read_only, true);
  assert.deepEqual(w.fake.connectionStatus, { connected: true });
  // Nothing is published for a device Gladys does not have.
  assert.equal(w.fake.states.length, 0);
});

test('adding the boiler publishes every state at once, from the discovery reading', async (t) => {
  const w = await world(t);
  const sessions = w.vcontrold.sessions.length;
  await addBoiler(w);
  assert.equal(w.vcontrold.sessions.length, sessions, 'no new session');
  const value = (key) => w.fake.lastState(featureId(w, key));
  assert.equal(value('outdoor_temperature'), -3.5);
  assert.equal(value('boiler_temperature'), 58.2);
  assert.equal(value('supply_temperature'), 41.7);
  assert.equal(value('hot_water_temperature'), 48.9);
  assert.equal(value('burner'), 1);
  assert.equal(value('burner_hours'), 8123.5);
  assert.equal(value('burner_starts'), 23456);
  assert.equal(value('operating_mode'), 'Chauffage et eau chaude');
  assert.equal(value('hot_water_setpoint'), 50);
  assert.equal(value('room_setpoint'), 20);
  assert.deepEqual(w.fake.transports.at(-1).transport, 'local');
  assert.deepEqual(w.fake.widgetRefreshes, ['boiler']);
});

test('the timer reads the boiler on its own, publishes only the changes, with a heartbeat', async (t) => {
  const w = await world(t);
  await addBoiler(w);
  const publish = t.mock.method(w.gladys, 'publishChangedStates');
  const before = w.fake.states.length;
  w.vcontrold.boiler.commands.getTempA[1] = calc(-4.1, 'Grad Celsius');
  await cycle(w);
  assert.equal(w.fake.states.length, before + 1);
  assert.equal(w.fake.lastState(featureId(w, 'outdoor_temperature')), -4.1);
  // Every value goes to the SDK, which drops the unchanged ones and sends
  // them again once they are six hours old.
  assert.equal(publish.mock.calls.at(-1).arguments[0].length, 10);
  assert.deepEqual(publish.mock.calls.at(-1).arguments[1], { heartbeat: HEARTBEAT_MS });
  // The core's onPoll right after: skipped, the timer just read.
  const sessions = w.vcontrold.sessions.length;
  await w.fake.poll(device(w));
  assert.equal(w.vcontrold.sessions.length, sessions);
});

test('the boiler is not read while it is not in Gladys', async (t) => {
  const w = await world(t);
  const sessions = w.vcontrold.sessions.length;
  await cycle(w);
  assert.equal(w.vcontrold.sessions.length, sessions);
});

test('extra commands: classified by their first reply, kept in /data', async (t) => {
  const w = await world(t, {
    config: {
      default_commands: false,
      extra_commands: 'getTempAbgas getVolStrom getPumpeStatusM1 getNope',
    },
  });
  const boiler = device(w);
  const byKey = Object.fromEntries(
    boiler.features.map((f) => [f.external_id.split(':').at(-1), f]),
  );
  assert.deepEqual(Object.keys(byKey), [
    'cmd_getTempAbgas',
    'cmd_getVolStrom',
    'cmd_getPumpeStatusM1',
  ]);
  assert.equal(byKey.cmd_getTempAbgas.category, 'temperature-sensor');
  assert.equal(byKey.cmd_getTempAbgas.name, 'TempAbgas');
  assert.equal(byKey.cmd_getVolStrom.type, 'text');
  assert.equal(byKey.cmd_getPumpeStatusM1.category, 'counter-sensor');
  await addBoiler(w);
  assert.equal(w.fake.lastState(featureId(w, 'cmd_getVolStrom')), '620 l/h');
  const profile = JSON.parse(await readFile(join(w.dataDir, PROFILE_FILE), 'utf8'));
  assert.deepEqual(profile.extras.getTempAbgas, { kind: 'temperature' });
  // getNope is unknown to vcontrold: never sent.
  assert.ok(!w.server.commandsSent().includes('getNope'));
});

test('an extra command failing at discovery joins the device once it answers', async (t) => {
  const w = await world(t, { config: { extra_commands: 'getTempAbgas' }, connect: false });
  w.vcontrold.failing.add('getTempAbgas');
  await w.gladys.connect();
  assert.ok(!device(w).features.some((f) => f.external_id.endsWith(':cmd_getTempAbgas')));
  await addBoiler(w);
  w.vcontrold.failing.clear();
  await cycle(w);
  assert.ok(device(w).features.some((f) => f.external_id.endsWith(':cmd_getTempAbgas')));
  assert.equal(w.fake.lastState(featureId(w, 'cmd_getTempAbgas')), 112.3);
});

test('setpoints: refused while writing is off', async (t) => {
  const w = await world(t);
  await addBoiler(w);
  const ack = await w.fake.setValue(device(w), featureOf(w, 'hot_water_setpoint'), 55);
  assert.equal(ack.success, false);
  assert.equal(ack.error, MESSAGES.writeDisabled.fr);
  assert.ok(!w.server.commandsSent().some((line) => line.startsWith('set')));
});

test('setpoints: written, read back and published when allowed', async (t) => {
  const w = await world(t, { config: { allow_write: true } });
  await addBoiler(w);
  assert.equal(featureOf(w, 'hot_water_setpoint').read_only, false);
  const ack = await w.fake.setValue(device(w), featureOf(w, 'hot_water_setpoint'), 55);
  assert.equal(ack.success, true, JSON.stringify(ack));
  assert.deepEqual(w.vcontrold.sessions.at(-1).slice(0, 2), ['setTempWWsoll 55', 'getTempWWsoll']);
  assert.equal(w.fake.lastState(featureId(w, 'hot_water_setpoint')), 55);
  const room = await w.fake.setValue(device(w), featureOf(w, 'room_setpoint'), '21');
  assert.equal(room.success, true);
  assert.equal(w.fake.lastState(featureId(w, 'room_setpoint')), 21);
});

test('setpoints: out of range, decimal, refused by the boiler, read-only features', async (t) => {
  const w = await world(t, { config: { allow_write: true } });
  await addBoiler(w);
  const hot = featureOf(w, 'hot_water_setpoint');
  for (const value of [61, 9, 50.5, 'abc']) {
    const ack = await w.fake.setValue(device(w), hot, value);
    assert.equal(ack.success, false, String(value));
    assert.match(ack.error, /de 10 à 60 °C/);
  }
  w.vcontrold.refusing.add('setTempWWsoll');
  const refused = await w.fake.setValue(device(w), hot, 52);
  assert.equal(refused.error, MESSAGES.writeFailed.fr);
  const outdoor = await w.fake.setValue(device(w), featureOf(w, 'outdoor_temperature'), 10);
  assert.equal(outdoor.error, MESSAGES.readOnly.fr);
  // The room setpoint stops at 30 °C.
  const room = await w.fake.setValue(device(w), featureOf(w, 'room_setpoint'), 31);
  assert.match(room.error, /de 10 à 30 °C/);
  assert.ok(!w.server.commandsSent().includes('setTempWWsoll 61'));
});

test('lost link: one trigger after two failed cycles, one when it is back', async (t) => {
  const w = await world(t);
  await addBoiler(w);
  w.vcontrold.mode = 'refuse';
  await cycle(w);
  assert.equal(w.fake.connectionStatus.connected, false);
  assert.deepEqual(w.fake.connectionStatus.message, MESSAGES.unreachable);
  assert.equal(w.fake.sceneEvents.length, 0, 'one failed cycle is not a lost link');
  await cycle(w);
  await cycle(w);
  assert.deepEqual(w.fake.sceneEvents, [
    { key: TRIGGERS.LOST, data: { device: device(w).external_id, reason: 'vcontrold' } },
  ]);
  assert.equal(w.fake.transports.at(-1).transport, 'unreachable');
  w.vcontrold.mode = 'ok';
  await cycle(w);
  assert.deepEqual(w.fake.sceneEvents.at(-1), {
    key: TRIGGERS.RESTORED,
    data: { device: device(w).external_id, down_minutes: 4 },
  });
  assert.equal(w.fake.transports.at(-1).transport, 'local');
  assert.deepEqual(w.fake.connectionStatus, { connected: true });
});

test('vcontrold answers but the Optolink does not: reason optolink', async (t) => {
  const w = await world(t);
  await addBoiler(w);
  w.vcontrold.optolinkDown = true;
  await cycle(w);
  await cycle(w);
  assert.deepEqual(w.fake.connectionStatus.message, MESSAGES.optolink);
  assert.equal(w.fake.sceneEvents.at(-1).data.reason, 'optolink');
  // One command failing alone is not a lost link.
  w.vcontrold.optolinkDown = false;
  w.vcontrold.failing.add('getTempKist');
  await cycle(w);
  await cycle(w);
  assert.equal(w.fake.sceneEvents.at(-1).key, TRIGGERS.RESTORED);
  assert.deepEqual(w.fake.connectionStatus, { connected: true });
});

test('not configured: a status, no session', async (t) => {
  const w = await world(t, { config: { host: '' } });
  assert.deepEqual(w.fake.connectionStatus.message, MESSAGES.notConfigured);
  assert.equal(w.vcontrold.sessions.length, 0);
  assert.equal(w.fake.discoveredDevices.length, 0);
});

test('a foreign service on the port: its own message', async (t) => {
  const w = await world(t, { connect: false });
  w.vcontrold.mode = 'foreign';
  await w.gladys.connect();
  assert.deepEqual(w.fake.connectionStatus.message, MESSAGES.notVcontrold);
});

test('action "Test the connection": success and failures', async (t) => {
  const w = await world(t);
  const ok = await w.fake.action('test_connection');
  assert.equal(ok.success, true);
  assert.equal(
    ok.data.message.fr,
    'vcontrold répond : V200KW2, 13 commandes de lecture, extérieur -3.5 °C.',
  );
  w.vcontrold.optolinkDown = true;
  const optolink = await w.fake.action('test_connection');
  assert.equal(optolink.success, false);
  assert.equal(optolink.error.fr, MESSAGES.optolink.fr);
  w.vcontrold.mode = 'refuse';
  const down = await w.fake.action('test_connection');
  assert.equal(down.success, false);
  assert.equal(down.error.fr, MESSAGES.unreachable.fr);
});

test('action "List the commands": the read commands, within 200 characters', async (t) => {
  const w = await world(t);
  const ack = await w.fake.action('list_commands');
  assert.equal(ack.success, true);
  for (const text of Object.values(ack.data.message)) {
    assert.ok(text.length <= 200, text);
    assert.match(text, /^13 /);
    assert.match(text, /getTempA/);
    assert.doesNotMatch(text, /setTempWWsoll/);
  }
  w.vcontrold.mode = 'refuse';
  const down = await w.fake.action('list_commands');
  assert.equal(down.success, false);
  assert.equal(down.error.fr, MESSAGES.unreachable.fr);
});

test('scene action "read_command": the value for the next actions, refusals in red', async (t) => {
  const w = await world(t);
  const ok = await w.fake.sceneAction('read_command', { command: 'getTempAbgas' });
  assert.equal(ok.success, true);
  assert.deepEqual(ok.data.outputs, {
    value: 112.3,
    text: '112.3 Grad Celsius',
    unit: 'Grad Celsius',
  });
  const mode = await w.fake.sceneAction('read_command', { command: 'getBetriebArtM1' });
  assert.deepEqual(mode.data.outputs, { text: 'H+WW', unit: '' });
  for (const command of ['setTempWWsoll', 'reload', '', 'get TempA']) {
    const ack = await w.fake.sceneAction('read_command', { command });
    assert.equal(ack.success, false, command);
    assert.equal(ack.error.fr, MESSAGES.invalidCommand.fr);
  }
  const unknown = await w.fake.sceneAction('read_command', { command: 'getNope' });
  assert.equal(unknown.success, false);
  assert.match(unknown.error.fr, /ne connaît pas getNope/);
  w.vcontrold.failing.add('getTempAbgas');
  const failed = await w.fake.sceneAction('read_command', { command: 'getTempAbgas' });
  assert.equal(failed.success, false);
  assert.match(failed.error.de, /konnte getTempAbgas nicht/);
  assert.ok(!w.server.commandsSent().some((line) => /^(set|reload)/.test(line)));
});

test('a new configuration starts over: new discovery, the new language for new names', async (t) => {
  const w = await world(t);
  await w.fake.configUpdated({ ...w.config, language: 'de' });
  assert.equal(featureOf(w, 'outdoor_temperature').name, 'Außentemperatur');
  assert.equal(w.vcontrold.sessions.length, 2);
  w.clock.advance(MINUTE);
});

test('a configuration changed while a discovery runs is applied, not lost', async (t) => {
  const w = await world(t, { connect: false });
  await w.gladys.connect();
  // The first discovery is still in its session when the user saves.
  const first = w.boiler.discover();
  w.boiler.reset();
  const config = { ...w.config, default_commands: false, extra_commands: 'getTempAbgas' };
  await w.fake.configUpdated(config);
  await first;
  assert.deepEqual(
    device(w).features.map((f) => f.external_id.split(':').at(-1)),
    ['cmd_getTempAbgas'],
  );
  assert.equal(w.vcontrold.maxOpen, 1);
});

test('a write command without unit in vito.xml is never sent', async (t) => {
  const w = await world(t, { config: { allow_write: true }, connect: false });
  w.vcontrold.noUnit.add('setTempWWsoll');
  await w.gladys.connect();
  await addBoiler(w);
  assert.equal(featureOf(w, 'hot_water_setpoint').read_only, true);
  assert.equal(featureOf(w, 'room_setpoint').read_only, false);
  const ack = await w.fake.setValue(device(w), featureOf(w, 'hot_water_setpoint'), 45);
  assert.equal(ack.error, MESSAGES.readOnly.fr);
  assert.ok(!w.server.commandsSent().some((line) => line.startsWith('setTempWWsoll')));
});

test('an extra command printed with decimals stays a text, even when whole', async (t) => {
  const w = await world(t, {
    config: { default_commands: false, extra_commands: 'getVolStrom' },
    connect: false,
  });
  w.vcontrold.boiler.commands.getVolStrom[1] = calc(23);
  await w.gladys.connect();
  assert.equal(featureOf(w, 'cmd_getVolStrom').type, 'text');
});

test('vcontrold closing the session after ERR: is the boiler side, not vcontrold down', async (t) => {
  const w = await world(t);
  await addBoiler(w);
  w.vcontrold.closing.add('getTempKist');
  await cycle(w);
  await cycle(w);
  assert.deepEqual(w.fake.connectionStatus.message, MESSAGES.optolink);
  assert.equal(w.fake.sceneEvents.at(-1).data.reason, 'optolink');
});
