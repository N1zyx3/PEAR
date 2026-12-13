import { getPrisma, type Prisma, type PrismaClient } from "@pear/db";
import { collectPermissions, type ActorLike, type Permission } from "@pear/shared";

import { auth } from "../auth";

export type Session = NonNullable<Awaited<ReturnType<typeof auth.api.getSession>>>;

export type MembershipWithRoles = Prisma.MembershipGetPayload<{
  include: { workspace: true; roles: { include: { role: true } } };
}>;

export interface TRPCContext {
  db: PrismaClient;
  headers: Headers;
  ip: string | null;
  session: Session | null;
  membership: MembershipWithRoles | null;
}

export interface AuthenticatedContext extends TRPCContext {
  session: Session;
  membership: MembershipWithRoles;
  actor: ActorLike;
}

function clientIp(headers: Headers): string | null {
  const forwarded = headers.get("x-forwarded-for");
  if (forwarded) {
    return forwarded.split(",")[0]?.trim() ?? null;
  }

  return headers.get("x-real-ip");
}

export async function createTRPCContext({ headers }: { headers: Headers }): Promise<TRPCContext> {
  const db = getPrisma();
  let session = await auth.api.getSession({ headers });

  if (session?.user) {
    const user = await db.user.findUnique({
      where: { id: session.user.id },
      select: { bannedAt: true },
    });

    if (!user || user.bannedAt) {
      session = null;
    }
  }

  const membership = session?.user
    ? await db.membership.findFirst({
        where: { userId: session.user.id },
        include: {
          workspace: true,
          roles: { include: { role: true } },
        },
      })
    : null;

  return {
    db,
    headers,
    ip: clientIp(headers),
    session,
    membership,
  };
}

export function actorFromContext(context: TRPCContext): ActorLike {
  return {
    isOwner: context.membership?.isOwner ?? false,
    roles: context.membership?.roles.map(({ role }) => role) ?? [],
  };
}

export function rolePermissions(context: TRPCContext): Permission[] {
  return [...collectPermissions(actorFromContext(context).roles)];
}
