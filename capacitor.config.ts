import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.careerai.hub",
  appName: "CareerAI",
  webDir: "public",
  server: {
    url: "https://careerai.careerai-intel.workers.dev/dashboard",
    cleartext: false,
    allowNavigation: [
      "careerai.careerai-intel.workers.dev",
      "*.supabase.co",
      "accounts.google.com",
    ],
  },
  ios: {
    contentInset: "automatic",
    scrollEnabled: true,
    backgroundColor: "#0F172A",
  },
  android: {
    backgroundColor: "#0F172A",
    allowMixedContent: false,
  },
  plugins: {
    StatusBar: {
      style: "DARK",
      backgroundColor: "#0F172A",
    },
  },
};

export default config;
