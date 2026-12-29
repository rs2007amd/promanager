// A small preview that opens the whole photo. A plain img, because these are
// private and Next's image service would store copies.
export function PhotoLink({ src, alt }: { src: string; alt: string }) {
  return (
    <a href={src} target="_blank" rel="noopener noreferrer" className="block overflow-hidden rounded-xl border border-line bg-surface-muted">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt={alt} loading="lazy" className="h-32 w-full object-cover" />
    </a>
  );
}
