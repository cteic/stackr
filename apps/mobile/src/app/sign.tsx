import { useSignQueue } from '@/lib/sign-queue-singleton';
import { toSignRequestSheetData } from '@/lib/wallet-ui-adapters';
import { Button, Col, SignRequestSheet, Value } from '@stackr/wallet-ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ScrollView, style } from 'tamagui';

const scrollFillStyle = style({ flexGrow: 1 });

export default function SignScreen() {
  const insets = useSafeAreaInsets();
  const { queue, resolve, enqueue } = useSignQueue();
  const [busy, setBusy] = useState(false);
  const head = queue[0];

  async function decide(approved: boolean) {
    if (head === undefined) return;
    setBusy(true);
    try {
      await resolve({ id: head.id, approved });
      if (queue.length <= 1) router.back();
    } finally {
      setBusy(false);
    }
  }

  const sheetData = head === undefined ? null : toSignRequestSheetData(head);

  return (
    <ScrollView flex={1} backgroundColor="background" contentContainerStyle={scrollFillStyle}>
      <Col
        flexGrow={1}
        justifyContent="flex-end"
        padding="4"
        paddingTop={insets.top + 16}
        paddingBottom={insets.bottom + 16}
        gap="4"
      >
        {head === undefined || sheetData === null ? (
          <Col flex={1} justifyContent="center" alignItems="center" gap="4">
            <Value tone="muted" fontSize="3">
              Nothing waiting for your signature.
            </Value>
            {__DEV__ ? (
              <Button
                variant="secondary"
                size="sm"
                onPress={() =>
                  enqueue({
                    id: `demo-${Date.now()}`,
                    chain: 'stx',
                    origin: 'Paired device · demo0000',
                    originVerified: false,
                    kind: 'message',
                    display: 'Sign in to Stackr\n\nnonce: 8f3a-demo',
                    payload: { message: 'demo' },
                    receivedAt: new Date().toISOString(),
                  })
                }
              >
                Enqueue sample request (dev)
              </Button>
            ) : null}
            <Button variant="ghost" onPress={() => router.back()}>
              Back
            </Button>
          </Col>
        ) : (
          <SignRequestSheet
            key={head.id}
            origin={sheetData.origin}
            originVerified={sheetData.originVerified}
            queueCount={queue.length}
            chain={sheetData.chain}
            title={sheetData.title}
            summary={sheetData.summary}
            fields={sheetData.fields}
            warning={sheetData.warning}
            busy={busy}
            onApprove={() => void decide(true)}
            onReject={() => void decide(false)}
          />
        )}
      </Col>
    </ScrollView>
  );
}
