import { describe, expect, it, vi } from 'vitest';

import { buildCopyAccessibleName, runCopyAction } from '../copy-action';

describe('CopyButton helpers', () => {
  it('appends context to accessible label when provided', () => {
    expect(buildCopyAccessibleName('Copy', 'Bitcoin address')).toBe('Copy Bitcoin address');
    expect(buildCopyAccessibleName('Copy', '')).toBe('Copy');
    expect(buildCopyAccessibleName('Copy', undefined)).toBe('Copy');
  });

  it('returns copied on resolved clipboard write', async () => {
    const copy = vi.fn().mockResolvedValue(undefined);
    await expect(runCopyAction(copy, 'bc1qtest')).resolves.toBe('copied');
    expect(copy).toHaveBeenCalledWith('bc1qtest');
  });

  it('returns failed when clipboard write throws', async () => {
    const copy = vi.fn().mockRejectedValue(new Error('clipboard blocked'));
    await expect(runCopyAction(copy, 'bc1qtest')).resolves.toBe('failed');
  });
});
