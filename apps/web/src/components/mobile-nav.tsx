'use client';

import { activeNavHref } from '@/lib/nav-active';
import { ADD_WALLET_ROUTE, BAR_NAV_ROUTES, MORE_NAV_ROUTES, type NavRoute } from '@/lib/nav-routes';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@stackr/ui';
import { Menu } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

interface MenuLinkProps {
  route: NavRoute;
  active: boolean;
}

function MenuLink({ route, active }: MenuLinkProps) {
  return (
    <DropdownMenuItem asChild>
      <Link
        href={route.href}
        aria-current={active ? 'page' : undefined}
        className={`text-xs font-medium uppercase tracking-widest ${
          active ? 'text-foreground font-semibold' : 'text-muted-foreground'
        }`}
      >
        {route.label}
      </Link>
    </DropdownMenuItem>
  );
}

export function MobileNav() {
  const pathname = usePathname();
  const activeHref = activeNavHref(pathname);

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
            href={ADD_WALLET_ROUTE.href}
            aria-current={activeHref === ADD_WALLET_ROUTE.href ? 'page' : undefined}
            className="text-xs uppercase tracking-widest"
          >
            {ADD_WALLET_ROUTE.label}
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {BAR_NAV_ROUTES.map((route) => (
          <MenuLink key={route.href} route={route} active={route.href === activeHref} />
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="text-[11px] font-medium uppercase tracking-widest text-muted-foreground">
          More
        </DropdownMenuLabel>
        {MORE_NAV_ROUTES.map((route) => (
          <MenuLink key={route.href} route={route} active={route.href === activeHref} />
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
