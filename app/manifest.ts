import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "CareerAI — Verified Jobs & AI Career Copilot",
    short_name: "CareerAI",
    description: "Verified enterprise job discovery, normalized salary filtering, and AI-assisted resume & interview preparation.",
    start_url: "/",
    display: "standalone",
    background_color: "#0f172a",
    theme_color: "#4f46e5",
    icons: [
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "any",
      },
    ],
  };
}
