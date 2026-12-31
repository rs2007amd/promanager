-- AlterTable
ALTER TABLE "Payment" ALTER COLUMN "periodMonth" DROP NOT NULL;

-- CreateTable
CREATE TABLE "OneOffCharge" (
    "paymentId" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "addedById" TEXT,
    "addedByName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OneOffCharge_pkey" PRIMARY KEY ("paymentId")
);

-- CreateIndex
CREATE INDEX "OneOffCharge_addedById_idx" ON "OneOffCharge"("addedById");

-- AddForeignKey
ALTER TABLE "OneOffCharge" ADD CONSTRAINT "OneOffCharge_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OneOffCharge" ADD CONSTRAINT "OneOffCharge_addedById_fkey" FOREIGN KEY ("addedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
