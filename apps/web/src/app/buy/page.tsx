'use client';

import { NarrowPage } from '@/components/narrow-page';
import { SwappedDemoCheckout } from '@/components/swapped-demo-checkout';
import { Segmented } from '@/components/tour/tour-ui';
import { SWAPPED_FRAME_ALLOW, SWAPPED_FRAME_ORIGINS } from '@/lib/swapped-ramp';
import { walletsAtom } from '@/lib/wallet-store';
import { findRampAsset, parseBuyQuery, RAMP_ASSETS } from '@stackr/features/ramp';
import { chainMeta } from '@stackr/models';
import { Button, Callout, Card, NonCustodialNotice } from '@stackr/ui';
import { useAtomValue } from 'jotai';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';

const ASSET_OPTIONS = RAMP_ASSETS.map(({ code, label }) => ({ value: code, label }));
const DEFAULT_ASSET = RAMP_ASSETS[0];

/** What the page shows once Continue succeeds: Swapped's widget, or the demo. */
type Checkout = { mode: 'live'; url: string } | { mode: 'demo' };

/**
 * The answer comes from our own route, but a live URL is about to become an
 * iframe `src`, so it is checked again here: one of Swapped's hosts, or nothing.
 */
function readCheckout(payload: unknown): Checkout | null {
  if (typeof payload !== 'object' || payload === null || !('mode' in payload)) return null;
  if (payload.mode === 'demo') return { mode: 'demo' };
  if (payload.mode !== 'live' || !('url' in payload)) return null;
  const { url } = payload;
  if (typeof url !== 'string' || !URL.canParse(url)) return null;
  return SWAPPED_FRAME_ORIGINS.includes(new URL(url).origin) ? { mode: 'live', url } : null;
}

/** A place the purchase can be delivered: a tracked wallet, or the address a link carried. */
interface Destination {
  id: string;
  label: string;
  address: string;
}

const LINKED_DESTINATION_ID = 'linked';

function BuyFlow() {
  const wallets = useAtomValue(walletsAtom);
  // The extension and the native app open this page with ?asset=&address= for
  // one of their own addresses. Anyone can write such a link, so it is parsed
  // and validated, never trusted.
  const linked = parseBuyQuery(useSearchParams());
  const [assetCode, setAssetCode] = useState(linked.asset?.code ?? DEFAULT_ASSET?.code ?? '');
  const [chosenWalletId, setChosenWalletId] = useState<string | null>(null);
  const [checkout, setCheckout] = useState<Checkout | null>(null);
  const [failed, setFailed] = useState(false);
  const [starting, setStarting] = useState(false);

  const asset = findRampAsset(assetCode) ?? DEFAULT_ASSET;
  const tracked: Destination[] = asset
    ? wallets.filter((wallet) => wallet.chain === asset.chain)
    : [];
  const linkedAddress = linked.asset?.chain === asset?.chain ? linked.address : undefined;
  const linkedMatch = tracked.find(
    ({ address }) => address.toLowerCase() === linkedAddress?.toLowerCase()
  );
  // A linked address the visitor does not track could be someone else's, so it
  // is offered but never chosen for them: they must pick it themselves.
  const untracked: Destination | undefined =
    linkedAddress !== undefined && !linkedMatch
      ? { id: LINKED_DESTINATION_ID, label: 'Address from your link', address: linkedAddress }
      : undefined;
  const eligible = untracked ? [untracked, ...tracked] : tracked;
  const preselected = untracked ? undefined : (linkedMatch ?? tracked[0]);
  const wallet = eligible.find(({ id }) => id === chosenWalletId) ?? preselected;
  const chainName = asset ? chainMeta[asset.chain].name : '';

  function chooseAsset(code: string) {
    setAssetCode(code);
    setChosenWalletId(null);
    setCheckout(null);
    setFailed(false);
  }

  async function start() {
    if (!asset || !wallet) return;
    setStarting(true);
    setFailed(false);
    try {
      const response = await fetch('/api/ramp/swapped', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ asset: asset.code, address: wallet.address }),
      });
      const next = response.ok ? readCheckout(await response.json()) : null;
      if (next === null) {
        setFailed(true);
        return;
      }
      setCheckout(next);
    } catch {
      setFailed(true);
    } finally {
      setStarting(false);
    }
  }

  return (
    <NarrowPage align="top">
      <h1 className="text-2xl font-bold mb-2">Buy crypto</h1>
      <p className="mb-6 text-sm text-muted-foreground">
        Pay by card or bank transfer. The coins go straight to an address you already track.
      </p>

      {checkout === null ? (
        <Card className="p-4">
          <div className="space-y-1.5">
            <p className="text-sm font-medium text-muted-foreground">Asset</p>
            <Segmented
              label="Asset"
              options={ASSET_OPTIONS}
              value={asset?.code ?? ''}
              onChange={chooseAsset}
              className="flex-wrap"
            />
          </div>

          <fieldset className="mt-4 space-y-2">
            <legend className="text-sm font-medium text-muted-foreground">Deliver to</legend>
            {eligible.length === 0 ? (
              <p className="text-sm">
                You have no {chainName} address yet.{' '}
                <Link href="/wallet/add" className="text-primary underline underline-offset-4">
                  Add a {chainName} wallet
                </Link>{' '}
                to receive it.
              </p>
            ) : (
              eligible.map((candidate) => (
                <label
                  key={candidate.id}
                  className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md border border-input px-3 py-2"
                >
                  <input
                    type="radio"
                    name="ramp-wallet"
                    checked={candidate.id === wallet?.id}
                    onChange={() => setChosenWalletId(candidate.id)}
                  />
                  <span className="min-w-0">
                    <span className="block text-sm font-medium">{candidate.label}</span>
                    <span className="block break-all font-mono text-xs text-muted-foreground">
                      {candidate.address}
                    </span>
                  </span>
                </label>
              ))
            )}
          </fieldset>

          {untracked && (
            <Callout variant="warning" className="mt-4">
              The first address came from the link that opened this page. Check it is yours before
              you choose it. Crypto sent to the wrong address cannot be recovered.
            </Callout>
          )}

          <p className="mt-4 text-xs text-muted-foreground">
            Swapped sells the crypto, takes the payment and may ask you to verify your identity.
            Stackr sends Swapped the receiving address above and nothing else. Swapped sets the
            price and fees and shows them before you pay.
          </p>

          {failed && (
            <Callout variant="warning" className="mt-4" role="alert">
              The checkout could not be opened. Nothing was charged. Try again in a moment.
            </Callout>
          )}

          <Button className="mt-4 w-full" onClick={start} disabled={!wallet || starting}>
            {starting ? 'Opening Swapped…' : 'Continue to Swapped'}
          </Button>
        </Card>
      ) : (
        <div>
          {checkout.mode === 'live' ? (
            <>
              <iframe
                src={checkout.url}
                title="Buy crypto with Swapped"
                allow={SWAPPED_FRAME_ALLOW}
                referrerPolicy="no-referrer"
                className="mx-auto block h-[482px] w-full max-w-[400px] rounded-[28px] border-0"
              />
              <p className="mt-3 text-center text-xs text-muted-foreground">
                Delivering {asset?.label} to {wallet?.label}. This checkout is run by Swapped, not
                Stackr.
              </p>
            </>
          ) : (
            <SwappedDemoCheckout
              assetLabel={asset?.label ?? ''}
              walletLabel={wallet?.label ?? ''}
              address={wallet?.address ?? ''}
            />
          )}
          <Button variant="ghost" className="mx-auto mt-2 block" onClick={() => setCheckout(null)}>
            Start over
          </Button>
        </div>
      )}

      <NonCustodialNotice className="mt-4" />
    </NarrowPage>
  );
}

export default function BuyPage() {
  // useSearchParams suspends during prerender, so the flow sits in a boundary.
  return (
    <Suspense>
      <BuyFlow />
    </Suspense>
  );
}
