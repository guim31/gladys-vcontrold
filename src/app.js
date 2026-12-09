// -----------------------------------------------------------------------------
// Wires the Gladys SDK to the boiler (src/boiler.js), the refresh timer
// (src/poller.js) and the widget (src/widgets.js). Every handler is
// registered here, before connect().
//
// Takes the gladys client as a parameter: index.js passes the real one, the
// tests the SDK's fake Gladys (@gladysassistant/integration-sdk/testing).
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';
import { LANGUAGES, isConfigured, normalizeConfig } from './config.js';
import { ActionFailure, TRIGGERS, WIDGET_KEY, createBoiler } from './boiler.js';
import { MESSAGES } from './i18n.js';
import { createPoller } from './poller.js';
import { Store } from './store.js';
import { createClient } from './vcontrold/client.js';
import {
  WIDGET_ACTIONS,
  buildBoilerContent,
  notConfiguredContent,
  notReadyContent,
  pickDeviceContent,
} from './widgets.js';

/** Manifest action keys (frozen once published). */
export const ACTIONS = { TEST_CONNECTION: 'test_connection', LIST_COMMANDS: 'list_commands' };
/** Scene action keys (frozen once published). */
export const SCENE_ACTIONS = { READ_COMMAND: 'read_command' };

export { TRIGGERS, WIDGET_KEY };

const logger = createLogger({ name: 'app' });

/**
 * @param {object} gladys GladysIntegration (or the SDK's fake Gladys)
 * @param {object} [options]
 * @param {Store} [options.store]
 * @param {object} [options.timeouts] vcontrold timeouts { connectMs, commandMs }
 * @param {boolean} [options.timers] run the refresh timer
 * @param {() => number} [options.now]
 */
export function registerHandlers(
  gladys,
  { store = new Store(), timeouts, timers = true, now } = {},
) {
  let config = normalizeConfig();
  const getConfig = () => config;
  const client = createClient({ getConfig, timeouts });
  const boiler = createBoiler({ gladys, client, store, getConfig, now });
  const poller = createPoller({ gladys, boiler, getConfig, timers });

  async function start() {
    await boiler.discover();
    poller.start();
  }

  // --- Discovery: the Discovery screen asks for the list ----------------------
  gladys.onScanRequest(async () => {
    logger.debug('onScanRequest');
    await boiler.discover();
  });

  // --- Commands: the setpoints, when the user allowed writing -------------------
  gladys.onSetValue(async (_device, feature, value) => {
    await boiler.setValue(boiler.featureKey(feature.external_id), value);
  });

  // --- Refresh: own timer, the core's onPoll as the fallback, new devices -------
  poller.register();

  // --- Manifest actions -----------------------------------------------------------
  gladys.onAction(ACTIONS.TEST_CONNECTION, () => boiler.testConnection());
  gladys.onAction(ACTIONS.LIST_COMMANDS, () => boiler.listCommands());

  // --- Scene action: read any command ---------------------------------------------
  gladys.onSceneAction(SCENE_ACTIONS.READ_COMMAND, (fields = {}) =>
    boiler.readCommand(fields.command),
  );

  // --- Dashboard widget ----------------------------------------------------------
  gladys.onWidgetGet(WIDGET_KEY, async ({ settings, language } = {}) => {
    const lang = LANGUAGES.includes(language) ? language : config.language;
    if (!isConfigured(config)) {
      return notConfiguredContent(lang);
    }
    const snapshot = boiler.snapshot();
    const known = (gladys.devices ?? []).some((d) => d.external_id === settings?.device);
    if (!settings?.device || !known) {
      return pickDeviceContent(lang);
    }
    if (!snapshot.reading) {
      return notReadyContent(lang);
    }
    return buildBoilerContent({
      gladys,
      snapshot,
      language: lang,
      allowWrite: config.allow_write,
      showControls: settings.show_controls !== false,
    });
  });

  gladys.onWidgetAction(WIDGET_KEY, async (actionKey) => {
    const direction = {
      [WIDGET_ACTIONS.HOT_WATER_DOWN]: -1,
      [WIDGET_ACTIONS.HOT_WATER_UP]: 1,
    }[actionKey];
    if (!direction) {
      throw new ActionFailure(MESSAGES.readOnly);
    }
    logger.info(`Widget action ${actionKey}`);
    return boiler.stepHotWater(direction);
  });

  // --- Configuration updated by the user ----------------------------------------
  gladys.onConfigUpdated(async (newConfig) => {
    logger.info('Configuration updated');
    config = normalizeConfig(newConfig);
    boiler.reset();
    await start();
  });

  // --- Connection lifecycle --------------------------------------------------------
  // The SDK logs the WebSocket lifecycle itself; this only (re)initializes.
  gladys.on('connected', async () => {
    try {
      config = normalizeConfig(await gladys.getConfig());
      await start();
    } catch (err) {
      logger.error('Post-connection initialization failed', err);
      await gladys.setConnectionStatus(false, MESSAGES.initFailed).catch(() => {});
    }
  });

  return {
    boiler,
    poller,
    client,
    store,
    getConfig,
    /** Graceful shutdown: no timer left, the last /data write finished. */
    async stop() {
      poller.stop();
      await store.flush();
    },
  };
}
