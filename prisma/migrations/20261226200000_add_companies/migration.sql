-- Everything here happens in one transaction: if any step fails, nothing has changed.
BEGIN;

-- CreateTable
CREATE TABLE "Company" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "onlinePayments" BOOLEAN NOT NULL DEFAULT false,
    "ownerId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Company_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "User" ADD COLUMN "companyId" TEXT;
ALTER TABLE "Property" ADD COLUMN "companyId" TEXT;

-- Everything that exists so far goes into one company, which keeps online
-- payments. A new, empty database doesn't get one.
INSERT INTO "Company" ("id", "name", "onlinePayments")
SELECT 'company_prohome', 'ProHome Management', true
WHERE EXISTS (SELECT 1 FROM "User" WHERE "role" <> 'ADMIN') OR EXISTS (SELECT 1 FROM "Property");

UPDATE "User" SET "companyId" = 'company_prohome' WHERE "role" <> 'ADMIN';
UPDATE "Property" SET "companyId" = 'company_prohome';

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "User" WHERE "role" <> 'ADMIN' AND "companyId" IS NULL)
     OR EXISTS (SELECT 1 FROM "Property" WHERE "companyId" IS NULL)
     OR EXISTS (SELECT 1 FROM "Tenant" t JOIN "User" u ON u."id" = t."userId" WHERE u."companyId" IS NULL) THEN
    RAISE EXCEPTION 'Some accounts or properties have no company';
  END IF;
END $$;

ALTER TABLE "Property" ALTER COLUMN "companyId" SET NOT NULL;

-- Admins have no company, everyone else has one
ALTER TABLE "User" ADD CONSTRAINT "User_company_by_role" CHECK (("role" = 'ADMIN') = ("companyId" IS NULL));

-- CreateIndex
CREATE UNIQUE INDEX "Company_name_key" ON "Company"("name");
CREATE INDEX "Company_ownerId_idx" ON "Company"("ownerId");
CREATE INDEX "User_companyId_idx" ON "User"("companyId");
CREATE INDEX "Property_companyId_idx" ON "Property"("companyId");

-- AddForeignKey
ALTER TABLE "Company" ADD CONSTRAINT "Company_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "User" ADD CONSTRAINT "User_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Property" ADD CONSTRAINT "Property_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Moving an account or property would take its leases, payments and photos
-- along to people who shouldn't see them
CREATE FUNCTION "refuse_company_change"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."companyId" IS DISTINCT FROM NEW."companyId" THEN
    RAISE EXCEPTION 'The company of a % can''t be changed', TG_TABLE_NAME;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER "User_company_fixed" BEFORE UPDATE OF "companyId" ON "User"
FOR EACH ROW EXECUTE FUNCTION "refuse_company_change"();
CREATE TRIGGER "Property_company_fixed" BEFORE UPDATE OF "companyId" ON "Property"
FOR EACH ROW EXECUTE FUNCTION "refuse_company_change"();

-- A lease only joins a tenant and a unit of the same company
CREATE FUNCTION "refuse_lease_across_companies"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (SELECT u."companyId" FROM "Tenant" t JOIN "User" u ON u."id" = t."userId" WHERE t."id" = NEW."tenantId")
     IS DISTINCT FROM
     (SELECT p."companyId" FROM "Unit" n JOIN "Property" p ON p."id" = n."propertyId" WHERE n."id" = NEW."unitId") THEN
    RAISE EXCEPTION 'The tenant and the unit belong to different companies';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER "Lease_one_company" BEFORE INSERT OR UPDATE OF "tenantId", "unitId" ON "Lease"
FOR EACH ROW EXECUTE FUNCTION "refuse_lease_across_companies"();

COMMIT;
