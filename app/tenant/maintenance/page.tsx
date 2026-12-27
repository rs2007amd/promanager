import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { ImageIcon } from "@/components/icons";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { getTenantCompany } from "@/lib/company-status";
import { prisma } from "@/lib/prisma";
import { RequestForm } from "./request-form";

export default async function TenantMaintenance() {
  const session = await auth();
  if (session?.user.role !== "TENANT") redirect("/login");

  const company = await getTenantCompany(session.user.id);
  const requests = await prisma.maintenanceRequest.findMany({
    where: { tenant: { userId: session.user.id } },
    orderBy: { createdAt: "desc" },
  });

  return (
    <main className="page-narrow">
      <PageHeader title="Maintenance" description="Tell us what needs fixing and track progress." />

      {company && !company.disabled && (
        <section className="card space-y-4">
          <h2 className="section-title">New request</h2>
          <RequestForm />
        </section>
      )}

      <section className="space-y-4">
        <h2 className="section-title">Your requests</h2>
        {requests.length === 0 ? (
          <div className="empty py-10">No requests yet.</div>
        ) : (
          <ul className="space-y-3">
            {requests.map((r) => (
              <li key={r.id} className="card space-y-2 p-4 sm:p-5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-medium">{r.title}</p>
                    <p className="text-xs text-muted">
                      {r.createdAt.toLocaleDateString("en-US", { dateStyle: "medium" })}
                    </p>
                  </div>
                  <StatusBadge status={r.status} />
                </div>
                <p className="text-sm text-muted">{r.description}</p>
                {r.photoUrl && (
                  <a
                    href={`/api/photos/${r.id}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="link inline-flex items-center gap-1.5 text-sm"
                  >
                    <ImageIcon className="size-3.5" /> View photo
                  </a>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
