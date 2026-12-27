-- CreateEnum
CREATE TYPE "CompanyAction" AS ENUM ('CREATED', 'RENAMED', 'OWNER_CHANGED', 'DISABLED', 'ENABLED');

-- CreateTable
CREATE TABLE "DisabledCompany" (
    "companyId" TEXT NOT NULL,
    "disabledAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DisabledCompany_pkey" PRIMARY KEY ("companyId")
);

-- CreateTable
CREATE TABLE "CompanyEvent" (
    "id" TEXT NOT NULL,
    "action" "CompanyAction" NOT NULL,
    "companyId" TEXT NOT NULL,
    "companyName" TEXT NOT NULL,
    "actorEmail" TEXT NOT NULL,
    "detail" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CompanyEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CompanyEvent_companyId_createdAt_idx" ON "CompanyEvent"("companyId", "createdAt");

-- CreateIndex
CREATE INDEX "CompanyEvent_createdAt_idx" ON "CompanyEvent"("createdAt");

-- AddForeignKey
ALTER TABLE "DisabledCompany" ADD CONSTRAINT "DisabledCompany_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompanyEvent" ADD CONSTRAINT "CompanyEvent_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
