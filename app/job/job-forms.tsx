"use client";

import { useActionState, useState } from "react";
import { FormMessage, SubmitButton } from "@/components/form-status";
import { addNote, addPhoto } from "./actions";

export function NoteForm({ token }: { token: string }) {
  const [state, action, pending] = useActionState(addNote.bind(null, token), {});
  return (
    <form action={action} className="space-y-3">
      <label htmlFor="note" className="label">
        Add a note
      </label>
      <textarea id="note" name="note" rows={3} maxLength={2000} required defaultValue={state.values?.note} className="input resize-y" />
      <FormMessage error={state.error} success={state.ok ? "Note added." : undefined} />
      <SubmitButton pending={pending} label="Add note" className="btn btn-secondary" />
    </form>
  );
}

const TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_BYTES = 5 * 1024 * 1024;
const MAX_SIDE = 2000;

// Vercel refuses requests over about 4.5 MB, so photos are made smaller here.
// The server does it again, and doesn't trust this.
async function shrink(file: File): Promise<Blob> {
  const image = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, MAX_SIDE / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.85));
  if (!blob) throw new Error("The browser could not make a smaller photo");
  return blob;
}

export function PhotoForm({ token, left }: { token: string; left: number }) {
  const [busy, setBusy] = useState<string>();
  const [result, setResult] = useState<{ error?: string; success?: string }>({});

  async function add(input: HTMLInputElement) {
    const files = [...(input.files ?? [])];
    input.value = "";
    if (files.length === 0) return;
    setResult({});
    if (files.length > left) return setResult({ error: `You can add ${left} more ${left === 1 ? "photo" : "photos"}.` });
    let added = 0;
    const problems: string[] = [];
    for (const [i, file] of files.entries()) {
      setBusy(`Adding photo ${i + 1} of ${files.length}...`);
      try {
        if (!TYPES.includes(file.type)) throw "Use a JPG, PNG or WebP photo.";
        if (file.size > MAX_BYTES) throw "Each photo can be up to 5 MB.";
        const data = new FormData();
        data.set("photo", await shrink(file), "photo.jpg");
        const { error } = await addPhoto(token, data);
        if (error) throw error;
        added++;
      } catch (problem) {
        problems.push(`${file.name}: ${typeof problem === "string" ? problem : "This photo couldn't be added. Please try again."}`);
      }
    }
    setBusy(undefined);
    const success = `${added} ${added === 1 ? "photo" : "photos"} added.`;
    setResult(problems.length > 0 ? { error: [added > 0 && success, ...problems].filter(Boolean).join(" ") } : { success });
  }

  return (
    <div className="space-y-3">
      <label htmlFor="photos" className="label">
        Add photos
      </label>
      <input
        id="photos"
        type="file"
        multiple
        accept={TYPES.join(",")}
        disabled={!!busy || left === 0}
        onChange={(e) => add(e.currentTarget)}
        className="input file:mr-3 file:cursor-pointer file:rounded-lg file:border-0 file:bg-brand-soft file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-brand disabled:opacity-60"
      />
      <p role="status" className="text-xs text-muted">
        {busy ?? (left === 0 ? "This job has the most photos it can have." : `JPG, PNG or WebP, up to 5 MB each. ${left} more can be added.`)}
      </p>
      <FormMessage error={result.error} success={result.success} />
    </div>
  );
}
