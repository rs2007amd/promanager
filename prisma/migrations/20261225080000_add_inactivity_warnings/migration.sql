-- CreateTable
CREATE TABLE "InactivityWarning" (
    "userId" TEXT NOT NULL,
    "sentAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InactivityWarning_pkey" PRIMARY KEY ("userId")
);

-- AddForeignKey
ALTER TABLE "InactivityWarning" ADD CONSTRAINT "InactivityWarning_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

