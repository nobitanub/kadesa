"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { updateWorkspaceSettings, transferWorkspaceOwnership } from "@/modules/workspace/actions";
import { resetPassword, enableMfa, verifyMfa, disableMfa, revokeAllSessions } from "@/lib/auth/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Modal } from "@/components/ui/modal";

/**
 * S18 — Pengaturan lengkap: workspace, keamanan (ubah kata sandi, MFA TOTP,
 * cabut semua sesi), tampilan (catatan jujur — tanpa sakelar palsu),
 * transfer kepemilikan (Owner saja, konfirmasi + dampak), modul (S21:
 * Calon Aktif / Governance Terkunci).
 */
export function SettingsForms({
  workspaceId,
  workspace,
  members,
  modules,
  isOwner,
  canManageWorkspace,
}: {
  workspaceId: string;
  workspace: { name: string; desa: string | null; timezone: string };
  members: { userId: string; displayName: string | null; role: string }[];
  modules: { id: string; name: string; description: string; status: string }[];
  isOwner: boolean;
  canManageWorkspace: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [name, setName] = useState(workspace.name);
  const [desa, setDesa] = useState(workspace.desa ?? "");
  const [timezone, setTimezone] = useState(workspace.timezone);
  const [password, setPassword] = useState("");
  const [passwordConfirm, setPasswordConfirm] = useState("");
  const [mfaUri, setMfaUri] = useState<string | null>(null);
  const [mfaCode, setMfaCode] = useState("");
  const [newOwnerId, setNewOwnerId] = useState("");
  const [confirmTransfer, setConfirmTransfer] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const act = (fn: () => Promise<{ ok: boolean; error?: { message: string } }>, okText: string) => {
    setError(null);
    setMessage(null);
    startTransition(async () => {
      const r = await fn();
      if (r.ok) {
        setMessage(okText);
        router.refresh();
      } else setError(r.error?.message ?? "Terjadi kesalahan.");
    });
  };

  const saveWorkspace = () => {
    if (name.trim().length < 3 || name.trim().length > 80) {
      setError("Nama workspace harus 3–80 karakter.");
      return;
    }
    if (desa.trim().length < 1) {
      setError("Nama desa wajib diisi.");
      return;
    }
    act(
      () => updateWorkspaceSettings(workspaceId, { name: name.trim(), village_name: desa.trim(), timezone: timezone.trim() || "Asia/Jakarta" }),
      "Pengaturan workspace disimpan.",
    );
  };

  const changePassword = () => {
    if (password.length < 8 || !/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
      setError("Kata sandi minimal 8 karakter dan mengandung huruf + angka.");
      return;
    }
    if (password !== passwordConfirm) {
      setError("Konfirmasi kata sandi tidak cocok.");
      return;
    }
    act(() => resetPassword({ password, confirmPassword: passwordConfirm }), "Kata sandi diubah. Anda tetap masuk di perangkat ini.");
    setPassword("");
    setPasswordConfirm("");
  };

  const startMfa = () => {
    startTransition(async () => {
      const r = await enableMfa();
      if (r.ok) setMfaUri(r.data.totpUri);
      else setError(r.error.message);
    });
  };

  const verifyMfaCode = () => {
    if (!/^\d{6}$/.test(mfaCode)) {
      setError("Kode MFA harus 6 digit.");
      return;
    }
    startTransition(async () => {
      const r = await verifyMfa({ code: mfaCode });
      if (r.ok) {
        setMfaUri(null);
        setMessage("MFA diaktifkan.");
        router.refresh();
      } else setError(r.error.message);
    });
  };

  // S-09: nonaktifkan MFA wajib kode TOTP saat itu (sesi harus AAL2).
  const disableMfaCode = () => {
    if (!/^\d{6}$/.test(mfaCode)) {
      setError("Masukkan kode 6 digit dari aplikasi authenticator untuk menonaktifkan MFA.");
      return;
    }
    act(() => disableMfa({ code: mfaCode }), "MFA dinonaktifkan.");
    setMfaCode("");
  };

  return (
    <div className="space-y-5">
      {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
      {message ? <p role="status" className="text-sm text-success">{message}</p> : null}

      <Card>
        <CardHeader>
          <CardTitle>Workspace</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="ws-name">Nama workspace</Label>
              <Input id="ws-name" value={name} onChange={(e) => setName(e.target.value)} disabled={!canManageWorkspace} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ws-desa">Desa</Label>
              <Input id="ws-desa" value={desa} onChange={(e) => setDesa(e.target.value)} disabled={!canManageWorkspace} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ws-tz">Zona waktu</Label>
              <select id="ws-tz" value={timezone} onChange={(e) => setTimezone(e.target.value)} disabled={!canManageWorkspace} className="flex h-11 w-full rounded-md border border-input bg-surface px-3 py-2 text-sm shadow-sm">
                <option value="Asia/Jakarta">Asia/Jakarta (WIB)</option>
                <option value="Asia/Makassar">Asia/Makassar (WITA)</option>
                <option value="Asia/Jayapura">Asia/Jayapura (WIT)</option>
              </select>
            </div>
          </div>
          {canManageWorkspace ? (
            <Button type="button" onClick={saveWorkspace} disabled={pending}>Simpan pengaturan workspace</Button>
          ) : (
            <p className="text-sm text-ink-muted">Hanya Pemilik/Admin yang bisa mengubah pengaturan workspace.</p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Keamanan</CardTitle>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="space-y-3">
            <p className="font-semibold text-navy">Ubah kata sandi</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="new-password">Kata sandi baru (min 8 karakter, huruf + angka)</Label>
                <Input id="new-password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="new-password-confirm">Konfirmasi kata sandi baru</Label>
                <Input id="new-password-confirm" type="password" value={passwordConfirm} onChange={(e) => setPasswordConfirm(e.target.value)} autoComplete="new-password" />
              </div>
            </div>
            <Button type="button" onClick={changePassword} disabled={pending || !password}>Ubah kata sandi</Button>
          </div>
          <div className="space-y-3 border-t border-line pt-4">
            <p className="font-semibold text-navy">Autentikasi dua faktor (MFA TOTP)</p>
            {mfaUri ? (
              <div className="space-y-3">
                <p className="text-sm text-ink-muted">
                  Pindai kode ini ke aplikasi authenticator Anda (atau salin tautan di bawah), lalu masukkan kode 6 digit untuk mengaktifkan.
                </p>
                <p className="break-all rounded bg-navy-50 p-3 font-mono text-xs text-navy">{mfaUri}</p>
                <div className="flex flex-wrap gap-2">
                  <Input value={mfaCode} onChange={(e) => setMfaCode(e.target.value)} placeholder="Kode 6 digit" inputMode="numeric" className="w-44" aria-label="Kode MFA 6 digit" />
                  <Button type="button" onClick={verifyMfaCode} disabled={pending}>Aktifkan MFA</Button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="outline" onClick={startMfa} disabled={pending}>Mulai enrollment MFA</Button>
                </div>
                <p className="text-sm text-ink-muted">
                  Untuk menonaktifkan MFA, masukkan kode 6 digit dari aplikasi authenticator Anda saat ini (sesi harus sudah MFA).
                </p>
                <div className="flex flex-wrap gap-2">
                  <Input value={mfaCode} onChange={(e) => setMfaCode(e.target.value)} placeholder="Kode 6 digit" inputMode="numeric" className="w-44" aria-label="Kode MFA 6 digit untuk menonaktifkan" />
                  <Button type="button" variant="outline" onClick={disableMfaCode} disabled={pending}>
                    Nonaktifkan MFA
                  </Button>
                </div>
              </div>
            )}
            <p className="text-xs text-ink-muted">Operator platform wajib memakai MFA (AAL2) saat memverifikasi pembayaran.</p>
          </div>
          <div className="space-y-3 border-t border-line pt-4">
            <p className="font-semibold text-navy">Sesi</p>
            <p className="text-sm text-ink-muted">
              Cabut semua sesi Anda di semua perangkat. Salinan lokal di perangkat lain dihapus saat pemiliknya masuk kembali.
            </p>
            <Button type="button" variant="outline" onClick={() => act(() => revokeAllSessions(), "Semua sesi dicabut.")} disabled={pending}>
              Cabut semua sesi saya
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Tampilan</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-ink-muted">
            Aplikasi memakai tema terang dengan font sistem. Belum ada pengaturan tema gelap/terang
            di versi ini — tampilan mengikuti tema bawaan aplikasi.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Modul</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {modules.map((m) => (
            <div key={m.id} className="flex items-center justify-between gap-3 rounded-lg border border-line p-4">
              <div>
                <p className="font-semibold text-navy">{m.name}</p>
                <p className="text-sm text-ink-muted">{m.description}</p>
              </div>
              <Badge variant={m.status === "active" ? "success" : "secondary"}>
                {m.status === "active" ? "Aktif" : "Terkunci"}
              </Badge>
            </div>
          ))}
          <p className="text-sm text-ink-muted">
            Modul Kepala Desa (Governance) tersedia pasca-MVP. Aktivasi hanya oleh pemilik workspace,
            dengan verifikasi dan kontrak terpisah.
          </p>
        </CardContent>
      </Card>

      {isOwner ? (
        <Card>
          <CardHeader>
            <CardTitle>Transfer kepemilikan</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-sm text-ink-muted">
              Kepemilikan workspace (termasuk langganan) pindah ke anggota aktif lain. Anda menjadi
              Admin setelah transfer. Tindakan ini dicatat di audit log.
            </p>
            <div className="flex flex-wrap gap-2">
              <select
                value={newOwnerId}
                onChange={(e) => setNewOwnerId(e.target.value)}
                aria-label="Pemilik baru"
                className="flex h-11 rounded-md border border-input bg-surface px-3 py-2 text-sm shadow-sm"
              >
                <option value="">— Pilih anggota aktif —</option>
                {members.filter((m) => m.role !== "owner").map((m) => (
                  <option key={m.userId} value={m.userId}>{m.displayName ?? m.userId} ({m.role})</option>
                ))}
              </select>
              <Button type="button" variant="destructive" disabled={!newOwnerId} onClick={() => setConfirmTransfer(true)}>
                Transfer kepemilikan
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : null}

      <Modal title="Transfer kepemilikan workspace?" open={confirmTransfer} onClose={() => setConfirmTransfer(false)}>
        <p className="text-sm text-ink">
          Kepemilikan dan langganan workspace pindah ke anggota yang dipilih. Anda tidak lagi
          menjadi Pemilik (menjadi Admin) dan tidak bisa membatalkan transfer ini sendiri.
          Pastikan anggota tersebut siap menerima tanggung jawab pembayaran.
        </p>
        <div className="mt-4 flex gap-2">
          <Button
            type="button"
            variant="destructive"
            onClick={() => {
              setConfirmTransfer(false);
              act(
                () => transferWorkspaceOwnership(workspaceId, { new_owner_user_id: newOwnerId, confirm: true }),
                "Kepemilikan workspace dipindahkan.",
              );
            }}
          >
            Ya, pindahkan kepemilikan
          </Button>
          <Button type="button" variant="outline" onClick={() => setConfirmTransfer(false)}>Batal</Button>
        </div>
      </Modal>
    </div>
  );
}
