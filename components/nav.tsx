import Link from "next/link";
import { signOut } from "@/auth";
import { LogoIcon, LogOutIcon } from "./icons";
import { MobileMenu, NavLinks, type NavLink } from "./nav-links";

function initials(name?: string | null) {
  if (!name) return "?";
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts.at(-1)![0] : "")).toUpperCase();
}

export function Nav({
  title,
  company,
  userName,
  roleLabel,
  links,
}: {
  title: string;
  company?: string;
  userName?: string | null;
  roleLabel?: string;
  links: NavLink[];
}) {
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-surface/80 backdrop-blur-md">
      <div className="mx-auto flex max-w-6xl items-center gap-x-3 px-4 py-3 sm:px-6">
        <MobileMenu links={links} />

        <Link href={links[0]?.href ?? "/"} className="flex min-w-0 items-center gap-2.5">
          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-sm">
            <LogoIcon className="size-4.5" />
          </span>
          <span className="min-w-0 leading-tight">
            <span className="block font-semibold tracking-tight">{title}</span>
            {company && (
              <span title={company} className="block max-w-36 truncate text-xs text-muted sm:max-w-48 xl:max-w-40">
                {company}
              </span>
            )}
          </span>
        </Link>

        <div className="hidden xl:block xl:flex-1">
          <NavLinks links={links} />
        </div>

        <form
          action={async () => {
            "use server";
            await signOut({ redirectTo: "/login" });
          }}
          className="ml-auto flex shrink-999 items-center gap-3"
        >
          {userName && (
            <div className="flex items-center gap-2">
              <span className="grid size-8 shrink-0 place-items-center rounded-full bg-brand-soft text-xs font-semibold text-brand">
                {initials(userName)}
              </span>
              <div className="hidden leading-tight xl:block">
                <div className="text-sm font-medium">{userName}</div>
                {roleLabel && <div className="text-xs text-muted">{roleLabel}</div>}
              </div>
            </div>
          )}
          <button className="btn btn-secondary btn-sm" title="Sign out">
            <LogOutIcon className="size-3.5" />
            <span className="hidden sm:inline">Sign out</span>
          </button>
        </form>
      </div>
    </header>
  );
}
