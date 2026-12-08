"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  CalendarDays,
  ClipboardList,
  FileText,
  FolderKanban,
  LayoutDashboard,
  Settings,
  Users,
  BarChart3,
  UserRound,
  ScrollText,
  Bell,
  CreditCard,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Sidebar desktop — menu Modul Calon (F1, urutan arsitek §3.6).
 * Menu Operator hanya bila isPlatformOperator. Governance tidak masuk
 * sidebar (dorman).
 */
const ITEMS = [
  { href: "/dashboard", label: "Beranda", icon: LayoutDashboard },
  { href: "/profil", label: "Profil Calon", icon: UserRound },
  { href: "/visi-misi", label: "Visi & Misi", icon: ScrollText },
  { href: "/program", label: "Program", icon: FolderKanban },
  { href: "/agenda", label: "Agenda", icon: CalendarDays },
  { href: "/tugas", label: "Tugas", icon: ClipboardList },
  { href: "/dokumen", label: "Dokumen", icon: FileText },
  { href: "/tim", label: "Tim", icon: Users },
  { href: "/laporan", label: "Laporan", icon: BarChart3 },
  { href: "/notifikasi", label: "Notifikasi", icon: Bell },
  { href: "/billing", label: "Langganan", icon: CreditCard },
  { href: "/sinkronisasi", label: "Sinkronisasi", icon: RefreshCw },
  { href: "/pengaturan", label: "Pengaturan", icon: Settings },
];

const OPERATOR_ITEMS = [
  { href: "/operator/verifikasi", label: "Verifikasi Pembayaran", icon: ShieldCheck },
];

export function Sidebar({ isPlatformOperator = false }: { isPlatformOperator?: boolean }) {
  const pathname = usePathname();
  const all = isPlatformOperator ? [...ITEMS, ...OPERATOR_ITEMS] : ITEMS;
  return (
    <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col bg-navy text-white md:flex">
      <div className="flex items-center gap-2 px-5 py-5">
        <span
          aria-hidden
          className="flex h-9 w-9 items-center justify-center rounded-lg bg-white/10 text-sm font-bold"
        >
          K
        </span>
        <div>
          <p className="text-base font-bold tracking-wide">KADESA</p>
          <p className="text-[11px] text-white/60">Calon Kepala Desa</p>
        </div>
      </div>
      <nav aria-label="Navigasi utama" className="flex-1 px-3">
        <ul className="space-y-1">
          {all.map((item) => {
            const active =
              pathname === item.href ||
              (item.href !== "/dashboard" && pathname.startsWith(item.href));
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm transition-colors",
                    active
                      ? "bg-action font-semibold text-white"
                      : "text-white/80 hover:bg-white/10 hover:text-white",
                  )}
                >
                  <item.icon className="h-5 w-5" aria-hidden />
                  {item.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
      <p className="px-5 pb-5 text-[11px] leading-relaxed text-white/50">
        Bersama Membangun Desa Lebih Baik
      </p>
    </aside>
  );
}
