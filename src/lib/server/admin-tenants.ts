import type { Prisma, TenantStatus } from "@prisma/client";
import { prisma } from "./prisma";

export const TENANT_STATUSES: TenantStatus[] = [
  "PENDING_PAYMENT",
  "PROVISIONING",
  "ACTIVE",
  "PAST_DUE",
  "SUSPENDED",
  "CANCELED",
];

export async function searchTenants(opts: { q?: string; status?: string; plan?: string; take?: number }) {
  const q = (opts.q || "").trim().slice(0, 100);
  const where: Prisma.TenantWhereInput = {};
  if (q) {
    const c = { contains: q, mode: "insensitive" as const };
    where.OR = [
      { slug: c },
      { name: c },
      { owner: { is: { email: c } } },
      { owner: { is: { phone: { contains: q.replace(/\D/g, "") || q } } } },
    ];
  }
  if (opts.status && TENANT_STATUSES.includes(opts.status as TenantStatus))
    where.status = opts.status as TenantStatus;
  if (opts.plan) where.subscriptions = { some: { planCode: opts.plan } };
  return prisma.tenant.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: Math.min(opts.take ?? 100, 500),
    include: { owner: true, subscriptions: { orderBy: { createdAt: "desc" }, take: 1 } },
  });
}

export async function getTenantDetail(id: string) {
  if (!/^[a-f0-9]{24}$/.test(id)) return null;
  const tenant = await prisma.tenant.findUnique({
    where: { id },
    include: {
      owner: true,
      subscriptions: {
        orderBy: { createdAt: "desc" },
        include: { payments: { orderBy: { createdAt: "desc" }, include: { invoices: { select: { id: true, number: true, kind: true } } } } },
      },
    },
  });
  if (!tenant) return null;
  const [jobs, logs, emails] = await Promise.all([
    prisma.provisioningJob.findMany({ where: { tenantId: id }, orderBy: { createdAt: "desc" }, take: 20 }),
    prisma.auditLog.findMany({
      where: { targetType: "tenant", targetId: id },
      orderBy: { createdAt: "desc" },
      take: 50,
      include: { admin: { select: { email: true, name: true, role: true } } },
    }),
    prisma.emailLog.findMany({ where: { tenantId: id }, orderBy: { createdAt: "desc" }, take: 20 }),
  ]);
  return { tenant, jobs, logs, emails };
}
