const FEATURE_ARM_HOME = 1;
const FEATURE_ARM_AWAY = 2;
const FEATURE_ARM_NIGHT = 4;
const FEATURE_ARM_CUSTOM_BYPASS = 16;
const FEATURE_ARM_VACATION = 32;

/** Arm modes in the order the UI shows them. */
export const ALARM_ACTIONS = [
  { key: 'arm_home', feature: FEATURE_ARM_HOME, labelKey: 'alarm.action.armHome' },
  { key: 'arm_away', feature: FEATURE_ARM_AWAY, labelKey: 'alarm.action.armAway' },
  { key: 'arm_night', feature: FEATURE_ARM_NIGHT, labelKey: 'alarm.action.armNight' },
  { key: 'arm_vacation', feature: FEATURE_ARM_VACATION, labelKey: 'alarm.action.armVacation' },
  {
    key: 'arm_custom_bypass',
    feature: FEATURE_ARM_CUSTOM_BYPASS,
    labelKey: 'alarm.action.armCustomBypass',
  },
];

export const DISARM_ACTION = { key: 'disarm', labelKey: 'alarm.action.disarm' };

const ALARM_SERVICE_MAP = {
  arm_home: 'alarm_arm_home',
  arm_away: 'alarm_arm_away',
  arm_night: 'alarm_arm_night',
  arm_vacation: 'alarm_arm_vacation',
  arm_custom_bypass: 'alarm_arm_custom_bypass',
  disarm: 'alarm_disarm',
};

const ALARMO_MODES = {
  arm_home: 'home',
  arm_away: 'away',
  arm_night: 'night',
  arm_vacation: 'vacation',
  arm_custom_bypass: 'custom',
};

/** Actions the panel reports support for; disarm is always available. */
export const getSupportedActions = (entity) => {
  const features = Number(entity?.attributes?.supported_features) || 0;
  const supported = ALARM_ACTIONS.filter(
    (action) => (features & action.feature) === action.feature
  ).map((action) => action.key);
  return [...supported, DISARM_ACTION.key];
};

export const isAlarmoPanel = (entity) =>
  String(entity?.attributes?.platform || '').toLowerCase() === 'alarmo';

export const isUnsupportedCodeFormat = (entity) => {
  const codeFormat = entity?.attributes?.code_format || 'none';
  return codeFormat !== 'none' && codeFormat !== 'number';
};

const parseBooleanLike = (value) => {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (['true', '1', 'yes', 'on'].includes(normalized)) return true;
    if (['false', '0', 'no', 'off'].includes(normalized)) return false;
  }
  return undefined;
};

/** Whether the panel wants a code for this action. */
export const requiresCode = (actionKey, entity) => {
  const codeFormat = entity?.attributes?.code_format || 'none';
  if (codeFormat === 'none') return false;

  const codeArmRequired = parseBooleanLike(entity?.attributes?.code_arm_required);
  const codeDisarmRequired = parseBooleanLike(entity?.attributes?.code_disarm_required);

  if (actionKey === 'disarm') {
    if (codeDisarmRequired !== undefined) return codeDisarmRequired;
    return true;
  }

  if (codeArmRequired !== undefined) return codeArmRequired;
  return false;
};

/**
 * Service call for an arm/disarm action. Alarmo gets its own service so the
 * dashboard can arm with force or skip the exit delay; everything else uses the
 * core alarm_control_panel services.
 */
/** @typedef {{ actionKey?: string, entity?: any, code?: string, skipDelay?: boolean, force?: boolean }} ArmRequestOptions */

/** @param {ArmRequestOptions} options */
export const buildArmRequest = ({
  actionKey,
  entity,
  code,
  skipDelay = false,
  force = false,
} = {}) => {
  const entityId = entity?.entity_id;

  if (isAlarmoPanel(entity)) {
    if (actionKey === 'disarm') {
      return {
        domain: 'alarmo',
        service: 'disarm',
        data: { entity_id: entityId, ...(code ? { code } : {}) },
      };
    }

    return {
      domain: 'alarmo',
      service: 'arm',
      data: {
        entity_id: entityId,
        mode: ALARMO_MODES[actionKey] || 'away',
        ...(code ? { code } : {}),
        ...(skipDelay ? { skip_delay: true } : {}),
        ...(force ? { force: true } : {}),
      },
    };
  }

  return {
    domain: 'alarm_control_panel',
    service: ALARM_SERVICE_MAP[actionKey] || 'alarm_arm_away',
    data: { entity_id: entityId, ...(code ? { code } : {}) },
  };
};
