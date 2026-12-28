-- CreateEnum
CREATE TYPE "PlanStatus" AS ENUM ('INTERNAL', 'TRIAL', 'FREE', 'PAID', 'READ_ONLY');

-- CreateTable
CREATE TABLE "CompanyPlan" (
    "companyId" TEXT NOT NULL,
    "status" "PlanStatus" NOT NULL,
    "trialEndsAt" TIMESTAMP(3),
    "trialClosed" BOOLEAN NOT NULL DEFAULT false,
    "firstReminderAt" TIMESTAMP(3),
    "secondReminderAt" TIMESTAMP(3),
    "stripeLive" BOOLEAN,
    "stripeCustomerId" TEXT,
    "stripeSubscriptionId" TEXT,
    "subscriptionStatus" TEXT,
    "periodEnd" TIMESTAMP(3),
    "cancelAt" TIMESTAMP(3),
    "checkoutSessionId" TEXT,
    "billingEmail" TEXT,
    "lastFailedPayment" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CompanyPlan_pkey" PRIMARY KEY ("companyId")
);

-- CreateTable
CREATE TABLE "Signup" (
    "email" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Signup_pkey" PRIMARY KEY ("email")
);

-- CreateTable
CREATE TABLE "ArchivedUnit" (
    "unitId" TEXT NOT NULL,
    "archivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ArchivedUnit_pkey" PRIMARY KEY ("unitId")
);

-- CreateIndex
CREATE UNIQUE INDEX "CompanyPlan_stripeCustomerId_key" ON "CompanyPlan"("stripeCustomerId");

-- CreateIndex
CREATE UNIQUE INDEX "CompanyPlan_stripeSubscriptionId_key" ON "CompanyPlan"("stripeSubscriptionId");

-- CreateIndex
CREATE UNIQUE INDEX "Signup_tokenHash_key" ON "Signup"("tokenHash");

-- AddForeignKey
ALTER TABLE "CompanyPlan" ADD CONSTRAINT "CompanyPlan_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ArchivedUnit" ADD CONSTRAINT "ArchivedUnit_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "Unit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- An internal company is never billed
ALTER TABLE "CompanyPlan" ADD CONSTRAINT "CompanyPlan_internal_not_billed" CHECK ("status" <> 'INTERNAL' OR ("stripeCustomerId" IS NULL AND "stripeSubscriptionId" IS NULL AND "trialEndsAt" IS NULL));

-- An internal company stays internal, and no other company becomes it. Its row
-- only goes together with the company itself.
CREATE FUNCTION "keep_internal_plan"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD."status" = 'INTERNAL' AND EXISTS (SELECT 1 FROM "Company" WHERE "id" = OLD."companyId") THEN
      RAISE EXCEPTION 'The plan of an internal company can''t be removed';
    END IF;
    RETURN OLD;
  END IF;
  IF (OLD."status" = 'INTERNAL') <> (NEW."status" = 'INTERNAL') THEN
    RAISE EXCEPTION 'A company can''t become internal or stop being it';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER "CompanyPlan_internal_fixed" BEFORE UPDATE OR DELETE ON "CompanyPlan"
FOR EACH ROW EXECUTE FUNCTION "keep_internal_plan"();

-- ProHome Management is internal. Its id is from the migration that added
-- companies; the name is for databases made with the seed script. Every other
-- company that exists starts a 30-day trial now.
INSERT INTO "CompanyPlan" ("companyId", "status", "trialEndsAt")
SELECT "id",
  CASE WHEN "id" = 'company_prohome' OR "name" = 'ProHome Management' THEN 'INTERNAL'::"PlanStatus" ELSE 'TRIAL'::"PlanStatus" END,
  CASE WHEN "id" = 'company_prohome' OR "name" = 'ProHome Management' THEN NULL ELSE (now() AT TIME ZONE 'utc') + interval '30 days' END
FROM "Company";

INSERT INTO "CompanyEvent" ("id", "action", "companyId", "companyName", "actorEmail", "detail", "createdAt")
SELECT 'trial_' || c."id", 'TRIAL_STARTED', c."id", c."name", 'PropManager', '30 days', now() AT TIME ZONE 'utc'
FROM "Company" c JOIN "CompanyPlan" p ON p."companyId" = c."id" WHERE p."status" = 'TRIAL';
