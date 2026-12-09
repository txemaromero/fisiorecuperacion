-- CreateEnum
CREATE TYPE "TeleconsultationStatus" AS ENUM ('REQUESTED', 'SCHEDULED', 'COMPLETED', 'CANCELLED', 'NO_SHOW');

-- CreateEnum
CREATE TYPE "TeleconsultationParty" AS ENUM ('PATIENT', 'STAFF');

-- CreateEnum
CREATE TYPE "MeetingProviderKind" AS ENUM ('ZOOM', 'MEET', 'OTHER');

-- AlterEnum
ALTER TYPE "MediaScope" ADD VALUE 'FEEDBACK';

-- AlterTable
ALTER TABLE "MediaAsset" ADD COLUMN     "feedbackId" UUID;

-- CreateTable
CREATE TABLE "Teleconsultation" (
    "id" UUID NOT NULL,
    "patientId" UUID NOT NULL,
    "physioId" UUID,
    "requestedById" UUID,
    "origin" "TeleconsultationParty" NOT NULL,
    "reasonEnc" TEXT NOT NULL,
    "preferredSlots" JSONB NOT NULL,
    "status" "TeleconsultationStatus" NOT NULL DEFAULT 'REQUESTED',
    "scheduledAt" TIMESTAMP(3),
    "durationMinutes" INTEGER NOT NULL DEFAULT 30,
    "provider" "MeetingProviderKind",
    "meetingUrlEnc" TEXT,
    "reminderSentAt" TIMESTAMP(3),
    "cancelledBy" "TeleconsultationParty",
    "cancelReasonEnc" TEXT,
    "outcomeNotesEnc" TEXT,
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Teleconsultation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Teleconsultation_patientId_status_idx" ON "Teleconsultation"("patientId", "status");

-- CreateIndex
CREATE INDEX "Teleconsultation_status_scheduledAt_idx" ON "Teleconsultation"("status", "scheduledAt");

-- AddForeignKey
ALTER TABLE "MediaAsset" ADD CONSTRAINT "MediaAsset_feedbackId_fkey" FOREIGN KEY ("feedbackId") REFERENCES "SessionFeedback"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Teleconsultation" ADD CONSTRAINT "Teleconsultation_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Teleconsultation" ADD CONSTRAINT "Teleconsultation_physioId_fkey" FOREIGN KEY ("physioId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Teleconsultation" ADD CONSTRAINT "Teleconsultation_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
