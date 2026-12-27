import { del, get, list } from "@vercel/blob";
import { isPrivatePhoto, openPhoto, savePhoto } from "./photos";
import { prisma } from "./prisma";

// Moves maintenance photos from the older public store to the private one. Safe
// to run again: it picks up whatever is left.

const FOLDER = "maintenance/";

async function read(photo: Awaited<ReturnType<typeof get>>) {
  if (photo?.statusCode !== 200) throw new Error("A photo could not be read");
  return { body: Buffer.from(await new Response(photo.stream).arrayBuffer()), type: photo.blob.contentType };
}

// Copies keep the name, so an old photo and its copy can be matched up
const nameOf = (url: string) => decodeURIComponent(new URL(url).pathname.slice(1));

const photoRequests = () =>
  prisma.maintenanceRequest.findMany({ where: { photoUrl: { not: null } }, select: { id: true, photoUrl: true } });

async function oldPhotos() {
  const found: { url: string; pathname: string }[] = [];
  let cursor: string | undefined;
  do {
    const page = await list({ prefix: FOLDER, cursor });
    found.push(...page.blobs);
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  return found;
}

// Old photos still in the public store. `unused` ones belong to no request, so
// they have no copy and are never deleted here.
export async function countOldPhotos() {
  const [old, requests] = await Promise.all([oldPhotos(), photoRequests()]);
  const used = new Set(requests.map((r) => nameOf(r.photoUrl!)));
  const unused = old.filter((o) => !used.has(o.pathname)).length;
  return { toMove: old.length - unused, unused };
}

export async function movePhotos() {
  const result = { moved: 0, failed: 0 };
  const fail = (what: string, error: unknown) => {
    console.error(what, error);
    result.failed++;
  };

  for (const { id, photoUrl } of await photoRequests()) {
    const old = photoUrl!;
    if (isPrivatePhoto(old)) continue;
    try {
      const before = await read(await get(old, { access: "public" }));
      const url = await savePhoto(before.body, before.type, nameOf(old));
      const after = await read(await openPhoto(url));
      if (!after.body.equals(before.body)) throw new Error("The copy is not the same as the old photo");
      await prisma.maintenanceRequest.update({ where: { id }, data: { photoUrl: url } });
    } catch (error) {
      fail(`The photo of request ${id} could not be copied`, error);
    }
  }

  // Only ones whose request already uses an identical private copy
  const copies = new Map(
    (await photoRequests()).filter((r) => isPrivatePhoto(r.photoUrl!)).map((r) => [nameOf(r.photoUrl!), r.photoUrl!])
  );
  for (const old of await oldPhotos()) {
    const copy = copies.get(old.pathname);
    if (!copy) continue;
    try {
      const [a, b] = await Promise.all([get(old.url, { access: "public" }).then(read), openPhoto(copy).then(read)]);
      if (!a.body.equals(b.body)) throw new Error("The copy is not the same as the old photo");
      await del(old.url);
      result.moved++;
    } catch (error) {
      fail(`Old photo ${old.pathname} was kept`, error);
    }
  }
  return result;
}
