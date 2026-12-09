-- CreateEnum
CREATE TYPE "PlanStatus" AS ENUM ('ACTIVE', 'PAUSED', 'FINISHED', 'CHANGED');

-- CreateEnum
CREATE TYPE "PlanDecision" AS ENUM ('FINISHED', 'CONTINUE', 'CHANGE');

-- CreateEnum
CREATE TYPE "SessionStatus" AS ENUM ('PENDING', 'DONE', 'MISSED', 'SKIPPED');

-- CreateEnum
CREATE TYPE "AlertType" AS ENUM ('LOW_RATING', 'DOUBT', 'SLA_BREACH', 'MISSED_SESSIONS');

-- CreateEnum
CREATE TYPE "AlertStatus" AS ENUM ('OPEN', 'RESOLVED');

-- CreateEnum
CREATE TYPE "ResolutionAction" AS ENUM ('CHAT', 'CALL', 'VIRTUAL_VISIT', 'IN_PERSON_REFERRAL', 'NO_ACTION');

-- CreateEnum
CREATE TYPE "QuestionnaireKind" AS ENUM ('POST_SESSION', 'FINAL', 'CUSTOM');

-- CreateEnum
CREATE TYPE "CalendarSize" AS ENUM ('NORMAL', 'LARGE');

-- CreateTable
CREATE TABLE "TreatmentPlan" (
    "id" UUID NOT NULL,
    "patientId" UUID NOT NULL,
    "physioId" UUID NOT NULL,
    "status" "PlanStatus" NOT NULL DEFAULT 'ACTIVE',
    "goal" TEXT,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "finalQuestionnaireRequestedAt" TIMESTAMP(3),
    "decision" "PlanDecision",
    "decisionNote" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decidedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TreatmentPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlanPhase" (
    "id" UUID NOT NULL,
    "planId" UUID NOT NULL,
    "treatmentId" UUID NOT NULL,
    "order" INTEGER NOT NULL,
    "startDate" DATE NOT NULL,
    "durationDays" INTEGER NOT NULL,
    "weekdays" INTEGER[],
    "suggestedTime" TEXT NOT NULL,
    "maxSessions" INTEGER,
    "advanceAfterSessions" INTEGER,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "PlanPhase_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlanExerciseOverride" (
    "planPhaseId" UUID NOT NULL,
    "exerciseId" UUID NOT NULL,
    "load" JSONB NOT NULL,

    CONSTRAINT "PlanExerciseOverride_pkey" PRIMARY KEY ("planPhaseId","exerciseId")
);

-- CreateTable
CREATE TABLE "ScheduledSession" (
    "id" UUID NOT NULL,
    "planPhaseId" UUID NOT NULL,
    "patientId" UUID NOT NULL,
    "scheduledAt" TIMESTAMP(3) NOT NULL,
    "status" "SessionStatus" NOT NULL DEFAULT 'PENDING',
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ScheduledSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SessionExerciseLog" (
    "sessionId" UUID NOT NULL,
    "exerciseId" UUID NOT NULL,
    "done" BOOLEAN NOT NULL,
    "notes" TEXT,

    CONSTRAINT "SessionExerciseLog_pkey" PRIMARY KEY ("sessionId","exerciseId")
);

-- CreateTable
CREATE TABLE "SessionFeedback" (
    "id" UUID NOT NULL,
    "sessionId" UUID NOT NULL,
    "rating" INTEGER NOT NULL,
    "hasDoubt" BOOLEAN NOT NULL,
    "comment" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SessionFeedback_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Alert" (
    "id" UUID NOT NULL,
    "patientId" UUID NOT NULL,
    "physioId" UUID,
    "type" "AlertType" NOT NULL,
    "sourceId" TEXT,
    "details" JSONB,
    "status" "AlertStatus" NOT NULL DEFAULT 'OPEN',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),
    "resolvedById" UUID,
    "resolutionAction" "ResolutionAction",
    "resolutionNote" TEXT,

    CONSTRAINT "Alert_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Questionnaire" (
    "id" UUID NOT NULL,
    "kind" "QuestionnaireKind" NOT NULL,
    "version" TEXT NOT NULL,
    "title" JSONB NOT NULL,
    "questions" JSONB NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Questionnaire_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QuestionnaireResponse" (
    "id" UUID NOT NULL,
    "questionnaireId" UUID NOT NULL,
    "patientId" UUID NOT NULL,
    "planId" UUID,
    "answers" JSONB NOT NULL,
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "QuestionnaireResponse_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CalendarFeedToken" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),
    "lastUsedAt" TIMESTAMP(3),

    CONSTRAINT "CalendarFeedToken_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NotificationPreference" (
    "userId" UUID NOT NULL,
    "calendarColor" TEXT NOT NULL DEFAULT '#E5533D',
    "calendarSize" "CalendarSize" NOT NULL DEFAULT 'NORMAL',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NotificationPreference_pkey" PRIMARY KEY ("userId")
);

-- CreateIndex
CREATE INDEX "TreatmentPlan_patientId_status_idx" ON "TreatmentPlan"("patientId", "status");

-- CreateIndex
CREATE INDEX "TreatmentPlan_physioId_status_idx" ON "TreatmentPlan"("physioId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "PlanPhase_planId_order_key" ON "PlanPhase"("planId", "order");

-- CreateIndex
CREATE INDEX "ScheduledSession_patientId_scheduledAt_idx" ON "ScheduledSession"("patientId", "scheduledAt");

-- CreateIndex
CREATE INDEX "ScheduledSession_status_scheduledAt_idx" ON "ScheduledSession"("status", "scheduledAt");

-- CreateIndex
CREATE INDEX "ScheduledSession_planPhaseId_scheduledAt_idx" ON "ScheduledSession"("planPhaseId", "scheduledAt");

-- CreateIndex
CREATE UNIQUE INDEX "SessionFeedback_sessionId_key" ON "SessionFeedback"("sessionId");

-- CreateIndex
CREATE INDEX "Alert_physioId_status_createdAt_idx" ON "Alert"("physioId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "Alert_patientId_createdAt_idx" ON "Alert"("patientId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Questionnaire_kind_version_key" ON "Questionnaire"("kind", "version");

-- CreateIndex
CREATE INDEX "QuestionnaireResponse_patientId_submittedAt_idx" ON "QuestionnaireResponse"("patientId", "submittedAt");

-- CreateIndex
CREATE UNIQUE INDEX "QuestionnaireResponse_questionnaireId_planId_key" ON "QuestionnaireResponse"("questionnaireId", "planId");

-- CreateIndex
CREATE UNIQUE INDEX "CalendarFeedToken_tokenHash_key" ON "CalendarFeedToken"("tokenHash");

-- CreateIndex
CREATE INDEX "CalendarFeedToken_userId_idx" ON "CalendarFeedToken"("userId");

-- AddForeignKey
ALTER TABLE "TreatmentPlan" ADD CONSTRAINT "TreatmentPlan_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TreatmentPlan" ADD CONSTRAINT "TreatmentPlan_physioId_fkey" FOREIGN KEY ("physioId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlanPhase" ADD CONSTRAINT "PlanPhase_planId_fkey" FOREIGN KEY ("planId") REFERENCES "TreatmentPlan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlanPhase" ADD CONSTRAINT "PlanPhase_treatmentId_fkey" FOREIGN KEY ("treatmentId") REFERENCES "Treatment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlanExerciseOverride" ADD CONSTRAINT "PlanExerciseOverride_planPhaseId_fkey" FOREIGN KEY ("planPhaseId") REFERENCES "PlanPhase"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlanExerciseOverride" ADD CONSTRAINT "PlanExerciseOverride_exerciseId_fkey" FOREIGN KEY ("exerciseId") REFERENCES "Exercise"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScheduledSession" ADD CONSTRAINT "ScheduledSession_planPhaseId_fkey" FOREIGN KEY ("planPhaseId") REFERENCES "PlanPhase"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScheduledSession" ADD CONSTRAINT "ScheduledSession_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SessionExerciseLog" ADD CONSTRAINT "SessionExerciseLog_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "ScheduledSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SessionExerciseLog" ADD CONSTRAINT "SessionExerciseLog_exerciseId_fkey" FOREIGN KEY ("exerciseId") REFERENCES "Exercise"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SessionFeedback" ADD CONSTRAINT "SessionFeedback_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "ScheduledSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Alert" ADD CONSTRAINT "Alert_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Alert" ADD CONSTRAINT "Alert_physioId_fkey" FOREIGN KEY ("physioId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuestionnaireResponse" ADD CONSTRAINT "QuestionnaireResponse_questionnaireId_fkey" FOREIGN KEY ("questionnaireId") REFERENCES "Questionnaire"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuestionnaireResponse" ADD CONSTRAINT "QuestionnaireResponse_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuestionnaireResponse" ADD CONSTRAINT "QuestionnaireResponse_planId_fkey" FOREIGN KEY ("planId") REFERENCES "TreatmentPlan"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CalendarFeedToken" ADD CONSTRAINT "CalendarFeedToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationPreference" ADD CONSTRAINT "NotificationPreference_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
