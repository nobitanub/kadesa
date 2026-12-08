import Link from "next/link";
import { CheckCircle2 } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Indikator wizard 3 langkah (F2): 1 Workspace → 2 Profil → 3 Langganan.
 * Dipakai di /workspace/setup, /profil, /billing/paket sampai entitlement aktif.
 */
export function SetupProgress({
  current,
  hasEntitlement,
}: {
  current: 1 | 2 | 3;
  hasEntitlement: boolean;
}) {
  const steps = [
    { n: 1, title: "Workspace", href: "/workspace/setup", done: true },
    { n: 2, title: "Profil", href: "/profil", done: current >= 3 || hasEntitlement },
    { n: 3, title: "Langganan", href: "/billing/paket", done: hasEntitlement },
  ];
  return (
    <ol className="flex flex-wrap items-center gap-2" aria-label="Langkah setup">
      {steps.map((s, i) => (
        <li key={s.n} className="flex items-center gap-2">
          {i > 0 ? <span aria-hidden className="h-px w-6 bg-line" /> : null}
          <Link
            href={s.href}
            aria-current={s.n === current ? "step" : undefined}
            className={cn(
              "flex min-h-11 items-center gap-2 rounded-full border px-3 py-1 text-sm",
              s.n === current
                ? "border-action bg-action/10 font-semibold text-action"
                : "border-line bg-surface text-ink-muted",
            )}
          >
            {s.done ? (
              <CheckCircle2 className="h-4 w-4 text-success" aria-hidden />
            ) : (
              <span aria-hidden className="flex h-5 w-5 items-center justify-center rounded-full bg-navy-100 text-xs font-bold">
                {s.n}
              </span>
            )}
            {s.title}
          </Link>
        </li>
      ))}
    </ol>
  );
}
