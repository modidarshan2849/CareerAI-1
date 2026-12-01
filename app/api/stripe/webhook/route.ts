import { NextResponse } from "next/server";
import Stripe from "stripe";
import { createClient } from "@supabase/supabase-js";

export async function POST(request: Request) {
  const stripeSecretKey = process.env.STRIPE_SECRET_KEY || "";
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET || "";

  if (!stripeSecretKey || !webhookSecret) {
    return NextResponse.json({ error: "Stripe webhook secrets not configured." }, { status: 503 });
  }

  const signature = request.headers.get("stripe-signature");
  if (!signature) {
    return NextResponse.json({ error: "Missing stripe-signature header." }, { status: 400 });
  }

  const rawBody = await request.text();
  const stripe = new Stripe(stripeSecretKey);

  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(rawBody, signature, webhookSecret);
  } catch (err: any) {
    return NextResponse.json({ error: `Webhook signature verification failed: ${err.message}` }, { status: 400 });
  }

  const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  const admin = createClient(supabaseUrl, serviceKey);

  try {
    switch (event.type) {
      case "checkout.session.completed": {
        const session = event.data.object as Stripe.Checkout.Session;
        const userId = session.client_reference_id || session.metadata?.user_id;
        const plan = session.metadata?.plan || "annual";
        if (userId) {
          await admin.from("user_preferences").upsert({
            user_id: userId,
            is_pro: true,
            subscription_plan: plan,
            subscription_status: "trialing",
            stripe_customer_id: typeof session.customer === "string" ? session.customer : null,
            stripe_subscription_id: typeof session.subscription === "string" ? session.subscription : null,
            updated_at: new Date().toISOString()
          });
        }
        break;
      }

      case "customer.subscription.created":
      case "customer.subscription.updated": {
        const sub = event.data.object as Stripe.Subscription;
        const userId = sub.metadata?.user_id;
        const isActiveOrTrial = sub.status === "active" || sub.status === "trialing";
        const trialEndsAt = sub.trial_end ? new Date(sub.trial_end * 1000).toISOString() : null;

        if (userId) {
          await admin.from("user_preferences").upsert({
            user_id: userId,
            is_pro: isActiveOrTrial,
            subscription_plan: sub.metadata?.plan || "pro",
            subscription_status: sub.status,
            trial_ends_at: trialEndsAt,
            stripe_customer_id: typeof sub.customer === "string" ? sub.customer : null,
            stripe_subscription_id: sub.id,
            updated_at: new Date().toISOString()
          });
        } else if (typeof sub.customer === "string") {
          await admin
            .from("user_preferences")
            .update({
              is_pro: isActiveOrTrial,
              subscription_status: sub.status,
              trial_ends_at: trialEndsAt,
              stripe_subscription_id: sub.id,
              updated_at: new Date().toISOString()
            })
            .eq("stripe_customer_id", sub.customer);
        }
        break;
      }

      case "customer.subscription.deleted": {
        const sub = event.data.object as Stripe.Subscription;
        if (typeof sub.customer === "string") {
          await admin
            .from("user_preferences")
            .update({
              is_pro: false,
              subscription_status: "canceled",
              updated_at: new Date().toISOString()
            })
            .eq("stripe_customer_id", sub.customer);
        }
        break;
      }

      default:
        break;
    }

    return NextResponse.json({ received: true });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || "Webhook handler error." }, { status: 500 });
  }
}
