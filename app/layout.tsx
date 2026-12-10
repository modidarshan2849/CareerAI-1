import NativeBridgeMount from "@/components/NativeBridgeMount";
import Script from "next/script";
import { LiveJobsListener } from "@/components/LiveJobsListener";
import { PageViewTracker } from "@/components/PageViewTracker";
import type { Metadata, Viewport } from "next";
import { MobileBottomNav } from "@/components/MobileBottomNav";
import { LegalFooter } from "@/components/LegalFooter";
import { SeoHubDirectory } from "@/components/SeoHubDirectory";
import { Plus_Jakarta_Sans, Inter, JetBrains_Mono } from "next/font/google";
import type { ReactNode } from "react";
import "./globals.css";

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["600", "700", "800"],
  variable: "--font-display",
  display: "swap",
});

const inter = Inter({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-sans",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-mono",
  display: "swap",
});

const baseSiteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://careerai.careerai-intel.workers.dev").replace(/\/$/, "");

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  viewportFit: "cover",
  themeColor: "#0F172A",
};

export const metadata: Metadata = {
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "CareerAI",
  },
  metadataBase: new URL(baseSiteUrl),
  verification: {
    google: "aLnQc1o0S6GGa9c6n6Bg5glKbFyAuHY80Ncu58nuyXU",
    other: {
      "msvalidate.01": "451F369CB7A57A7F49D06430021EA5AC",
    },
  },
  title: {
    default: "CareerAI — Skip the Job Board Noise. Apply Directly to Verified Open Roles.",
    template: "%s | CareerAI",
  },
  keywords: ["verified ATS jobs", "AI resume tailor", "data analyst jobs", "software engineer jobs", "US and UK jobs", "visa sponsorship jobs"],
  description:
    "Skip the job board noise. Apply directly to verified open roles across the US and UK with real-time ATS intelligence, profile-fit scoring, and tailored resumes.",
  openGraph: {
    siteName: "CareerAI",
    type: "website",
    locale: "en_US",
    url: baseSiteUrl,
    title: "CareerAI — Skip the Job Board Noise. Apply Directly to Verified Open Roles.",
    description:
      "Skip the job board noise. Apply directly to verified open roles across the US and UK with real-time ATS intelligence, profile-fit scoring, and tailored resumes.",
  },
  twitter: {
    card: "summary_large_image",
    title: "CareerAI — Skip the Job Board Noise. Apply Directly to Verified Open Roles.",
    description:
      "Skip the job board noise. Apply directly to verified open roles across the US and UK with real-time ATS intelligence, profile-fit scoring, and tailored resumes.",
  },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="en"
      className={`${plusJakarta.variable} ${inter.variable} ${jetbrainsMono.variable}`}
    >
      <body className="font-sans bg-[#F1F5F9] text-slate-900 antialiased selection:bg-indigo-600 selection:text-white">
        <NativeBridgeMount />
        {children}
        <div className="mx-auto max-w-[1480px] px-4 sm:px-6 pb-24 md:pb-10">
          <SeoHubDirectory />
          <LegalFooter />
        </div>
        <MobileBottomNav />
        <LiveJobsListener />
        <PageViewTracker />
        {process.env.NEXT_PUBLIC_ADSENSE_CLIENT_ID ? (
          <Script
            id="google-adsense-init"
            async
            strategy="afterInteractive"
            src={`https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${process.env.NEXT_PUBLIC_ADSENSE_CLIENT_ID}`}
            crossOrigin="anonymous"
          />
        ) : null}
      </body>
    </html>
  );
}
