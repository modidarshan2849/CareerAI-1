"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

const NAV_ITEMS = [
  { href: "/dashboard", label: "Jobs", icon: "◈" },
  { href: "/search", label: "Search", icon: "⌕" },
  { href: "/preferences", label: "Prefs", icon: "⚙" },
  { href: "/applications", label: "History", icon: "✓" },
  { href: "/profile", label: "Profile", icon: "◉" },
];

export function MobileBottomNav() {
  const pathname = usePathname() || "";
  if (pathname.startsWith("/admin") || pathname.startsWith("/login") || pathname.startsWith("/register") || pathname.startsWith("/apply/")) {
    return null;
  }

  return (
    <nav
      aria-label="Mobile navigation"
      className="md:hidden fixed bottom-0 inset-x-0 z-40 border-t border-slate-200 bg-white/95 backdrop-blur-md shadow-[0_-4px_16px_rgba(15,23,42,0.06)] pb-[env(safe-area-inset-bottom)]"
    >
      <div className="grid grid-cols-5 h-14">
        {NAV_ITEMS.map((item) => {
          const active = pathname === item.href || (item.href !== "/" && pathname.startsWith(item.href));
          return (
            <Link
              key={item.href}
              href={item.href}
              prefetch={false}
              className={
                "flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition-colors " +
                (active ? "text-indigo-600" : "text-slate-500 hover:text-slate-900")
              }
            >
              <span className="text-sm leading-none" aria-hidden="true">{item.icon}</span>
              <span>{item.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
