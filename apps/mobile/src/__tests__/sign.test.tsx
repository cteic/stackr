import type * as ReactModule from 'react';
import { describe, expect, it, vi } from 'vitest';

function MockScrollView() {
  return null;
}
function MockYStack() {
  return null;
}
function MockSignRequestSheet() {
  return null;
}

vi.mock('tamagui', () => ({
  ScrollView: MockScrollView,
  YStack: MockYStack,
  style: (value: unknown) => value,
}));

vi.mock('expo-router', () => ({
  router: { back: vi.fn() },
}));

vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 44, bottom: 34, left: 0, right: 0 }),
}));

vi.mock('react', async () => {
  const actual = await vi.importActual<typeof ReactModule>('react');
  return {
    ...actual,
    useState: <T,>(initial: T): [T, (next: T) => void] => [initial, vi.fn()],
  };
});

vi.mock('@stackr/wallet-ui', () => ({
  Button: 'Button',
  Col: 'Col',
  SignRequestSheet: MockSignRequestSheet,
  Value: 'Value',
}));

vi.mock('@/lib/sign-queue-singleton', () => ({
  useSignQueue: () => ({
    queue: [
      {
        id: 'req-long',
        chain: 'eth',
        origin: 'app.example.com',
        originVerified: false,
        kind: 'transaction',
        display: Array.from({ length: 40 }, (_, i) => `line ${i + 1}: 0xdeadbeef`).join('\n'),
        payload: { raw: '0x00' },
        warning: 'Opaque payload; verify carefully before signing.',
        receivedAt: '2026-12-16T08:00:00.000Z',
      },
    ],
    resolve: vi.fn(),
    enqueue: vi.fn(),
  }),
}));

const { default: SignScreen } = await import('../app/sign');

function hasElementType(node: unknown, target: unknown): boolean {
  if (node === null || node === undefined || typeof node !== 'object') return false;
  if (Array.isArray(node)) return node.some((item) => hasElementType(item, target));
  if ('type' in node && node.type === target) return true;
  if ('props' in node && node.props !== null && typeof node.props === 'object') {
    if ('children' in node.props) {
      return hasElementType(node.props.children, target);
    }
  }
  return false;
}

describe('SignScreen layout', () => {
  it('wraps long signing requests in a ScrollView so content is never clipped', () => {
    const tree = SignScreen();
    expect(hasElementType(tree, MockScrollView)).toBe(true);
    expect(hasElementType(tree, MockSignRequestSheet)).toBe(true);
  });
});
