import type { Metadata } from "next";
import { ActionButton } from "@/components/action-button";
import { PageHeader } from "@/components/page-header";
import { requireAdmin } from "@/lib/authz";
import { countOldPhotos } from "@/lib/move-photos";
import { moveOldPhotos } from "./actions";

export const metadata: Metadata = { title: "Old photos" };

// Moving many photos can take a while
export const maxDuration = 300;

// Not in the menu: only needed once, after private photos were introduced
export default async function OldPhotosPage() {
  await requireAdmin();
  const { toMove, unused } = await countOldPhotos();

  return (
    <main className="page-narrow">
      <PageHeader
        title="Old photos"
        description="Older maintenance photos are in a public store, where anyone who has the direct link can open them. Moving them makes them private. An old photo is only deleted after its private copy was checked to be identical."
      />
      <section className="card space-y-4">
        <p className="text-sm">
          Photos to move: <strong>{toMove}</strong>
        </p>
        {unused > 0 && (
          <p className="text-sm text-muted">Another {unused} in the public store belong to no request. They are left alone.</p>
        )}
        <ActionButton action={moveOldPhotos} label="Move old photos" />
      </section>
    </main>
  );
}
