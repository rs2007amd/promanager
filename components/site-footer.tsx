import Link from "next/link";

export function SiteFooter() {
  return (
    <footer className="border-t border-line px-4 py-3 text-sm font-medium text-foreground">
      <nav aria-label="Legal" className="flex justify-center gap-6">
        <Link href="/terms" className="px-1 py-2 underline underline-offset-4 hover:text-brand">
          Terms
        </Link>
        <Link href="/privacy" className="px-1 py-2 underline underline-offset-4 hover:text-brand">
          Privacy Policy
        </Link>
      </nav>
    </footer>
  );
}
