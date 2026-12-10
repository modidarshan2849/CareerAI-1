"use client";

import { useEffect } from "react";
import { installNativeClickInterceptor } from "@/lib/nativeBridge";

export default function NativeBridgeMount() {
  useEffect(() => installNativeClickInterceptor(), []);
  return null;
}
