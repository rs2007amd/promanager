import { del, get, put } from "@vercel/blob";
import sharp from "sharp";

// Maintenance photos live in a private Vercel Blob store, separate from the
// older public one, and are only served by /api/photos after checking who asks.

export const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];

// Vercel sets one of these when the store is connected with the prefix PRIVATE_BLOB
function privateStore() {
  const token = process.env.PRIVATE_BLOB_READ_WRITE_TOKEN;
  if (token) return { token };
  const storeId = process.env.PRIVATE_BLOB_STORE_ID;
  return storeId ? { storeId } : null;
}

export function photosReady(): boolean {
  return !!privateStore();
}

// Never falls back to the public store, where anyone with the address can look.
// `movedFrom` is the name of an older photo that is being copied here.
export async function savePhoto(body: Blob | Buffer, contentType: string, movedFrom?: string): Promise<string> {
  const store = privateStore();
  if (!store) throw new Error("The private photo store is not set up");
  if (!PHOTO_TYPES.includes(contentType)) throw new Error("Not a photo");
  // Random filename, so the original name is never trusted or exposed
  const name = movedFrom ?? `maintenance/${crypto.randomUUID()}.${contentType.split("/")[1]}`;
  return (await put(name, body, { ...store, access: "private", contentType, allowOverwrite: !!movedFrom })).url;
}

export async function deletePhoto(url: string): Promise<void> {
  const store = privateStore();
  if (store) await del(url, store);
}

export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

// Makes a photo small, turns it upright, and leaves out what the camera hid in
// it, such as where it was taken. Null if it isn't a photo, whatever it claims.
export async function compressPhoto(file: Blob): Promise<Buffer | null> {
  try {
    const image = sharp(Buffer.from(await file.arrayBuffer()), { limitInputPixels: 60_000_000 });
    const { format } = await image.metadata();
    if (!["jpeg", "png", "webp"].includes(format ?? "")) return null;
    return await image
      .rotate()
      .resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true })
      .flatten({ background: "#ffffff" })
      .jpeg({ quality: 78 })
      .toBuffer();
  } catch {
    return null;
  }
}

export function isPrivatePhoto(url: string): boolean {
  return new URL(url).hostname.endsWith(".private.blob.vercel-storage.com");
}

// Photos from before the private store are read from the public one until
// an admin has moved them on /admin/photos
export async function openPhoto(url: string) {
  if (!isPrivatePhoto(url)) return get(url, { access: "public" });
  const store = privateStore();
  if (!store) throw new Error("The private photo store is not set up");
  return get(url, { ...store, access: "private" });
}
