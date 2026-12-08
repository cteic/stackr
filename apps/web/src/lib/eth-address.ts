const ETH_ADDRESS_PATTERN = /^0x[0-9a-fA-F]{40}$/;

export function isEthAddress(value: string): value is `0x${string}` {
  return ETH_ADDRESS_PATTERN.test(value);
}
