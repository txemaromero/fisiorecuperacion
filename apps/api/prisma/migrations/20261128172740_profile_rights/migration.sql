-- CreateEnum
CREATE TYPE "DataRightsRequestType" AS ENUM ('OBJECTION', 'RESTRICTION', 'RECTIFICATION', 'OTHER');

-- CreateEnum
CREATE TYPE "DataRightsRequestStatus" AS ENUM ('OPEN', 'RESOLVED');

-- AlterEnum
ALTER TYPE "MediaScope" ADD VALUE 'PROFILE';

-- AlterEnum
ALTER TYPE "OneTimeTokenPurpose" ADD VALUE 'EMAIL_CHANGE';

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "pendingEmail" TEXT;

-- CreateTable
CREATE TABLE "DataRightsRequest" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "type" "DataRightsRequestType" NOT NULL,
    "messageEnc" TEXT,
    "status" "DataRightsRequestStatus" NOT NULL DEFAULT 'OPEN',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),
    "resolvedById" UUID,

    CONSTRAINT "DataRightsRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DataRightsRequest_userId_createdAt_idx" ON "DataRightsRequest"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "DataRightsRequest_status_createdAt_idx" ON "DataRightsRequest"("status", "createdAt");

-- AddForeignKey
ALTER TABLE "DataRightsRequest" ADD CONSTRAINT "DataRightsRequest_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
