"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import type { FormState } from "@/lib/form-state";
import { JOB_NOTE_LIMIT, MAX_JOB_PHOTOS, addJobNote, addJobPhoto, confirmVisit, markJobDone, openJob, type LinkAnswer } from "@/lib/jobs";
import { MAX_PHOTO_BYTES, compressPhoto, photosReady, savePhoto } from "@/lib/photos";
import { takeAttempt } from "@/lib/rate-limit";

// For contractors, who have no account. The link's token is checked every time.

const INVALID = { error: "This link no longer works. Reload the page, or use the newest email." };

function answer({ ok, notify }: LinkAnswer): FormState {
  if (notify) after(notify);
  revalidatePath("/job");
  return ok ? { ok: true } : INVALID;
}

export async function confirm(token: string, _prev: FormState): Promise<FormState> {
  return answer(await confirmVisit(token));
}

export async function markDone(token: string, _prev: FormState): Promise<FormState> {
  return answer(await markJobDone(token));
}

export async function addNote(token: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const note = String(formData.get("note") ?? "").trim();
  if (!note || note.length > 2000) return { error: note ? "Keep the note under 2,000 characters." : "Write a note first.", values: { note } };
  const job = await openJob(token);
  if (!job || job === "finished") return INVALID;
  if (!(await takeAttempt(JOB_NOTE_LIMIT, job.id))) return { error: "Too many notes. Try again in an hour.", values: { note } };
  if (!(await addJobNote(token, note))) return INVALID;
  revalidatePath("/job");
  return { ok: true };
}

// One at a time, because Vercel takes at most about 4.5 MB per request. The page
// makes photos smaller before sending them.
export async function addPhoto(token: string, formData: FormData): Promise<FormState> {
  const file = formData.get("photo");
  if (!(file instanceof File) || file.size === 0) return { error: "Choose a photo." };
  if (file.size > MAX_PHOTO_BYTES) return { error: "Each photo can be up to 5 MB." };
  const job = await openJob(token);
  if (!job || job === "finished") return INVALID;
  if (!photosReady()) return { error: "Photos can't be added right now. Please write a note instead." };
  const small = await compressPhoto(file);
  if (!small) return { error: "Use a JPG, PNG or WebP photo." };

  const result = await addJobPhoto(token, () => savePhoto(small, "image/jpeg"));
  if (result === "invalid") return INVALID;
  if (result === "full") return { error: `A job can have up to ${MAX_JOB_PHOTOS} photos.` };
  revalidatePath("/job");
  return { ok: true };
}
