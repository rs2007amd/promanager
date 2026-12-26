-- AlterEnum
ALTER TYPE "AccountAction" ADD VALUE 'ACCESS_CHANGED';

-- CreateTable
CREATE TABLE "ManagerLimit" (
    "userId" TEXT NOT NULL,

    CONSTRAINT "ManagerLimit_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "PropertyAccess" (
    "userId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,

    CONSTRAINT "PropertyAccess_pkey" PRIMARY KEY ("userId","propertyId")
);

-- CreateTable
CREATE TABLE "TenantAddition" (
    "tenantId" TEXT NOT NULL,
    "managerId" TEXT NOT NULL,

    CONSTRAINT "TenantAddition_pkey" PRIMARY KEY ("tenantId")
);

-- CreateIndex
CREATE INDEX "PropertyAccess_propertyId_idx" ON "PropertyAccess"("propertyId");

-- CreateIndex
CREATE INDEX "TenantAddition_managerId_idx" ON "TenantAddition"("managerId");

-- AddForeignKey
ALTER TABLE "ManagerLimit" ADD CONSTRAINT "ManagerLimit_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PropertyAccess" ADD CONSTRAINT "PropertyAccess_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PropertyAccess" ADD CONSTRAINT "PropertyAccess_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TenantAddition" ADD CONSTRAINT "TenantAddition_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TenantAddition" ADD CONSTRAINT "TenantAddition_managerId_fkey" FOREIGN KEY ("managerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

