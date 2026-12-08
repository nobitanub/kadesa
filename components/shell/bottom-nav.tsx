"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  CalendarDays,
  ClipboardList,
  FolderKanban,
  LayoutDashboard,
  MoreHorizontal,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { LainnyaSheet } from "./lainnya-sheet";

/**
 * Bottom nav mobile — 5 item UX_SPEC §2 (G1-R14):
 * Beranda / Agenda / Tugas / Program / Lainnya.
 * "Lainnya" membuka sheet (bukan langsung /pengaturan).
 */
const ITEMS = [
  { href: "/dashboard", label: "Beranda", icon: LayoutDashboard },
  { href: "/agenda", label: "Agenda", icon: CalendarDays },
  { href: "/tugas", label: "Tugas", icon: ClipboardList },
  { href: "/program", label: "Program", icon: FolderKanban },
];

export function BottomNav({ workspaceId }: { workspaceId?: string }) {
  const pathname = usePathname();
  const [sheetOpen, setSheetOpen] = useState(false);
  return (
    <>
      <nav
        aria-label="Navigasi utama"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface md:hidden"
      >
        <ul className="grid grid-cols-5">
          {ITEMS.map((item) => {
            const active =
              pathname === item.href ||
              (item.href !== "/dashboard" && pathname.startsWith(item.href));
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex min-h-11 flex-col items-center justify-center gap-0.5 py-2 text-[11px]",
                    active ? "font-semibold text-action" : "text-ink-muted",
                  )}
                >
                  <item.icon className="h-5 w-5" aria-hidden />
                  {item.label}
                </Link>
              </li>
            );
          })}
          <li>
            <button
              type="button"
              onClick={() => setSheetOpen(true)}
              aria-expanded={sheetOpen}
              aria-label="Menu lainnya"
              className="flex min-h-11 w-full flex-col items-center justify-center gap-0.5 py-2 text-[11px] text-ink-muted"
            >
              <MoreHorizontal className="h-5 w-5" aria-hidden />
              Lainnya
            </button>
          </li>
        </ul>
      </nav>
      <LainnyaSheet open={sheetOpen} onClose={() => setSheetOpen(false)} workspaceId={workspaceId} />
    </>
  );
}
