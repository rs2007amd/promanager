-- AlterTable
ALTER TABLE "Payment" ALTER COLUMN "periodMonth" DROP NOT NULL;

-- CreateTable
CREATE TABLE "OneOffCharge" (
    "id" TEXT NOT NULL,
    "leaseId" TEXT NOT NULL,
    "paymentId" TEXT,
    "description" TEXT NOT NULL,
    "amount" DECIMAL(10,2) NOT NULL,
    "dueDate" TIMESTAMP(3) NOT NULL,
    "addedByName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cancelledAt" TIMESTAMP(3),
    "cancelledByName" TEXT,
    "cancelEmailed" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "OneOffCharge_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "OneOffCharge_paymentId_key" ON "OneOffCharge"("paymentId");

-- CreateIndex
CREATE INDEX "OneOffCharge_leaseId_idx" ON "OneOffCharge"("leaseId");

-- AddForeignKey
ALTER TABLE "OneOffCharge" ADD CONSTRAINT "OneOffCharge_leaseId_fkey" FOREIGN KEY ("leaseId") REFERENCES "Lease"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OneOffCharge" ADD CONSTRAINT "OneOffCharge_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE SET NULL ON UPDATE CASCADE;
