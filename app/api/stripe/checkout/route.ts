import { NextResponse } from "next/server";
import Stripe from "stripe";
import { createClient } from "@supabase/supabase-js";

const stripeSecretKey = process.env.STRIPE_SECRET_KEY || "";
const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://careerai.careerai-intel.workers.dev").replace(/\/$/, "");

const PLAN_CONFIG: Record<
  string,
  { priceEnv: string; fallbackAmountCents: number; interval: "month" | "year"; intervalCount: number; trialDays: number; label: string }
> = {
  monthly: {
    priceEnv: "STRIPE_PRICE_MONTHLY",
    fallbackAmountCents: 2999,
    interval: "month",
    intervalCount: 1,
    trialDays: 7,
    label: "Pro Monthly"
  },
  quarterly: {
    priceEnv: "STRIPE_PRICE_QUARTERLY",
    fallbackAmountCents: 6999,
    interval: "month",
    intervalCount: 3,
    trialDays: 14,
    label: "Pro Quarterly"
  },
  annual: {
    priceEnv: "STRIPE_PRICE_ANNUAL",
    fallbackAmountCents: 14900,
    interval: "year",
    intervalCount: 1,
    trialDays: 14,
    label: "Pro Annual"
  }
};

export async function POST(request: Request) {
  try {
    if (!stripeSecretKey) {
      return NextResponse.json(
        { error: "Stripe is not configured yet (missing STRIPE_SECRET_KEY)." },
        { status: 503 }
      );
    }

    const body = await request.json();
    const planKey = String(body.plan || "annual").toLowerCase();
    const userId = body.userId ? String(body.userId) : "";
    const userEmail = body.email ? String(body.email) : undefined;

    if (!userId) {
      return NextResponse.json(
        { error: "Please sign in or create a free account before starting your trial." },
        { status: 401 }
      );
    }

    const plan = PLAN_CONFIG[planKey] || PLAN_CONFIG.annual;
    const stripe = new Stripe(stripeSecretKey);
    const configuredPriceId = process.env[plan.priceEnv];

    const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "";
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
    let existingCustomerId: string | undefined;

    if (supabaseUrl && serviceKey) {
      const admin = createClient(supabaseUrl, serviceKey);
      const { data: prefs } = await admin
        .from("user_preferences")
        .select("stripe_customer_id")
        .eq("user_id", userId)
        .maybeSingle();
      if (prefs?.stripe_customer_id) {
        existingCustomerId = prefs.stripe_customer_id;
      }
    }

    const lineItem: Stripe.Checkout.SessionCreateParams.LineItem = configuredPriceId
      ? { price: configuredPriceId, quantity: 1 }
      : {
          price_data: {
            currency: "usd",
            product_data: {
              name: `${plan.label} — Verified Jobs & Instant Alerts`,
              description: "Full multi-filter search, instant new-role alerts, and ad-free workspace."
            },
            unit_amount: plan.fallbackAmountCents,
            recurring: {
              interval: plan.interval,
              interval_count: plan.intervalCount
            }
          },
          quantity: 1
        };

    const session = await stripe.checkout.sessions.create({
      mode: "subscription",
      payment_method_collection: "always",
      allow_promotion_codes: true,
      customer: existingCustomerId,
      customer_email: existingCustomerId ? undefined : userEmail,
      client_reference_id: userId,
      line_items: [lineItem],
      subscription_data: {
        trial_period_days: plan.trialDays,
        metadata: {
          user_id: userId,
          plan: planKey
        }
      },
      metadata: {
        user_id: userId,
        plan: planKey
      },
      success_url: `${siteUrl}/search?trial_started=1`,
      cancel_url: `${siteUrl}/pricing?canceled=1`
    });

    return NextResponse.json({ url: session.url });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to initialize Stripe checkout." },
      { status: 500 }
    );
  }
}

