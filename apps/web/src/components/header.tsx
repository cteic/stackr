'use client';

import { ChainStatusIndicators } from '@/components/chain-status-indicators';
import { MobileNav } from '@/components/mobile-nav';
import { NavMoreMenu } from '@/components/nav-more-menu';
import { ThemePicker } from '@/components/theme-picker';
import { WalletConnectButton } from '@/components/wallet-connect-button';
import { activeNavHref, NAV_LINK_CLASS } from '@/lib/nav-active';
import { ADD_WALLET_ROUTE, BAR_NAV_ROUTES } from '@/lib/nav-routes';
import { hideBalanceAtom, toggleHideBalanceAtom } from '@/lib/settings-store';
import { Button } from '@stackr/ui';
import { useAtomValue, useSetAtom } from 'jotai';
import { Eye, EyeOff } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

export function Header() {
  const hideBalance = useAtomValue(hideBalanceAtom);
  const toggleHideBalance = useSetAtom(toggleHideBalanceAtom);
  const pathname = usePathname();
  const activeHref = activeNavHref(pathname);

  return (
    <header className="flex items-center flex-wrap gap-y-2 justify-between border-b px-2 py-3 sm:px-4 md:px-5">
      <Link
        href="/"
        className="flex shrink-0 items-center text-sm sm:text-lg font-bold tracking-tight text-foreground"
      >
        STACKR<span className="font-medium text-primary">{'////'}</span>
      </Link>
      <nav className="flex min-w-0 items-center gap-0 sm:gap-3 lg:gap-5">
        <div className="hidden items-center gap-5 whitespace-nowrap xl:flex">
          <Button
            asChild
            variant="outline"
            size="sm"
            className="border-primary/40 text-primary hover:bg-primary/10 hover:text-primary"
          >
            <Link
              href={ADD_WALLET_ROUTE.href}
              aria-current={activeHref === ADD_WALLET_ROUTE.href ? 'page' : undefined}
            >
              {ADD_WALLET_ROUTE.label}
            </Link>
          </Button>
          {BAR_NAV_ROUTES.map(({ href, label }) => {
            const active = activeHref === href;
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? 'page' : undefined}
                className={NAV_LINK_CLASS(active)}
              >
                {label}
              </Link>
            );
          })}
          <NavMoreMenu activeHref={activeHref} />
        </div>
        <div className="xl:hidden">
          <MobileNav />
        </div>
        <div className="hidden sm:flex xl:hidden 2xl:flex">
          <ChainStatusIndicators />
        </div>
        <WalletConnectButton />
        <Button
          variant="ghost"
          size="icon"
          onClick={toggleHideBalance}
          aria-label={hideBalance ? 'Show balances' : 'Hide balances'}
        >
          {hideBalance ? (
            <EyeOff className="h-[1.2rem] w-[1.2rem]" />
          ) : (
            <Eye className="h-[1.2rem] w-[1.2rem]" />
          )}
        </Button>
        <ThemePicker />
      </nav>
    </header>
  );
}
