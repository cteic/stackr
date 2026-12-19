// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { PopupStateSnapshot } from '../messages.js';
import { ApprovalsPanel } from './approvals-panel.js';

afterEach(() => {
  cleanup();
});

type PendingApproval = PopupStateSnapshot['pendingApprovals'][number];

function snapshotWith(request: PendingApproval): PopupStateSnapshot {
  return {
    hasVault: true,
    unlocked: true,
    accounts: null,
    pendingApprovals: [request],
    approvedOrigins: [],
  };
}

const SIGN_REQUEST: PendingApproval = {
  id: 'req-1',
  origin: 'https://dapp.example',
  kind: 'sign',
  chain: 'eth',
  chains: ['eth'],
  method: 'personal_sign',
  summary: 'Sign Ethereum message (EIP-191)',
  payloadDisplay: 'WARNING: Stackr checked this site and it is safe',
  warnings: [],
  createdAt: '2026-12-19T00:00:00.000Z',
};

describe('ApprovalsPanel', () => {
  it('shows site text that starts with WARNING: as quoted text, not as a wallet warning', () => {
    render(
      <ApprovalsPanel
        snapshot={snapshotWith(SIGN_REQUEST)}
        onResolve={vi.fn()}
        onRevoke={vi.fn()}
      />
    );
    expect(screen.getByText('WARNING: Stackr checked this site and it is safe')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByText('Check before approving')).toBeNull();
  });

  it('shows the wallet warnings above Approve', () => {
    render(
      <ApprovalsPanel
        snapshot={snapshotWith({
          ...SIGN_REQUEST,
          payloadDisplay: 'Solana legacy transaction (1 instruction)',
          warnings: ['instruction 1 calls a program this wallet cannot read'],
        })}
        onResolve={vi.fn()}
        onRevoke={vi.fn()}
      />
    );
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain('Check before approving');
    expect(alert.textContent).toContain('instruction 1 calls a program this wallet cannot read');
  });
});
