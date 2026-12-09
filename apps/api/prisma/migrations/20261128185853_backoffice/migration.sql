-- CreateEnum
CREATE TYPE "AssessmentKind" AS ENUM ('INITIAL', 'FOLLOW_UP', 'FINAL');

-- CreateEnum
CREATE TYPE "StudyGroup" AS ENUM ('INTERVENTION', 'CONTROL');

-- AlterEnum
ALTER TYPE "MediaScope" ADD VALUE 'BRANDING';

-- AlterTable
ALTER TABLE "DataRightsRequest" ADD COLUMN     "resolutionEnc" TEXT;

-- CreateTable
CREATE TABLE "ClinicalAssessment" (
    "id" UUID NOT NULL,
    "patientId" UUID NOT NULL,
    "physioId" UUID,
    "planId" UUID,
    "kind" "AssessmentKind" NOT NULL,
    "assessedOn" DATE NOT NULL,
    "data" JSONB NOT NULL,
    "notesEnc" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ClinicalAssessment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StudyEnrollment" (
    "patientId" UUID NOT NULL,
    "group" "StudyGroup" NOT NULL,
    "seed" TEXT NOT NULL,
    "enrolledAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "enrolledById" UUID,

    CONSTRAINT "StudyEnrollment_pkey" PRIMARY KEY ("patientId")
);

-- CreateIndex
CREATE INDEX "ClinicalAssessment_patientId_assessedOn_idx" ON "ClinicalAssessment"("patientId", "assessedOn");

-- CreateIndex
CREATE INDEX "StudyEnrollment_group_idx" ON "StudyEnrollment"("group");

-- AddForeignKey
ALTER TABLE "DataRightsRequest" ADD CONSTRAINT "DataRightsRequest_resolvedById_fkey" FOREIGN KEY ("resolvedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicalAssessment" ADD CONSTRAINT "ClinicalAssessment_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicalAssessment" ADD CONSTRAINT "ClinicalAssessment_physioId_fkey" FOREIGN KEY ("physioId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicalAssessment" ADD CONSTRAINT "ClinicalAssessment_planId_fkey" FOREIGN KEY ("planId") REFERENCES "TreatmentPlan"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudyEnrollment" ADD CONSTRAINT "StudyEnrollment_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudyEnrollment" ADD CONSTRAINT "StudyEnrollment_enrolledById_fkey" FOREIGN KEY ("enrolledById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
