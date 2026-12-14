import { describe, expect, it } from 'vitest';
import { applyLightExclusions, getCameraDeviceIds } from '../utils/lightExclusions';

const ent = (id, attrs = {}) => ({ entity_id: id, state: 'on', attributes: attrs });

describe('light exclusions', () => {
  it('collects device ids of camera entities', () => {
    const ids = getCameraDeviceIds({
      'camera.entrance': ent('camera.entrance', { device_id: 'cam-1' }),
      'light.hall': ent('light.hall', { device_id: 'lamp-1' }),
    });
    expect([...ids]).toEqual(['cam-1']);
  });

  it('drops lights that belong to a camera device', () => {
    const lights = [
      ent('light.floodlight', { device_id: 'cam-1' }),
      ent('light.hall', { device_id: 'lamp-1' }),
    ];
    const result = applyLightExclusions(lights, {
      cameraDeviceIds: new Set(['cam-1']),
      hideCameraDevices: true,
    });
    expect(result.devices.map((e) => e.entity_id)).toEqual(['light.hall']);
    expect(result.excludedByCamera).toBe(1);
  });

  it('keeps camera lights when the toggle is off', () => {
    const lights = [ent('light.floodlight', { device_id: 'cam-1' })];
    const result = applyLightExclusions(lights, {
      cameraDeviceIds: new Set(['cam-1']),
      hideCameraDevices: false,
    });
    expect(result.devices).toHaveLength(1);
    expect(result.excludedByCamera).toBe(0);
  });

  it('drops devices in excluded areas and counts them', () => {
    const lights = [
      ent('light.hall', { area_id: 'kameror' }),
      ent('light.kitchen', { area_id: 'kok' }),
    ];
    const result = applyLightExclusions(lights, { excludedAreas: ['kameror'] });
    expect(result.devices.map((e) => e.entity_id)).toEqual(['light.kitchen']);
    expect(result.excludedByArea).toBe(1);
  });
});
