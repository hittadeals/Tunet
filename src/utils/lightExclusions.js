/**
 * Filters that keep camera hardware and chosen rooms off the lights page.
 */

/** Device ids of every camera entity, so a camera's floodlight can be skipped. */
export const getCameraDeviceIds = (entities) => {
  const ids = new Set();
  Object.values(entities || {}).forEach((entity) => {
    if (!String(entity?.entity_id || '').startsWith('camera.')) return;
    const deviceId = entity?.attributes?.device_id;
    if (deviceId) ids.add(String(deviceId));
  });
  return ids;
};

/**
 * Returns the devices that belong on the page plus how many each rule removed,
 * so the customize drawer can show that a filter is actually doing something.
 */
export const applyLightExclusions = (
  devices,
  { excludedAreas = [], cameraDeviceIds = new Set(), hideCameraDevices = true } = {}
) => {
  const areaSet = new Set(Array.isArray(excludedAreas) ? excludedAreas : []);
  const kept = [];
  let excludedByArea = 0;
  let excludedByCamera = 0;

  (Array.isArray(devices) ? devices : []).forEach((entity) => {
    const areaId = entity?.attributes?.area_id;
    if (areaId && areaSet.has(areaId)) {
      excludedByArea += 1;
      return;
    }

    const deviceId = entity?.attributes?.device_id;
    if (hideCameraDevices && deviceId && cameraDeviceIds.has(String(deviceId))) {
      excludedByCamera += 1;
      return;
    }

    kept.push(entity);
  });

  return { devices: kept, excludedByArea, excludedByCamera };
};
