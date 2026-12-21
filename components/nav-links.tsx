"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { MenuIcon, XIcon } from "./icons";

export type NavLink = { href: string; label: string };

// The first link is the section root, so it only matches exactly; the others
// also match their sub-pages.
function isActive(links: NavLink[], i: number, pathname: string) {
  const href = links[i].href;
  return i === 0 ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
}

// Inline links for tablet and desktop
export function NavLinks({ links }: { links: NavLink[] }) {
  const pathname = usePathname();

  return (
    <nav aria-label="Main" className="flex gap-1 text-sm">
      {links.map((link, i) => {
        const active = isActive(links, i, pathname);
        return (
          <Link
            key={link.href}
            href={link.href}
            aria-current={active ? "page" : undefined}
            className={`rounded-lg px-3 py-1.5 font-medium whitespace-nowrap transition ${
              active
                ? "bg-brand-soft text-brand"
                : "text-muted hover:bg-surface-muted hover:text-foreground"
            }`}
          >
            {link.label}
          </Link>
        );
      })}
    </nav>
  );
}

// Collapsible menu for phones. It remembers which page it was opened on, so
// it closes by itself as soon as a link navigates somewhere else.
export function MobileMenu({ links }: { links: NavLink[] }) {
  const pathname = usePathname();
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === pathname;
  const close = () => setOpenOn(null);

  return (
    <div className="lg:hidden">
      <button
        type="button"
        onClick={() => setOpenOn(open ? null : pathname)}
        aria-expanded={open}
        aria-controls="mobile-menu"
        aria-label={open ? "Close menu" : "Open menu"}
        className="btn btn-secondary btn-sm px-2"
      >
        {open ? <XIcon /> : <MenuIcon />}
      </button>

      {open && (
        <>
          <nav
            id="mobile-menu"
            aria-label="Main"
            onKeyDown={(e) => e.key === "Escape" && close()}
            className="absolute inset-x-0 top-full z-30 border-b border-line bg-surface px-4 pt-2 pb-4 shadow-lg"
          >
            <ul className="space-y-1">
              {links.map((link, i) => {
                const active = isActive(links, i, pathname);
                return (
                  <li key={link.href}>
                    <Link
                      href={link.href}
                      onClick={close}
                      aria-current={active ? "page" : undefined}
                      className={`block rounded-xl px-3 py-2.5 text-sm font-medium transition ${
                        active
                          ? "bg-brand-soft text-brand"
                          : "text-foreground hover:bg-surface-muted"
                      }`}
                    >
                      {link.label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>
        </>
      )}
    </div>
  );
}
