import { getServerEnv } from "@pear/shared";
import { signSocketToken } from "@pear/shared/socket-token";

import { protectedProcedure, router } from "../trpc";

const TOKEN_TTL_SECONDS = 120;

/**
 * The browser cannot read the httpOnly Better Auth cookie, so the web app
 * mints a short-lived HMAC token for the Socket.IO handshake. Realtime
 * verifies it without touching Better Auth internals.
 */
export const realtimeRouter = router({
  token: protectedProcedure.mutation(({ ctx }) => {
    const token = signSocketToken(
      {
        userId: ctx.session.user.id,
        membershipId: ctx.membership.id,
        workspaceId: ctx.membership.workspaceId,
      },
      getServerEnv().BETTER_AUTH_SECRET,
      TOKEN_TTL_SECONDS,
    );

    return { token, expiresIn: TOKEN_TTL_SECONDS };
  }),
});
