const SEGMENT_NAME_PATTERN =
  /\b(?:segment(?:s)?|seg|zone|part|channel|pixel|strip\s*\d+|light\s*\d+|led\s*\d+)\b/i;
const SEGMENT_ID_PATTERN = /_(?:segment|seg|zone|part|channel|pixel|s)_?\d+$/i;
// Trailing "Segment 3", "Zone 2", "Strip 1" … used to find the fixture name a
// segment belongs to when Home Assistant does not tell us the device.
const SEGMENT_SUFFIX_PATTERN =
  /[\s\-–—]*(?:segment(?:s)?|seg|zone|part|channel|pixel|led|light|strip)\s*#?\s*\d+$/i;

const isLight = (entity) => String(entity?.entity_id || '').startsWith('light.');

export const getEntityDisplayName = (entity) =>
  String(entity?.attributes?.friendly_name || entity?.entity_id?.split('.')[1] || '').trim();

/**
 * A light entity that looks like one segment/zone of a larger fixture rather
 * than the fixture itself. Used only to pick the primary tile when several
 * light entities share a Home Assistant device.
 */
export const isSegmentLike = (entity) => {
  if (!isLight(entity)) return false;
  const name = getEntityDisplayName(entity);
  if (SEGMENT_NAME_PATTERN.test(name)) return true;
  return SEGMENT_ID_PATTERN.test(String(entity.entity_id || ''));
};

const primaryScore = (entity) => {
  let score = 0;
  if (isSegmentLike(entity)) score += 100;

  const name = getEntityDisplayName(entity).toLowerCase();
  const deviceName = String(entity?.attributes?.device_name || '').trim().toLowerCase();
  if (deviceName) {
    if (name === deviceName) score -= 30;
    else if (name.startsWith(deviceName)) score -= 10;
  }

  if (entity?.state === 'unavailable' || entity?.state === 'unknown') score += 20;

  // A grouped light usually represents the whole fixture.
  if (Array.isArray(entity?.attributes?.entity_id) && entity.attributes.entity_id.length > 0) {
    score -= 5;
  }

  return score;
};

const pickPrimary = (lights) => {
  return [...lights].sort((left, right) => {
    const scoreDiff = primaryScore(left) - primaryScore(right);
    if (scoreDiff !== 0) return scoreDiff;

    const nameDiff = getEntityDisplayName(left).length - getEntityDisplayName(right).length;
    if (nameDiff !== 0) return nameDiff;

    return String(left.entity_id).localeCompare(String(right.entity_id));
  })[0];
};

/** Strip a trailing segment marker from a friendly name. */
const getSegmentBaseName = (entity) => {
  const name = getEntityDisplayName(entity);
  const base = name.replace(SEGMENT_SUFFIX_PATTERN, '').trim();
  return base || name;
};

/**
 * Fallback for integrations that expose every segment as its own device (or
 * without a device id): group segment-like lights that share a base name, so
 * "Govee Strip Segment 1…10" still becomes one tile.
 */
const collapseSegmentsByName = (lights, hidden) => {
  const groups = new Map();
  const mains = new Map();
  lights.forEach((entity) => {
    if (hidden.has(entity.entity_id)) return;
    const areaKey = entity?.attributes?.area_id || '';
    const namedSegment = isSegmentLike(entity);
    const base = (namedSegment ? getSegmentBaseName(entity) : getEntityDisplayName(entity))
      .toLowerCase()
      .trim();
    if (!base) return;
    const key = `${areaKey}|${base}`;
    if (namedSegment) {
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(entity);
    } else {
      mains.set(key, entity);
    }
  });

  groups.forEach((group, key) => {
    // A visible fixture entity with the same base name owns the tile; every
    // segment is redundant. Otherwise keep one representative segment.
    const main = mains.get(key);
    if (!main && group.length < 2) return;
    const primary = main || pickPrimary(group);
    group.forEach((entity) => {
      if (entity !== primary) hidden.add(entity.entity_id);
    });
  });
};

/**
 * Keeps one light entity per Home Assistant device by default, so fixtures
 * that expose each segment as its own light (Govee, Hue, …) do not flood the
 * lights page. Segments without a device id are grouped by name instead. Pass
 * `showSegments: true` to return the original list.
 */
export const collapseLightsByDevice = (lights, { showSegments = false } = {}) => {
  if (showSegments || !Array.isArray(lights) || lights.length < 2) return lights;

  const groups = new Map();
  lights.forEach((entity) => {
    if (!isLight(entity)) return;
    const deviceId = entity?.attributes?.device_id;
    if (!deviceId) return;
    if (!groups.has(deviceId)) groups.set(deviceId, []);
    groups.get(deviceId).push(entity);
  });

  const hidden = new Set();
  groups.forEach((group) => {
    if (group.length < 2) return;
    const primary = pickPrimary(group);
    group.forEach((entity) => {
      if (entity !== primary) hidden.add(entity.entity_id);
    });
  });

  collapseSegmentsByName(lights, hidden);

  if (hidden.size === 0) return lights;
  return lights.filter((entity) => !hidden.has(entity.entity_id));
};
