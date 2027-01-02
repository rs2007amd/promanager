-- AlterEnum
ALTER TYPE "CompanyAction" ADD VALUE 'CONTACT_CHANGED';

-- CreateTable
CREATE TABLE "CompanyContact" (
    "companyId" TEXT NOT NULL,
    "email" TEXT NOT NULL,

    CONSTRAINT "CompanyContact_pkey" PRIMARY KEY ("companyId")
);

-- AddForeignKey
ALTER TABLE "CompanyContact" ADD CONSTRAINT "CompanyContact_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
