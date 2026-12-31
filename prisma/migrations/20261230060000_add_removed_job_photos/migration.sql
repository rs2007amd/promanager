-- CreateTable
CREATE TABLE "RemovedJobPhoto" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "contractorId" TEXT,
    "url" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL,
    "removedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "removedByName" TEXT NOT NULL,

    CONSTRAINT "RemovedJobPhoto_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RemovedJobPhoto_requestId_idx" ON "RemovedJobPhoto"("requestId");

-- AddForeignKey
ALTER TABLE "RemovedJobPhoto" ADD CONSTRAINT "RemovedJobPhoto_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "MaintenanceRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemovedJobPhoto" ADD CONSTRAINT "RemovedJobPhoto_contractorId_fkey" FOREIGN KEY ("contractorId") REFERENCES "Contractor"("id") ON DELETE SET NULL ON UPDATE CASCADE;
