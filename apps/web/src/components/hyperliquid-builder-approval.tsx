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
    <div className="space-y-1">
      <Button
        size="sm"
        variant="outline"
        className="w-full font-mono text-xs"
        disabled={approving}
        onClick={onApprove}
      >
        {approving ? 'Approving builder fee…' : `Approve Optional Builder Fee (${maxFeeRate})`}
      </Button>
      <p className="text-[11px] text-muted-foreground">
        This lets Stackr charge a fee of up to {maxFeeRate} on orders you place here.
      </p>
    </div>
  );
}
