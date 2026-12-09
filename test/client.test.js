// -----------------------------------------------------------------------------
// The vcontrold client against the fake server: one session per call, closed
// by quit, never two at a time, and every way a server can fail.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { ERROR_KIND, VcontroldError, createClient } from '../src/vcontrold/client.js';
import { REAL, startFakeVcontrold } from './helpers/fakeVcontrold.js';

const TIMEOUTS = { connectMs: 300, commandMs: 300 };

async function setup(t) {
  const server = await startFakeVcontrold();
  t.after(() => server.close());
  const client = createClient({
    getConfig: () => ({ host: server.host, port: server.port }),
    timeouts: TIMEOUTS,
  });
  return { server, client };
}

test('a session runs its commands, then says quit', async (t) => {
  const { server, client } = await setup(t);
  const replies = await client.session(async (session) => [
    await session.run('getTempA'),
    await session.run('nope'),
  ]);
  assert.deepEqual(replies, ['-3.500000 Grad Celsius\n', REAL.errors.unknown]);
  // Give the server the time to read the last line.
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.deepEqual(server.state.sessions, [['getTempA', 'nope', 'quit']]);
});

test('sessions never overlap: vcontrold holds the Optolink for the whole session', async (t) => {
  const { server, client } = await setup(t);
  await Promise.all(
    [1, 2, 3].map(() =>
      client.session(async (session) => {
        await session.run('getTempA');
        await session.run('getTempKist');
      }),
    ),
  );
  assert.equal(server.state.sessions.length, 3);
  assert.equal(server.state.maxOpen, 1);
});

const failure = (kind) => (err) => err instanceof VcontroldError && err.kind === kind;

test('a closed port: connection error', async (t) => {
  // A port nobody listens on.
  const probe = net.createServer();
  await new Promise((resolve) => probe.listen(0, '127.0.0.1', resolve));
  const { port } = probe.address();
  await new Promise((resolve) => probe.close(resolve));
  const client = createClient({
    getConfig: () => ({ host: '127.0.0.1', port }),
    timeouts: TIMEOUTS,
  });
  await assert.rejects(
    client.session(() => null),
    failure(ERROR_KIND.CONNECTION),
  );
  t.diagnostic('ECONNREFUSED as expected');
});

test('a server closing at once, a silent one, a foreign one', async (t) => {
  const { server, client } = await setup(t);
  server.state.mode = 'refuse';
  await assert.rejects(
    client.session(() => null),
    failure(ERROR_KIND.CONNECTION),
  );
  server.state.mode = 'silent';
  await assert.rejects(
    client.session(() => null),
    failure(ERROR_KIND.TIMEOUT),
  );
  server.state.mode = 'foreign';
  await assert.rejects(
    client.session(() => null),
    failure(ERROR_KIND.PROTOCOL),
  );
  // The queue goes on after failures.
  server.state.mode = 'ok';
  assert.equal(await client.session((s) => s.run('getTempWWist')), '48.900000 Grad Celsius\n');
});

test('a command holds one line; a session the server ends fails cleanly', async (t) => {
  const { client } = await setup(t);
  await assert.rejects(
    client.session((session) => session.run('getTempA\ngetTempKist')),
    failure(ERROR_KIND.COMMAND),
  );
  // "quit" answered "good bye!" and no prompt: the next command never gets one.
  await assert.rejects(
    client.session((session) => session.run('quit').then(() => session.run('getTempA'))),
    (err) => err instanceof VcontroldError,
  );
});

test('vcontrold closing after an ERR: (failed pre-command) is a command failure', async (t) => {
  const { server, client } = await setup(t);
  server.state.closing.add('getTempA');
  await assert.rejects(
    client.session((session) => session.run('getTempA')),
    failure(ERROR_KIND.COMMAND),
  );
});
