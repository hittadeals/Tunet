import { describe, expect, it } from 'vitest';
import { readStartPage, resolveResetPage, resolveStartPage, writeStartPage } from '../utils/startPage';

describe('resolveStartPage', () => {
  const pages = ['home', 'lights', 'alarm'];

  it('prefers the route page', () => {
    expect(resolveStartPage({ routePage: 'lights', startPage: 'alarm', lastPage: 'home', pages })).toBe('lights');
  });

  it('uses the stored start page', () => {
    expect(resolveStartPage({ startPage: 'alarm', lastPage: 'lights', pages })).toBe('alarm');
  });

  it('falls back to the last page', () => {
    expect(resolveStartPage({ startPage: '', lastPage: 'lights', pages })).toBe('lights');
  });

  it('ignores a start page that no longer exists', () => {
    expect(resolveStartPage({ startPage: 'deleted', lastPage: 'lights', pages })).toBe('lights');
  });

  it('falls back to home when nothing is known', () => {
    expect(resolveStartPage({ pages })).toBe('home');
  });
});

describe('resolveResetPage', () => {
  const pages = ['home', 'lights', 'alarm'];

  it('resets to the start page while it exists', () => {
    expect(resolveResetPage({ startPage: 'alarm', pages })).toBe('alarm');
  });

  it('resets to home when the start page was deleted', () => {
    expect(resolveResetPage({ startPage: 'deleted', pages })).toBe('home');
  });

  it('resets to home when no start page is set', () => {
    expect(resolveResetPage({ pages })).toBe('home');
  });
});

describe('start page storage', () => {
  const makeStorage = () => {
    const map = new Map();
    return {
      getItem: (k) => (map.has(k) ? map.get(k) : null),
      setItem: (k, v) => map.set(k, v),
      removeItem: (k) => map.delete(k),
    };
  };

  it('round-trips a page id', () => {
    const storage = makeStorage();
    writeStartPage('alarm', storage);
    expect(readStartPage(storage)).toBe('alarm');
  });

  it('clears the setting for an empty value', () => {
    const storage = makeStorage();
    writeStartPage('alarm', storage);
    writeStartPage('', storage);
    expect(readStartPage(storage)).toBe('');
  });
});
