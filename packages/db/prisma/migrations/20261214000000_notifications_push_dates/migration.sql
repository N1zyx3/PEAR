-- AlterEnum
ALTER TYPE "NotificationType" ADD VALUE 'EVERYONE';
ALTER TYPE "NotificationType" ADD VALUE 'HERE';

-- AlterTable
ALTER TABLE "notifications" ADD COLUMN "pushedAt" TIMESTAMP(3);

-- Existing notifications predate Web Push; never deliver them retroactively.
UPDATE "notifications" SET "pushedAt" = NOW();

-- CreateTable
CREATE TABLE "notification_preferences" (
    "userId" TEXT NOT NULL,
    "level" "NotificationLevel" NOT NULL DEFAULT 'ALL',
    "pushEnabled" BOOLEAN NOT NULL DEFAULT true,
    "dndEnabled" BOOLEAN NOT NULL DEFAULT false,
    "dndStartMinute" INTEGER,
    "dndEndMinute" INTEGER,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "notification_preferences_pkey" PRIMARY KEY ("userId")
);

-- CreateIndex
CREATE UNIQUE INDEX "notifications_userId_messageId_key" ON "notifications"("userId", "messageId");

-- CreateIndex
CREATE INDEX "notifications_pushedAt_createdAt_idx" ON "notifications"("pushedAt", "createdAt");

-- AddForeignKey
ALTER TABLE "notification_preferences" ADD CONSTRAINT "notification_preferences_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
