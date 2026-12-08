import { describe, expect, it } from 'vitest';

import { isEthAddress } from './eth-address';

describe('isEthAddress', () => {
  it('accepts a 20-byte hex address in either case', () => {
    expect(isEthAddress('0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045')).toBe(true);
    expect(isEthAddress('0xd8da6bf26964af9d7eed9e03e53415d37aa96045')).toBe(true);
  });

  it('rejects a value that is not a 20-byte hex address', () => {
    expect(isEthAddress('d8dA6BF26964aF9D7eEd9e03E53415D37aA96045')).toBe(false);
    expect(isEthAddress('0xd8dA6BF26964aF9D7eEd9e03E53415D37aA9604')).toBe(false);
    expect(isEthAddress('0xZ8dA6BF26964aF9D7eEd9e03E53415D37aA96045')).toBe(false);
    expect(isEthAddress('vitalik.eth')).toBe(false);
    expect(isEthAddress('')).toBe(false);
  });
});
