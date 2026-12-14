import { describe, expect, it } from 'vitest';
import {
  buildArmRequest,
  getSupportedActions,
  isAlarmoPanel,
  requiresCode,
} from '../utils/alarmPanel';

describe('alarm panel utils', () => {
  it('lists the modes the panel supports, disarm last', () => {
    const entity = { entity_id: 'alarm_control_panel.hem', attributes: { supported_features: 3 } };
    expect(getSupportedActions(entity)).toEqual(['arm_home', 'arm_away', 'disarm']);
  });

  it('offers only disarm when no features are reported', () => {
    expect(getSupportedActions({ entity_id: 'alarm_control_panel.hem', attributes: {} })).toEqual([
      'disarm',
    ]);
  });

  it('requires a code to disarm when the format is numeric', () => {
    expect(requiresCode('disarm', { attributes: { code_format: 'number' } })).toBe(true);
    expect(
      requiresCode('disarm', { attributes: { code_format: 'number', code_disarm_required: false } })
    ).toBe(false);
  });

  it('disarms through the core service even on Alarmo', () => {
    const request = buildArmRequest({
      actionKey: 'disarm',
      entity: { entity_id: 'alarm_control_panel.alarmo', attributes: { platform: 'alarmo' } },
    });
    expect(request.domain).toBe('alarm_control_panel');
    expect(request.service).toBe('alarm_disarm');
  });

  it('detects Alarmo panels', () => {
    expect(isAlarmoPanel({ attributes: { platform: 'alarmo' } })).toBe(true);
    expect(isAlarmoPanel({ attributes: { platform: 'manual' } })).toBe(false);
  });

  it('arms Alarmo with its own service and force flag', () => {
    const request = buildArmRequest({
      actionKey: 'arm_away',
      entity: { entity_id: 'alarm_control_panel.alarmo', attributes: { platform: 'alarmo' } },
      force: true,
    });
    expect(request.domain).toBe('alarmo');
    expect(request.service).toBe('arm');
    expect(request.data.mode).toBe('away');
    expect(request.data.force).toBe(true);
  });

  it('uses the core service for other panels and never sends force', () => {
    const request = buildArmRequest({
      actionKey: 'arm_away',
      entity: { entity_id: 'alarm_control_panel.hem', attributes: {} },
      force: true,
    });
    expect(request.domain).toBe('alarm_control_panel');
    expect(request.service).toBe('alarm_arm_away');
    expect(request.data).not.toHaveProperty('force');
  });
});
