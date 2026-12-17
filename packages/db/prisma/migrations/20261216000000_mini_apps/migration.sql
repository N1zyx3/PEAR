-- CreateTable
CREATE TABLE "mini_apps" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "version" TEXT NOT NULL DEFAULT '1.0.0',
    "author" TEXT,
    "icon" TEXT,
    "scopes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "isBuiltIn" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "mini_apps_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mini_app_installs" (
    "id" TEXT NOT NULL,
    "appId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "installedById" TEXT,
    "scopes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "storage" JSONB NOT NULL DEFAULT '{}',
    "installedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "mini_app_installs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "mini_apps_slug_key" ON "mini_apps"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "mini_app_installs_workspaceId_appId_key" ON "mini_app_installs"("workspaceId", "appId");

-- CreateIndex
CREATE INDEX "mini_app_installs_workspaceId_idx" ON "mini_app_installs"("workspaceId");

-- AddForeignKey
ALTER TABLE "mini_app_installs" ADD CONSTRAINT "mini_app_installs_appId_fkey" FOREIGN KEY ("appId") REFERENCES "mini_apps"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mini_app_installs" ADD CONSTRAINT "mini_app_installs_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mini_app_installs" ADD CONSTRAINT "mini_app_installs_installedById_fkey" FOREIGN KEY ("installedById") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;
