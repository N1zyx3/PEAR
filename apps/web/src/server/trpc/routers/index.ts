import { adminRouter } from "./admin";
import { appsRouter } from "./apps";
import { auditRouter } from "./audit";
import { chatsRouter } from "./chats";
import { invitesRouter } from "./invites";
import { mediaRouter } from "./media";
import { membersRouter } from "./members";
import { messagesRouter } from "./messages";
import { notificationsRouter } from "./notifications";
import { pollsRouter } from "./polls";
import { profileRouter } from "./profile";
import { realtimeRouter } from "./realtime";
import { remindersRouter } from "./reminders";
import { rolesRouter } from "./roles";
import { workspaceRouter } from "./workspace";
import { router } from "../trpc";

export const appRouter = router({
  admin: adminRouter,
  apps: appsRouter,
  workspace: workspaceRouter,
  members: membersRouter,
  roles: rolesRouter,
  invites: invitesRouter,
  profile: profileRouter,
  audit: auditRouter,
  chats: chatsRouter,
  messages: messagesRouter,
  media: mediaRouter,
  realtime: realtimeRouter,
  notifications: notificationsRouter,
  reminders: remindersRouter,
  polls: pollsRouter,
});

export type AppRouter = typeof appRouter;
