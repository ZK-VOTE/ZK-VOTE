export function shouldExposeHealthDetails(
  env: Record<string, string | undefined> = process.env,
): boolean {
  if (env.HEALTH_EXPOSE_DETAILS !== undefined) {
    return env.HEALTH_EXPOSE_DETAILS === "true";
  }
  return env.NODE_ENV !== "production";
}
