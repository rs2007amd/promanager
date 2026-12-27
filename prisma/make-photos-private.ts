// Moves maintenance photos from the public store to the private one.
//   npm run photos:make-private                  copies them; the old ones stay
//   npm run photos:make-private -- --delete-old  also deletes every old one that has an identical private copy
// Uses DATABASE_URL, BLOB_READ_WRITE_TOKEN (old store) and PRIVATE_BLOB_READ_WRITE_TOKEN (new store).
// Safe to run again. Until the old ones are deleted, their addresses keep
// working for anyone who has them.
import "./env";
import { del, get, list } from "@vercel/blob";
import { isPrivatePhoto, openPhoto, photosReady, savePhoto } from "../lib/photos";
import { prisma } from "../lib/prisma";

async function read(photo: Awaited<ReturnType<typeof get>>) {
  if (photo?.statusCode !== 200) throw new Error("A photo could not be read");
  return { body: Buffer.from(await new Response(photo.stream).arrayBuffer()), type: photo.blob.contentType };
}

// Copies keep the name, so an old photo and its copy can be matched up
const nameOf = (url: string) => decodeURIComponent(new URL(url).pathname.slice(1));

const photoRequests = () =>
  prisma.maintenanceRequest.findMany({ where: { photoUrl: { not: null } }, select: { id: true, photoUrl: true } });

async function copyAll() {
  let copied = 0;
  let failed = 0;
  for (const { id, photoUrl } of await photoRequests()) {
    const old = photoUrl!;
    if (isPrivatePhoto(old)) continue;
    try {
      const before = await read(await get(old, { access: "public" }));
      const url = await savePhoto(before.body, before.type, nameOf(old));
      const after = await read(await openPhoto(url));
      if (!after.body.equals(before.body)) throw new Error("The copy is not the same as the old photo");
      await prisma.maintenanceRequest.update({ where: { id }, data: { photoUrl: url } });
      copied++;
    } catch (error) {
      failed++;
      console.error(`Request ${id} still uses its old photo:`, error instanceof Error ? error.message : error);
    }
  }
  console.log(`${copied} copied, ${failed} failed.`);
  return failed;
}

async function deleteOld() {
  const copies = new Map(
    (await photoRequests()).filter((r) => isPrivatePhoto(r.photoUrl!)).map((r) => [nameOf(r.photoUrl!), r.photoUrl!])
  );
  let deleted = 0;
  let kept = 0;
  let cursor: string | undefined;
  do {
    const page = await list({ prefix: "maintenance/", cursor });
    for (const old of page.blobs) {
      try {
        const copy = copies.get(old.pathname);
        if (!copy) throw new Error("No request uses a private copy of it");
        const [a, b] = [await read(await get(old.url, { access: "public" })), await read(await openPhoto(copy))];
        if (!a.body.equals(b.body)) throw new Error("Its copy is not the same");
        await del(old.url);
        deleted++;
      } catch (error) {
        kept++;
        console.error(`Kept ${old.pathname}:`, error instanceof Error ? error.message : error);
      }
    }
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  console.log(`${deleted} old photos deleted, ${kept} kept.`);
  return kept;
}

async function main() {
  if (!photosReady()) throw new Error("Set PRIVATE_BLOB_READ_WRITE_TOKEN first");
  const problems = (await copyAll()) + (process.argv.includes("--delete-old") ? await deleteOld() : 0);
  if (problems) process.exitCode = 1;
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
