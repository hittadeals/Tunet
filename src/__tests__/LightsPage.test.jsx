import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import LightsPage from '../components/pages/LightsPage';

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
