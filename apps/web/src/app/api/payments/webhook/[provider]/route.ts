import { NextResponse, type NextRequest } from "next/server";
import { applyPaymentEvent, getProvider } from "@/lib/payments";
import { reportError } from "@/lib/report";

/**
 * Provider webhooks: /api/payments/webhook/stripe (and /fake in development).
 * The signature is checked against the raw body before anything happens.
 * A non-2xx reply makes the provider retry; every handler is idempotent.
 */
export async function POST(req: NextRequest, ctx: RouteContext<"/api/payments/webhook/[provider]">) {
  const { provider: id } = await ctx.params;
  const provider = getProvider(id);
  if (!provider) return NextResponse.json({ error: "unknown provider" }, { status: 404 });

  const raw = await req.text();
  let event;
  try {
    event = await provider.parseWebhook(raw, req.headers);
  } catch (e) {
    console.warn(`webhook ${id}: rejected`, (e as Error).message);
    return NextResponse.json({ error: "invalid signature" }, { status: 400 });
  }
  const result = await applyPaymentEvent(event);
  if (!result.ok) {
    await reportError(`payments.webhook.${id}`, result.detail, { event: event.type });
    return NextResponse.json({ error: "not applied" }, { status: 500 });
  }
  return NextResponse.json({ received: true });
}
