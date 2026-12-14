import { describe, expect, it } from 'vitest';
import { collapseLightsByDevice, isSegmentLike } from '../utils/lightDevices';

const light = (entityId, name, extraAttributes = {}) => ({
  entity_id: entityId,
  state: 'on',
  attributes: { friendly_name: name, ...extraAttributes },
});

describe('light device grouping', () => {
  it('keeps the main light and hides segment entities on the same device', () => {
    const lights = [
      light('light.govee_strip', 'Govee Strip', {
        device_id: 'govee-1',
        device_name: 'Govee Strip',
      }),
      light('light.govee_strip_segment_1', 'Govee Strip Segment 1', {
        device_id: 'govee-1',
        device_name: 'Govee Strip',
      }),
      light('light.govee_strip_segment_2', 'Govee Strip Segment 2', {
        device_id: 'govee-1',
        device_name: 'Govee Strip',
      }),
    ];

    expect(collapseLightsByDevice(lights).map((entity) => entity.entity_id)).toEqual([
      'light.govee_strip',
    ]);
  });

  it('prefers the entity whose name matches the device when no name says segment', () => {
    const lights = [
      light('light.hue_a', 'Hue Strip 1', { device_id: 'hue-1', device_name: 'Hue Strip' }),
      light('light.hue_b', 'Hue Strip', { device_id: 'hue-1', device_name: 'Hue Strip' }),
    ];

    expect(collapseLightsByDevice(lights).map((entity) => entity.entity_id)).toEqual([
      'light.hue_b',
    ]);
  });

  it('collapses segment entities that have no device id', () => {
    const lights = [
      light('light.govee_strip', 'Govee Strip'),
      ...Array.from({ length: 10 }, (_, index) =>
        light(
          `light.govee_strip_segment_${index + 1}`,
          `Govee Strip Segment ${index + 1}`
        )
      ),
    ];

    expect(collapseLightsByDevice(lights).map((entity) => entity.entity_id)).toEqual([
      'light.govee_strip',
    ]);
  });

  it('collapses segments that each expose their own device', () => {
    const lights = Array.from({ length: 6 }, (_, index) =>
      light(`light.sofa_seg_${index + 1}`, `Sofa Strip Zone ${index + 1}`, {
        device_id: `sofa-${index + 1}`,
      })
    );

    expect(collapseLightsByDevice(lights)).toHaveLength(1);
  });

  it('collapses segments that sit in a different area than their fixture', () => {
    const lights = [
      light('light.govee_tv', 'Govee TV', { area_id: 'living' }),
      ...Array.from({ length: 15 }, (_, index) =>
        light(`light.govee_tv_segment_${index + 1}`, `Govee TV Segment ${index + 1}`, {
          area_id: index < 7 ? undefined : 'living',
        })
      ),
    ];

    expect(collapseLightsByDevice(lights).map((entity) => entity.entity_id)).toEqual([
      'light.govee_tv',
    ]);
  });

  it('keeps two identical fixtures in separate areas apart', () => {
    const lights = [
      light('light.strip_a', 'Govee Strip', { area_id: 'living' }),
      light('light.strip_a_segment_1', 'Govee Strip Segment 1', { area_id: 'living' }),
      light('light.strip_b', 'Govee Strip', { area_id: 'kitchen' }),
      light('light.strip_b_segment_1', 'Govee Strip Segment 1', { area_id: 'kitchen' }),
    ];

    expect(collapseLightsByDevice(lights).map((entity) => entity.entity_id)).toEqual([
      'light.strip_a',
      'light.strip_b',
    ]);
  });

  it('returns every entity when segments are requested', () => {
    const lights = [
      light('light.govee_strip', 'Govee Strip', { device_id: 'govee-1' }),
      light('light.govee_strip_segment_1', 'Govee Strip Segment 1', { device_id: 'govee-1' }),
    ];

    expect(collapseLightsByDevice(lights, { showSegments: true })).toHaveLength(2);
  });

  it('leaves lights without a device id and other domains untouched', () => {
    const lights = [
      light('light.standalone_a', 'Lamp A'),
      light('light.standalone_b', 'Lamp B'),
      { entity_id: 'switch.coffee', state: 'off', attributes: { friendly_name: 'Coffee' } },
    ];

    expect(collapseLightsByDevice(lights)).toHaveLength(3);
  });

  it('detects common segment names and ids', () => {
    expect(isSegmentLike(light('light.strip_zone_1', 'Strip Zone 1'))).toBe(true);
    expect(isSegmentLike(light('light.hue_segment_2', 'Hue'))).toBe(true);
    expect(isSegmentLike(light('light.living_room', 'Living room'))).toBe(false);
  });

  it('detects segment names without a space before the number', () => {
    expect(isSegmentLike(light('light.bar_1', 'RGBIC Lightbar Segment1'))).toBe(true);
    expect(isSegmentLike(light('light.bar_2', 'RGBIC Lightbar segment 12'))).toBe(true);
    // Keyword inside another word must not count.
    expect(isSegmentLike(light('light.partner', 'Partner Lamp'))).toBe(false);
  });

  it('collapses "RGBIC Lightbar Segment1…15" into the lightbar tile', () => {
    const lights = [
      light('light.rgbic_lightbar', 'RGBIC Lightbar'),
      ...Array.from({ length: 15 }, (_, index) =>
        light(`light.rgbic_lightbar_segment${index + 1}`, `RGBIC Lightbar Segment${index + 1}`, {
          area_id: 'living',
        })
      ),
    ];

    expect(collapseLightsByDevice(lights).map((entity) => entity.entity_id)).toEqual([
      'light.rgbic_lightbar',
    ]);
  });

  it('collapses segments that repeat the lamp name identically', () => {
    const lights = [
      light('light.rgbic_lightbar', 'RGBIC Lightbar', { area_id: 'living' }),
      ...Array.from({ length: 15 }, (_, index) =>
        light(`light.rgbic_lightbar_${index + 1}`, 'RGBIC Lightbar', { area_id: 'living' })
      ),
    ];

    expect(collapseLightsByDevice(lights).map((entity) => entity.entity_id)).toEqual([
      'light.rgbic_lightbar',
    ]);
  });

  it('collapses numbered siblings of a lamp name', () => {
    const lights = [
      light('light.rgbic_lightbar', 'RGBIC Lightbar'),
      ...Array.from({ length: 15 }, (_, index) =>
        light(`light.rgbic_lightbar_${index + 1}`, `RGBIC Lightbar ${index + 1}`)
      ),
    ];

    expect(collapseLightsByDevice(lights).map((entity) => entity.entity_id)).toEqual([
      'light.rgbic_lightbar',
    ]);
  });

  it('keeps genuinely numbered lamps without a fixture name', () => {
    const lights = [
      light('light.spot_1', 'Kökslampa 1'),
      light('light.spot_2', 'Kökslampa 2'),
      light('light.spot_3', 'Kökslampa 3'),
    ];

    expect(collapseLightsByDevice(lights)).toHaveLength(3);
  });
});
