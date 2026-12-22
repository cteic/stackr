'use client';

import { activeTourHref, TOUR_ROUTES } from '@/components/tour/tour-routes';
import { formatEuroPrice } from '@/lib/tour/tour-model';
import { tourStateAtom } from '@/lib/tour/tour-store';
import { useTourPrices } from '@/lib/tour/use-tour-market';
import {
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@stackr/ui';
import { useAtom } from 'jotai';
import { ChevronRight, Ellipsis, Eye, EyeOff, LogOut } from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import type { ReactNode } from 'react';

import { Change, FeedTag } from './tour-ui';

const ICON_BUTTON =
  'afterlight-control inline-flex h-11 w-11 cursor-pointer items-center justify-center text-foreground transition-colors duration-150 hover:bg-secondary';

/**
 * Chrome for the two-asset tour. The wrapper carries the Afterlight theme
 * class itself, so the tour looks the same whatever theme the visitor has
 * stored, and never writes to that preference.
 */
export function TourShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [state, dispatch] = useAtom(tourStateAtom);
  const { prices, status: priceStatus } = useTourPrices();
  const active = activeTourHref(pathname);
  const tabs = TOUR_ROUTES.filter((route) => route.tab);
  const overflow = TOUR_ROUTES.filter((route) => !route.tab);
  const overflowActive = overflow.some((route) => route.href === active);

  function exitTour() {
    dispatch({ type: 'reset' });
    router.push('/');
  }

  return (
    <div className="theme-afterlight flex min-h-dvh flex-1 flex-col bg-background font-sans text-foreground">
      <header className="sticky top-0 z-30 flex min-h-[62px] items-center gap-2 border-b border-border bg-card px-3 sm:gap-3 sm:px-4 lg:min-h-[78px] lg:px-8">
        <Link
          href="/demo"
          aria-label="Stackr tour, Portfolio"
          className="afterlight-control shrink-0"
        >
          <Image
            unoptimized
            src="/afterlight/stackr.svg"
            alt=""
            width={155}
            height={30}
            className="h-6 w-auto lg:h-[30px]"
          />
        </Link>
        <dl
          className="ml-8 hidden items-center gap-10 font-mono text-sm xl:flex"
          aria-label="Market prices"
        >
          <div className="flex items-center gap-4">
            <dt className="text-muted-foreground">BTC / EUR</dt>
            <dd className="flex items-center gap-4">
              <span className="afterlight-amount text-base">
                {formatEuroPrice(prices.btcMicroEur)}
              </span>
              <Change percent={prices.btcChangePercent} />
            </dd>
          </div>
          <div className="flex items-center gap-4">
            <dt className="text-muted-foreground">STX / EUR</dt>
            <dd className="flex items-center gap-4">
              <span className="afterlight-amount text-base">
                {formatEuroPrice(prices.stxMicroEur)}
              </span>
              <Change percent={prices.stxChangePercent} />
            </dd>
          </div>
          <div>
            <dt className="sr-only">Price source</dt>
            <dd>
              <FeedTag status={priceStatus} subject="prices" />
            </dd>
          </div>
        </dl>
        <div className="ml-auto flex items-center gap-1 sm:gap-2">
          <span className="bg-accent px-3 py-1.5 font-mono text-xs uppercase tracking-wide text-success">
            Demo<span className="hidden sm:inline"> data</span>
          </span>
          <button
            type="button"
            className={ICON_BUTTON}
            aria-pressed={state.masked}
            aria-label={state.masked ? 'Show balances' : 'Hide balances'}
            onClick={() => dispatch({ type: 'mask/toggle' })}
          >
            {state.masked ? (
              <EyeOff className="h-5 w-5 text-primary" />
            ) : (
              <Eye className="h-5 w-5" />
            )}
          </button>
          <button
            type="button"
            onClick={exitTour}
            className="afterlight-control inline-flex min-h-11 cursor-pointer items-center gap-2 border border-input px-3 text-sm font-bold transition-colors duration-150 hover:bg-secondary"
          >
            <LogOut aria-hidden className="h-4 w-4" />
            <span className="max-[359px]:sr-only">Exit</span>
            <span className="hidden sm:inline">tour</span>
          </button>
        </div>
      </header>
      {/* Below xl the header has no room for the ticker, so a slim bar keeps
          the prices and their source on every tour screen. */}
      <dl
        className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-border bg-card px-3 py-2 font-mono text-xs sm:px-4 lg:px-8 xl:hidden"
        aria-label="Market prices"
      >
        <div className="flex items-center gap-2">
          <dt className="text-muted-foreground">BTC</dt>
          <dd className="afterlight-amount">{formatEuroPrice(prices.btcMicroEur)}</dd>
        </div>
        <div className="flex items-center gap-2">
          <dt className="text-muted-foreground">STX</dt>
          <dd className="afterlight-amount">{formatEuroPrice(prices.stxMicroEur)}</dd>
        </div>
        <div className="ml-auto">
          <dt className="sr-only">Price source</dt>
          <dd>
            <FeedTag status={priceStatus} subject="prices" />
          </dd>
        </div>
      </dl>

      <div className="flex min-w-0 flex-1">
        <nav
          aria-label="Tour"
          className="sticky top-[78px] hidden max-h-[calc(100dvh-78px)] w-[228px] shrink-0 flex-col overflow-y-auto border-r border-border bg-card px-3 py-8 lg:flex"
        >
          {(['workspace', 'tools'] as const).map((group) => (
            <div
              key={group}
              className={group === 'tools' ? 'mt-4 border-t border-border pt-6' : undefined}
            >
              <p className="mb-3 px-4 font-mono text-xs uppercase tracking-wide text-muted-foreground">
                {group}
              </p>
              <ul className="flex flex-col gap-2">
                {TOUR_ROUTES.filter((route) => route.group === group).map((route) => {
                  const current = route.href === active;
                  return (
                    <li key={route.href}>
                      <Link
                        href={route.href}
                        aria-current={current ? 'page' : undefined}
                        className={cn(
                          'afterlight-control flex min-h-[50px] items-center gap-4 border-l-[3px] px-4 text-base font-bold transition-colors duration-150',
                          current
                            ? 'border-primary bg-primary/15 text-primary'
                            : 'border-transparent text-secondary-foreground hover:bg-secondary'
                        )}
                      >
                        <route.icon aria-hidden className="h-5 w-5" />
                        {route.label}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
          <Link
            href="/demo/agent"
            className="afterlight-control mt-auto block bg-popover transition-colors duration-150 hover:bg-secondary"
          >
            <Image
              unoptimized
              src="/afterlight/agent.webp"
              alt=""
              width={680}
              height={652}
              loading="lazy"
              className="aspect-[7/5] w-full object-cover object-top"
            />
            <span className="block p-4">
              <span className="block font-mono text-[11px] uppercase tracking-wide text-success">
                Read only
              </span>
              <span className="mt-1 flex items-center justify-between text-base font-bold">
                Ask your agent <ChevronRight aria-hidden className="h-4 w-4" />
              </span>
            </span>
          </Link>
        </nav>

        <main className="min-w-0 flex-1 px-4 pb-28 pt-6 sm:px-6 lg:px-10 lg:pb-12 lg:pt-8">
          <div className="mx-auto w-full max-w-6xl">{children}</div>
        </main>
      </div>

      <nav
        aria-label="Tour"
        className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-border bg-card pb-[env(safe-area-inset-bottom)] lg:hidden"
      >
        {tabs.map((route) => {
          const current = route.href === active;
          return (
            <Link
              key={route.href}
              href={route.href}
              aria-current={current ? 'page' : undefined}
              className={cn(
                'afterlight-control flex min-h-[74px] flex-col items-center justify-center gap-1.5 border-t-[3px] text-xs font-bold',
                current ? 'border-primary text-primary' : 'border-transparent text-muted-foreground'
              )}
            >
              <route.icon aria-hidden className="h-5 w-5" />
              {route.label}
            </Link>
          );
        })}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              aria-label="More tour destinations"
              className={cn(
                'afterlight-control flex min-h-[74px] cursor-pointer flex-col items-center justify-center gap-1.5 border-t-[3px] text-xs font-bold',
                overflowActive
                  ? 'border-primary text-primary'
                  : 'border-transparent text-muted-foreground'
              )}
            >
              <Ellipsis aria-hidden className="h-5 w-5" />
              More
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" side="top" className="theme-afterlight min-w-48">
            {overflow.map((route) => (
              <DropdownMenuItem key={route.href} asChild>
                <Link
                  href={route.href}
                  aria-current={route.href === active ? 'page' : undefined}
                  className="flex min-h-11 items-center gap-3 text-sm font-bold"
                >
                  <route.icon aria-hidden className="h-4 w-4" />
                  {route.label}
                </Link>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </nav>
    </div>
  );
}
