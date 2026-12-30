import { auth } from "@/auth";
import { getRemovedPhotos, openJob } from "@/lib/jobs";
import { PHOTO_TYPES, openPhoto } from "@/lib/photos";
import { prisma } from "@/lib/prisma";
import { getManagerFilters } from "@/lib/property-access";

const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer" };
const notFound = () => new Response("Not found", { status: 404, headers });

// With a job link: the tenant's photo of that job (the id "request"), or one
// this contractor added to it
async function forContractor(token: string, id: string): Promise<string | null> {
  const job = await openJob(token);
  if (!job || job === "finished") return null;
  if (id === "request") return job.photoUrl;
  return (await prisma.jobPhoto.findFirst({ where: { id, requestId: job.id, contractorId: job.job.contractor.id } }))?.url ?? null;
}

async function forManager(id: string): Promise<string | null> {
  const user = (await auth())?.user;
  if (user?.role !== "MANAGER") return null;
  const mine = await getManagerFilters(user.id);
  const photo = (await prisma.jobPhoto.findFirst({ where: { id, request: mine.request } })) ?? (await getRemovedPhotos(mine, { id }))[0];
  return photo?.url ?? null;
}

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const token = new URL(req.url).searchParams.get("token");
  const url = token === null ? await forManager(id) : await forContractor(token, id);
  const photo = url && (await openPhoto(url));
  if (!photo || photo.statusCode !== 200 || !PHOTO_TYPES.includes(photo.blob.contentType)) return notFound();
  return new Response(photo.stream, { headers: { ...headers, "Content-Type": photo.blob.contentType } });
}
