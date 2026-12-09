// -----------------------------------------------------------------------------
// Consistency checks between `gladys-assistant-integration.json` and the code.
// The manifest is validated by the store indexer, but nothing there can know
// which handlers the code actually registers — these tests keep both in sync.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { ACTIONS, SCENE_ACTIONS, TRIGGERS, WIDGET_KEY } from '../src/app.js';
import { DEFAULT_CONFIG, LANGUAGES, POLL_MINUTES } from '../src/config.js';
import { REASON } from '../src/boiler.js';
import { SETPOINT_RANGE, KIND } from '../src/roles.js';
import { addBoiler, createWorld, cycle } from './helpers/world.js';

const manifest = JSON.parse(
  await readFile(new URL('../gladys-assistant-integration.json', import.meta.url), 'utf8'),
);
const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));

// Every list of form fields the manifest can declare (same field grammar).
const allFields = [
  ...(manifest.config_schema ?? []),
  ...[
    ...(manifest.actions ?? []),
    ...(manifest.scene_triggers ?? []),
    ...(manifest.scene_actions ?? []),
  ].flatMap((item) => item.fields ?? []),
  ...(manifest.widgets ?? []).flatMap((widget) => widget.settings ?? []),
];

// The handlers the integration actually registers on the SDK.
const probe = await createWorld({ connect: false });
const registered = probe.gladys;
await probe.close();
const handlerKeys = (prefix) =>
  Object.keys(registered.handlers)
    .filter((key) => key.startsWith(prefix))
    .map((key) => key.slice(prefix.length));

const keysOf = (list) => (list ?? []).map((entry) => entry.key);

function minGladysVersion() {
  const match = manifest.gladys_version.match(/>=\s*(\d+)\.(\d+)\.(\d+)/);
  assert.ok(match, 'gladys_version must declare a minimum version');
  return match.slice(1).map(Number);
}

function isAtLeast(version, required) {
  for (let i = 0; i < required.length; i += 1) {
    if (version[i] !== required[i]) {
      return version[i] > required[i];
    }
  }
  return true;
}

test('identity: name, image, local transport, climate category', () => {
  assert.equal(manifest.name, 'Viessmann vcontrold');
  assert.equal(manifest.type, 'device');
  assert.equal(manifest.docker_image, `ghcr.io/guim31/gladys-vcontrold:${manifest.version}`);
  assert.equal(
    manifest.cover_image,
    'https://raw.githubusercontent.com/guim31/gladys-vcontrold/main/cover.png',
  );
  assert.deepEqual(manifest.transports, ['local']);
  assert.deepEqual(manifest.categories, ['climate']);
  assert.equal(pkg.name, 'gladys-vcontrold');
});

test('every manifest action has a registered handler, and vice versa', () => {
  assert.deepEqual(keysOf(manifest.actions), Object.values(ACTIONS));
  assert.deepEqual(handlerKeys('action:').sort(), keysOf(manifest.actions).sort());
});

test('the scene action has a handler, with the outputs the code returns', () => {
  assert.deepEqual(keysOf(manifest.scene_actions), Object.values(SCENE_ACTIONS));
  assert.deepEqual(handlerKeys('sceneAction:'), Object.values(SCENE_ACTIONS));
  assert.deepEqual(keysOf(manifest.scene_actions[0].outputs), ['value', 'text', 'unit']);
});

test('the widget has a content and an action handler', () => {
  assert.deepEqual(keysOf(manifest.widgets), [WIDGET_KEY]);
  assert.deepEqual(handlerKeys('widget:'), [WIDGET_KEY]);
  assert.deepEqual(handlerKeys('widgetAction:'), [WIDGET_KEY]);
});

test('the triggers carry the filters and variables the code sends', async (t) => {
  assert.deepEqual(keysOf(manifest.scene_triggers), Object.values(TRIGGERS));
  const world = await createWorld();
  t.after(() => world.close());
  await addBoiler(world);
  world.vcontrold.mode = 'refuse';
  await cycle(world);
  await cycle(world);
  world.vcontrold.mode = 'ok';
  await cycle(world);
  assert.equal(world.fake.sceneEvents.length, 2);
  for (const event of world.fake.sceneEvents) {
    const trigger = manifest.scene_triggers.find((entry) => entry.key === event.key);
    const declared = [...new Set([...keysOf(trigger.fields), ...keysOf(trigger.variables)])];
    assert.deepEqual(Object.keys(event.data).sort(), declared.sort(), event.key);
  }
  const reason = manifest.scene_triggers[0].fields.find((field) => field.key === 'reason');
  assert.deepEqual(
    reason.options.map((option) => option.value),
    Object.values(REASON),
  );
});

test('the setpoint bounds of the documentation are the code ones', () => {
  const allow = manifest.config_schema.find((field) => field.key === 'allow_write');
  const { min: hotMin, max: hotMax } = SETPOINT_RANGE[KIND.SETPOINT_HOT_WATER];
  const { min: roomMin, max: roomMax } = SETPOINT_RANGE[KIND.SETPOINT_ROOM];
  assert.match(allow.description.en, new RegExp(`${hotMin} to ${hotMax} °C`));
  assert.match(allow.description.en, new RegExp(`${roomMin} to ${roomMax} °C`));
});

test('the language and refresh fields match the code', () => {
  const language = manifest.config_schema.find((field) => field.key === 'language');
  assert.deepEqual(
    language.options.map((option) => option.value),
    LANGUAGES,
  );
  const poll = manifest.config_schema.find((field) => field.key === 'poll_interval');
  assert.equal(poll.min, POLL_MINUTES.min);
  assert.equal(poll.max, POLL_MINUTES.max);
  // Rendered without `step`: the browser only accepts min + k, so integers only.
  for (const field of manifest.config_schema.filter((f) => f.type === 'number')) {
    for (const value of [field.min, field.max, field.default]) {
      assert.ok(Number.isInteger(value), `${field.key}: ${value} is an integer`);
    }
  }
});

test('no secret field in an action, a scene or a widget', () => {
  for (const field of allFields) {
    assert.notEqual(field.type, 'secret', field.key);
  }
});

test('categories and capabilities fit the minimum Gladys version', () => {
  assert.ok(manifest.categories.length >= 1 && manifest.categories.length <= 3);
  assert.ok(isAtLeast(minGladysVersion(), [5, 1, 0]));
});

test('config_schema defaults stay consistent with DEFAULT_CONFIG', () => {
  for (const field of manifest.config_schema) {
    if (field.default !== undefined) {
      assert.equal(DEFAULT_CONFIG[field.key], field.default, field.key);
    }
  }
});

test('section fields are purely presentational', () => {
  const sections = manifest.config_schema.filter((f) => f.type === 'section');
  assert.ok(sections.length > 0);
  for (const section of sections) {
    assert.equal(section.required, undefined);
    assert.equal(section.default, undefined);
    assert.equal(section.placeholder, undefined);
    assert.ok(!(section.key in DEFAULT_CONFIG));
    for (const link of section.links ?? []) {
      assert.match(link.url, /^https:\/\//);
    }
  }
});

test('dynamic selects declare a source and no static options', () => {
  const dynamicSelects = allFields.filter((f) => f.source !== undefined);
  assert.ok(dynamicSelects.length > 0);
  for (const field of dynamicSelects) {
    assert.equal(field.source, 'devices');
    assert.equal(field.options, undefined, field.key);
  }
});

test('the manifest version is the package version, and the image is tagged with it', () => {
  assert.equal(manifest.version, pkg.version);
  assert.ok(manifest.docker_image.endsWith(`:${manifest.version}`));
});

test('the catalog description holds 10 to 100 characters per language', () => {
  for (const [lang, text] of Object.entries(manifest.description)) {
    assert.ok(text.length >= 10 && text.length <= 100, `description.${lang}: ${text.length}`);
  }
});

test('field placeholders are multi-language objects', () => {
  const withPlaceholder = allFields.filter((f) => f.placeholder !== undefined);
  assert.ok(withPlaceholder.length > 0);
  for (const field of withPlaceholder) {
    assert.equal(typeof field.placeholder, 'object', field.key);
    assert.ok(field.placeholder.en, field.key);
  }
});
