// -----------------------------------------------------------------------------
// vcontrold client: its text protocol over TCP (port 3002 by default).
//
// The protocol, as vcontrold.c writes it (openv/vcontrold):
// - on connection, the server sends the prompt `vctrld>`, without a new line;
// - the client sends one command per line; the server answers zero or more
//   lines, then the prompt again;
// - a value reads `26.299999 Grad Celsius` (`%f %s`, value and unit of the
//   vito.xml), an enumeration its text (`H+WW`), a write `OK`;
// - any failure is reported by lines starting with `ERR:` (unknown command,
//   Optolink timeout, device not opened);
// - `quit` answers `good bye!` and closes the connection.
//
// vcontrold opens the Optolink at the first command of a session and keeps it
// (and its semaphore) until the session ends: other clients (vclient, cron
// scripts) wait meanwhile. So one session per cycle, short, closed by `quit`,
// and never two at a time from this container.
// -----------------------------------------------------------------------------

import net from 'node:net';

export const PROMPT = 'vctrld>';

/** Error kinds: what went wrong, for the messages and the connection state. */
export const ERROR_KIND = {
  CONNECTION: 'connection', // refused, unreachable, unknown host, closed
  TIMEOUT: 'timeout', // no answer in time
  PROTOCOL: 'protocol', // something answers, but not vcontrold
  COMMAND: 'command', // vcontrold answered ERR:
};

export class VcontroldError extends Error {
  /**
   * @param {string} kind one of ERROR_KIND
   * @param {string} message never carries more than the host and the command
   */
  constructor(kind, message) {
    super(message);
    this.name = 'VcontroldError';
    this.kind = kind;
  }
}

// A vcontrold answer is a few lines; more than this is not vcontrold.
const MAX_BUFFER = 512 * 1024;

/** The first `ERR:` line of a reply, without the prefix, or null. */
export function errorOf(reply) {
  const line = reply.split('\n').find((candidate) => candidate.startsWith('ERR:'));
  return line === undefined ? null : line.slice(4).trim() || 'error';
}

/**
 * Opens one session, runs `work(session)`, then says `quit` and closes.
 * @param {object} options
 * @param {string} options.host
 * @param {number} options.port
 * @param {(session: { run: (command: string) => Promise<string> }) => Promise<any>} work
 * @param {object} [options.timeouts] { connectMs, commandMs }
 * @param {typeof net.connect} [options.connect]
 */
export async function withSession({ host, port, timeouts = {}, connect = net.connect }, work) {
  const connectMs = timeouts.connectMs ?? 5000;
  const commandMs = timeouts.commandMs ?? 20000;
  const where = `${host}:${port}`;

  const socket = connect({ host, port });
  socket.setEncoding('utf8');
  socket.setNoDelay?.(true);

  let buffer = '';
  let failure = null;
  /** The pending wait for the prompt: { resolve, reject, timer } */
  let waiting = null;

  const fail = (error) => {
    failure ??= error;
    if (waiting) {
      const { reject, timer } = waiting;
      waiting = null;
      clearTimeout(timer);
      reject(failure);
    }
  };

  const deliver = () => {
    if (!waiting) {
      return;
    }
    const at = buffer.indexOf(PROMPT);
    if (at === -1) {
      return;
    }
    const reply = buffer.slice(0, at);
    buffer = buffer.slice(at + PROMPT.length);
    const { resolve, timer } = waiting;
    waiting = null;
    clearTimeout(timer);
    resolve(reply.replace(/\r/g, ''));
  };

  socket.on('data', (chunk) => {
    buffer += chunk;
    if (buffer.length > MAX_BUFFER) {
      fail(new VcontroldError(ERROR_KIND.PROTOCOL, `${where} sends too much: not vcontrold?`));
      socket.destroy();
      return;
    }
    deliver();
  });
  socket.on('error', (err) => {
    const code = err.code ? ` (${err.code})` : '';
    fail(new VcontroldError(ERROR_KIND.CONNECTION, `cannot reach vcontrold at ${where}${code}`));
  });
  socket.on('close', () => {
    // vcontrold closes after an `ERR:` when a pre-command fails: a command
    // failure, not a server down.
    const error = errorOf(buffer);
    fail(
      error
        ? new VcontroldError(ERROR_KIND.COMMAND, `vcontrold closed the session: ${error}`)
        : new VcontroldError(ERROR_KIND.CONNECTION, `vcontrold at ${where} closed the connection`),
    );
  });

  /** Waits for the next prompt; resolves the text before it. */
  const nextPrompt = (ms, onTimeout) =>
    new Promise((resolve, reject) => {
      if (failure) {
        reject(failure);
        return;
      }
      const timer = setTimeout(() => {
        waiting = null;
        reject(onTimeout());
        socket.destroy();
      }, ms);
      waiting = { resolve, reject, timer };
      deliver();
    });

  try {
    // The greeting: the prompt alone. Data without it is another service.
    await nextPrompt(connectMs, () =>
      buffer.length > 0
        ? new VcontroldError(ERROR_KIND.PROTOCOL, `${where} answers, but not as vcontrold`)
        : new VcontroldError(ERROR_KIND.TIMEOUT, `no answer from vcontrold at ${where}`),
    );
    const session = {
      async run(command) {
        if (/[\r\n]/.test(command)) {
          throw new VcontroldError(ERROR_KIND.COMMAND, 'a command holds one line');
        }
        const reply = nextPrompt(
          commandMs,
          () =>
            new VcontroldError(ERROR_KIND.TIMEOUT, `${command}: no answer within ${commandMs} ms`),
        );
        socket.write(`${command}\n`);
        return reply;
      },
    };
    return await work(session);
  } finally {
    await close(socket);
  }
}

/**
 * Says `quit` (vcontrold releases the Optolink at once, answers "good bye!"
 * and closes) and waits for the close, one second at most: the next session
 * must not find the previous one still open.
 */
function close(socket) {
  if (socket.destroyed) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const timer = setTimeout(() => socket.destroy(), 1000);
    socket.once('close', () => {
      clearTimeout(timer);
      resolve();
    });
    socket.end('quit\n');
  });
}

/**
 * The client of one vcontrold server: sessions one after the other.
 * @param {object} options
 * @param {() => { host: string, port: number }} options.getConfig
 * @param {object} [options.timeouts]
 * @param {typeof net.connect} [options.connect]
 */
export function createClient({ getConfig, timeouts, connect }) {
  let queue = Promise.resolve();
  return {
    /**
     * Runs `work` in a session of its own, after the ones already queued.
     * @template T
     * @param {(session: { run: (command: string) => Promise<string> }) => Promise<T>} work
     * @returns {Promise<T>}
     */
    session(work) {
      const { host, port } = getConfig();
      const run = queue.then(() => withSession({ host, port, timeouts, connect }, work));
      queue = run.catch(() => {});
      return run;
    },
  };
}
