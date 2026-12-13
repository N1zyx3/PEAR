import { auditRouter } from "./audit";
import { invitesRouter } from "./invites";
import { membersRouter } from "./members";
import { profileRouter } from "./profile";
import { rolesRouter } from "./roles";
import { workspaceRouter } from "./workspace";
import { router } from "../trpc";

export const appRouter = router({
  workspace: workspaceRouter,
  members: membersRouter,
  roles: rolesRouter,
  invites: invitesRouter,
  profile: profileRouter,
  audit: auditRouter,
});

export type AppRouter = typeof appRouter;
