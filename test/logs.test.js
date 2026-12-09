// -----------------------------------------------------------------------------
// Quiet logs (maintainer's rule): a normal reading cycle writes nothing at the
// info level, a repeated error one line when it starts and one when it ends.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calc } from './helpers/fakeVcontrold.js';
import { addBoiler, createWorld, cycle, device } from './helpers/world.js';

/** Captures every log line (debug included) while `run` runs. */
async function captureLogs(t, run) {
  const lines = [];
  const previous = process.env.LOG_LEVEL;
  process.env.LOG_LEVEL = 'debug';
  const record = (...args) =>
    lines.push(args.map((arg) => (typeof arg === 'string' ? arg : JSON.stringify(arg))).join(' '));
  t.mock.method(console, 'log', record);
  t.mock.method(console, 'error', record);
  try {
    await run();
  } finally {
    process.env.LOG_LEVEL = previous;
    t.mock.restoreAll();
  }
  return lines;
}

const atLeastInfo = (lines) => lines.filter((line) => /\[(INFO|WARN|ERROR)\]/.test(line));

test('a normal reading cycle writes nothing at the info level', async (t) => {
  const world = await createWorld();
  t.after(() => world.close());
  await addBoiler(world);
  world.vcontrold.boiler.commands.getTempA[1] = calc(-7, 'Grad Celsius');
  const lines = await captureLogs(t, async () => {
    await cycle(world);
    await cycle(world, 1);
    await world.fake.poll(device(world));
  });
  assert.ok(lines.length > 0, 'the debug level shows the cycle');
  assert.deepEqual(atLeastInfo(lines), []);
});

test('a failure repeated over cycles: one warning, then one line when it ends', async (t) => {
  const world = await createWorld();
  t.after(() => world.close());
  await addBoiler(world);
  const lines = await captureLogs(t, async () => {
    world.vcontrold.mode = 'refuse';
    for (let i = 0; i < 4; i += 1) {
      await cycle(world);
    }
    world.vcontrold.mode = 'ok';
    await cycle(world);
    await cycle(world);
  });
  const loud = atLeastInfo(lines);
  assert.equal(loud.filter((line) => /\[WARN\]/.test(line)).length, 1, loud.join('\n'));
  assert.equal(loud.filter((line) => /answer again/.test(line)).length, 1, loud.join('\n'));
  assert.equal(loud.filter((line) => /readable again after/.test(line)).length, 1, loud.join('\n'));
  assert.equal(loud.length, 3, loud.join('\n'));
});

test('one command failing every cycle: one warning only', async (t) => {
  const world = await createWorld();
  t.after(() => world.close());
  await addBoiler(world);
  const lines = await captureLogs(t, async () => {
    world.vcontrold.failing.add('getTempKist');
    for (let i = 0; i < 3; i += 1) {
      await cycle(world);
    }
  });
  const loud = atLeastInfo(lines);
  assert.equal(loud.length, 1, loud.join('\n'));
  assert.match(loud[0], /getTempKist: <RECV: read timeout/);
});

test('the Optolink down: one warning for the link, not one per command', async (t) => {
  const world = await createWorld();
  t.after(() => world.close());
  await addBoiler(world);
  const lines = await captureLogs(t, async () => {
    world.vcontrold.optolinkDown = true;
    for (let i = 0; i < 3; i += 1) {
      await cycle(world);
    }
    world.vcontrold.optolinkDown = false;
    await cycle(world);
  });
  const loud = atLeastInfo(lines);
  assert.equal(loud.length, 3, loud.join('\n'));
  assert.match(loud[0], /no command reads the boiler/);
});
