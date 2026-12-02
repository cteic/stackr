import { describe, expect, it } from 'vitest';

import { GoCallError, GoWasmError } from './errors';

describe('GoCallError', () => {
  it.each([
    { code: 'parse_error', detail: 'yaml: line 1: did not find expected node content' },
    { code: 'bad_argument', detail: 'checkGolangci takes one string: the config file text' },
    { code: 'internal', detail: '' },
  ])('keeps the Go message in detail and joins it into message for $code', ({ code, detail }) => {
    const error = new GoCallError(code, detail);

    expect(error).toBeInstanceOf(GoWasmError);
    expect(error).toMatchObject({ name: 'GoCallError', code, detail });
    expect(error.message).toBe(`${code}: ${detail}`);
  });
});
