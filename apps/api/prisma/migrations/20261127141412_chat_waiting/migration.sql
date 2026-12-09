-- AlterTable
ALTER TABLE "Conversation" ADD COLUMN     "waitingMessageId" UUID,
ADD COLUMN     "waitingSince" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "Conversation_waitingSince_idx" ON "Conversation"("waitingSince");
