import { expect, test } from 'bun:test';
import { parseDurationMs } from '../src/duration';

test('parses Go-style durations from rate-limit reset headers', () => {
  expect(parseDurationMs('7.66s')).toBeCloseTo(7660);
  expect(parseDurationMs('2m59.5s')).toBeCloseTo(179_500);
  expect(parseDurationMs('1h2m3s')).toBe(3_723_000);
  expect(parseDurationMs('500ms')).toBe(500);
  expect(parseDurationMs('1m500ms')).toBe(60_500);
});

test('rejects values that are not durations', () => {
  expect(parseDurationMs('soon')).toBeUndefined();
  expect(parseDurationMs('')).toBeUndefined();
  expect(parseDurationMs('5 minutes')).toBeUndefined();
});
