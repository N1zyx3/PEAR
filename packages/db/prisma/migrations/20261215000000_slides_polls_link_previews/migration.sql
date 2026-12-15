-- Link previews are fetched asynchronously by the worker, so a cached row
-- can be in PENDING state and retried a few times before it is marked FAILED.
CREATE TYPE "LinkPreviewStatus" AS ENUM ('PENDING', 'READY', 'FAILED');

-- AlterTable
ALTER TABLE "link_previews"
    ADD COLUMN "status" "LinkPreviewStatus" NOT NULL DEFAULT 'PENDING',
    ADD COLUMN "attempts" INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN "error" TEXT,
    ADD COLUMN "imageMime" TEXT;

-- AlterTable
ALTER TABLE "polls" ADD COLUMN "closedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "messages" ADD COLUMN "linkPreviewId" TEXT;

-- Slides now reference uploaded image attachments instead of raw storage keys.
-- The feature was not exposed before this migration, so existing rows (if any)
-- are disposable.
ALTER TABLE "slides" DROP COLUMN "imageKey", ADD COLUMN "attachmentId" TEXT;
DELETE FROM "slides" WHERE "attachmentId" IS NULL;
ALTER TABLE "slides" ALTER COLUMN "attachmentId" SET NOT NULL;

-- CreateIndex
CREATE INDEX "link_previews_status_fetchedAt_idx" ON "link_previews"("status", "fetchedAt");

-- CreateIndex
CREATE INDEX "messages_linkPreviewId_idx" ON "messages"("linkPreviewId");

-- CreateIndex
CREATE UNIQUE INDEX "slides_attachmentId_key" ON "slides"("attachmentId");

-- AddForeignKey
ALTER TABLE "messages" ADD CONSTRAINT "messages_linkPreviewId_fkey" FOREIGN KEY ("linkPreviewId") REFERENCES "link_previews"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "slides" ADD CONSTRAINT "slides_attachmentId_fkey" FOREIGN KEY ("attachmentId") REFERENCES "attachments"("id") ON DELETE CASCADE ON UPDATE CASCADE;
