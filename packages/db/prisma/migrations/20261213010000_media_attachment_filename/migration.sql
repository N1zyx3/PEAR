-- Preserve the original client file name for downloads and previews.
ALTER TABLE "attachments" ADD COLUMN "fileName" TEXT;
