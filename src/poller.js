// -----------------------------------------------------------------------------
// The container's own refresh timer.
//
// The boiler is published with `should_poll: false`: the refresh interval is
// minutes, longer than anything the core schedules, and the core keeps the
// polling fields a device was created with (GladysAssistant/Gladys#3198). So
// the container reads the boiler by itself, at the configured pace, and an
// onPoll from the core, should one ever come, only refreshes when the timer
// stalled.
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';
import { pollPeriodMs } from './config.js';

const logger = createLogger({ name: 'poller' });

/**
 * @param {object} options
 * @param {object} options.gladys GladysIntegration
 * @param {ReturnType<import('./boiler.js').createBoiler>} options.boiler
 * @param {() => object} options.getConfig the current normalized config
 * @param {boolean} [options.timers] run the periodic timer (tests may turn it off)
 */
export function createPoller({ gladys, boiler, getConfig, timers = true }) {
  let timer = null;
  let stopped = false;

  const periodMs = () => pollPeriodMs(getConfig());

  async function cycle() {
    if (gladys.connected === false) {
      logger.debug('Gladys unreachable: refresh skipped');
      return;
    }
    await boiler.refresh({ minAgeMs: periodMs() * 0.5 });
  }

  function schedule() {
    clearTimeout(timer);
    timer = null;
    if (!timers || stopped) {
      return;
    }
    timer = setTimeout(async () => {
      timer = null;
      try {
        await cycle();
      } catch (err) {
        logger.error(`Refresh cycle failed (${err.message})`);
      } finally {
        schedule();
      }
    }, periodMs());
    // Never keeps the process alive on its own (tests, shutdown).
    timer.unref?.();
  }

  const api = {
    /** The core's onPoll (fallback), and the states of a boiler just added or updated. */
    register() {
      gladys.onPoll(() => api.pollFromCore());
      gladys.onDeviceCreated((device) => boiler.deviceCreated(device));
      gladys.onDeviceUpdated((device) => boiler.deviceCreated(device));
      gladys.onDeviceDeleted(() => gladys.requestWidgetRefresh?.('boiler'));
    },

    /** (Re)start the timer: a new config, a (re)connection. */
    start() {
      stopped = false;
      schedule();
    },

    /** The core's onPoll: refreshes unless the timer just did. */
    async pollFromCore() {
      await boiler.refresh({ minAgeMs: periodMs() * 0.9 });
    },

    /** One timer tick, for the tests. */
    tick: cycle,

    stop() {
      stopped = true;
      clearTimeout(timer);
      timer = null;
    },
  };
  return api;
}
