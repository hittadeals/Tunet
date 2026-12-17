import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

vi.mock('../services/haClient', () => ({ getAreas: vi.fn(() => Promise.resolve([])) }));
vi.mock('../modals/CameraModal', () => ({
  default: ({ show, entityId }) => (show ? <div role="dialog" aria-label={entityId} /> : null),
}));

import AlarmPage from '../components/pages/AlarmPage';

const baseEntities = {
  'alarm_control_panel.alarmo': {
    entity_id: 'alarm_control_panel.alarmo',
    state: 'disarmed',
    attributes: {
      friendly_name: 'Alarmo',
      supported_features: 3,
      platform: 'alarmo',
      open_sensors: { 'binary_sensor.front_door': 'on' },
    },
  },
  'binary_sensor.front_door': {
    entity_id: 'binary_sensor.front_door',
    state: 'on',
    attributes: { friendly_name: 'Front Door', device_class: 'door' },
  },
  'binary_sensor.hall_motion': {
    entity_id: 'binary_sensor.hall_motion',
    state: 'off',
    attributes: { friendly_name: 'Hall Motion', device_class: 'motion' },
  },
  'sensor.temperature': {
    entity_id: 'sensor.temperature',
    state: '21',
    attributes: { friendly_name: 'Temperature' },
  },
  'camera.entrance': {
    entity_id: 'camera.entrance',
    state: 'idle',
    attributes: {
      friendly_name: 'Entrance',
      entity_picture: '/api/camera_proxy/camera.entrance',
    },
  },
  'camera.garage': {
    entity_id: 'camera.garage',
    state: 'idle',
    attributes: { friendly_name: 'Garage' },
  },
};

const renderPage = (overrides = {}) =>
  render(
    <AlarmPage
      entities={baseEntities}
      pageSettings={{}}
      pageId="alarm"
      savePageSetting={vi.fn()}
      t={(key) => key}
      {...overrides}
    />
  );

describe('AlarmPage sensors and cameras', () => {
  it('lists binary sensors with a matching device class', () => {
    renderPage();
    expect(screen.getByTestId('alarm-sensor-binary_sensor.front_door')).toBeInTheDocument();
    expect(screen.getByTestId('alarm-sensor-binary_sensor.hall_motion')).toBeInTheDocument();
    expect(screen.queryByText('Temperature')).not.toBeInTheDocument();
  });

  it('never shows an unavailable sensor as closed', () => {
    renderPage({
      entities: {
        ...baseEntities,
        'binary_sensor.hall_motion': {
          entity_id: 'binary_sensor.hall_motion',
          state: 'unavailable',
          attributes: { friendly_name: 'Hall Motion', device_class: 'motion' },
        },
      },
    });
    const row = screen.getByTestId('alarm-sensor-binary_sensor.hall_motion');
    expect(row).toHaveTextContent('alarm.sensorUnavailable');
  });

  it('marks sensors that block arming', () => {
    renderPage();
    expect(screen.getByTestId('alarm-sensor-binary_sensor.front_door')).toHaveTextContent(
      'alarm.sensorBlocking'
    );
  });

  it('summarises open and closed sensors above the sensor cards', () => {
    renderPage();
    const summary = screen.getByTestId('alarm-sensor-summary');
    expect(summary).toHaveTextContent('1');
    expect(summary).toHaveTextContent('alarm.sensorOpen');
    expect(summary).toHaveTextContent('alarm.sensorClosed');
  });

  it('labels sensor cards with readable state instead of raw on/off values', () => {
    renderPage();
    const openDoor = screen.getByTestId('alarm-sensor-binary_sensor.front_door');
    expect(openDoor).toHaveAttribute('data-state', 'open');
    expect(openDoor).toHaveTextContent('alarm.sensorOpen');

    const closedMotion = screen.getByTestId('alarm-sensor-binary_sensor.hall_motion');
    expect(closedMotion).toHaveAttribute('data-state', 'closed');
    expect(closedMotion).toHaveTextContent('alarm.sensorClear');
  });

  it('still renders sensors with a fallback icon for other alarm device classes', () => {
    renderPage({
      entities: {
        ...baseEntities,
        'binary_sensor.safe': {
          entity_id: 'binary_sensor.safe',
          state: 'off',
          attributes: { friendly_name: 'Safe', device_class: 'tamper' },
        },
      },
    });
    expect(screen.getByTestId('alarm-sensor-binary_sensor.safe')).toHaveAttribute(
      'data-state',
      'closed'
    );
  });

  it('renders camera tiles with a snapshot and opens the live modal', () => {
    renderPage();
    const tile = screen.getByTestId('alarm-camera-camera.entrance');
    const image = tile.querySelector('img');
    expect(image.getAttribute('src')).toContain('/api/camera_proxy/camera.entrance');

    fireEvent.click(tile);
    expect(screen.getByRole('dialog')).toHaveAttribute('aria-label', 'camera.entrance');
  });

  it('falls back to the placeholder when the snapshot fails to load', () => {
    renderPage();
    const tile = screen.getByTestId('alarm-camera-camera.entrance');
    fireEvent.error(tile.querySelector('img'));
    expect(screen.getByTestId('alarm-camera-camera.entrance')).toHaveTextContent(
      'alarm.cameraNoImage'
    );
  });

  it('drops the tile when the camera entity disappears', () => {
    const { entities, pageSettings, pageId, t } = {
      entities: {
        ...baseEntities,
        'camera.entrance': undefined,
      },
      pageSettings: {},
      pageId: 'alarm',
      t: (key) => key,
    };
    render(<AlarmPage entities={entities} pageSettings={pageSettings} pageId={pageId} t={t} />);
    expect(screen.queryByTestId('alarm-camera-camera.entrance')).not.toBeInTheDocument();
  });

  it('shows a placeholder for a camera without a snapshot', () => {
    renderPage();
    const tile = screen.getByTestId('alarm-camera-camera.garage');
    expect(tile).toHaveTextContent('alarm.cameraNoImage');
    expect(tile.querySelector('img')).toBeNull();
  });

  it('honours an empty sensor and camera selection', () => {
    renderPage({
      pageSettings: { alarm: { alarmSensors: [], alarmCameras: [] } },
    });
    expect(screen.queryByTestId('alarm-sensor-binary_sensor.front_door')).not.toBeInTheDocument();
    expect(screen.queryByTestId('alarm-camera-camera.entrance')).not.toBeInTheDocument();
  });
});
