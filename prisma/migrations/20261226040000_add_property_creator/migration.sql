-- CreateTable
CREATE TABLE "PropertyCreator" (
    "propertyId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,

    CONSTRAINT "PropertyCreator_pkey" PRIMARY KEY ("propertyId")
);

-- CreateIndex
CREATE INDEX "PropertyCreator_userId_idx" ON "PropertyCreator"("userId");

-- AddForeignKey
ALTER TABLE "PropertyCreator" ADD CONSTRAINT "PropertyCreator_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PropertyCreator" ADD CONSTRAINT "PropertyCreator_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

