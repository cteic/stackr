import { Button } from '@/components/controls';
import { walletVisualTokens as visual } from '@/components/wallet-visual-tokens';
import type { SignRequest } from '@/lib/sign-requests';
import { useState } from 'react';
import { Text, XStack, YStack } from 'tamagui';

/**
 * TEMPORARY HOME: stand-in for `@stackr/wallet-ui`'s SignRequestSheet
 * (parallel branch). Props are the agreed contract.
 *
 * The sheet renders exactly what is being signed — the signing UX IS the
 * product (issue #130): origin, chain, kind, and the human-readable payload,
 * with reject as the visually-default action.
 */
interface SignRequestSheetProps {
  request: SignRequest;
  queueLength: number;
  onApprove: () => void;
  onReject: () => void;
  busy: boolean;
}

export function SignRequestSheet({
  request,
  queueLength,
  onApprove,
  onReject,
  busy,
}: SignRequestSheetProps) {
  // A request whose display can't be trusted needs a second, deliberate tap.
  // The sign screen keys this sheet by request id, so this resets per request.
  const [armed, setArmed] = useState(false);
  const needsSecondTap = request.warning !== undefined && !armed;

  function handleApprove() {
    if (needsSecondTap) {
      setArmed(true);
      return;
    }
    onApprove();
  }

  return (
    <YStack
      backgroundColor={visual.colour.surface}
      borderColor={visual.colour.border}
      borderWidth={1}
      borderRadius={visual.radius[5]}
      padding={visual.space[5]}
      gap={visual.space[4]}
    >
      <YStack gap={visual.space[1]}>
        <Text
          color={visual.colour.textMuted}
          fontSize={visual.typeSize[2]}
          textTransform="uppercase"
          letterSpacing={1}
        >
          Signature request{queueLength > 1 ? ` · 1 of ${queueLength}` : ''}
        </Text>
        <Text color={visual.colour.text} fontSize={visual.typeSize[5]} fontWeight="700">
          {request.origin}
        </Text>
        <Text
          color={visual.colour.textFaint}
          fontFamily={visual.family.mono}
          fontSize={visual.typeSize[2]}
        >
          {request.chain.toUpperCase()} · {request.kind}
        </Text>
      </YStack>

      {request.originVerified ? null : (
        <YStack
          backgroundColor={visual.colour.background}
          borderColor={visual.colour.warning}
          borderWidth={1}
          borderRadius={visual.radius[3]}
          padding={visual.space[3]}
          gap={visual.space[1]}
        >
          <Text
            color={visual.colour.warning}
            fontSize={visual.typeSize[2]}
            fontWeight="700"
            textTransform="uppercase"
          >
            Unverified requester
          </Text>
          <Text color={visual.colour.textMuted} fontSize={visual.typeSize[2]}>
            Stackr can’t confirm who sent this. Only approve if you started this request on a device
            you trust.
          </Text>
        </YStack>
      )}

      <YStack
        backgroundColor={visual.colour.background}
        borderColor={visual.colour.border}
        borderWidth={1}
        borderRadius={visual.radius[3]}
        padding={visual.space[4]}
      >
        <Text
          color={visual.colour.text}
          fontFamily={visual.family.mono}
          fontSize={visual.typeSize[3]}
        >
          {request.display}
        </Text>
      </YStack>

      {request.warning === undefined ? null : (
        <YStack
          backgroundColor={visual.colour.background}
          borderColor={visual.colour.warning}
          borderWidth={1}
          borderRadius={visual.radius[3]}
          padding={visual.space[3]}
          gap={visual.space[1]}
          testID="sign-payload-warning"
        >
          <Text
            color={visual.colour.warning}
            fontSize={visual.typeSize[2]}
            fontWeight="700"
            textTransform="uppercase"
          >
            Check before signing
          </Text>
          <Text color={visual.colour.textMuted} fontSize={visual.typeSize[2]}>
            {request.warning}
          </Text>
        </YStack>
      )}

      <XStack gap={visual.space[3]}>
        <Button
          flex={1}
          backgroundColor={visual.colour.background}
          borderColor={visual.colour.border}
          borderWidth={1}
          disabled={busy}
          onPress={onReject}
        >
          <Text color={visual.colour.text} fontSize={visual.typeSize[4]}>
            Reject
          </Text>
        </Button>
        <Button
          flex={1}
          backgroundColor={armed ? visual.colour.warning : visual.colour.accent}
          disabled={busy}
          onPress={handleApprove}
          testID="sign-approve"
        >
          <Text color={visual.colour.accentText} fontSize={visual.typeSize[4]} fontWeight="700">
            {armed ? 'Approve anyway' : 'Approve'}
          </Text>
        </Button>
      </XStack>
    </YStack>
  );
}
