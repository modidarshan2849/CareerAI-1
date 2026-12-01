interface CapacitorConfig {
  appId: string;
  appName: string;
  webDir: string;
  server?: {
    url?: string;
    cleartext?: boolean;
  };
  plugins?: {
    PushNotifications?: {
      presentationOptions?: string[];
    };
  };
}

const config: CapacitorConfig = {
  appId: "com.jobsvault.app",
  appName: "JobsVault",
  webDir: "public",
  server: {
    url: process.env.CAPACITOR_SERVER_URL || "https://careerai.app",
    cleartext: false
  },
  plugins: {
    PushNotifications: {
      presentationOptions: ["badge", "sound", "alert"]
    }
  }
};

export default config;
