-- CreateTable
CREATE TABLE "AccessRevocation" (
    "userId" UUID NOT NULL,
    "revokedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AccessRevocation_pkey" PRIMARY KEY ("userId")
);

-- CreateIndex
CREATE INDEX "AccessRevocation_revokedAt_idx" ON "AccessRevocation"("revokedAt");

-- AddForeignKey
ALTER TABLE "AccessRevocation" ADD CONSTRAINT "AccessRevocation_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
