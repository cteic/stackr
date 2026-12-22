'use client';

import { NAV_LINK_CLASS } from '@/lib/nav-active';
import { MORE_NAV_ROUTES } from '@/lib/nav-routes';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@stackr/ui';
import { ChevronDown } from 'lucide-react';
import Link from 'next/link';

export interface NavMoreMenuProps {
  /** The current destination, from `activeNavHref`. */
  activeHref: string | null;
}

/**
 * The wide header's overflow: destinations visited less often than the bar's.
 * The trigger is underlined when the current page is inside, but only the
 * item itself carries `aria-current`, so the bar never reports two.
 */
export function NavMoreMenu({ activeHref }: NavMoreMenuProps) {
  const holdsCurrent = MORE_NAV_ROUTES.some((route) => route.href === activeHref);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          data-current-inside={holdsCurrent ? 'true' : undefined}
          className={`inline-flex cursor-pointer items-center gap-1 ${NAV_LINK_CLASS(holdsCurrent)}`}
        >
          More
          <ChevronDown aria-hidden className="h-3.5 w-3.5" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-40">
        {MORE_NAV_ROUTES.map((route) => {
          const active = route.href === activeHref;
          return (
            <DropdownMenuItem key={route.href} asChild>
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
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
