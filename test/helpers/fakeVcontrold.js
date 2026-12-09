// -----------------------------------------------------------------------------
// A fake vcontrold on 127.0.0.1, faithful to vcontrold.c: the `vctrld>`
// prompt without a new line, `name: description` lines for `commands`, values
// as `%f %s`, `OK` for a write, `ERR:` lines on failure, `good bye!` on quit.
// The replies of test/fixtures/vcontrold/p300-vsim.json come from the real
// vcontrold; the boiler below is a Vitotronic 200 KW2 as the community
// vito.xml describe it.
// -----------------------------------------------------------------------------

import net from 'node:net';
import { readFileSync } from 'node:fs';

export const REAL = JSON.parse(
  readFileSync(new URL('../fixtures/vcontrold/p300-vsim.json', import.meta.url), 'utf8'),
);

const PROMPT = 'vctrld>';

/** `%f %s`, as unit.c prints a value with a `calc` unit. */
export const calc = (value, entity = '') => `${value.toFixed(6)} ${entity}`;

/** A Vitotronic 200 KW2: command -> { description, reply } (reply without new line). */
export function kw2Boiler() {
  return {
    device: 'V200KW2 (ID=2098) (Protocol=KW2)',
    commands: {
      getTempA: ['Ermittle die Aussentemperatur in Grad C', calc(-3.5, 'Grad Celsius')],
      getTempKist: ['Ermittle die Kesseltemperatur in Grad C', calc(58.2, 'Grad Celsius')],
      getTempVListM1: ['Ermittle die Vorlauftemperatur M1 in Grad C', calc(41.7, 'Grad Celsius')],
      getTempWWist: ['Ermittle die Warmwassertemperatur in Grad C', calc(48.9, 'Grad Celsius')],
      getBrennerStatus: ['Ermittle den Brennerstatus', '1'],
      getBrennerStunden1: ['Ermittle die Brennerstunden Stufe 1', calc(8123.45, 'Stunden')],
      getBrennerStarts: ['Ermittle die Brennerstarts', calc(23456)],
      getBetriebArtM1: ['Betriebsart M1', 'H+WW'],
      getTempWWsoll: ['Ermittle die Warmwassersolltemperatur in Grad C', calc(50, 'Grad Celsius')],
      setTempWWsoll: ['Setze die Warmwassersolltemperatur in Grad C', 'OK'],
      getTempRaumNorSollM1: ['Ermittle die Raumsolltemperatur normal M1', calc(20, 'Grad Celsius')],
      setTempRaumNorSollM1: ['Setze die Raumsolltemperatur normal M1', 'OK'],
      getTempAbgas: ['Ermittle die Abgastemperatur in Grad C', calc(112.3, 'Grad Celsius')],
      getVolStrom: ['Ermittle den Volumenstrom', calc(620, 'l/h')],
      getPumpeStatusM1: ['Ermittle den Status der Pumpe M1', '0'],
      setBrennerStarts: ['Setze die Brennerstarts', 'OK'],
    },
  };
}

/**
 * Starts the fake server.
 * @param {ReturnType<typeof kw2Boiler>} [boiler]
 */
export async function startFakeVcontrold(boiler = kw2Boiler()) {
  const state = {
    boiler,
    /** 'ok' | 'refuse' (closes at once) | 'silent' (no prompt) | 'foreign' (not vcontrold) */
    mode: 'ok',
    /** Every command failing as the Optolink does when it is unplugged. */
    optolinkDown: false,
    /** Commands answering ERR (read timeout). */
    failing: new Set(),
    /** Write commands answering `SYNC (NOT OK)`. */
    refusing: new Set(),
    /** Commands defined without <unit> in the vito.xml (`detail` shows no Unit line). */
    noUnit: new Set(),
    /** Commands whose failing pre-command makes vcontrold close the session. */
    closing: new Set(),
    /** Every session: the lines received, in order. */
    sessions: [],
    open: 0,
    maxOpen: 0,
  };
  const sockets = new Set();

  function answer(line) {
    const [command, ...rest] = line.split(' ');
    const parameter = rest.join(' ');
    if (line === 'commands') {
      return Object.entries(state.boiler.commands)
        .map(([name, [description]]) => `${name}: ${description}\n`)
        .join('');
    }
    if (line === 'device') {
      return `${state.boiler.device}\n`;
    }
    if (line === 'version') {
      return REAL.version;
    }
    if (command === 'detail') {
      // As vcontrold.c prints it: the send line, then the unit block if any.
      if (!state.boiler.commands[parameter]) {
        return `ERR: command ${parameter} unknown\n`;
      }
      if (parameter === 'setTempWWsoll' && !state.noUnit.has(parameter)) {
        return REAL.detail.setTempWWsoll;
      }
      // Without <unit>, the send line has a bare SEND BYTES, but the reply's
      // SetReturnStatus unit is still listed.
      const unit = state.noUnit.has(parameter) ? '' : ' UTI';
      return (
        `${parameter}: SEND 00 02 23 06 01;SEND BYTES${unit};RECV 1 SR\n` +
        '\tUnit: SetReturnStatus (SR)\n\t  Type: enum\n'
      );
    }
    const known = state.boiler.commands[command];
    if (!known) {
      return line ? REAL.errors.unknown : '';
    }
    if (state.optolinkDown) {
      return REAL.errors.openFailed;
    }
    if (state.failing.has(command)) {
      return REAL.errors.readTimeout.replace('getTempKist', line);
    }
    if (command.startsWith('set')) {
      if (state.refusing.has(command)) {
        return 'SYNC (NOT OK)\n';
      }
      const getter = state.boiler.commands[`get${command.slice(3)}`];
      if (getter && parameter !== '') {
        getter[1] = calc(Number(parameter), 'Grad Celsius');
      }
      return 'OK\n';
    }
    return `${known[1]}\n`;
  }

  const server = net.createServer((socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => {});
    if (state.mode === 'refuse') {
      socket.destroy();
      return;
    }
    if (state.mode === 'foreign') {
      socket.write('SSH-2.0-OpenSSH_9.6\r\n');
      return;
    }
    if (state.mode === 'silent') {
      return;
    }
    const lines = [];
    state.sessions.push(lines);
    state.open += 1;
    state.maxOpen = Math.max(state.maxOpen, state.open);
    socket.on('close', () => {
      state.open -= 1;
    });
    socket.setEncoding('utf8');
    let buffer = '';
    socket.write(PROMPT);
    socket.on('data', (chunk) => {
      buffer += chunk;
      let at;
      while ((at = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, at).replace(/\r$/, '');
        buffer = buffer.slice(at + 1);
        lines.push(line);
        if (line.startsWith('quit')) {
          socket.end(REAL.quit);
          return;
        }
        if (state.closing.has(line.split(' ')[0])) {
          // vcontrold.c: a failed pre-command sends ERR: and breaks the loop.
          socket.end(REAL.errors.readTimeout);
          return;
        }
        // vcontrold answers a few milliseconds later (the Optolink round trip).
        setImmediate(() => {
          if (!socket.destroyed) {
            socket.write(`${answer(line)}${PROMPT}`);
          }
        });
      }
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  return {
    state,
    host: '127.0.0.1',
    port,
    /** The commands of every session, flattened, without `quit`. */
    commandsSent: () => state.sessions.flat().filter((line) => line !== 'quit'),
    async close() {
      for (const socket of sockets) {
        socket.destroy();
      }
      await new Promise((resolve) => server.close(resolve));
    },
  };
}
