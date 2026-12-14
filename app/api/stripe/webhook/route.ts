import type Stripe from "stripe";
import { getStripe } from "../../../lib/stripe";
import { provisionWorkspaceNumber, provisioningAvailable } from "../../../lib/phone-provisioning";

export const runtime = "nodejs";

/** A new subscriber gets their business number right away, near their billing address. Never fails the webhook. */
async function giveNewSubscriberANumber(session: Stripe.Checkout.Session) {
  const workspaceId = String(session.metadata?.clerk_user_id || session.client_reference_id || "").trim();
  const email = String(session.customer_details?.email || session.customer_email || "").trim().toLowerCase();
  if (!workspaceId || !provisioningAvailable()) return;
  try {
    const address = session.customer_details?.address;
    const { created } = await provisionWorkspaceNumber(
      { workspaceId, email },
      { phone: session.customer_details?.phone || "", city: address?.city || "", state: address?.state || "" },
      `auto:subscription:${session.id}`,
    );
    console.info("[stripe/webhook] workspace number", { workspaceIdLast6: workspaceId.slice(-6), created });
  } catch (error) {
    // Pacifica tries again the first time the owner opens the app without a number.
    console.error("[stripe/webhook] number not bought yet", error instanceof Error ? error.message : "unknown");
  }
}

export async function POST(request: Request) {
  const signature = request.headers.get("stripe-signature");
  const secret = process.env.STRIPE_WEBHOOK_SECRET || "";
  if (!signature || !secret) return Response.json({ error: "Webhook is not configured." }, { status: 503 });
  let event: Stripe.Event;
  try {
    const stripe = getStripe();
    event = await stripe.webhooks.constructEventAsync(await request.text(), signature, secret);
  } catch {
    return Response.json({ error: "Invalid webhook signature." }, { status: 400 });
  }
  const supported: Stripe.Event.Type[] = ["checkout.session.completed", "invoice.payment_succeeded", "invoice.payment_failed", "customer.subscription.deleted"];
  if (supported.includes(event.type)) console.info("[stripe/webhook] subscription event", { type: event.type, eventId: event.id });
  if (event.type === "checkout.session.completed" && event.data.object.mode === "subscription") await giveNewSubscriberANumber(event.data.object);
  return Response.json({ received: true });
}
