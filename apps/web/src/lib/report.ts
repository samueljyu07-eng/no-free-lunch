import "server-only";

/**
 * Report a server-side failure. Always writes one JSON line to the server log
 * (searchable in Vercel's logs as `"level":"error"`). If ALERT_WEBHOOK_URL is
 * set, also posts a short alert to it: the body is `{"text": "..."}`, which
 * Slack and Discord-compatible incoming webhooks accept.
 *
 * Never pass personal data (emails, input logs) in `extra`: alerts leave our
 * systems. Ids are fine.
 */
export async function reportError(where: string, err: unknown, extra: Record<string, unknown> = {}): Promise<void> {
  const message = errorMessage(err);
  console.error(
    JSON.stringify({
      level: "error",
      where,
      message,
      ...extra,
      stack: err instanceof Error ? err.stack : undefined,
      at: new Date().toISOString(),
    }),
  );

  const url = process.env.ALERT_WEBHOOK_URL;
  if (!url) return;
  const env = process.env.VERCEL_ENV ?? process.env.NODE_ENV ?? "unknown";
  const details = Object.entries(extra)
    .map(([k, v]) => `${k}=${typeof v === "string" ? v : JSON.stringify(v)}`)
    .join(" ");
  try {
    await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: `[${env}] ${where}: ${message}${details ? ` (${details})` : ""}`.slice(0, 1500) }),
      signal: AbortSignal.timeout(3000),
    });
  } catch (e) {
    console.error(JSON.stringify({ level: "error", where: "reportError", message: `alert webhook failed: ${errorMessage(e)}` }));
  }
}

function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (err && typeof err === "object" && "message" in err) {
    const e = err as { message: unknown; code?: unknown; hint?: unknown };
    return [String(e.message), e.code ? `code ${String(e.code)}` : "", e.hint ? `hint ${String(e.hint)}` : ""]
      .filter(Boolean)
      .join(", ");
  }
  return String(err);
}
