import { describe, expect, it } from 'vitest';
import { MAX_POINTS, parsePoints } from './points';

describe('parsePoints', () => {
  it.each([
    ['', null],
    ['  ', null],
    ['0', 0],
    ['7', 7],
    ['7.5', 7.5],
    ['7.123', 7.123],
    ['.5', 0.5],
    ['10', 10],
  ])('accepts %j as %j', (text, expected) => {
    expect(parsePoints(text, 10)).toBe(expected);
  });

  it.each(['7.1234', '-1', '10.001', '1e1', '0x5', 'abc', '1,5'])('rejects %j', (text) => {
    expect(parsePoints(text, 10)).toBe('invalid');
  });

  it('keeps the maximum below the database limit', () => {
    expect(parsePoints('999999.999', MAX_POINTS)).toBe(999999.999);
    expect(parsePoints('1000000', MAX_POINTS)).toBe('invalid');
  });
});
