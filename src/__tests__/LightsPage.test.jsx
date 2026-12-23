import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import LightsPage from '../components/pages/LightsPage';
import { getAreas } from '../services/haClient';

vi.mock('../services/haClient', () => ({ getAreas: vi.fn() }));

const light = (entityId, name, areaName, state = 'off') => ({
  entity_id: entityId,
  state,
  attributes: {
    friendly_name: name,
    area_name: areaName,
    brightness: state === 'on' ? 180 : 0,
    supported_color_modes: ['brightness'],
  },
});

const entities = {
  'light.living_ceiling': light('light.living_ceiling', 'Taklampa', 'Vardagsrum', 'on'),
  'light.living_floor': light('light.living_floor', 'Golvlampa', 'Vardagsrum'),
  'light.kitchen': light('light.kitchen', 'Kökslampa', 'Kök', 'on'),
};

const renderPage = (overrides = {}) =>
  render(
    <LightsPage
      entities={entities}
      pageSettings={{}}
      pageId="lights"
      savePageSetting={vi.fn()}
      t={(key) => key}
      {...overrides}
    />
  );

describe('LightsPage rooms view', () => {
  beforeEach(() => {
    getAreas.mockReset();
    getAreas.mockResolvedValue([]);
  });

  it('opens in the room view when no view has been saved', () => {
    renderPage();

    expect(screen.getByRole('button', { name: /^Vardagsrum/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Kök/ })).toBeInTheDocument();
  });

  it('respects a saved non-room view', () => {
    renderPage({ pageSettings: { lights: { lightsView: 'gallery' } } });

    expect(screen.getByText('Taklampa')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'lights.viewGallery' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
  });

  it('includes lights added after a hidden selection was saved', () => {
    renderPage({
      entities: {
        ...entities,
        'light.hall': light('light.hall', 'Hallampa', 'Hall', 'on'),
      },
      pageSettings: {
        lights: {
          lightsView: 'gallery',
          lightsSort: 'name-az',
          lightsHidden: ['light.kitchen'],
        },
      },
    });

    expect(screen.getByText('Hallampa')).toBeInTheDocument();
    expect(screen.queryByText('Kökslampa')).not.toBeInTheDocument();
  });

  it('shows one tile per device by default and segments when enabled', () => {
    const savePageSetting = vi.fn();
    renderPage({
      savePageSetting,
      entities: {
        ...entities,
        'light.govee': {
          entity_id: 'light.govee',
          state: 'on',
          attributes: {
            friendly_name: 'Govee Strip',
            device_id: 'govee-1',
            device_name: 'Govee Strip',
          },
        },
        'light.govee_segment_1': {
          entity_id: 'light.govee_segment_1',
          state: 'on',
          attributes: {
            friendly_name: 'Govee Strip Segment 1',
            device_id: 'govee-1',
            device_name: 'Govee Strip',
          },
        },
      },
      pageSettings: { lights: { lightsView: 'gallery', lightsSort: 'name-az' } },
    });

    expect(screen.getByText('Govee Strip')).toBeInTheDocument();
    expect(screen.queryByText('Govee Strip Segment 1')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'lights.actions' }));
    fireEvent.click(screen.getByRole('button', { name: 'lights.customize' }));
    fireEvent.click(screen.getByRole('button', { name: 'lights.showSegments' }));

    expect(screen.getAllByText('Govee Strip Segment 1').length).toBeGreaterThan(0);
    expect(savePageSetting).toHaveBeenCalledWith('lights', 'lightsShowSegments', true);
  });

  it('includes switch entities and toggles them through the switch domain', async () => {
    const callService = vi.fn();
    renderPage({
      callService,
      entities: {
        ...entities,
        'switch.coffee': {
          entity_id: 'switch.coffee',
          state: 'off',
          attributes: { friendly_name: 'Kaffebryggare' },
        },
      },
      pageSettings: { lights: { lightsView: 'gallery', lightsSort: 'name-az' } },
    });

    expect(screen.getByText('Kaffebryggare')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Kaffebryggare: common.on' }));

    await waitFor(() =>
      expect(callService).toHaveBeenCalledWith('switch', 'toggle', {
        entity_id: 'switch.coffee',
      })
    );
  });

  it('reports what the page received from Home Assistant', () => {
    renderPage({
      entities: {
        ...entities,
        'switch.coffee': {
          entity_id: 'switch.coffee',
          state: 'off',
          attributes: { friendly_name: 'Kaffebryggare' },
        },
      },
      pageSettings: { lights: { lightsView: 'gallery', lightsSort: 'name-az' } },
    });

    fireEvent.click(screen.getByRole('button', { name: 'lights.actions' }));
    fireEvent.click(screen.getByRole('button', { name: 'lights.customize' }));

    const diagnostics = screen.getByTestId('lights-diagnostics');
    expect(diagnostics).toHaveTextContent('lights.diagEntities 4');
    expect(diagnostics).toHaveTextContent('lights.diagSwitches 1');
    expect(diagnostics).toHaveTextContent('lights.diagHidden 0');
  });

  it('picks an illustration from the lamp name when none is chosen', () => {
    const { container } = renderPage({
      entities: {
        'light.julgran': {
          entity_id: 'light.julgran',
          state: 'on',
          attributes: { friendly_name: 'Julgran' },
        },
      },
      pageSettings: { lights: { lightsView: 'gallery', lightsSort: 'name-az' } },
    });

    expect(container.querySelector('img[src*="christmas_tree"]')).not.toBeNull();
  });

  it('lets an explicit "no illustration" choice win over the name match', () => {
    const { container } = renderPage({
      entities: {
        'light.julgran': {
          entity_id: 'light.julgran',
          state: 'on',
          attributes: { friendly_name: 'Julgran' },
        },
      },
      customArt: { 'light.julgran': 'none' },
      pageSettings: { lights: { lightsView: 'gallery', lightsSort: 'name-az' } },
    });

    expect(container.querySelector('img[src*="christmas_tree"]')).toBeNull();
  });

  it('hides lights that belong to a camera device', () => {
    renderPage({
      entities: {
        ...entities,
        'camera.entrance': {
          entity_id: 'camera.entrance',
          state: 'idle',
          attributes: { friendly_name: 'Entrance', device_id: 'cam-1' },
        },
        'light.floodlight': {
          entity_id: 'light.floodlight',
          state: 'on',
          attributes: { friendly_name: 'Floodlight', device_id: 'cam-1' },
        },
      },
      pageSettings: { lights: { lightsView: 'gallery', lightsSort: 'name-az' } },
    });

    expect(screen.queryByText('Floodlight')).not.toBeInTheDocument();
    expect(screen.getByText('Taklampa')).toBeInTheDocument();
  });

  it('hides every light in an excluded area', () => {
    renderPage({
      entities: {
        'light.living': {
          entity_id: 'light.living',
          state: 'on',
          attributes: { friendly_name: 'Vardagsrumslampa', area_id: 'living' },
        },
        'light.kitchen': {
          entity_id: 'light.kitchen',
          state: 'off',
          attributes: { friendly_name: 'Kokslampa', area_id: 'kitchen' },
        },
      },
      pageSettings: {
        lights: { lightsView: 'gallery', lightsSort: 'name-az', lightsExcludedAreas: ['living'] },
      },
    });

    expect(screen.queryByText('Vardagsrumslampa')).not.toBeInTheDocument();
    expect(screen.getByText('Kokslampa')).toBeInTheDocument();
  });
  it('migrates the old inclusion selection to a hidden list', async () => {    const savePageSetting = vi.fn();
    renderPage({
      pageSettings: {
        lights: {
          lightsView: 'gallery',
          lightsSort: 'name-az',
          lightsSelection: ['light.living_ceiling'],
        },
      },
      savePageSetting,
    });

    await waitFor(() =>
      expect(savePageSetting).toHaveBeenCalledWith('lights', 'lightsHidden', [
        'light.living_floor',
        'light.kitchen',
      ])
    );
    await waitFor(() => expect(screen.queryByText('Golvlampa')).not.toBeInTheDocument());
    expect(screen.getByText('Taklampa')).toBeInTheDocument();
  });

  it('confirms all-off from the actions menu', () => {
    const callService = vi.fn();
    renderPage({
      callService,
      pageSettings: { lights: { lightsView: 'gallery', lightsSort: 'name-az' } },
    });

    fireEvent.click(screen.getByRole('button', { name: 'lights.actions' }));
    fireEvent.click(screen.getByRole('button', { name: 'lights.allOff' }));
    expect(callService).not.toHaveBeenCalled();
    expect(screen.getByText('lights.confirmAllOff')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'common.confirm' }));
    expect(callService).toHaveBeenCalledWith('light', 'turn_off', {
      entity_id: 'light.living_ceiling',
    });
    expect(callService).toHaveBeenCalledWith('light', 'turn_off', {
      entity_id: 'light.kitchen',
    });
  });

  it('picks up rooms added in Home Assistant while the page is open', async () => {
    getAreas
      .mockResolvedValueOnce([{ area_id: 'living', name: 'Vardagsrum' }])
      .mockResolvedValue([
        { area_id: 'living', name: 'Vardagsrum' },
        { area_id: 'kitchen', name: 'Kök' },
      ]);

    const areaEntities = {
      'light.living': {
        entity_id: 'light.living',
        state: 'on',
        attributes: { friendly_name: 'Vardagsrumslampa', area_id: 'living' },
      },
      'light.kitchen': {
        entity_id: 'light.kitchen',
        state: 'off',
        attributes: { friendly_name: 'Kökslampa', area_id: 'kitchen' },
      },
    };

    renderPage({ entities: areaEntities, conn: {} });

    expect(await screen.findByRole('button', { name: /^Vardagsrum/ })).toBeInTheDocument();

    act(() => document.dispatchEvent(new Event('visibilitychange')));

    expect(await screen.findByRole('button', { name: /^Kök/ })).toBeInTheDocument();
    expect(getAreas).toHaveBeenCalledTimes(2);
  });

  it('saves the rooms view mode when selected', () => {
    const savePageSetting = vi.fn();
    renderPage({ savePageSetting });

    fireEvent.click(screen.getByRole('button', { name: 'lights.viewAreas' }));

    expect(savePageSetting).toHaveBeenCalledWith('lights', 'lightsView', 'areas');
  });

  it('shows one card per area and drills into a single area', () => {
    renderPage();

    fireEvent.click(screen.getByRole('button', { name: 'lights.viewAreas' }));

    expect(screen.getByRole('button', { name: /^Vardagsrum/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Kök/ })).toBeInTheDocument();
    expect(screen.queryByText('Taklampa')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /^Vardagsrum/ }));

    expect(screen.getByText('Taklampa')).toBeInTheDocument();
    expect(screen.getByText('Golvlampa')).toBeInTheDocument();
    expect(screen.queryByText('Kökslampa')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'lights.allAreas' })).toBeInTheDocument();
  });

  it('turns off a lit room directly from the room overview', () => {
    const callService = vi.fn();
    renderPage({ callService });

    fireEvent.click(screen.getByRole('button', { name: 'lights.viewAreas' }));
    fireEvent.click(screen.getByRole('button', { name: 'lights.allOff: Vardagsrum' }));

    expect(callService).toHaveBeenCalledWith('light', 'turn_off', {
      entity_id: 'light.living_ceiling',
    });
    expect(screen.getByRole('button', { name: /^Vardagsrum/ })).toBeInTheDocument();
  });

  it('turns on a dark room directly from the room overview', () => {
    const callService = vi.fn();
    renderPage({
      callService,
      entities: {
        ...entities,
        'light.living_ceiling': light('light.living_ceiling', 'Taklampa', 'Vardagsrum'),
      },
    });

    fireEvent.click(screen.getByRole('button', { name: 'lights.viewAreas' }));
    fireEvent.click(screen.getByRole('button', { name: 'lights.allOn: Vardagsrum' }));

    expect(callService).toHaveBeenCalledWith('light', 'turn_on', {
      entity_id: 'light.living_ceiling',
    });
    expect(callService).toHaveBeenCalledWith('light', 'turn_on', {
      entity_id: 'light.living_floor',
    });
  });

  it('returns to the room overview and turns off a room', () => {
    const callService = vi.fn();
    renderPage({ callService });

    fireEvent.click(screen.getByRole('button', { name: 'lights.viewAreas' }));
    fireEvent.click(screen.getByRole('button', { name: /^Vardagsrum/ }));

    fireEvent.click(screen.getByRole('button', { name: 'Vardagsrum: lights.allOff' }));
    expect(callService).toHaveBeenCalledWith('light', 'turn_off', {
      entity_id: 'light.living_ceiling',
    });

    fireEvent.click(screen.getByRole('button', { name: 'lights.allAreas' }));
    expect(screen.getByRole('button', { name: /^Kök/ })).toBeInTheDocument();
  });
});

