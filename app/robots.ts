import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  const baseUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://careerai.careerai-intel.workers.dev").replace(/\/$/, "");
  const publicAllow = [
    "/",
    "/jobs/",
    "/companies/",
    "/roles/",
    "/locations/",
    "/salaries/",
    "/skills/",
    "/visa/",
    "/guides/",
    "/courses",
    "/about",
    "/privacy",
    "/terms",
    "/llms.txt",
  ];
  const privateDisallow = [
    "/admin",
    "/api/",
    "/dashboard",
    "/preferences",
    "/profile/",
    "/applications",
    "/login",
    "/register",
    "/reset-password",
    "/forgot-password",
    "/*?q=*",
    "/*?page=*",
    "/*?sort=*",
  ];

  return {
    rules: [
      {
        userAgent: "*",
        allow: publicAllow,
        disallow: privateDisallow,
      },
      {
        userAgent: ["Googlebot", "Bingbot", "Applebot"],
        allow: publicAllow,
        disallow: privateDisallow,
      },
      {
        userAgent: [
          "OAI-SearchBot",
          "ChatGPT-User",
          "PerplexityBot",
          "Perplexity-User",
          "ClaudeBot",
          "Claude-SearchBot",
          "Claude-User",
          "Google-Extended",
        ],
        allow: ["/", "/jobs/", "/companies/", "/roles/", "/locations/", "/salaries/", "/llms.txt"],
        disallow: ["/admin", "/api/", "/dashboard", "/preferences", "/profile/", "/applications"],
      },
    ],
    sitemap: `${baseUrl}/sitemap.xml`,
  };
}
