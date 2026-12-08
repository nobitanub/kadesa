import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/empty-state";

/**
 * S18 — Pengaturan (KERANGKA Gate 2).
 * Pengaturan lengkap (workspace, keamanan, tampilan, transfer kepemilikan)
 * masuk Gate 2/3. Yang sudah diputuskan di sini:
 *  - S21 Manajemen modul: Governance tampil "tersedia/terkunci"
 *    (UX_SPEC §4) — pasca-MVP, opt-in eksplisit owner, BUKAN bagian MVP.
 *  - S20 Profil publik: ditunda pasca-MVP.
 */
export default function SettingsPage() {
  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-2xl font-bold text-navy">Pengaturan</h1>
        <p className="text-sm text-ink-muted">
          Pengaturan workspace, keamanan, dan modul.
        </p>
      </header>

      <Card>
        <CardHeader>
          <CardTitle>Modul</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex items-center justify-between gap-3 rounded-lg border border-line p-4">
            <div>
              <p className="font-semibold text-navy">Calon</p>
              <p className="text-sm text-ink-muted">
                Modul aktif — agenda, tugas, program, dokumen, laporan.
              </p>
            </div>
            <Badge variant="success">Aktif</Badge>
          </div>
          <div className="flex items-center justify-between gap-3 rounded-lg border border-line p-4">
            <div>
              <p className="font-semibold text-navy">Kepala Desa (Governance)</p>
              <p className="text-sm text-ink-muted">
                Tersedia pasca-MVP. Aktivasi hanya oleh pemilik workspace,
                dengan verifikasi dan kontrak terpisah — tidak otomatis dari
                hasil pemilu, dan tidak mengubah data Calon.
              </p>
            </div>
            <Badge variant="secondary">Terkunci</Badge>
          </div>
        </CardContent>
      </Card>

      <EmptyState
        title="Pengaturan lengkap menyusul"
        description="Pengaturan workspace, keamanan (termasuk MFA pemilik/admin), dan transfer kepemilikan dibangun di Gate 2/3."
      />
    </div>
  );
}
