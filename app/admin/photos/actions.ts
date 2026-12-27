"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/authz";
import type { FormState } from "@/lib/form-state";
import { movePhotos } from "@/lib/move-photos";
import { photosReady } from "@/lib/photos";

export async function moveOldPhotos(_prev: FormState): Promise<FormState> {
  await requireAdmin();
  if (!photosReady()) return { error: "The private photo store is not set up." };

  const { moved, failed } = await movePhotos();
  revalidatePath("/admin/photos");
  if (failed) return { error: `${moved} moved. ${failed} had a problem and stayed as they were. Try again.` };
  return { ok: true, message: `Done: ${moved} moved.` };
}
