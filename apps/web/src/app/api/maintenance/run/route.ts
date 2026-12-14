import { getPrisma } from "@pear/db";

import { runMaintenance } from "@/server/maintenance";
import { authorizeMaintenance } from "@/server/maintenance-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Worker tick: delivers scheduled messages, due reminders and pending pushes.
 * Protected by `Authorization: Bearer $MAINTENANCE_SECRET`.
 */
export async function POST(request: Request): Promise<Response> {
  const denied = authorizeMaintenance(request);
  if (denied) {
    return denied;
  }

  const result = await runMaintenance(getPrisma());
  return Response.json(result, { headers: { "cache-control": "no-store" } });
}
