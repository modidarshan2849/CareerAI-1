import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  const baseUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://careerai.careerai-intel.workers.dev").replace(/\/$/, "");
  const publicAllow = [
    "/",
    "/uk",
    "/uk/",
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
    "/llms-full.txt",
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
          "GPTBot",
          "PerplexityBot",
          "Perplexity-User",
          "ClaudeBot",
          "Claude-Web",
          "Claude-SearchBot",
          "Claude-User",
          "anthropic-ai",
          "Google-Extended",
          "Google-CloudVertexBot",
          "Gemini-Deep-Research",
          "Amazonbot",
          "Meta-ExternalAgent",
          "DuckAssistBot",
        ],
        allow: publicAllow,
        disallow: ["/admin", "/api/", "/dashboard", "/preferences", "/profile/", "/applications"],
      },
    ],
    sitemap: `${baseUrl}/sitemap.xml`,
  };
}
