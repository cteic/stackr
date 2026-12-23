import { ReceiveView } from '@/components/receive-view';
import { resolveReceiveRequest } from '@/lib/receive-request';
import { useWalletState } from '@/lib/use-wallet-state';
import { useWatchedWallets } from '@/lib/watch-singleton';
import { buyUrlForChain } from '@stackr/features';
import { chainMeta } from '@stackr/models';
import * as Clipboard from 'expo-clipboard';
import { router, useLocalSearchParams } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useCallback } from 'react';
import { Share } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

export default function ReceiveScreen() {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ chain?: string; watched?: string }>();
  const { accountsView } = useWalletState();
  const { watchedWallets } = useWatchedWallets();
  const request = resolveReceiveRequest(params.chain, accountsView.accounts, {
    id: params.watched,
    wallets: watchedWallets,
  });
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

  const buyUrl =
    validChain !== null && validAddress !== null
      ? buyUrlForChain(validChain, validAddress)
      : undefined;

  const openBuy = useCallback(async () => {
    if (buyUrl === undefined) return;
    try {
      // The system browser sheet, not a WebView: the checkout needs the camera
      // and Apple Pay or Google Pay, and it keeps Swapped's page out of the app.
      await WebBrowser.openBrowserAsync(buyUrl);
    } catch {
      // No browser available to open the checkout; the receive screen stays usable.
    }
  }, [buyUrl]);

  return (
    <ReceiveView
      request={request}
      topInset={insets.top}
      bottomInset={insets.bottom}
      onCopyAddress={copyAddress}
      onShareAddress={() => void shareAddress()}
      onBuy={buyUrl === undefined ? undefined : () => void openBuy()}
      onBack={() => router.back()}
    />
  );
}
