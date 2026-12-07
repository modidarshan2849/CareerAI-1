import { NextResponse } from "next/server";
import Stripe from "stripe";
import { createClient } from "@supabase/supabase-js";

const stripeSecretKey = process.env.STRIPE_SECRET_KEY || "";
const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://careerai.careerai-intel.workers.dev").replace(/\/$/, "");

export async function POST(request: Request) {
  try {
    if (!stripeSecretKey) {
      return NextResponse.json({ error: "Stripe not configured." }, { status: 503 });
    }
    const { userId } = await request.json();
    if (!userId) {
      return NextResponse.json({ error: "Authentication required." }, { status: 401 });
    }

    const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "";
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
    const admin = createClient(supabaseUrl, serviceKey);

    const { data: prefs } = await admin
      .from("user_preferences")
      .select("stripe_customer_id")
      .eq("user_id", userId)
      .maybeSingle();

    if (!prefs?.stripe_customer_id) {
      return NextResponse.json({ error: "No active billing profile found." }, { status: 404 });
    }

    const stripe = new Stripe(stripeSecretKey);
    const portalSession = await stripe.billingPortal.sessions.create({
      customer: prefs.stripe_customer_id,
      return_url: `${siteUrl}/pricing`
    });

    return NextResponse.json({ url: portalSession.url });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || "Failed to open billing portal." }, { status: 500 });
  }
}

