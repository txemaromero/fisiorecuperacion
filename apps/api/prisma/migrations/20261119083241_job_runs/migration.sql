-- DropIndex
DROP INDEX "QuestionnaireResponse_questionnaireId_planId_key";

-- CreateTable
CREATE TABLE "JobRun" (
    "name" TEXT NOT NULL,
    "runKey" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "JobRun_pkey" PRIMARY KEY ("name","runKey")
);

-- CreateIndex
CREATE INDEX "QuestionnaireResponse_planId_submittedAt_idx" ON "QuestionnaireResponse"("planId", "submittedAt");
