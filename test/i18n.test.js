// -----------------------------------------------------------------------------
// Every text Gladys shows exists in the four languages of its interface
// (English, French, German, Spanish): the manifest, the message tables of the
// code, the feature names and the four documentation files, which keep the
// same sections. German says "du", never the polite "Sie".
// -----------------------------------------------------------------------------

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { LANGUAGES } from '../src/config.js';
import { FEATURE_NAMES, MESSAGES, MODE_ALIASES, MODE_TEXTS, TEMPLATES, TEXT } from '../src/i18n.js';
import { ROLE_KEYS } from '../src/roles.js';

const manifest = JSON.parse(
  await readFile(new URL('../gladys-assistant-integration.json', import.meta.url), 'utf8'),
);
const docs = Object.fromEntries(
  await Promise.all(
    ['en', 'fr', 'de', 'es'].map(async (lang) => [
      lang,
      await readFile(new URL(`../docs/${lang}.md`, import.meta.url), 'utf8'),
    ]),
  ),
);

const LANGS = ['en', 'fr', 'de', 'es'];
const POLITE_GERMAN = /(?<!\p{L})(Sie|Ihr|Ihre|Ihren|Ihrem|Ihrer|Ihres|Ihnen)(?!\p{L})/u;

// Upper bounds, in characters: what the Gladys interface shows without cutting.
const MAX = {
  catalog: 100,
  widgetLabel: 30,
  label: 60,
  placeholder: 60,
  description: 300,
  message: 200,
  short: 24,
  featureName: 40,
};

const sorted = (keys) => [...keys].sort();

/** Checks one multi-language object; returns its problems. */
function problems(value, path, max) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return [`${path} must be a multi-language object`];
  }
  const found = [];
  if (JSON.stringify(sorted(Object.keys(value))) !== JSON.stringify(sorted(LANGS))) {
    found.push(`${path} has [${Object.keys(value)}], expected exactly [${LANGS}]`);
  }
  for (const [lang, text] of Object.entries(value)) {
    found.push(...textProblems(text, `${path}.${lang}`, lang, max));
  }
  return found;
}

function textProblems(text, path, lang, max) {
  if (typeof text !== 'string' || text.trim() === '') {
    return [`${path} is empty`];
  }
  const found = [];
  if (text.length > max) {
    found.push(`${path} has ${text.length} characters (${max} at most)`);
  }
  if (lang === 'de' && POLITE_GERMAN.test(text)) {
    found.push(`${path} uses the polite form: "${text}"`);
  }
  return found;
}

/** Every multi-language object of the manifest, with its length limit. */
function manifestTexts(root) {
  const texts = [];
  const walk = (value, path, key) => {
    if (Array.isArray(value)) {
      value.forEach((item, index) => walk(item, `${path}[${index}]`, key));
      return;
    }
    if (!value || typeof value !== 'object') {
      return;
    }
    const isText =
      ['label', 'description', 'placeholder'].includes(key) ||
      Object.keys(value).some((child) => LANGS.includes(child));
    if (isText) {
      const max =
        path === 'manifest.description' || /^manifest\.widgets\[\d+\]\.description$/.test(path)
          ? MAX.catalog
          : /^manifest\.widgets\[\d+\]\.label$/.test(path)
            ? MAX.widgetLabel
            : /^manifest\.config_schema\[\d+\]\.description$/.test(path)
              ? 1000 // a section description, 1000 per language for the core
              : (MAX[key] ?? MAX.label);
      texts.push({ path, value, max });
      return;
    }
    for (const [child, item] of Object.entries(value)) {
      walk(item, `${path}.${child}`, child);
    }
  };
  walk(root, 'manifest', null);
  return texts;
}

/** Tables written one language at a time: same keys everywhere, no empty text. */
function tableProblems(table, name, max, render = (value) => value) {
  const found = [];
  if (JSON.stringify(sorted(Object.keys(table))) !== JSON.stringify(sorted(LANGS))) {
    found.push(`${name} has [${Object.keys(table)}], expected exactly [${LANGS}]`);
  }
  for (const lang of LANGS) {
    const entries = table[lang] ?? {};
    if (
      JSON.stringify(sorted(Object.keys(entries))) !== JSON.stringify(sorted(Object.keys(table.en)))
    ) {
      found.push(`${name}.${lang} does not have the keys of ${name}.en`);
    }
    for (const [key, value] of Object.entries(entries)) {
      found.push(...textProblems(render(value), `${name}.${lang}.${key}`, lang, max));
    }
  }
  return found;
}

test('the configuration offers the four languages', () => {
  assert.deepEqual(LANGUAGES, LANGS);
});

test('the name is short, recognizable and the same in every language', () => {
  assert.equal(typeof manifest.name, 'string');
  assert.ok(manifest.name.length >= 3 && manifest.name.length <= 30);
});

test('every text of the manifest is in English, French, German and Spanish', () => {
  const texts = manifestTexts(manifest);
  assert.ok(texts.length >= 28, `only ${texts.length} texts found in the manifest`);
  const found = texts.flatMap(({ path, value, max }) => problems(value, path, max));
  assert.deepEqual(found, []);
});

test('the catalog description holds 10 characters at least in every language', () => {
  for (const lang of LANGS) {
    assert.ok(manifest.description[lang].length >= 10, `description.${lang} is too short`);
  }
});

test('feature names: every role, in every language', () => {
  assert.deepEqual(tableProblems(FEATURE_NAMES, 'FEATURE_NAMES', MAX.featureName), []);
  assert.deepEqual(sorted(Object.keys(FEATURE_NAMES.en)), sorted(ROLE_KEYS));
  for (const lang of LANGS) {
    const names = Object.values(FEATURE_NAMES[lang]);
    assert.equal(new Set(names).size, names.length, `two features share a name in ${lang}`);
  }
});

test('operating modes: every alias has a text, in every language', () => {
  assert.deepEqual(tableProblems(MODE_TEXTS, 'MODE_TEXTS', MAX.featureName), []);
  for (const code of Object.values(MODE_ALIASES)) {
    assert.ok(MODE_TEXTS.en[code], code);
  }
  for (const alias of Object.keys(MODE_ALIASES)) {
    assert.equal(alias, alias.toLowerCase(), 'aliases are matched in lower case');
  }
});

test('every message table of the code has the four languages', () => {
  const found = [
    ...Object.entries(TEXT).flatMap(([key, value]) => problems(value, `TEXT.${key}`, MAX.short)),
    ...Object.entries(MESSAGES).flatMap(([key, value]) =>
      problems(value, `MESSAGES.${key}`, MAX.message),
    ),
  ];
  assert.deepEqual(found, []);
});

test('the templates render in every language, within the limits', () => {
  const longest = 'getKA3_KonfiFrostgrenzeM1_GWG';
  const samples = {
    connectionOk: ['VScotHO1 ID=20CB Protokoll:KW,300', 197, '-12.5 °C'],
    commandList: [197, `${longest}, …`],
    unknownCommand: [longest],
    commandFailed: [longest],
    outOfRange: [10, 60],
    setpointSet: [55],
  };
  assert.deepEqual(sorted(Object.keys(samples)), sorted(Object.keys(TEMPLATES)));
  const found = Object.entries(samples).flatMap(([key, args]) =>
    problems(
      Object.fromEntries(LANGS.map((l) => [l, TEMPLATES[key][l](...args)])),
      `TEMPLATES.${key}`,
      MAX.message,
    ),
  );
  assert.deepEqual(found, []);
});

test('the four documentation files have the same sections', () => {
  const outline = (text) =>
    text
      .split('\n')
      .filter((line) => /^#{1,3} /.test(line))
      .map((line) => line.match(/^#+/)[0]);
  const reference = outline(docs.en);
  assert.ok(reference.filter((level) => level === '##').length >= 8);
  for (const lang of LANGS) {
    assert.deepEqual(outline(docs[lang]), reference, `docs/${lang}.md sections`);
    assert.ok(docs[lang].length >= 300, `docs/${lang}.md is too short for the store`);
    // Same table: one row per feature in every language.
    const rows = docs[lang].split('\n').filter((line) => line.startsWith('| ')).length;
    assert.equal(rows, docs.en.split('\n').filter((line) => line.startsWith('| ')).length, lang);
    assert.match(docs[lang], /github\.com\/openv\/vcontrold/);
  }
  assert.doesNotMatch(docs.de, POLITE_GERMAN);
});

test('the docs say it was developed without the hardware, and not affiliated', () => {
  assert.match(docs.en, /Developed without the hardware: feedback welcome/);
  assert.match(docs.fr, /Développée sans le matériel/);
  assert.match(docs.de, /Ohne die Hardware entwickelt/);
  assert.match(docs.es, /Desarrollada sin el equipo/);
  assert.match(docs.en, /not affiliated with Viessmann/);
});

test('the guard catches a missing language, an empty text and the polite German form', () => {
  assert.equal(problems({ en: 'Heat', fr: 'Chaleur', de: 'Wärme' }, 'x', 60).length, 1);
  assert.equal(problems({ en: 'Heat', fr: 'Chaleur', de: '', es: 'Calor' }, 'x', 60).length, 1);
  assert.equal(problems({ en: 'a', fr: 'a', de: 'a', es: 'a', it: 'a' }, 'x', 60).length, 1);
  assert.equal(problems({ en: 'a', fr: 'a', de: 'a'.repeat(61), es: 'a' }, 'x', 60).length, 1);
  for (const polite of ['Wählen Sie', 'Ihr Gerät', 'Ihre Pumpe', 'mit Ihrem', 'Ihnen']) {
    assert.equal(problems({ en: 'a', fr: 'a', de: polite, es: 'a' }, 'x', 60).length, 1, polite);
  }
  assert.deepEqual(
    problems({ en: 'a', fr: 'a', de: 'Siebenschläfer, ihre', es: 'a' }, 'x', 60),
    [],
  );
  const forgotten = structuredClone(manifest);
  delete forgotten.widgets[0].settings[0].label.de;
  const found = manifestTexts(forgotten).flatMap(({ path, value, max }) =>
    problems(value, path, max),
  );
  assert.deepEqual(found, [
    'manifest.widgets[0].settings[0].label has [en,fr,es], expected exactly [en,fr,de,es]',
  ]);
});
