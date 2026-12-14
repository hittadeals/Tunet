import { describe, expect, it, beforeEach } from 'vitest';
import { loadCachedEntities, saveCachedEntities } from '../contexts/HomeAssistantContext';

const sample = {
  'light.hall': { entity_id: 'light.hall', state: 'on', attributes: { friendly_name: 'Hall' } },
};

describe('entity snapshot cache', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('paints from the local snapshot on a cold launch', () => {
    saveCachedEntities(sample, { forceLocal: true });
    sessionStorage.clear();

    expect(loadCachedEntities()['light.hall']?.state).toBe('on');
  });

  it('still prefers the session snapshot', () => {
    saveCachedEntities(sample, { forceLocal: true });
    saveCachedEntities({ 'light.hall': { ...sample['light.hall'], state: 'off' } });

    expect(loadCachedEntities()['light.hall']?.state).toBe('off');
  });
});
