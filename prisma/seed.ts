import "./env";
import { PaymentStatus } from "../lib/generated/prisma/enums";
import { prisma } from "../lib/prisma";
import bcrypt from "bcryptjs";

// First day of the month, offset by N months (UTC)
function monthStart(offset = 0) {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + offset, 1));
}

async function main() {
  // Safety: this script wipes data, so it must never run against production
  if (process.env.NODE_ENV === "production") {
    throw new Error("Refusing to seed in production");
  }

  await prisma.maintenanceRequest.deleteMany();
  await prisma.payment.deleteMany();
  await prisma.lease.deleteMany();
  await prisma.tenant.deleteMany();
  await prisma.unit.deleteMany();
  await prisma.property.deleteMany();
  await prisma.accountEvent.deleteMany();
  await prisma.user.deleteMany();
  await prisma.company.deleteMany();

  // Dev-only password. Never reuse it anywhere real.
  const passwordHash = await bcrypt.hash("ChangeMe123!", 12);

  await prisma.user.create({
    data: { name: "Alex Admin", email: "admin@example.com", passwordHash, role: "ADMIN" },
  });

  const { id: companyId } = await prisma.company.create({ data: { name: "ProHome Management", onlinePayments: true, plan: { create: { status: "INTERNAL" } } } });

  const { id: ownerId } = await prisma.user.create({
    data: {
      name: "Morgan Manager",
      email: "manager@example.com",
      passwordHash,
      role: "MANAGER",
      companyId,
    },
  });

  await prisma.company.update({ where: { id: companyId }, data: { ownerId } });

  const oak = await prisma.property.create({
    data: {
      name: "Oak Street Apartments",
      address: "120 Oak Street",
      city: "Montgomery",
      state: "AL",
      zip: "36104",
      propertyType: "Apartment",
      companyId,
      units: {
        create: [
          { unitNumber: "1A", bedrooms: 1, bathrooms: 1, monthlyRent: 850 },
          { unitNumber: "1B", bedrooms: 2, bathrooms: 1, monthlyRent: 1050 },
          { unitNumber: "2A", bedrooms: 2, bathrooms: 2, monthlyRent: 1200 },
        ],
      },
    },
    include: { units: true },
  });

  const maple = await prisma.property.create({
    data: {
      name: "Maple Court Duplex",
      address: "48 Maple Court",
      city: "Montgomery",
      state: "AL",
      zip: "36106",
      propertyType: "Duplex",
      companyId,
      units: {
        create: [
          { unitNumber: "A", bedrooms: 3, bathrooms: 2, monthlyRent: 1450 },
          { unitNumber: "B", bedrooms: 3, bathrooms: 2, monthlyRent: 1450 },
          { unitNumber: "C", bedrooms: 1, bathrooms: 1, monthlyRent: 750 },
        ],
      },
    },
    include: { units: true },
  });

  // Only sees Maple Court
  await prisma.user.create({
    data: {
      name: "Lee Limited",
      email: "limited@example.com",
      passwordHash,
      role: "MANAGER",
      companyId,
      managerLimit: { create: {} },
      propertyAccess: { create: { propertyId: maple.id } },
    },
  });

  const tenantPlans = [
    { name: "Avery Johnson", email: "avery@example.com", unit: oak.units[0], dueDay: 1, pattern: "ALL_PAID" },
    { name: "Jordan Lee", email: "jordan@example.com", unit: oak.units[1], dueDay: 1, pattern: "CURRENT_UNPAID" },
    { name: "Casey Smith", email: "casey@example.com", unit: maple.units[0], dueDay: 5, pattern: "BEHIND_TWO_MONTHS" },
    { name: "Riley Brown", email: "riley@example.com", unit: maple.units[1], dueDay: 15, pattern: "ALL_PAID" },
  ];

  const tenants = [];

  for (const plan of tenantPlans) {
    const user = await prisma.user.create({
      data: { name: plan.name, email: plan.email, passwordHash, role: "TENANT", companyId },
    });
    const tenant = await prisma.tenant.create({
      data: { userId: user.id, phone: "+13345550100" },
    });

    const lease = await prisma.lease.create({
      data: {
        tenantId: tenant.id,
        unitId: plan.unit.id,
        startDate: monthStart(-6),
        endDate: monthStart(6),
        rentAmount: plan.unit.monthlyRent,
        securityDeposit: plan.unit.monthlyRent,
        dueDay: plan.dueDay,
        status: "ACTIVE",
      },
    });

    await prisma.unit.update({
      where: { id: plan.unit.id },
      data: { status: "OCCUPIED" },
    });

    for (const offset of [-2, -1, 0]) {
      const periodMonth = monthStart(offset);
      const dueDate = new Date(
        Date.UTC(periodMonth.getUTCFullYear(), periodMonth.getUTCMonth(), plan.dueDay)
      );

      let status: PaymentStatus = "PAID";
      if (plan.pattern === "CURRENT_UNPAID" && offset === 0) status = "PENDING";
      if (plan.pattern === "BEHIND_TWO_MONTHS" && offset !== -2) status = "PENDING";

      await prisma.payment.create({
        data: {
          leaseId: lease.id,
          amount: plan.unit.monthlyRent,
          periodMonth,
          dueDate,
          status,
          paidAt: status === "PAID" ? dueDate : null,
          method: status === "PAID" ? "card" : null,
        },
      });
    }

    tenants.push({ tenant, unitId: plan.unit.id });
  }

  await prisma.maintenanceRequest.createMany({
    data: [
      {
        unitId: tenants[0].unitId,
        tenantId: tenants[0].tenant.id,
        title: "Kitchen faucet dripping",
        description: "The kitchen faucet drips constantly, even when fully closed.",
        status: "OPEN",
      },
      {
        unitId: tenants[1].unitId,
        tenantId: tenants[1].tenant.id,
        title: "AC not cooling",
        description: "The air conditioner runs but the apartment stays warm.",
        status: "IN_PROGRESS",
      },
      {
        unitId: tenants[3].unitId,
        tenantId: tenants[3].tenant.id,
        title: "Broken bedroom blind",
        description: "The cord on the bedroom blind snapped and it won't lift.",
        status: "RESOLVED",
      },
    ],
  });

  await prisma.contractor.createMany({
    data: [
      { companyId, name: "Capitol Plumbing", trade: "PLUMBER", phone: "+13345550111", email: "plumber@example.com", licenseNumber: "PL-1001", insuranceExpiresAt: monthStart(8) },
      { companyId, name: "Dixie Electric", trade: "ELECTRICIAN", phone: "+13345550122", insuranceExpiresAt: monthStart(-1) },
    ],
  });

  // A second company, to see that the two are kept apart
  const other = await prisma.company.create({ data: { name: "Riverside Rentals", plan: { create: { status: "TRIAL", trialEndsAt: new Date(Date.now() + 30 * 86_400_000) } } } });
  await prisma.user.create({
    data: { name: "Robin Riverside", email: "riverside@example.com", passwordHash, role: "MANAGER", companyId: other.id },
  });
  const river = await prisma.property.create({
    data: {
      name: "Riverside House",
      address: "7 River Road",
      city: "Montgomery",
      state: "AL",
      zip: "36104",
      propertyType: "House",
      companyId: other.id,
      units: { create: { unitNumber: "1", bedrooms: 3, bathrooms: 2, monthlyRent: 1600, status: "OCCUPIED" } },
    },
    include: { units: true },
  });
  const drew = await prisma.user.create({
    data: {
      name: "Drew River",
      email: "drew@example.com",
      passwordHash,
      role: "TENANT",
      companyId: other.id,
      tenant: { create: {} },
    },
    include: { tenant: true },
  });
  await prisma.lease.create({
    data: {
      tenantId: drew.tenant!.id,
      unitId: river.units[0].id,
      startDate: monthStart(-1),
      endDate: monthStart(11),
      rentAmount: 1600,
      securityDeposit: 1600,
      status: "ACTIVE",
      payments: { create: { amount: 1600, periodMonth: monthStart(), dueDate: monthStart() } },
    },
  });

  console.log("Seeded. Log in as manager@example.com or avery@example.com");
  console.log("Password for all accounts: ChangeMe123!");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
