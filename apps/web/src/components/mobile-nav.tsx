'use client';

import { isNavLinkActive } from '@/lib/nav-active';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@stackr/ui';
import { Menu } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

const ADD_WALLET_LINK = { href: '/wallet/add', label: 'Add Wallet' };

const LINKS: { href: string; label: string }[] = [
  { href: '/holdings', label: 'Holdings' },
  { href: '/market', label: 'Markets' },
  { href: '/trade', label: 'Trade' },
  { href: '/stock-to-flow', label: 'Stock-to-flow' },
  { href: '/collectibles', label: 'Collectibles' },
  { href: '/account', label: 'Account' },
  { href: '/settings', label: 'Settings' },
];

export function MobileNav() {
  const pathname = usePathname();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label="Open menu">
          <Menu className="h-[1.2rem] w-[1.2rem]" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-40">
        <DropdownMenuItem
          asChild
          className="mb-1 justify-center border border-primary/40 font-semibold text-primary"
        >
          <Link
            href={ADD_WALLET_LINK.href}
            aria-current={isNavLinkActive(pathname, ADD_WALLET_LINK.href) ? 'page' : undefined}
            className="text-xs uppercase tracking-widest"
          >
            {ADD_WALLET_LINK.label}
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {LINKS.map((link) => {
          const active = isNavLinkActive(pathname, link.href);
          return (
            <DropdownMenuItem key={link.href} asChild>
              <Link
                href={link.href}
                aria-current={active ? 'page' : undefined}
                className={`text-xs font-medium uppercase tracking-widest ${
                  active ? 'text-foreground font-semibold' : 'text-muted-foreground'
                }`}
              >
                {link.label}
              </Link>
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
