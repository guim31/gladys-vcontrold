// -----------------------------------------------------------------------------
// The "Boiler" dashboard widget: temperatures, burner, mode, setpoints, and
// the hot water setpoint one degree down or up.
//
// Pure builders (no I/O): the content is made from the last reading of the
// boiler. Rules of the core worth knowing:
// - at most 8 components, 2 texts, cut BEFORE the references are resolved:
//   4 tiles, 1 status list and 2 buttons stay within them;
// - the tiles are bound to the device features (live, no refresh needed);
// - the buttons are `action`s with distinct keys (the core drops a button
//   whose action key is taken), and their style never carries a meaning
//   (`primary` is invisible in dark mode, GladysAssistant/Gladys#3153);
// - the buttons can be hidden by a widget setting.
// -----------------------------------------------------------------------------

import { WIDGET_COLORS } from '@gladysassistant/integration-sdk';
import { deviceIds, stateOf } from './devices.js';
import { MESSAGES, TEXT, pick } from './i18n.js';
import { KIND } from './roles.js';
import { formatNumber } from './vcontrold/values.js';

/** Widget action keys (frozen once published). */
export const WIDGET_ACTIONS = { HOT_WATER_DOWN: 'hot_water_down', HOT_WATER_UP: 'hot_water_up' };

// The boiler is read every few minutes; the tiles are live anyway.
const TTL_SECONDS = 120;

const textContent = (message, language) => ({
  ttl_seconds: 60,
  components: [{ type: 'text', variant: 'body', text: pick(message, language) }],
});

export const pickDeviceContent = (language) => textContent(MESSAGES.pickDevice, language);
export const notReadyContent = (language) => textContent(MESSAGES.widgetNotReady, language);
export const notConfiguredContent = (language) => textContent(MESSAGES.notConfigured, language);

const short = (text) => (text.length > 40 ? `${text.slice(0, 39)}…` : text);

/**
 * @param {object} options
 * @param {object} options.gladys
 * @param {object} options.snapshot boiler.snapshot(): profile, reading, connected
 * @param {string} options.language
 * @param {boolean} options.allowWrite the configuration allows writing
 * @param {boolean} [options.showControls] widget setting (true by default)
 */
export function buildBoilerContent({
  gladys,
  snapshot,
  language,
  allowWrite,
  showControls = true,
}) {
  const ids = deviceIds(gladys);
  const { profile, reading } = snapshot;
  const components = [];

  const valueOf = (key) => {
    const role = profile.roles[key];
    const result = role ? reading?.get(role.command) : null;
    return result?.value ? stateOf(role.kind, result.value, language) : null;
  };

  // Tiles: what the user looks at first, at most 4.
  const tiles = [
    ['outdoor_temperature', TEXT.outdoor],
    ['boiler_temperature', TEXT.boiler],
    ['hot_water_temperature', TEXT.hotWater],
    ['supply_temperature', TEXT.supply],
  ];
  for (const [key, label] of tiles) {
    if (profile.roles[key]) {
      components.push({
        type: 'value',
        label: pick(label, language),
        icon: 'thermometer',
        device_feature: ids.feature(key),
      });
    }
  }

  // State: one list, every line with a value.
  const items = [];
  const push = (label, value, color, icon) => {
    if (value !== null && value !== undefined && value !== '') {
      items.push({ label: pick(label, language), value: short(String(value)), color, icon });
    }
  };
  push(
    TEXT.connection,
    pick(snapshot.connected ? TEXT.online : TEXT.offline, language),
    snapshot.connected ? WIDGET_COLORS.SUCCESS : WIDGET_COLORS.DANGER,
    snapshot.connected ? 'check-circle' : 'alert-triangle',
  );
  const burner = valueOf('burner');
  if (burner !== null) {
    push(
      TEXT.burner,
      pick(burner === 1 ? TEXT.on : TEXT.off, language),
      burner === 1 ? WIDGET_COLORS.WARNING : WIDGET_COLORS.NEUTRAL,
      'zap',
    );
  }
  push(TEXT.mode, valueOf('operating_mode')?.text ?? null, WIDGET_COLORS.INFO, 'activity');
  const hours = valueOf('burner_hours');
  push(
    TEXT.hours,
    hours === null ? null : `${formatNumber(hours)} h`,
    WIDGET_COLORS.NEUTRAL,
    'clock',
  );
  for (const [key, label, icon] of [
    ['hot_water_setpoint', TEXT.hotWaterSetpoint, 'droplet'],
    ['room_setpoint', TEXT.roomSetpoint, 'home'],
  ]) {
    const value = valueOf(key);
    push(label, value === null ? null : `${formatNumber(value)} °C`, WIDGET_COLORS.NEUTRAL, icon);
  }
  components.push({ type: 'status', items });

  // Buttons: the hot water setpoint, when writing is allowed and possible.
  const setpoint = profile.roles.hot_water_setpoint;
  const current = valueOf('hot_water_setpoint');
  if (
    showControls &&
    allowWrite &&
    setpoint?.setter &&
    setpoint.kind === KIND.SETPOINT_HOT_WATER &&
    snapshot.connected &&
    current !== null
  ) {
    components.push(
      {
        type: 'button',
        label: pick(TEXT.setpointDown, language),
        icon: 'minus',
        style: 'secondary',
        action: { key: WIDGET_ACTIONS.HOT_WATER_DOWN },
      },
      {
        type: 'button',
        label: pick(TEXT.setpointUp, language),
        icon: 'plus',
        style: 'secondary',
        action: { key: WIDGET_ACTIONS.HOT_WATER_UP },
      },
    );
  }

  return { ttl_seconds: TTL_SECONDS, components };
}
