// -----------------------------------------------------------------------------
// The boiler: what vcontrold says, what Gladys gets.
//
// - discover(): one session — the `commands` list, the `device` line, one
//   reading of every selected command — then the profile (src/roles.js), kept
//   in /data, and the device published to Gladys;
// - refresh(): one session reading the profile's commands, when the boiler
//   was added to Gladys; the states that changed, the connection state, the
//   scene triggers when the link is lost or back;
// - setValue(): a setpoint written (when the user allowed it), read back;
// - testConnection(), listCommands(), readCommand(): the manifest action and
//   the scene action.
// -----------------------------------------------------------------------------

import { DEVICE_TRANSPORTS, createLogger } from '@gladysassistant/integration-sdk';
import { isConfigured, isReadCommand } from './config.js';
import { buildDevice, buildStates, deviceIds, featureEntries } from './devices.js';
import { MESSAGES, TEMPLATES, pick, render } from './i18n.js';
import { createIssueLog } from './issues.js';
import { SETPOINT_RANGE, classifyExtra, isSetpoint, selectCommands } from './roles.js';
import { ERROR_KIND, VcontroldError, errorOf } from './vcontrold/client.js';
import {
  formatNumber,
  isWriteAccepted,
  parseCommands,
  parseDevice,
  parseValue,
} from './vcontrold/values.js';

export const PROFILE_FILE = 'profile.json';

/** Scene triggers and widget (keys frozen once published). */
export const TRIGGERS = { LOST: 'connection_lost', RESTORED: 'connection_restored' };
export const WIDGET_KEY = 'boiler';

/** Why the boiler cannot be read: values of the `reason` variable of the trigger. */
export const REASON = { VCONTROLD: 'vcontrold', OPTOLINK: 'optolink' };

// Re-send an unchanged value this often, so Gladys never shows "no recent
// value" for a temperature that holds still (it does past 48 hours).
export const HEARTBEAT_MS = 6 * 60 * 60 * 1000;

// A link is "lost" after this many failed cycles in a row: one Optolink
// hiccup must not fire a scene.
export const LOST_AFTER = 2;

const logger = createLogger({ name: 'vcontrold' });

/**
 * A failure shown to the user in red: its message is the multi-language
 * object, Gladys picks the language (actions, widget, scene action).
 */
export class ActionFailure extends Error {
  constructor(text) {
    super(text.en);
    this.message = text;
  }
}

/** The trigger reason of a client error: vcontrold itself, or the boiler behind it. */
const reasonOf = (err) => (err.kind === ERROR_KIND.COMMAND ? REASON.OPTOLINK : REASON.VCONTROLD);

/** The connection status message of a client error. */
function messageOf(err) {
  if (err.kind === ERROR_KIND.PROTOCOL) {
    return MESSAGES.notVcontrold;
  }
  if (err.kind === ERROR_KIND.COMMAND) {
    return MESSAGES.optolink; // vcontrold answered ERR: and closed the session
  }
  return MESSAGES.unreachable;
}

/**
 * @param {object} options
 * @param {object} options.gladys GladysIntegration
 * @param {ReturnType<import('./vcontrold/client.js').createClient>} options.client
 * @param {import('./store.js').Store} options.store
 * @param {() => object} options.getConfig
 * @param {() => number} [options.now]
 */
export function createBoiler({ gladys, client, store, getConfig, now = () => Date.now() }) {
  const issues = createIssueLog(logger);
  /** name -> description, from `commands`; null before the first discovery. */
  let available = null;
  let info = null;
  /** { roles: { key: { command, kind, setter } }, extras: { command: { kind } } } */
  let profile = { roles: {}, extras: {} };
  /** command -> { value } | { error }, the last reading */
  let reading = null;
  let readingAt = null;
  let discovered = false;
  let lastStatus = null;
  let lastRefreshAt = null;
  let refreshing = null;
  let discovering = null;
  let failures = 0;
  let lost = null; // { since, reason } while the link is lost
  let transport = null;
  /** Incremented by every new configuration: a discovery of an older one applies nothing. */
  let generation = 0;
  let discoveringGen = -1;

  const config = () => getConfig();
  const language = () => config().language;
  const ids = () => deviceIds(gladys);

  /** Connection status in the Configuration screen, sent on change only. */
  async function setStatus(connected, message) {
    const key = connected ? 'ok' : JSON.stringify(message ?? null);
    if (key === lastStatus) {
      return;
    }
    lastStatus = key;
    await gladys.setConnectionStatus(connected, message).catch((err) => {
      lastStatus = null;
      logger.debug(`setConnectionStatus failed (${err.message})`);
    });
  }

  const isCreated = () =>
    (gladys.devices ?? []).some((device) => device.external_id === ids().device);

  async function publishTransport() {
    if (!isCreated()) {
      return;
    }
    const wanted = lost ? DEVICE_TRANSPORTS.UNREACHABLE : DEVICE_TRANSPORTS.LOCAL;
    if (transport === wanted) {
      return;
    }
    try {
      await gladys.publishTransports([{ external_id: ids().device, transport: wanted }]);
      transport = wanted;
    } catch (err) {
      logger.debug(`publishTransports failed (${err.message})`);
    }
  }

  async function publishDevice() {
    try {
      await gladys.publishDiscoveredDevices([buildDevice(gladys, info, profile, config())]);
    } catch (err) {
      logger.error(`Publishing the device failed: ${err.message}`);
    }
  }

  /** Publishes the states that changed (and the heartbeat), from `source`. */
  async function publishStates(source = reading) {
    if (!source || !isCreated()) {
      return;
    }
    const states = buildStates(gladys, profile, config(), source);
    if (states.length > 0) {
      await gladys
        .publishChangedStates(states, { heartbeat: HEARTBEAT_MS })
        .catch((err) => logger.warn(`Publishing the states failed (${err.message})`));
    }
  }

  async function fire(key, data) {
    if (!isCreated()) {
      return;
    }
    await gladys
      .publishSceneEvent(key, { device: ids().device, ...data })
      .catch((err) => logger.warn(`Scene trigger ${key} refused (${err.message})`));
  }

  /** A cycle that could not read the boiler. */
  async function failed(reason, message, detail) {
    failures += 1;
    issues.fail('link', detail);
    await setStatus(false, message);
    if (failures >= LOST_AFTER && !lost) {
      lost = { since: now(), reason };
      await publishTransport();
      await fire(TRIGGERS.LOST, { reason });
    }
  }

  /** A cycle that read the boiler. */
  async function succeeded() {
    failures = 0;
    issues.ok('link', 'vcontrold and the boiler answer again');
    await setStatus(true);
    if (lost) {
      const minutes = Math.max(0, Math.round((now() - lost.since) / 60000));
      lost = null;
      logger.info(`Boiler readable again after ${minutes} min`);
      await publishTransport();
      await fire(TRIGGERS.RESTORED, { down_minutes: minutes });
    } else {
      await publishTransport();
    }
  }

  /** Reads commands in an open session: command -> { value } | { error }. */
  async function readAll(session, commands) {
    const result = new Map();
    for (const command of commands) {
      const reply = await session.run(command);
      const error = errorOf(reply);
      result.set(command, error ? { error } : { value: parseValue(reply) });
    }
    return result;
  }

  /**
   * One line per command that starts or stops failing, only when the boiler
   * answers at all: a dead Optolink is one problem, logged once by `failed`.
   */
  function logReads(result) {
    const entries = [...result];
    if (!entries.some(([, entry]) => entry.value)) {
      return;
    }
    for (const [command, entry] of entries) {
      if (entry.error) {
        issues.fail(`read:${command}`, `${command}: ${entry.error}`);
      } else {
        issues.ok(`read:${command}`, `${command}: readable again`);
      }
    }
  }

  /**
   * Keeps the write commands vcontrold converts with a unit: without one, it
   * reads the parameter as hexadecimal bytes (`45` would write 0x45 = 69 °C).
   * `detail` only describes the command, it sends nothing to the boiler.
   */
  async function checkSetters(session, roles) {
    for (const entry of Object.values(roles)) {
      if (entry.setter) {
        const detail = await session.run(`detail ${entry.setter}`);
        // `SEND BYTES UTI`: the parameter goes through a unit. A bare `SEND BYTES`
        // sends it raw; the `Unit:` lines alone prove nothing, the reply's
        // SetReturnStatus unit is listed too.
        const send = detail.split('\n').find((line) => line.startsWith(`${entry.setter}:`)) ?? '';
        if (errorOf(detail) || !/SEND BYTES\s+\w/.test(send)) {
          logger.warn(`${entry.setter} has no unit in vito.xml: not written from Gladys`);
          entry.setter = null;
        }
      }
    }
  }

  const profileCommands = () => [
    ...Object.values(profile.roles).map((entry) => entry.command),
    ...Object.keys(profile.extras),
  ];

  /** Gives the extras read for the first time their kind; true when one got it. */
  function classifyExtras() {
    let changed = false;
    for (const [command, entry] of Object.entries(profile.extras)) {
      const value = reading?.get(command)?.value;
      if (!entry.kind && value) {
        entry.kind = classifyExtra(value);
        changed = true;
      }
    }
    return changed;
  }

  async function saveProfile() {
    const stored = await store.read(PROFILE_FILE, {});
    const extras = { ...(stored.extras ?? {}) };
    for (const [command, entry] of Object.entries(profile.extras)) {
      if (entry.kind) {
        extras[command] = { kind: entry.kind };
      }
    }
    await store
      .write(PROFILE_FILE, { extras })
      .catch((err) => logger.warn(`Could not save the command profile (${err.message})`));
  }

  /** The outcome of a reading: all failed is the Optolink, not one command. */
  async function judge(result) {
    logReads(result);
    const values = [...result.values()];
    if (values.length > 0 && values.every((entry) => entry.error)) {
      await failed(
        REASON.OPTOLINK,
        MESSAGES.optolink,
        `vcontrold answers, but no command reads the boiler (${values[0].error})`,
      );
      return false;
    }
    await succeeded();
    return true;
  }

  async function runDiscovery(gen) {
    const cfg = config();
    if (!isConfigured(cfg)) {
      logger.info('Not configured yet: waiting for the address of vcontrold');
      discovered = false;
      await setStatus(false, MESSAGES.notConfigured);
      return false;
    }
    const stored = await store.read(PROFILE_FILE, {});
    let commands;
    let selection;
    let result;
    try {
      ({ commands, selection, result } = await client.session(async (session) => {
        const list = parseCommands(await session.run('commands'));
        const device = parseDevice(await session.run('device'));
        info = device ?? info;
        const names = new Set(list.map((command) => command.name));
        const chosen = selectCommands(names, cfg);
        await checkSetters(session, chosen.roles);
        const read = await readAll(session, [
          ...Object.values(chosen.roles).map((entry) => entry.command),
          ...chosen.extras,
        ]);
        return { commands: list, selection: chosen, result: read };
      }));
    } catch (err) {
      if (!(err instanceof VcontroldError)) {
        throw err;
      }
      if (gen !== generation) {
        return false; // a newer configuration is being discovered
      }
      await failed(reasonOf(err), messageOf(err), `Discovery failed: ${err.message}`);
      return false;
    }
    if (gen !== generation) {
      return false; // read with an old configuration: the next discovery applies the new one
    }
    available = new Map(commands.map((command) => [command.name, command.description]));
    if (commands.length === 0) {
      issues.fail('link', 'vcontrold lists no command for this boiler (device ID?)');
      await setStatus(false, MESSAGES.noCommands);
      return false;
    }
    if (selection.missing.length > 0) {
      logger.warn(`Unknown to vcontrold, not read: ${selection.missing.join(', ')}`);
    }
    profile = {
      roles: selection.roles,
      extras: Object.fromEntries(
        selection.extras.map((command) => [
          command,
          { kind: stored.extras?.[command]?.kind ?? null },
        ]),
      ),
    };
    reading = result;
    readingAt = now();
    classifyExtras();
    await saveProfile();
    discovered = true;
    lastRefreshAt = now();
    const ok = await judge(result);
    const read = featureEntries(gladys, profile, cfg).length;
    logger.info(
      `Connected to vcontrold: ${info?.model ?? 'boiler'}, ${commands.length} commands, ${read} read`,
    );
    await publishDevice();
    await publishStates();
    return ok;
  }

  async function runRefresh() {
    if (!discovered) {
      return boiler.discover();
    }
    if (!isCreated()) {
      logger.debug('The boiler is not in Gladys yet: nothing read');
      return false;
    }
    let result;
    try {
      result = await client.session((session) => readAll(session, profileCommands()));
    } catch (err) {
      if (!(err instanceof VcontroldError)) {
        throw err;
      }
      lastRefreshAt = now();
      await failed(reasonOf(err), messageOf(err), `Refresh failed: ${err.message}`);
      return false;
    }
    lastRefreshAt = now();
    // The widget keeps the last good value of a command that failed this
    // time; Gladys only gets what was read now.
    const merged = new Map(reading ?? []);
    for (const [command, entry] of result) {
      if (entry.value || !merged.get(command)?.value) {
        merged.set(command, entry);
      }
    }
    reading = merged;
    readingAt = now();
    const ok = await judge(result);
    if (classifyExtras()) {
      // An extra command answered for the first time: the device grows a
      // feature, the Discovery screen offers "Update".
      await saveProfile();
      await publishDevice();
    }
    await publishStates(result);
    logger.debug(`Refresh done: ${result.size} command(s) read`);
    return ok;
  }

  const boiler = {
    get lastRefreshAt() {
      return lastRefreshAt;
    },

    /** (Re)discovers the boiler and publishes the device. */
    discover() {
      const gen = generation;
      if (discovering && discoveringGen === gen) {
        return discovering;
      }
      // A discovery of an older configuration may still run: this one waits
      // for it (one session at a time), and the old one applies nothing.
      const previous = discovering ?? Promise.resolve();
      discoveringGen = gen;
      const run = previous
        .then(() => runDiscovery(gen))
        .catch((err) => {
          logger.error(`Discovery failed: ${err.message}`);
          return false;
        })
        .finally(() => {
          if (discovering === run) {
            discovering = null;
          }
        });
      discovering = run;
      return run;
    },

    /** New configuration: start over. */
    reset() {
      generation += 1;
      discovered = false;
      lastStatus = null;
      available = null;
      failures = 0;
      lost = null;
      transport = null;
    },

    /**
     * One reading cycle, unless one ran less than `minAgeMs` ago. Never throws.
     * @param {{ minAgeMs?: number }} [options]
     */
    async refresh({ minAgeMs = 0 } = {}) {
      if (discovering) {
        await discovering;
      }
      if (refreshing) {
        return refreshing;
      }
      if (minAgeMs > 0 && lastRefreshAt !== null && now() - lastRefreshAt < minAgeMs) {
        logger.debug(`Refreshed ${now() - lastRefreshAt} ms ago, skipped`);
        return false;
      }
      if (!isConfigured(config())) {
        return false;
      }
      refreshing = runRefresh()
        .catch((err) => {
          logger.error(`Refresh failed: ${err.message}`);
          return false;
        })
        .finally(() => {
          refreshing = null;
        });
      return refreshing;
    },

    /** The boiler was just added (or updated) in Gladys: every state now, then the widget. */
    async deviceCreated(device) {
      if (device?.external_id !== ids().device) {
        return;
      }
      transport = null;
      if (!reading) {
        await boiler.refresh();
      } else {
        await publishTransport();
        await publishStates();
      }
      gladys.requestWidgetRefresh?.(WIDGET_KEY);
    },

    /** What the widget needs. */
    snapshot() {
      return {
        discovered,
        info,
        profile,
        reading,
        readingAt,
        connected: discovered && !lost && failures === 0,
        entries: discovered ? featureEntries(gladys, profile, config()) : [],
      };
    },

    /**
     * Writes a setpoint, reads it back. Refusals are ActionFailures.
     * @param {string} featureKey role key
     * @param {number|string} value
     * @returns {Promise<number>} the value written
     */
    async write(featureKey, value) {
      const role = profile.roles[featureKey];
      if (!role || !isSetpoint(role.kind) || !role.setter) {
        throw new ActionFailure(MESSAGES.readOnly);
      }
      if (!config().allow_write) {
        throw new ActionFailure(MESSAGES.writeDisabled);
      }
      const range = SETPOINT_RANGE[role.kind];
      const number = Number(String(value).replace(',', '.'));
      if (!Number.isInteger(number) || number < range.min || number > range.max) {
        throw new ActionFailure(render(TEMPLATES.outOfRange, range.min, range.max));
      }
      let reply;
      let readBack;
      try {
        ({ reply, readBack } = await client.session(async (session) => {
          const answer = await session.run(`${role.setter} ${number}`);
          // Read back what the boiler kept, in the same session.
          const back = errorOf(answer) ? null : await session.run(role.command);
          return { reply: answer, readBack: back };
        }));
      } catch (err) {
        if (!(err instanceof VcontroldError)) {
          throw err;
        }
        logger.warn(`${role.setter} ${number} not sent (${err.message})`);
        throw new ActionFailure(messageOf(err));
      }
      const error = errorOf(reply);
      if (error || !isWriteAccepted(reply)) {
        logger.warn(`${role.setter} ${number} refused (${(error ?? reply).trim().slice(0, 120)})`);
        throw new ActionFailure(MESSAGES.writeFailed);
      }
      const kept = readBack !== null && !errorOf(readBack) ? parseValue(readBack) : null;
      if (kept && kept.number !== null && Math.round(kept.number) !== number) {
        logger.warn(`${role.setter} ${number}: the boiler kept ${kept.text}`);
      } else {
        logger.info(`${role.setter} ${number}: done`);
      }
      if (kept) {
        const result = new Map([[role.command, { value: kept }]]);
        reading = new Map([...(reading ?? []), ...result]);
        await publishStates(result);
      }
      gladys.requestWidgetRefresh?.(WIDGET_KEY);
      return number;
    },

    /** A setpoint from the device card or a scene: refusals in the config language. */
    async setValue(featureKey, value) {
      try {
        return await boiler.write(featureKey, value);
      } catch (err) {
        if (err instanceof ActionFailure) {
          throw new Error(pick(err.message, language()), { cause: err });
        }
        throw err;
      }
    },

    /** The widget buttons: the hot water setpoint one degree down or up. */
    async stepHotWater(direction) {
      const role = profile.roles.hot_water_setpoint;
      if (!role?.setter) {
        throw new ActionFailure(MESSAGES.noSetpoint);
      }
      if (!config().allow_write) {
        throw new ActionFailure(MESSAGES.writeDisabled);
      }
      const current = reading?.get(role.command)?.value?.number;
      if (!Number.isFinite(current)) {
        throw new ActionFailure(MESSAGES.widgetNotReady);
      }
      const range = SETPOINT_RANGE[role.kind];
      const target = Math.round(current) + direction;
      if (target < range.min || target > range.max) {
        throw new ActionFailure(MESSAGES.setpointLimit);
      }
      await boiler.write('hot_water_setpoint', target);
      return render(TEMPLATES.setpointSet, target);
    },

    /** "Test the connection": a sentence, or an ActionFailure. */
    async testConnection() {
      const cfg = config();
      if (!isConfigured(cfg)) {
        throw new ActionFailure(MESSAGES.notConfigured);
      }
      let outcome;
      try {
        outcome = await client.session(async (session) => {
          const list = parseCommands(await session.run('commands'));
          const device = parseDevice(await session.run('device'));
          const outdoor = selectCommands(new Set(list.map((c) => c.name)), {
            default_commands: true,
            extra_commands: [],
          }).roles.outdoor_temperature?.command;
          const reply = outdoor ? await session.run(outdoor) : null;
          return { list, device, reply };
        });
      } catch (err) {
        if (!(err instanceof VcontroldError)) {
          throw err;
        }
        logger.info(`Connection test: ${err.message}`);
        throw new ActionFailure(messageOf(err));
      }
      const { list, device, reply } = outcome;
      if (list.length === 0) {
        throw new ActionFailure(MESSAGES.noCommands);
      }
      if (reply !== null && errorOf(reply)) {
        logger.info(`Connection test: vcontrold answers, the boiler does not (${errorOf(reply)})`);
        throw new ActionFailure(MESSAGES.optolink);
      }
      const reads = list.filter((command) => isReadCommand(command.name)).length;
      const value = reply === null ? null : parseValue(reply);
      const outdoor = value?.number === null || !value ? null : `${formatNumber(value.number)} °C`;
      const model = device?.model || 'Viessmann';
      logger.info(`Connection test: ${model}, ${list.length} commands`);
      return render(TEMPLATES.connectionOk, model, reads, outdoor);
    },

    /** "List the commands": the read commands of the boiler, all in the logs. */
    async listCommands() {
      if (!isConfigured(config())) {
        throw new ActionFailure(MESSAGES.notConfigured);
      }
      let list;
      try {
        list = await client.session(async (session) =>
          parseCommands(await session.run('commands')),
        );
      } catch (err) {
        if (!(err instanceof VcontroldError)) {
          throw err;
        }
        throw new ActionFailure(messageOf(err));
      }
      const reads = list.filter((command) => isReadCommand(command.name));
      if (reads.length === 0) {
        throw new ActionFailure(MESSAGES.noCommands);
      }
      available = new Map(list.map((command) => [command.name, command.description]));
      logger.info(
        `Read commands of the boiler: ${reads.map((c) => `${c.name} (${c.description})`).join(', ')}`,
      );
      // The toast holds 200 characters: as many names as fit, then "…".
      const message = {};
      for (const [code, template] of Object.entries(TEMPLATES.commandList)) {
        let names = '';
        for (const { name } of reads) {
          const next = names ? `${names}, ${name}` : name;
          if (template(reads.length, `${next}, …`).length > 200) {
            names = `${names}, …`;
            break;
          }
          names = next;
        }
        message[code] = template(reads.length, names);
      }
      return message;
    },

    /**
     * The scene action: one read command, its value for the next actions.
     * @param {unknown} rawName
     * @returns {Promise<{ value?: number, text: string, unit: string }>}
     */
    async readCommand(rawName) {
      const name = String(rawName ?? '').trim();
      if (!isReadCommand(name)) {
        throw new ActionFailure(MESSAGES.invalidCommand);
      }
      if (!isConfigured(config())) {
        throw new ActionFailure(MESSAGES.notConfigured);
      }
      if (available && !available.has(name)) {
        throw new ActionFailure(render(TEMPLATES.unknownCommand, name));
      }
      let reply;
      try {
        reply = await client.session((session) => session.run(name));
      } catch (err) {
        if (!(err instanceof VcontroldError)) {
          throw err;
        }
        throw new ActionFailure(messageOf(err));
      }
      const error = errorOf(reply);
      if (error) {
        logger.info(`Scene action: ${name} not read (${error})`);
        throw new ActionFailure(
          /unknown/i.test(error)
            ? render(TEMPLATES.unknownCommand, name)
            : render(TEMPLATES.commandFailed, name),
        );
      }
      logger.info(`Scene action: ${name} read`);
      const value = parseValue(reply);
      return {
        ...(value.number === null ? {} : { value: value.number }),
        text: value.text,
        unit: value.unit,
      };
    },

    /** The feature key of a Gladys feature external id, or null. */
    featureKey(featureExternalId) {
      const prefix = `${ids().device}:`;
      return featureExternalId?.startsWith(prefix) ? featureExternalId.slice(prefix.length) : null;
    },
  };
  return boiler;
}
