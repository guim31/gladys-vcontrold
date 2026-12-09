// -----------------------------------------------------------------------------
// Conformity with the Gladys core, on every device discovered from realistic
// fixtures: a Vitotronic 200 KW2 with the usual commands, the same with
// writing allowed and extra commands, and the P300 boiler of the real
// vcontrold (its command list) — in every feature-name language.
//
// The table (test/fixtures/gladys-feature-table.json) is extracted from the
// core code: a category/type couple missing there shows as "undefined" or
// without icon in Gladys, a poll frequency outside its list is a 400 on
// discovery, a feature without min/max is a 422 on "Add to Gladys".
// Do not loosen this test to make it pass: fix the integration.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { REAL, calc, kw2Boiler } from './helpers/fakeVcontrold.js';
import { addBoiler, createWorld } from './helpers/world.js';
import { parseCommands } from '../src/vcontrold/values.js';

const table = JSON.parse(
  await readFile(new URL('./fixtures/gladys-feature-table.json', import.meta.url), 'utf8'),
);

/** The P300 boiler of the real vcontrold: its command list, the values it gave. */
function p300Boiler() {
  const commands = {};
  for (const { name, description } of parseCommands(REAL.commands)) {
    commands[name] = [description, (REAL.replies[name] ?? calc(1)).trim()];
  }
  commands.getBrennerStatus[1] = calc(45, '%'); // PR1 unit of the 20CB
  return { device: REAL.device.trim(), commands };
}

const EXTRAS = 'getTempAbgas, getVolStrom, getPumpeStatusM1, getBetriebArtM1';

const setups = [
  ['KW2, defaults', kw2Boiler(), {}],
  ['KW2, writing and extras', kw2Boiler(), { allow_write: true, extra_commands: EXTRAS }],
  ['P300 of the real vcontrold', p300Boiler(), { extra_commands: 'getVolStrom getTempAtp get' }],
];

for (const language of ['en', 'fr', 'de', 'es']) {
  for (const [label, boiler, config] of setups) {
    test(`the discovered device follows the Gladys rules (${label}, ${language})`, async (t) => {
      const world = await createWorld({ boiler, config: { ...config, language } });
      t.after(() => world.close());
      const devices = world.fake.discoveredDevices;
      assert.equal(devices.length, 1);

      for (const device of devices) {
        const where = device.name;
        if (device.poll_frequency === undefined) {
          assert.notEqual(device.should_poll, true, `${where}: should_poll without poll_frequency`);
        } else {
          assert.equal(device.should_poll, true, `${where}: poll_frequency without should_poll`);
          assert.ok(table.poll_frequencies_ms.includes(device.poll_frequency));
        }

        assert.ok(device.features.length >= 5, `${where}: features missing`);
        const externalIds = new Set();
        const names = new Set();
        for (const feature of device.features) {
          const at = `${where} / ${feature.name}`;
          const pair = table.pairs[`${feature.category}/${feature.type}`];
          assert.ok(
            pair,
            `${at}: ${feature.category}/${feature.type} is not a couple Gladys knows`,
          );
          assert.ok(pair.label_en && pair.label_fr && pair.icon, `${at}: couple without label`);

          assert.equal(typeof feature.min, 'number', `${at}: min must be a number`);
          assert.equal(typeof feature.max, 'number', `${at}: max must be a number`);
          assert.ok(Number.isFinite(feature.min) && Number.isFinite(feature.max), at);
          assert.ok(feature.min <= feature.max, `${at}: min > max`);
          assert.equal(typeof feature.read_only, 'boolean', `${at}: read_only`);
          assert.equal(typeof feature.has_feedback, 'boolean', `${at}: has_feedback`);
          if (feature.unit !== undefined) {
            assert.ok(table.units.includes(feature.unit), `${at}: unknown unit ${feature.unit}`);
            const allowed = table.units_by_category[feature.category];
            if (allowed) {
              assert.ok(
                allowed.flat().includes(feature.unit),
                `${at}: ${feature.unit} not allowed`,
              );
            }
          }
          assert.ok(feature.name.trim() !== '' && feature.name.length <= 40, at);
          assert.ok(!externalIds.has(feature.external_id), `${at}: duplicate external_id`);
          externalIds.add(feature.external_id);
          assert.ok(!names.has(feature.name), `${at}: duplicate feature name on the device`);
          names.add(feature.name);
        }
      }
    });
  }
}

test('the published states only ever target features of the discovered device', async (t) => {
  for (const [, boiler, config] of setups) {
    const world = await createWorld({ boiler, config });
    t.after(() => world.close());
    await addBoiler(world);
    const known = new Set(world.fake.discoveredDevices[0].features.map((f) => f.external_id));
    assert.ok(world.fake.states.length >= 5);
    for (const state of world.fake.states) {
      assert.ok(known.has(state.device_feature_external_id), state.device_feature_external_id);
      if (state.text !== undefined) {
        assert.ok(state.text.trim() !== '', `${state.device_feature_external_id}: empty text`);
      } else {
        assert.ok(Number.isFinite(state.state), state.device_feature_external_id);
      }
    }
  }
});

test('the burner of the P300 reads its modulation: above 0 is on', async (t) => {
  const world = await createWorld({ boiler: p300Boiler() });
  t.after(() => world.close());
  await addBoiler(world);
  const burner = world.gladys.externalIds('boiler', 'vcontrold').feature('burner');
  assert.equal(world.fake.lastState(burner), 1);
});
