import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

/**
 * Panduan setup 3 langkah (G1-R16 / ADR 0005):
 * produksi mulai kosong + empty state + panduan ini. Tanpa mode demo.
 * Langkah diadopsi dari pola Space ("Tetap Semangat!" → dialog panduan).
 */
const STEPS = [
  {
    n: 1,
    title: "Buat program pertama",
    description:
      "Tulis program kerja utama Anda — mis. perbaikan jalan atau posyandu keliling.",
    href: "/program",
    cta: "Lihat Program",
  },
  {
    n: 2,
    title: "Jadwalkan agenda",
    description:
      "Catat musyawarah dan kunjungan lapangan beserta waktu, lokasi, dan PIC-nya.",
    href: "/agenda",
    cta: "Lihat Agenda",
  },
  {
    n: 3,
    title: "Undang tim inti",
    description:
      "Undang koordinator dan anggota tim agar tugas bisa dibagikan dan dilacak.",
    href: "/tim",
    cta: "Lihat Tim",
  },
];

export function SetupGuide() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Semangat Membangun Desa!</CardTitle>
      </CardHeader>
      <CardContent>
        <ol className="space-y-4">
          {STEPS.map((step) => (
            <li key={step.n} className="flex gap-3">
              <span
                aria-hidden
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-navy text-sm font-bold text-white"
              >
                {step.n}
              </span>
              <div className="min-w-0">
                <p className="font-semibold text-navy">{step.title}</p>
                <p className="text-sm text-ink-muted">{step.description}</p>
                <Button asChild variant="link" size="sm" className="h-auto min-h-11 px-0">
                  <Link href={step.href}>{step.cta} →</Link>
                </Button>
              </div>
            </li>
          ))}
        </ol>
      </CardContent>
    </Card>
  );
}
