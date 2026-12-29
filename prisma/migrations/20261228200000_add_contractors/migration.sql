-- CreateEnum
CREATE TYPE "Trade" AS ENUM ('PLUMBER', 'ELECTRICIAN', 'HVAC', 'HANDYMAN', 'APPLIANCE_REPAIR', 'LOCKSMITH', 'PEST_CONTROL', 'GENERAL_MAINTENANCE', 'OTHER');

-- CreateEnum
CREATE TYPE "WorkAction" AS ENUM ('CONTRACTOR_ADDED', 'CONTRACTOR_CHANGED', 'CONTRACTOR_REMOVED', 'ASSIGNED', 'UNASSIGNED', 'SCHEDULED', 'VISIT_CANCELLED', 'LINK_SENT', 'CONFIRMED', 'NOTE_ADDED', 'PHOTO_ADDED', 'PHOTO_REMOVED', 'COMPLETED', 'REOPENED', 'COST_SET');

-- CreateTable
CREATE TABLE "Contractor" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "trade" "Trade" NOT NULL,
    "phone" TEXT NOT NULL,
    "email" TEXT,
    "notes" TEXT,
    "licenseNumber" TEXT,
    "insuranceExpiresAt" DATE,
    "removedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Contractor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Job" (
    "requestId" TEXT NOT NULL,
    "contractorId" TEXT,
    "visitDate" DATE,
    "visitStart" INTEGER,
    "visitEnd" INTEGER,
    "confirmedAt" TIMESTAMP(3),
    "doneAt" TIMESTAMP(3),
    "cost" DECIMAL(10,2),
    "linkHash" TEXT,
    "linkExpiresAt" TIMESTAMP(3),

    CONSTRAINT "Job_pkey" PRIMARY KEY ("requestId")
);

-- CreateTable
CREATE TABLE "JobPhoto" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "contractorId" TEXT,
    "url" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "JobPhoto_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkEvent" (
    "id" TEXT NOT NULL,
    "action" "WorkAction" NOT NULL,
    "companyId" TEXT NOT NULL,
    "requestId" TEXT,
    "contractorId" TEXT,
    "actorId" TEXT,
    "actorName" TEXT NOT NULL,
    "detail" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WorkEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Contractor_companyId_idx" ON "Contractor"("companyId");

-- CreateIndex
CREATE UNIQUE INDEX "Job_linkHash_key" ON "Job"("linkHash");

-- CreateIndex
CREATE INDEX "Job_contractorId_idx" ON "Job"("contractorId");

-- CreateIndex
CREATE INDEX "JobPhoto_requestId_idx" ON "JobPhoto"("requestId");

-- CreateIndex
CREATE INDEX "WorkEvent_companyId_idx" ON "WorkEvent"("companyId");

-- CreateIndex
CREATE INDEX "WorkEvent_requestId_createdAt_idx" ON "WorkEvent"("requestId", "createdAt");

-- CreateIndex
CREATE INDEX "WorkEvent_contractorId_createdAt_idx" ON "WorkEvent"("contractorId", "createdAt");

-- AddForeignKey
ALTER TABLE "Contractor" ADD CONSTRAINT "Contractor_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Job" ADD CONSTRAINT "Job_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "MaintenanceRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Job" ADD CONSTRAINT "Job_contractorId_fkey" FOREIGN KEY ("contractorId") REFERENCES "Contractor"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobPhoto" ADD CONSTRAINT "JobPhoto_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "MaintenanceRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobPhoto" ADD CONSTRAINT "JobPhoto_contractorId_fkey" FOREIGN KEY ("contractorId") REFERENCES "Contractor"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkEvent" ADD CONSTRAINT "WorkEvent_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkEvent" ADD CONSTRAINT "WorkEvent_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "MaintenanceRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkEvent" ADD CONSTRAINT "WorkEvent_contractorId_fkey" FOREIGN KEY ("contractorId") REFERENCES "Contractor"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- A job only joins a request and a contractor of the same company
CREATE FUNCTION "refuse_job_across_companies"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."contractorId" IS NOT NULL AND
     (SELECT c."companyId" FROM "Contractor" c WHERE c."id" = NEW."contractorId")
     IS DISTINCT FROM
     (SELECT p."companyId" FROM "MaintenanceRequest" r JOIN "Unit" n ON n."id" = r."unitId" JOIN "Property" p ON p."id" = n."propertyId" WHERE r."id" = NEW."requestId") THEN
    RAISE EXCEPTION 'The contractor and the request belong to different companies';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER "Job_one_company" BEFORE INSERT OR UPDATE OF "contractorId", "requestId" ON "Job"
FOR EACH ROW EXECUTE FUNCTION "refuse_job_across_companies"();
CREATE TRIGGER "Contractor_company_fixed" BEFORE UPDATE OF "companyId" ON "Contractor"
FOR EACH ROW EXECUTE FUNCTION "refuse_company_change"();
