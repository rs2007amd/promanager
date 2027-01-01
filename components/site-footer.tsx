import Link from "next/link";

export function SiteFooter() {
  return (
    <footer className="border-t border-line px-4 py-4 text-xs text-muted">
      <nav aria-label="Legal" className="flex justify-center gap-6">
        <Link href="/terms" className="hover:text-foreground hover:underline">
          Terms
        </Link>
        <Link href="/privacy" className="hover:text-foreground hover:underline">
          Privacy Policy
        </Link>
      </nav>
    </footer>
  );
}
