import { headers } from "next/headers";
import PricingClient from "./PricingClient";

export const dynamic = "force-dynamic";

export default async function PricingPage() {
  const hdrs = await headers();
  const country = (
    hdrs.get("x-user-country") ||
    hdrs.get("cf-ipcountry") ||
    hdrs.get("x-vercel-ip-country") ||
    ""
  ).toUpperCase();
  const acceptLang = (hdrs.get("accept-language") || "").toLowerCase();
  const isUkDefault = country === "GB" || country === "UK" || acceptLang.includes("en-gb");

  return <PricingClient initialCurrency={isUkDefault ? "GBP" : "USD"} detectedCountry={country || (isUkDefault ? "GB" : "US")} />;
}
