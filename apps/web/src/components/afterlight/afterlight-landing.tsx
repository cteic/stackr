'use client';

import { RainCanvas } from '@/components/afterlight/rain-canvas';
import { Change, CutButton, CutLink, OUTLINE_CLASS } from '@/components/tour/tour-ui';
import { DEMO_CASH_HOLDING, DEMO_GOLD_HOLDING, DEMO_WALLETS } from '@/lib/demo-portfolio';
import { loadDemoHoldingsAtom } from '@/lib/holdings-store';
import {
  LAUNCH_FALLBACK_MS,
  LAUNCH_STAGE_CLASS,
  shouldPlayLaunchTransition,
  systemPrefersReducedMotion,
} from '@/lib/launch-transition';
import { motionPausedAtom, motionReducedAtom } from '@/lib/motion-store';
import { hideBalanceAtom } from '@/lib/settings-store';
import { deriveTour, formatEuroCents, MASK, TOUR_FIXTURE } from '@/lib/tour/tour-model';
import { tourStateAtom } from '@/lib/tour/tour-store';
import { loadDemoWalletsAtom } from '@/lib/wallet-store';
import { useAtom, useAtomValue, useSetAtom } from 'jotai';
import { Pause, Play, ScanEye, SquareTerminal, Wallet } from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type AnimationEvent, type MouseEvent } from 'react';

const POSTER_ALT =
  'A courier with long locs, an orange scarf, a Bitcoin eyepiece and a sheathed sword looks across a ruined neon city where robots and people share a street.';

const DEMO_HREF = '/demo';

const CHAPTERS = [
  {
    eyebrow: 'Markets',
    title: 'Read the market before you move',
    body: 'Candles, depth and the order book for the pairs you hold. The tour and the live page both label their source.',
    href: '/market',
    cta: 'Open markets',
    art: '/afterlight/bull.svg',
    width: 320,
    height: 234,
  },
  {
    eyebrow: 'Agent · Read only',
    title: 'Give your agent a view, not the keys',
    body: 'An agent can read one public address at a time and say where each answer came from. It cannot sign, pay or move anything.',
    href: '/demo/agent',
    cta: 'See a sample answer',
    art: '/afterlight/agent.webp',
    width: 680,
    height: 652,
  },
  {
    eyebrow: 'Labs · On this device',
    title: 'Check what a payment says',
    body: 'Decode a Lightning invoice or a raw transaction in your tab, and tell a settled payment from one that returned nothing.',
    href: '/labs',
    cta: 'Open Labs',
    art: '/afterlight/sat.webp',
    width: 1260,
    height: 709,
  },
] as const;

/**
 * The Afterlight first visit: the courier scene, the lens, and the ways in.
 * The lens is a local visual toggle. It reads the tour's sample ledger and
 * grants nothing. Motion only decorates: every action here is a plain link or
 * button that works with the scene paused or absent.
 */
export function AfterlightLanding() {
  const [lensOn, setLensOn] = useState(false);
  const [paused, setPaused] = useAtom(motionPausedAtom);
  const reduced = useAtomValue(motionReducedAtom);
  // The stored Reduced setting acts like the system preference: the scene is
  // the finished still and the rain never mounts.
  const still = paused || reduced;
  const lensButton = useRef<HTMLButtonElement>(null);
  const [tour, dispatch] = useAtom(tourStateAtom);
  const hideBalance = useAtomValue(hideBalanceAtom);
  const view = deriveTour({ ...tour, masked: tour.masked || hideBalance });
  const loadWallets = useSetAtom(loadDemoWalletsAtom);
  const loadHoldings = useSetAtom(loadDemoHoldingsAtom);

  useEffect(() => {
    if (!lensOn) return;
    function onKey(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      setLensOn(false);
      lensButton.current?.focus();
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [lensOn]);

  const router = useRouter();
  const [launching, setLaunching] = useState(false);
  const launchTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const launched = useRef(false);
  const keyActivation = useRef(false);

  useEffect(() => () => clearTimeout(launchTimer.current), []);

  function finishLaunch() {
    if (launched.current) return;
    launched.current = true;
    clearTimeout(launchTimer.current);
    router.push(DEMO_HREF);
  }

  // The link stays a real link. Only a plain primary click with motion on is
  // held back for the transition, and a timer routes even if the animation
  // never reports its end.
  function onLaunchClick(event: MouseEvent<HTMLAnchorElement>) {
    const motion = { paused, reduced, prefersReducedMotion: systemPrefersReducedMotion() };
    const fromKeyboard = keyActivation.current;
    keyActivation.current = false;
    if (!shouldPlayLaunchTransition(motion, event, fromKeyboard)) return;
    event.preventDefault();
    if (launching) return;
    setLaunching(true);
    launchTimer.current = setTimeout(finishLaunch, LAUNCH_FALLBACK_MS);
  }

  function onLaunchKeyDown(event: { key: string }) {
    keyActivation.current = event.key === 'Enter';
  }

  function onLaunchPointerDown() {
    keyActivation.current = false;
  }

  function onLaunchAnimationEnd(event: AnimationEvent<HTMLElement>) {
    // The lens wipe is a child of the stage and bubbles here too. Only the
    // stage's own animation ending completes the launch.
    const onStage =
      event.target instanceof Element && event.target.classList.contains(LAUNCH_STAGE_CLASS);
    if (launching && onStage) finishLaunch();
  }

  function loadDemoPortfolio() {
    loadWallets(DEMO_WALLETS);
    loadHoldings(DEMO_CASH_HOLDING, DEMO_GOLD_HOLDING);
  }

  const btc = view.holdings[0];
  const lensReadout = view.masked ? MASK : `${view.btcSats.toLocaleString('en-IE')} sats`;

  return (
    <div data-afterlight-motion={still ? 'paused' : 'running'} className="flex flex-col">
      <section
        aria-label="Get started"
        data-afterlight-launch={launching ? '' : undefined}
        onAnimationEnd={onLaunchAnimationEnd}
        className="relative isolate flex min-h-[min(46rem,calc(100svh-4rem))] flex-col justify-center overflow-hidden"
      >
        <div className="afterlight-scene absolute inset-0 -z-10">
          <div role="img" aria-label={POSTER_ALT} className={LAUNCH_STAGE_CLASS}>
            {lensOn && <div aria-hidden data-afterlight-fx className="afterlight-lens-layer" />}
          </div>
          {!still && <RainCanvas paused={still} />}
          <div
            aria-hidden
            className="absolute inset-0 bg-[linear-gradient(90deg,var(--color-background)_8%,color-mix(in_srgb,var(--color-background)_72%,transparent)_38%,transparent_64%)] max-sm:bg-[linear-gradient(180deg,transparent_18%,color-mix(in_srgb,var(--color-background)_82%,transparent)_52%,var(--color-background)_78%)]"
          />
        </div>

        <div className="afterlight-launch-copy mx-auto w-full max-w-6xl px-4 pb-4 pt-[42svh] sm:py-16 md:px-5">
          <p className="font-mono text-sm uppercase tracking-[0.12em] text-success">
            <span aria-hidden className="mr-2 font-bold">
              {'///'}
            </span>
            Bitcoin portfolio terminal
          </p>
          <h1 className="mt-4 max-w-[34rem]">
            <Image
              unoptimized
              src="/afterlight/headline.svg"
              alt="Stack sats. Stay human."
              width={699}
              height={197}
              className="h-auto w-full max-w-[78vw] sm:max-w-[34rem]"
            />
          </h1>
          <p className="mt-6 max-w-md text-base leading-relaxed text-secondary-foreground sm:text-lg">
            Track your wallets, read the markets and give your AI agent a view of your stack. You
            keep the keys.
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
            <CutLink
              href={DEMO_HREF}
              onClick={onLaunchClick}
              onKeyDown={onLaunchKeyDown}
              onPointerDown={onLaunchPointerDown}
              className="min-w-44"
            >
              <SquareTerminal aria-hidden className="h-4 w-4" />
              Launch demo
            </CutLink>
            <Link href="/wallet/add" className={`${OUTLINE_CLASS} min-w-44`}>
              <Wallet aria-hidden className="h-4 w-4" />
              Watch a wallet
            </Link>
          </div>
          <p className="mt-4 font-mono text-[13px] text-muted-foreground">
            No sign-up needed. The demo is a two-asset sample valued at live market prices.
          </p>
        </div>

        <div className="flex flex-col items-end gap-3 px-4 pb-4 sm:absolute sm:bottom-4 sm:right-4 sm:p-0 md:right-5">
          {lensOn && (
            <div
              id="afterlight-lens-readout"
              className="w-56 border border-ring/60 bg-background/85 p-4 backdrop-blur-sm"
            >
              <p className="font-mono text-[11px] uppercase tracking-wide text-success">
                Agent lens / Demo
              </p>
              <p className="afterlight-amount mt-1 text-lg" data-testid="lens-readout">
                {lensReadout}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Bitcoin · Read only. A visual toggle on sample data. It grants no access.
              </p>
              <Link
                href="/demo/agent"
                className="afterlight-control mt-2 inline-flex min-h-11 items-center text-sm font-bold text-success"
              >
                Ask the agent
              </Link>
            </div>
          )}
          <div className="flex gap-2">
            {reduced ? (
              <Link
                href="/settings"
                className="afterlight-control inline-flex min-h-11 items-center border border-input bg-background/85 px-3 font-mono text-xs text-muted-foreground backdrop-blur-sm transition-colors duration-150 hover:bg-secondary"
              >
                Motion reduced in Settings
              </Link>
            ) : (
              <button
                type="button"
                onClick={() => setPaused((value) => !value)}
                aria-label={paused ? 'Play motion' : 'Pause motion'}
                className="afterlight-control inline-flex h-11 w-11 cursor-pointer items-center justify-center border border-input bg-background/85 backdrop-blur-sm transition-colors duration-150 hover:bg-secondary"
              >
                {paused ? (
                  <Play aria-hidden className="h-4 w-4" />
                ) : (
                  <Pause aria-hidden className="h-4 w-4" />
                )}
              </button>
            )}
            <button
              ref={lensButton}
              type="button"
              aria-pressed={lensOn}
              aria-controls="afterlight-lens-readout"
              onClick={() => setLensOn((value) => !value)}
              className="afterlight-control inline-flex min-h-11 cursor-pointer items-center gap-3 border border-input bg-background/85 px-4 font-mono text-sm backdrop-blur-sm transition-colors duration-150 hover:bg-secondary"
            >
              <ScanEye aria-hidden className="h-4 w-4" />
              Agent lens
              <span className={lensOn ? 'text-primary' : 'text-muted-foreground'}>
                {lensOn ? 'On' : 'Off'}
              </span>
            </button>
          </div>
        </div>
      </section>

      <dl
        aria-label="Sample feed"
        className="flex flex-wrap items-center gap-x-10 gap-y-2 border-y border-border bg-card px-4 py-4 font-mono text-sm md:px-5"
      >
        <div className="text-muted-foreground">
          <dt className="sr-only">Source</dt>
          <dd className="uppercase tracking-wide">Sample feed</dd>
        </div>
        <div className="flex items-center gap-3">
          <dt>BTC</dt>
          <dd className="flex items-center gap-3">
            <span className="afterlight-amount">{formatEuroCents(TOUR_FIXTURE.btcPriceCents)}</span>
            <Change percent={TOUR_FIXTURE.btcChangePercent} />
          </dd>
        </div>
        <div className="flex items-center gap-3">
          <dt>STX</dt>
          <dd className="flex items-center gap-3">
            <span className="afterlight-amount">{formatEuroCents(TOUR_FIXTURE.stxPriceCents)}</span>
            <Change percent={TOUR_FIXTURE.stxChangePercent} />
          </dd>
        </div>
      </dl>

      <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-10 md:px-5">
        <section
          aria-labelledby="afterlight-trace"
          className="grid gap-5 border border-border bg-card p-6 lg:grid-cols-2 lg:p-8"
        >
          <div>
            <p className="font-mono text-[13px] uppercase tracking-wide text-success">
              Portfolio · Sample
            </p>
            <h2 id="afterlight-trace" className="afterlight-title mt-2 text-3xl italic">
              Follow one deposit
            </h2>
            <p className="mt-3 max-w-md text-sm leading-relaxed text-muted-foreground">
              Add 25,000 sats to the sample and the total moves by €20. The same event then shows in
              Activity and in the agent&apos;s answer, as a deposit and not as a market gain. Undo
              it and the total goes back.
            </p>
            <div className="mt-5 flex flex-wrap gap-3">
              <CutButton
                onClick={() =>
                  dispatch({ type: tour.receipt ? 'receipt/undo' : 'receipt/simulate' })
                }
              >
                {view.receiptLabel}
              </CutButton>
              <Link href="/demo/activity" className={OUTLINE_CLASS}>
                See it in Activity
              </Link>
            </div>
          </div>
          <dl className="grid content-center gap-4 font-mono text-sm">
            <div className="flex items-baseline justify-between gap-4 border-b border-border pb-4">
              <dt className="uppercase tracking-wide text-muted-foreground">Sample total</dt>
              <dd
                className="afterlight-amount text-3xl"
                data-testid="landing-total"
                aria-live="polite"
              >
                {view.total}
              </dd>
            </div>
            <div className="flex items-baseline justify-between gap-4">
              <dt className="text-muted-foreground">Bitcoin</dt>
              <dd className="afterlight-amount text-right">
                {btc?.amount}
                <span className="block text-muted-foreground">{btc?.fiat}</span>
              </dd>
            </div>
            {view.depositNote !== '' && <p className="text-warning">{view.depositNote}</p>}
          </dl>
        </section>

        <div className="grid gap-5 md:grid-cols-3">
          {CHAPTERS.map((chapter) => (
            <section
              key={chapter.title}
              className="flex min-w-0 flex-col border border-border bg-card"
            >
              <Image
                unoptimized
                src={chapter.art}
                alt=""
                width={chapter.width}
                height={chapter.height}
                loading="lazy"
                className="aspect-[16/9] w-full bg-popover object-contain object-center"
              />
              <div className="flex flex-1 flex-col p-6">
                <p className="font-mono text-[13px] uppercase tracking-wide text-success">
                  {chapter.eyebrow}
                </p>
                <h2 className="mt-2 text-xl font-bold">{chapter.title}</h2>
                <p className="mt-2 flex-1 text-sm leading-relaxed text-muted-foreground">
                  {chapter.body}
                </p>
                <Link
                  href={chapter.href}
                  prefetch={false}
                  className="afterlight-control mt-4 inline-flex min-h-11 items-center text-sm font-bold text-success"
                >
                  {chapter.cta} &rarr;
                </Link>
              </div>
            </section>
          ))}
        </div>

        <section
          aria-labelledby="afterlight-full-sample"
          className="border border-border bg-card p-6 lg:p-8"
        >
          <h2 id="afterlight-full-sample" className="text-xl font-bold">
            Try the full sample, or start your own
          </h2>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
            The demo portfolio is the larger sample: five chains, cash and gold, with lending health
            and activity. It loads into this browser as clearly labelled demo entries that you can
            remove in one click. It is separate from the two-asset tour above.
          </p>
          <div className="mt-5 flex flex-wrap gap-3">
            <button type="button" onClick={loadDemoPortfolio} className={OUTLINE_CLASS}>
              Load demo portfolio
            </button>
            <Link href="/holdings/add" className={OUTLINE_CLASS}>
              Add a holding
            </Link>
            <Link href="/account" className={OUTLINE_CLASS}>
              Account and sign-in
            </Link>
          </div>
        </section>
      </div>
    </div>
  );
}
