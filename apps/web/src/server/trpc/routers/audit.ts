import { auditListInputSchema } from "@pear/shared";

import { listAuditLogs } from "../../audit";
import { permissionProcedure, router } from "../trpc";

export const auditRouter = router({
  list: permissionProcedure("view_audit_log")
    .input(auditListInputSchema)
    .query(async ({ input }) =>
      listAuditLogs({
        cursor: input.cursor,
        limit: input.limit,
        action: input.action,
      }),
    ),
});
