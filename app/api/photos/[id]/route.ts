import { auth } from "@/auth";
import { openPhoto, PHOTO_TYPES } from "@/lib/photos";
import { prisma } from "@/lib/prisma";
import { getManagerFilters } from "@/lib/property-access";

const notFound = () => new Response("Not found", { status: 404, headers: { "Cache-Control": "private, no-store" } });

// The photo of a maintenance request, for managers of the property and the
// tenant who sent it. Everyone else gets the same answer as for no photo.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = (await auth())?.user;
  if (user?.role !== "MANAGER" && user?.role !== "TENANT") return notFound();

  const allowed =
    user.role === "MANAGER" ? (await getManagerFilters(user.id)).request : { tenant: { userId: user.id } };
  const { id } = await params;
  const request = await prisma.maintenanceRequest.findFirst({ where: { ...allowed, id }, select: { photoUrl: true } });
  if (!request?.photoUrl) return notFound();

  const photo = await openPhoto(request.photoUrl);
  if (photo?.statusCode !== 200 || !PHOTO_TYPES.includes(photo.blob.contentType)) return notFound();
  return new Response(photo.stream, {
    headers: {
      "Content-Type": photo.blob.contentType,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    },
  });
}
