'use client';

import { ChainStatusIndicators } from '@/components/chain-status-indicators';
import { MobileNav } from '@/components/mobile-nav';
import { ThemePicker } from '@/components/theme-picker';
import { WalletConnectButton } from '@/components/wallet-connect-button';
import { isNavLinkActive, NAV_LINK_CLASS } from '@/lib/nav-active';
import { hideBalanceAtom, toggleHideBalanceAtom } from '@/lib/settings-store';
import { Button } from '@stackr/ui';
import { useAtomValue, useSetAtom } from 'jotai';
import { Eye, EyeOff } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

const NAV_LINKS = [
  { href: '/holdings', label: 'Holdings' },
  { href: '/market', label: 'Markets' },
  { href: '/trade', label: 'Trade' },
  { href: '/stock-to-flow', label: 'Stock-to-flow' },
  { href: '/collectibles', label: 'Collectibles' },
  { href: '/account', label: 'Account' },
  { href: '/settings', label: 'Settings' },
];

export function Header() {
  const hideBalance = useAtomValue(hideBalanceAtom);
  const toggleHideBalance = useSetAtom(toggleHideBalanceAtom);
  const pathname = usePathname();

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
              href="/wallet/add"
              aria-current={isNavLinkActive(pathname, '/wallet/add') ? 'page' : undefined}
            >
              Add Wallet
            </Link>
          </Button>
          {NAV_LINKS.map(({ href, label }) => {
            const active = isNavLinkActive(pathname, href);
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
