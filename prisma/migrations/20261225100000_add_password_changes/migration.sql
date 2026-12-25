-- CreateTable
CREATE TABLE "PasswordChange" (
    "userId" TEXT NOT NULL,
    "changedAt" TIMESTAMP(3) NOT NULL,
    "keptSignIn" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PasswordChange_pkey" PRIMARY KEY ("userId")
);

-- AddForeignKey
ALTER TABLE "PasswordChange" ADD CONSTRAINT "PasswordChange_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

