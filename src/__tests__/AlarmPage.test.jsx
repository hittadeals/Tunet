import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import AlarmPage from '../components/pages/AlarmPage';

const panel = (attributes = {}) => ({
  'alarm_control_panel.alarmo': {
    entity_id: 'alarm_control_panel.alarmo',
    state: 'disarmed',
    attributes: {
      friendly_name: 'Alarmo',
      supported_features: 3,
      code_format: 'number',
      code_disarm_required: true,
      changed_by: 'Nisse',
      last_triggered: '2026-12-01T20:33:00',
      platform: 'alarmo',
      ...attributes,
    },
  },
});

const renderPage = (overrides = {}) =>
  render(
    <AlarmPage
      entities={panel()}
      pageSettings={{}}
      pageId="alarm"
      savePageSetting={vi.fn()}
      t={(key) => key}
      {...overrides}
    />
  );

describe('AlarmPage status and arming', () => {
  it('offers only the modes the panel supports', () => {
    renderPage();
    expect(screen.getByRole('button', { name: 'alarm.action.armHome' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'alarm.action.armAway' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'alarm.action.armNight' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'alarm.action.disarm' })).toBeInTheDocument();
  });

  it('shows who armed the panel and when it last triggered', () => {
    renderPage();
    expect(screen.getByText(/Nisse/)).toBeInTheDocument();
  });

  it('asks for the code before disarming', async () => {
    const callService = vi.fn().mockResolvedValue(undefined);
    renderPage({ callService });

    fireEvent.click(screen.getByRole('button', { name: 'alarm.action.disarm' }));
    expect(callService).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('alarm.code'), { target: { value: '1234' } });
    fireEvent.click(screen.getByRole('button', { name: 'alarm.confirm' }));

    await waitFor(() =>
      expect(callService).toHaveBeenCalledWith('alarm_control_panel', 'alarm_disarm', {
        entity_id: 'alarm_control_panel.alarmo',
        code: '1234',
      })
    );
  });

  it('arms an Alarmo panel through alarmo.arm', async () => {
    const callService = vi.fn().mockResolvedValue(undefined);
    renderPage({
      callService,
      entities: panel({ code_arm_required: false }),
    });

    fireEvent.click(screen.getByRole('button', { name: 'alarm.action.armAway' }));

    await waitFor(() =>
      expect(callService).toHaveBeenCalledWith('alarmo', 'arm', {
        entity_id: 'alarm_control_panel.alarmo',
        mode: 'away',
      })
    );
  });

  it('offers force arming only when the panel is Alarmo', async () => {
    const callService = vi.fn().mockRejectedValueOnce(new Error('open sensors'));
    renderPage({
      callService,
      entities: panel({ code_arm_required: false, open_sensors: { 'binary_sensor.front_door': 'on' } }),
    });

    fireEvent.click(screen.getByRole('button', { name: 'alarm.action.armAway' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'alarm.force' })).toBeInTheDocument());
    expect(screen.getByText(/binary_sensor.front_door/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'alarm.force' }));
    await waitFor(() =>
      expect(callService).toHaveBeenLastCalledWith('alarmo', 'arm', {
        entity_id: 'alarm_control_panel.alarmo',
        mode: 'away',
        force: true,
      })
    );
  });

  it('never offers force on a non-Alarmo panel', async () => {
    const callService = vi.fn().mockRejectedValueOnce(new Error('open sensors'));
    renderPage({
      callService,
      entities: {
        'alarm_control_panel.hem': {
          entity_id: 'alarm_control_panel.hem',
          state: 'disarmed',
          attributes: { supported_features: 3, platform: 'manual' },
        },
      },
    });

    fireEvent.click(screen.getByRole('button', { name: 'alarm.action.armAway' }));
    await waitFor(() => expect(callService).toHaveBeenCalled());
    expect(screen.queryByRole('button', { name: 'alarm.force' })).not.toBeInTheDocument();
  });
  it('explains itself when Home Assistant has no alarm panel', () => {
    renderPage({ entities: { 'light.hall': { entity_id: 'light.hall', state: 'on', attributes: {} } } });
    expect(screen.getByText('alarm.noPanel')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'alarm.action.disarm' })).not.toBeInTheDocument();
  });
});

