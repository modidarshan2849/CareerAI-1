import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  const baseUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://careerai.careerai-intel.workers.dev").replace(/\/$/, "");

  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/", "/jobs/", "/companies/", "/roles/", "/locations/", "/salaries/", "/skills/", "/visa/", "/guides/", "/courses", "/about", "/privacy", "/terms", "/llms.txt"],
        disallow: ["/admin", "/api/", "/dashboard", "/preferences", "/profile/", "/applications", "/login", "/register", "/reset-password", "/forgot-password", "/*?q=*", "/*?page=*", "/*?sort=*"],
      },
      {
        userAgent: ["OAI-SearchBot", "ChatGPT-User", "PerplexityBot", "ClaudeBot", "Google-Extended", "Applebot"],
        allow: ["/", "/jobs/", "/companies/", "/roles/", "/locations/", "/salaries/", "/llms.txt"],
        disallow: ["/admin", "/api/", "/dashboard", "/preferences"],
      },
    ],
    sitemap: `${baseUrl}/sitemap.xml`,
  };
}
