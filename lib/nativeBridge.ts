import { Capacitor } from "@capacitor/core";
import { Browser } from "@capacitor/browser";
import { Haptics, ImpactStyle } from "@capacitor/haptics";

const INTERNAL_HOSTS = new Set([
  "careerai.careerai-intel.workers.dev",
  "localhost",
  "127.0.0.1",
]);

export function isNativeApp(): boolean {
  try {
    return typeof window !== "undefined" && Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export async function triggerNativeHaptic(style: "light" | "medium" = "light"): Promise<void> {
  if (!isNativeApp()) return;
  try {
    await Haptics.impact({
      style: style === "medium" ? ImpactStyle.Medium : ImpactStyle.Light,
    });
  } catch {}
}

export async function openExternalNativeUrl(url: string): Promise<boolean> {
  if (!isNativeApp()) return false;
  try {
    await triggerNativeHaptic("medium");
    await Browser.open({ url, presentationStyle: "popover" });
    return true;
  } catch {
    return false;
  }
}

export function installNativeClickInterceptor(): () => void {
  if (typeof document === "undefined") return () => {};

  const onClick = (e: MouseEvent) => {
    if (!isNativeApp()) return;
    const target = e.target as HTMLElement | null;
    if (!target) return;

    const anchor = target.closest("a[href]") as HTMLAnchorElement | null;
    if (anchor) {
      const rawHref = anchor.getAttribute("href") || "";
      if (/^https?:\/\//i.test(rawHref)) {
        try {
          const parsed = new URL(rawHref);
          if (!INTERNAL_HOSTS.has(parsed.hostname)) {
            e.preventDefault();
            e.stopPropagation();
            void openExternalNativeUrl(rawHref);
            return;
          }
        } catch {}
      }
    }

    const btn = target.closest("button");
    if (btn) {
      const label = (btn.textContent || "").trim();
      if (/apply|mark applied|save|tailor/i.test(label)) {
        void triggerNativeHaptic("light");
      }
    }
  };

  document.addEventListener("click", onClick, true);
  return () => document.removeEventListener("click", onClick, true);
}
