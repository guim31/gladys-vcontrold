// -----------------------------------------------------------------------------
// A complete test world: the SDK's fake Gladys, a fake vcontrold on
// 127.0.0.1, a temporary /data, and the integration wired on top through
// registerHandlers.
// -----------------------------------------------------------------------------

import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { registerHandlers } from '../../src/app.js';
import { Store } from '../../src/store.js';
import { startFakeVcontrold } from './fakeVcontrold.js';

// The integration logs its lifecycle; keep the test output readable
// (LOG_LEVEL is read on every log call). LOG_LEVEL=debug npm test shows them.
process.env.LOG_LEVEL ??= 'silent';

export const MINUTE = 60 * 1000;

/** A controllable clock. */
export function createClock(start = Date.parse('2026-12-09T08:00:00Z')) {
  let current = start;
  return {
    now: () => current,
    advance(ms) {
      current += ms;
    },
  };
}

/**
 * @param {object} [options]
 * @param {object} [options.boiler] fake boiler (kw2Boiler())
 * @param {object} [options.config] raw integration config, merged over host and port
 * @param {boolean} [options.connect]
 * @param {string} [options.dataDir]
 */
export async function createWorld({
  boiler,
  config = {},
  connect = true,
  dataDir = mkdtempSync(join(tmpdir(), 'gladys-vcontrold-')),
  clock = createClock(),
} = {}) {
  const server = await startFakeVcontrold(boiler);
  const fullConfig = { host: server.host, port: server.port, language: 'fr', ...config };
  const gladys = createFakeGladys({ config: fullConfig, devices: [] });
  const store = new Store(dataDir);
  const app = registerHandlers(gladys, {
    store,
    timers: false,
    now: clock.now,
    timeouts: { connectMs: 500, commandMs: 500 },
  });
  if (connect) {
    await gladys.connect();
  }
  const world = {
    gladys,
    fake: gladys.fake,
    server,
    vcontrold: server.state,
    app,
    boiler: app.boiler,
    store,
    dataDir,
    clock,
    config: fullConfig,
    async close() {
      await app.stop();
      await server.close();
    },
  };
  return world;
}

/** The discovered boiler. */
export const device = (world) => world.fake.discoveredDevices[0];

/** Adds the boiler to Gladys, as the user would. */
export async function addBoiler(world) {
  await world.fake.deviceCreated(device(world));
}

/** The external id of a feature of the boiler. */
export const featureId = (world, key) =>
  world.gladys.externalIds('boiler', 'vcontrold').feature(key);

/** The feature object of the boiler, by key. */
export const featureOf = (world, key) =>
  device(world).features.find((feature) => feature.external_id === featureId(world, key));

/** One refresh cycle, as the timer runs it, minutes later. */
export async function cycle(world, minutes = 2) {
  world.clock.advance(minutes * MINUTE);
  await world.app.poller.tick();
}
