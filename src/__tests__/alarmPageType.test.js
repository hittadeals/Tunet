import { describe, expect, it } from 'vitest';
import { isAlarmPage } from '../utils/cardUtils';

describe('isAlarmPage', () => {
  it('matches the alarm page type', () => {
    expect(isAlarmPage('x', { x: { type: 'alarm' } })).toBe(true);
  });

  it('does not match other page types', () => {
    expect(isAlarmPage('x', { x: { type: 'lights' } })).toBe(false);
    expect(isAlarmPage('', {})).toBe(false);
  });
});
