'use client';

import { Button } from '@stackr/ui';

export interface HyperliquidBuilderApprovalProps {
  maxFeeRate: string;
  approving: boolean;
  onApprove: () => void;
}

export function HyperliquidBuilderApproval({
  maxFeeRate,
  approving,
  onApprove,
}: HyperliquidBuilderApprovalProps) {
  return (
    <Button
      size="sm"
      variant="outline"
      className="w-full font-mono text-xs"
      disabled={approving}
      onClick={onApprove}
    >
      {approving ? 'Approving builder fee…' : `Approve Optional Builder Fee (${maxFeeRate})`}
    </Button>
  );
}
