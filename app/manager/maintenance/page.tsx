import { ImageIcon, WrenchIcon } from "@/components/icons";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { StatusSelect } from "@/components/status-select";
import { requireManager } from "@/lib/authz";
import { prisma } from "@/lib/prisma";

export default async function ManagerMaintenance() {
  await requireManager();

  const requests = await prisma.maintenanceRequest.findMany({
    orderBy: { createdAt: "desc" },
    include: {
      tenant: { include: { user: { select: { name: true } } } },
      unit: { include: { property: { select: { name: true } } } },
    },
  });
  const open = requests.filter((r) => r.status !== "RESOLVED").length;

  return (
    <main className="page">
      <PageHeader
        title="Maintenance requests"
        description={`${open} open · ${requests.length - open} resolved`}
      />
      {requests.length === 0 ? (
        <div className="empty">
          <span className="grid size-10 place-items-center rounded-full bg-brand-soft text-brand">
            <WrenchIcon className="size-5" />
          </span>
          <p className="font-medium text-foreground">No requests yet</p>
          <p>Requests that tenants submit will appear here.</p>
        </div>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Request</th>
                <th>Tenant</th>
                <th>Property / Unit</th>
                <th>Photo</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {requests.map((r) => (
                <tr key={r.id} className="align-top">
                  <td className="max-w-sm">
                    <div className="flex items-center gap-2">
                      <span className="font-medium">{r.title}</span>
                      <StatusBadge status={r.status} />
                    </div>
                    <div className="mt-1 line-clamp-2 text-muted">{r.description}</div>
                    <div className="mt-1 text-xs text-muted">
                      {r.createdAt.toLocaleDateString("en-US", { dateStyle: "medium" })}
                    </div>
                  </td>
                  <td>{r.tenant.user.name}</td>
                  <td className="text-muted">
                    {r.unit.property.name}, {r.unit.unitNumber}
                  </td>
                  <td>
                    {r.photoUrl ? (
                      <a
                        href={r.photoUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 link"
                      >
                        <ImageIcon className="size-3.5" /> View
                      </a>
                    ) : (
                      <span className="text-muted">—</span>
                    )}
                  </td>
                  <td>
                    <StatusSelect id={r.id} current={r.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}
