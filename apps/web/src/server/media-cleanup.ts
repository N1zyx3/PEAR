import type { PrismaClient } from "@pear/db";
import { getServerEnv } from "@pear/shared";

import { deleteObjects } from "./media-storage";

/**
 * Removes uploads that were never attached to a message (cancelled, failed or
 * simply abandoned). Attached media is kept even when the message is later
 * soft-deleted, because it belongs to chat history.
 */
export async function cleanupOrphanAttachments(db: PrismaClient): Promise<{ removed: number }> {
  const env = getServerEnv();
  const cutoff = new Date(Date.now() - env.MEDIA_ORPHAN_TTL_HOURS * 60 * 60 * 1000);

  const orphans = await db.attachment.findMany({
    where: {
      createdAt: { lt: cutoff },
      OR: [{ messageId: null }, { status: { in: ["PENDING", "FAILED"] } }],
    },
    select: { id: true, storageKey: true, thumbnailKey: true, waveformKey: true },
    take: 500,
  });

  if (orphans.length === 0) {
    return { removed: 0 };
  }

  await deleteObjects(
    orphans.flatMap((attachment) => [
      attachment.storageKey,
      attachment.thumbnailKey,
      attachment.waveformKey,
    ]),
  );

  const result = await db.attachment.deleteMany({
    where: { id: { in: orphans.map((attachment) => attachment.id) } },
  });

  return { removed: result.count };
}
