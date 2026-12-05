import type { MetadataRoute } from "next";
import { getSiteUrl } from "@/lib/seo";

export default function robots(): MetadataRoute.Robots {
  const baseUrl = getSiteUrl();
  const allowPaths = [
    "/",
    "/jobs/",
    "/companies/",
    "/roles/",
    "/locations/",
    "/salaries/",
    "/skills/",
    "/visa/",
    "/guides/",
    "/search",
    "/pricing",
    "/about",
    "/privacy",
    "/terms",
    "/llms.txt",
  ];
  const disallowPaths = ["/api/", "/dashboard", "/admin/", "/auth/", "/matches/"];

  return {
    rules: [
      { userAgent: "*", allow: allowPaths, disallow: disallowPaths },
      { userAgent: "OAI-SearchBot", allow: allowPaths, disallow: disallowPaths },
      { userAgent: "ChatGPT-User", allow: allowPaths, disallow: disallowPaths },
      { userAgent: "PerplexityBot", allow: allowPaths, disallow: disallowPaths },
      { userAgent: "ClaudeBot", allow: allowPaths, disallow: disallowPaths },
      { userAgent: "Google-Extended", allow: allowPaths, disallow: disallowPaths },
      { userAgent: "Applebot", allow: allowPaths, disallow: disallowPaths },
      { userAgent: "Bravebot", allow: allowPaths, disallow: disallowPaths },
    ],
    sitemap: `${baseUrl}/sitemap.xml`,
    host: baseUrl,
  };
}
