export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") {
    return;
  }

  const { getServerEnv } = await import("@pear/shared");
  const env = getServerEnv();

  console.info(`[pear] environment validated (${env.NODE_ENV}), app url: ${env.APP_URL}`);
}
