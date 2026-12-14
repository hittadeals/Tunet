import { describe, expect, it } from 'vitest';
import { getLoadedBundleHash } from '../utils/buildInfo';

const docWithScripts = (...sources) => ({
  querySelectorAll: () => sources.map((src) => ({ getAttribute: () => src })),
});

describe('loaded bundle hash', () => {
  it('reads the hashed entry bundle from the document', () => {
    expect(getLoadedBundleHash(docWithScripts('./assets/index-Cwemyaru.js'))).toBe('Cwemyaru');
  });

  it('skips unrelated scripts and finds the entry bundle', () => {
    const doc = docWithScripts('/src/main.jsx', './assets/vendor-x.js', './assets/index-gyR0FhUu.js');
    expect(getLoadedBundleHash(doc)).toBe('gyR0FhUu');
  });

  it('returns an empty string when the bundle is unbundled', () => {
    expect(getLoadedBundleHash(docWithScripts('/src/main.jsx'))).toBe('');
  });
});
