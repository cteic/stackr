import { describe, expect, expectTypeOf, it } from 'vitest';

import {
  isArrayOf,
  isNumber,
  isOneOf,
  isOptional,
  isSafeInteger,
  isShape,
  isString,
  type Guard,
} from './guards';

interface GuardCase {
  name: string;
  guard: Guard<unknown>;
  value: unknown;
  want: boolean;
}

const isLevel = isOneOf(['error', 'warning', 0, null]);
const isFinding = isShape({
  rule: isString,
  level: isLevel,
  line: isOptional(isSafeInteger),
});

const cases: GuardCase[] = [
  { name: 'isNumber accepts a float', guard: isNumber, value: 1.5, want: true },
  { name: 'isNumber accepts zero', guard: isNumber, value: 0, want: true },
  { name: 'isNumber rejects NaN', guard: isNumber, value: Number.NaN, want: false },
  { name: 'isNumber rejects Infinity', guard: isNumber, value: Infinity, want: false },
  { name: 'isNumber rejects a numeric string', guard: isNumber, value: '1', want: false },
  { name: 'isNumber rejects a bigint', guard: isNumber, value: 1n, want: false },
  { name: 'isSafeInteger accepts 2^53 - 1', guard: isSafeInteger, value: 2 ** 53 - 1, want: true },
  { name: 'isSafeInteger accepts a negative', guard: isSafeInteger, value: -42, want: true },
  { name: 'isSafeInteger rejects 2^53', guard: isSafeInteger, value: 2 ** 53, want: false },
  { name: 'isSafeInteger rejects a fraction', guard: isSafeInteger, value: 0.5, want: false },
  { name: 'isSafeInteger rejects a string', guard: isSafeInteger, value: '7', want: false },
  {
    name: 'isOptional accepts undefined',
    guard: isOptional(isString),
    value: undefined,
    want: true,
  },
  {
    name: 'isOptional accepts the inner type',
    guard: isOptional(isString),
    value: 'a',
    want: true,
  },
  { name: 'isOptional rejects null', guard: isOptional(isString), value: null, want: false },
  { name: 'isOptional rejects another type', guard: isOptional(isString), value: 1, want: false },
  { name: 'isOneOf accepts a listed string', guard: isLevel, value: 'warning', want: true },
  { name: 'isOneOf accepts a listed number', guard: isLevel, value: 0, want: true },
  { name: 'isOneOf accepts a listed null', guard: isLevel, value: null, want: true },
  { name: 'isOneOf rejects an unlisted string', guard: isLevel, value: 'info', want: false },
  { name: 'isOneOf is case sensitive', guard: isLevel, value: 'Error', want: false },
  { name: 'isOneOf rejects undefined', guard: isLevel, value: undefined, want: false },
  {
    name: 'isShape accepts every property',
    guard: isFinding,
    value: { rule: 'go-sum', level: 'error', line: 3 },
    want: true,
  },
  {
    name: 'isShape accepts a missing optional property',
    guard: isFinding,
    value: { rule: 'go-sum', level: 'error' },
    want: true,
  },
  {
    name: 'isShape accepts extra properties',
    guard: isFinding,
    value: { rule: 'go-sum', level: 0, added: true },
    want: true,
  },
  {
    name: 'isShape rejects a missing required property',
    guard: isFinding,
    value: { level: 'error' },
    want: false,
  },
  {
    name: 'isShape rejects a bad property',
    guard: isFinding,
    value: { rule: 'go-sum', level: 'fatal' },
    want: false,
  },
  {
    name: 'isShape rejects an unsafe integer',
    guard: isFinding,
    value: { rule: 'go-sum', level: 'error', line: 2 ** 60 },
    want: false,
  },
  { name: 'isShape rejects an array', guard: isFinding, value: [], want: false },
  { name: 'isShape rejects null', guard: isFinding, value: null, want: false },
  {
    name: 'isShape composes with isArrayOf',
    guard: isArrayOf(isFinding),
    value: [{ rule: 'a', level: null }],
    want: true,
  },
];

describe('guards', () => {
  it.each(cases)('$name', ({ guard, value, want }) => {
    expect(guard(value)).toBe(want);
  });

  it('narrows to the types the guards describe', () => {
    const value: unknown = { rule: 'go-sum', level: 'error' };

    if (!isFinding(value)) throw new Error('want a finding');

    expectTypeOf(value.rule).toEqualTypeOf<string>();
    expectTypeOf(value.level).toEqualTypeOf<'error' | 'warning' | 0 | null>();
    expectTypeOf(value.line).toEqualTypeOf<number | undefined>();
  });

  it('checks a shape against a declared interface', () => {
    interface Report {
      pass: boolean;
      note?: string | undefined;
    }
    const isReport = isShape<Report>({
      pass: (value: unknown): value is boolean => typeof value === 'boolean',
      note: isOptional(isString),
    });

    expect(isReport({ pass: true })).toBe(true);
    expect(isReport({ pass: 'yes' })).toBe(false);
  });
});
