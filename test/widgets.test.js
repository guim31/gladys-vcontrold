// -----------------------------------------------------------------------------
// The "Boiler" widget: within the core budget, bound to features that exist,
// the hot water buttons only when writing is allowed, refusals in red.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateWidgetContent } from '@gladysassistant/integration-sdk';
import { MESSAGES } from '../src/i18n.js';
import { addBoiler, createWorld, device, featureId } from './helpers/world.js';

async function world(t, config) {
  const w = await createWorld({ config });
  t.after(() => w.close());
  await addBoiler(w);
  return w;
}

const show = (w, settings = {}, language = 'fr') =>
  w.fake.widgetGet('boiler', {
    settings: { device: device(w).external_id, ...settings },
    language,
  });

const budget = (content) => {
  assert.ok(content.components.length <= 8);
  assert.ok(content.components.filter((c) => c.type === 'text').length <= 2);
  assert.doesNotThrow(() => validateWidgetContent(content));
};

test('the content: four tiles bound to real features, one status list, no button by default', async (t) => {
  const w = await world(t);
  const { data } = await show(w);
  const { content } = data;
  budget(content);
  const known = new Set(device(w).features.map((f) => f.external_id));
  const tiles = content.components.filter((c) => c.type === 'value');
  assert.equal(tiles.length, 4);
  for (const tile of tiles) {
    assert.ok(known.has(tile.device_feature), tile.device_feature);
  }
  const status = content.components.find((c) => c.type === 'status');
  assert.deepEqual(
    status.items.map((item) => [item.label, item.value]),
    [
      ['vcontrold', 'Connecté'],
      ['Brûleur', 'En marche'],
      ['Mode', 'Chauffage et eau chaude'],
      ['Heures brûleur', '8123.5 h'],
      ['Consigne eau chaude', '50 °C'],
      ['Consigne ambiante', '20 °C'],
    ],
  );
  assert.equal(content.components.filter((c) => c.type === 'button').length, 0);
  assert.equal(tiles[0].device_feature, featureId(w, 'outdoor_temperature'));
});

test('the language of the dashboard, not the one of the configuration', async (t) => {
  const w = await world(t);
  const { data } = await show(w, {}, 'de');
  assert.equal(data.content.components[0].label, 'Außen');
});

test('writing allowed: the hot water buttons, hidden by the setting', async (t) => {
  const w = await world(t, { allow_write: true });
  const buttons = (content) => content.components.filter((c) => c.type === 'button');
  const { data } = await show(w);
  budget(data.content);
  assert.deepEqual(
    buttons(data.content).map((b) => b.action.key),
    ['hot_water_down', 'hot_water_up'],
  );
  const hidden = await show(w, { show_controls: false });
  assert.equal(buttons(hidden.data.content).length, 0);
});

test('the buttons write the setpoint, in green; refusals in red', async (t) => {
  const w = await world(t, { allow_write: true });
  const settings = { device: device(w).external_id };
  const up = await w.fake.widgetAction('boiler', 'hot_water_up', {}, { settings });
  assert.equal(up.success, true);
  assert.equal(up.data.message.fr, 'Consigne eau chaude : 51 °C.');
  assert.equal(w.fake.lastState(featureId(w, 'hot_water_setpoint')), 51);
  w.vcontrold.refusing.add('setTempWWsoll');
  const refused = await w.fake.widgetAction('boiler', 'hot_water_down', {}, { settings });
  assert.equal(refused.success, false);
  assert.equal(refused.error.fr, MESSAGES.writeFailed.fr);
  const unknown = await w.fake.widgetAction('boiler', 'nope', {}, { settings });
  assert.equal(unknown.success, false);
});

test('the buttons stop at the bounds, and refuse while writing is off', async (t) => {
  const w = await world(t, { allow_write: true });
  const settings = { device: device(w).external_id };
  w.vcontrold.boiler.commands.getTempWWsoll[1] = '60.000000 Grad Celsius';
  await w.fake.configUpdated({ ...w.config, allow_write: true });
  const limit = await w.fake.widgetAction('boiler', 'hot_water_up', {}, { settings });
  assert.equal(limit.success, false);
  assert.equal(limit.error.fr, MESSAGES.setpointLimit.fr);
  await w.fake.configUpdated({ ...w.config, allow_write: false });
  const off = await w.fake.widgetAction('boiler', 'hot_water_down', {}, { settings });
  assert.equal(off.success, false);
  assert.equal(off.error.en, MESSAGES.writeDisabled.en);
});

test('no device picked, or not configured: a sentence', async (t) => {
  const w = await world(t);
  const none = await w.fake.widgetGet('boiler', { settings: {}, language: 'es' });
  assert.equal(none.data.content.components[0].text, MESSAGES.pickDevice.es);
  await w.fake.configUpdated({ ...w.config, host: '' });
  const unset = await show(w);
  assert.equal(unset.data.content.components[0].text, MESSAGES.notConfigured.fr);
});
