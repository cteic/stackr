import { ReceiveView } from '@/components/receive-view';
import { resolveReceiveRequest } from '@/lib/receive-request';
import { useWalletState } from '@/lib/use-wallet-state';
import { chainMeta } from '@stackr/models';
import * as Clipboard from 'expo-clipboard';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback } from 'react';
import { Share } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

export default function ReceiveScreen() {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ chain?: string }>();
  const { accountsView } = useWalletState();
  const request = resolveReceiveRequest(params.chain, accountsView.accounts);
  const validChain = request.ok ? request.chain : null;
  const validAddress = request.ok ? request.address : null;

  const copyAddress = useCallback(async (value: string) => {
    await Clipboard.setStringAsync(value);
  }, []);

  const shareAddress = useCallback(async () => {
    if (validChain === null || validAddress === null) return;
    try {
      await Share.share({
        message: validAddress,
        title: `${chainMeta[validChain].name} receive address`,
      });
    } catch {
      // Dismissing or cancelling the OS share sheet is non-fatal.
    }
  }, [validAddress, validChain]);

  return (
    <ReceiveView
      request={request}
      topInset={insets.top}
      bottomInset={insets.bottom}
      onCopyAddress={copyAddress}
      onShareAddress={() => void shareAddress()}
      onBack={() => router.back()}
    />
  );
}
