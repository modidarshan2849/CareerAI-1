import type { Metadata } from "next";

const DEFAULT_SITE_URL = "https://careerai.careerai-intel.workers.dev";

export function getSiteUrl(): string {
  const raw =
    process.env.NEXT_PUBLIC_SITE_URL ||
    process.env.SITE_URL ||
    DEFAULT_SITE_URL;
  return raw.trim().replace(/\/+$/, "");
}

export function absoluteUrl(path = "/"): string {
  const base = getSiteUrl();
  if (!path || path === "/") return base;
  return `${base}${path.startsWith("/") ? path : `/${path}`}`;
}

export function cleanPageTitle(rawTitle: string): string {
  return rawTitle
    .replace(/\s*\|\s*CareerAI\s*$/i, "")
    .trim();
}

export function buildRouteMetadata(params: {
  title: string;
  description: string;
  path: string;
  noIndex?: boolean;
}): Metadata {
  const canonicalUrl = absoluteUrl(params.path);
  const title = cleanPageTitle(params.title);
  const isUkRoute = params.path === "/uk" || params.path.startsWith("/uk/");
  const counterpartPath = isUkRoute
    ? params.path === "/uk"
      ? "/"
      : params.path.replace(/^\/uk/, "")
    : params.path === "/"
      ? "/uk"
      : `/uk${params.path}`;

  return {
    title,
    description: params.description,
    alternates: {
      canonical: canonicalUrl,
      languages: {
        "en-GB": absoluteUrl(isUkRoute ? params.path : counterpartPath),
        "en-US": absoluteUrl(isUkRoute ? counterpartPath : params.path),
      },
    },
    openGraph: {
      title: `${title} | CareerAI`,
      description: params.description,
      url: canonicalUrl,
      siteName: "CareerAI",
      locale: isUkRoute ? "en_GB" : "en_US",
      type: "website",
    },
    twitter: {
      card: "summary_large_image",
      title: `${title} | CareerAI`,
      description: params.description,
    },
    ...(params.noIndex
      ? {
          robots: {
            index: false,
            follow: true,
          },
        }
      : {}),
  };
}
