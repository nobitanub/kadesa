"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  inviteMember,
  resendInvitation,
  revokeInvitation,
  updateMemberRole,
  suspendMember,
  reactivateMember,
} from "@/modules/workspace/actions";
import { ROLE_LABELS, type Role } from "@/lib/permissions/roles";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Modal } from "@/components/ui/modal";
import { formatTanggal } from "@/lib/utils";

export interface MemberRow {
  userId: string;
  role: Role;
  status: string;
  billingAccess: boolean;
  displayName: string | null;
}

export interface InvitationRow {
  id: string;
  email: string;
  role: string;
  status: string;
  emailStatus: string;
  emailSentAt: string | null;
  emailAttempts: number;
  expiresAt: string;
}

/**
 * S14 — Tim + undangan nyata. Status pengiriman email terlihat
 * (Terkirim/Gagal/Menunggu) + kirim ulang. Nonaktifkan wajib alih tugas
 * aktif. Owner tidak bisa diubah perannya atau dinonaktifkan.
 */
export function TeamManager({
  workspaceId,
  members,
  invitations,
  currentUserId,
}: {
  workspaceId: string;
  members: MemberRow[];
  invitations: InvitationRow[];
  currentUserId: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"editor" | "coordinator" | "member" | "auditor">("member");
  const [error, setError] = useState<string | null>(null);
  const [okMsg, setOkMsg] = useState<string | null>(null);
  const [suspendTarget, setSuspendTarget] = useState<MemberRow | null>(null);
  const [reassignTo, setReassignTo] = useState("");

  const act = (fn: () => Promise<{ ok: boolean; error?: { message: string } }>, okText: string) => {
    setError(null);
    setOkMsg(null);
    startTransition(async () => {
      const r = await fn();
      if (r.ok) {
        setOkMsg(okText);
        router.refresh();
      } else setError(r.error?.message ?? "Terjadi kesalahan.");
    });
  };

  const invite = () => {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setError("Masukkan alamat email yang valid.");
      return;
    }
    act(() => inviteMember(workspaceId, { email: email.trim(), role }), "Undangan dikirim (atau dijadwalkan). Periksa status pengiriman di bawah.");
    setEmail("");
  };

  const activeMembers = members.filter((m) => m.status === "active");

  return (
    <div className="space-y-5">
      <p className="text-sm text-ink-muted">{members.length} anggota</p>
      <Card>
        <CardHeader>
          <CardTitle>Anggota tim</CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="divide-y divide-line">
            {members.map((m) => (
              <li key={m.userId} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="font-semibold text-navy">{m.displayName ?? "Anggota"}</p>
                  <p className="text-sm text-ink-muted">
                    {ROLE_LABELS[m.role]} · {m.status === "active" ? "Aktif" : m.status}
                    {m.userId === currentUserId ? " · Anda" : ""}
                  </p>
                </div>
                {m.role !== "owner" ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label={`Ubah peran ${m.displayName ?? "anggota"}`}
                      value={m.role}
                      disabled={pending}
                      onChange={(e) =>
                        act(
                          () => updateMemberRole(workspaceId, { member_user_id: m.userId, role: e.target.value as "admin" | "editor" | "coordinator" | "member" | "auditor" }),
                          "Peran diubah.",
                        )
                      }
                      className="flex h-11 rounded-md border border-input bg-surface px-2 py-1 text-sm shadow-sm"
                    >
                      {(["admin", "editor", "coordinator", "member", "auditor"] as const).map((r) => (
                        <option key={r} value={r}>{ROLE_LABELS[r]}</option>
                      ))}
                    </select>
                    {m.status === "active" ? (
                      <Button type="button" size="sm" variant="outline" onClick={() => { setSuspendTarget(m); setReassignTo(""); }}>
                        Nonaktifkan
                      </Button>
                    ) : (
                      <Button type="button" size="sm" variant="outline" onClick={() => act(() => reactivateMember(workspaceId, { member_user_id: m.userId }), "Anggota diaktifkan kembali.")}>
                        Aktifkan
                      </Button>
                    )}
                  </div>
                ) : (
                  <Badge>Pemilik — tidak bisa diubah/dinonaktifkan</Badge>
                )}
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Undang anggota baru</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-ink-muted">
            Undangan dikirim lewat email (kuota proyek 2 email/jam, berbagi dengan reset kata sandi).
            Peran yang bisa diundang: Editor, Koordinator, Anggota, Auditor. Anggota yang diundang
            belum bisa ditugaskan sampai menerima undangan.
          </p>
          <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
            <div className="space-y-1.5">
              <Label htmlFor="invite-email">Email</Label>
              <Input id="invite-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="nama@email.com" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="invite-role">Peran</Label>
              <select id="invite-role" value={role} onChange={(e) => setRole(e.target.value as typeof role)} className="flex h-11 w-full rounded-md border border-input bg-surface px-3 py-2 text-sm shadow-sm">
                <option value="editor">Editor</option>
                <option value="coordinator">Koordinator</option>
                <option value="member">Anggota</option>
                <option value="auditor">Auditor</option>
              </select>
            </div>
          </div>
          {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
          {okMsg ? <p role="status" className="text-sm text-success">{okMsg}</p> : null}
          <Button type="button" onClick={invite} disabled={pending}>
            {pending ? "Mengirim…" : "Kirim undangan"}
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Undangan</CardTitle>
        </CardHeader>
        <CardContent>
          {invitations.length === 0 ? (
            <p className="text-sm text-ink-muted">Belum ada undangan.</p>
          ) : (
            <ul className="divide-y divide-line">
              {invitations.map((inv) => (
                <li key={inv.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <p className="font-semibold text-navy">{inv.email}</p>
                    <p className="text-sm text-ink-muted">
                      {ROLE_LABELS[inv.role as Role] ?? inv.role} · Status: {inv.status} · Email:{" "}
                      {inv.emailStatus === "sent" ? "Terkirim" : inv.emailStatus === "failed" ? "Gagal terkirim — limit email 2/jam. Kirim ulang setelah 1 jam." : "Menunggu"}
                      {" · Kedaluwarsa "}
                      {formatTanggal(inv.expiresAt)}
                    </p>
                  </div>
                  {inv.status === "pending" ? (
                    <div className="flex gap-2">
                      <Button type="button" size="sm" variant="outline" onClick={() => act(() => resendInvitation({ invitation_id: inv.id }), "Undangan dikirim ulang.")} disabled={pending}>
                        Kirim ulang
                      </Button>
                      <Button type="button" size="sm" variant="ghost" onClick={() => act(() => revokeInvitation({ invitation_id: inv.id }), "Undangan dicabut.")} disabled={pending}>
                        Cabut
                      </Button>
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Modal title="Nonaktifkan anggota?" open={suspendTarget !== null} onClose={() => setSuspendTarget(null)}>
        <p className="text-sm text-ink">
          Anggota “{suspendTarget?.displayName}” akan dinonaktifkan: tidak bisa masuk dan tidak
          bisa ditugaskan lagi. Tugas dan agenda aktifnya WAJIB dialihkan ke anggota aktif lain
          sebelum penonaktifan. Sesi anggota di perangkat lain dicabut.
        </p>
        <div className="mt-3 space-y-1.5">
          <Label htmlFor="reassign">Alihkan tugas aktif ke</Label>
          <select
            id="reassign"
            value={reassignTo}
            onChange={(e) => setReassignTo(e.target.value)}
            className="flex h-11 w-full rounded-md border border-input bg-surface px-3 py-2 text-sm shadow-sm"
          >
            <option value="">— Pilih anggota aktif —</option>
            {activeMembers.filter((m) => m.userId !== suspendTarget?.userId).map((m) => (
              <option key={m.userId} value={m.userId}>{m.displayName ?? m.userId} ({ROLE_LABELS[m.role]})</option>
            ))}
          </select>
        </div>
        <div className="mt-4 flex gap-2">
          <Button
            type="button"
            variant="destructive"
            disabled={!reassignTo}
            onClick={() => {
              if (!suspendTarget || !reassignTo) return;
              const target = suspendTarget;
              setSuspendTarget(null);
              act(
                () => suspendMember(workspaceId, { member_user_id: target.userId, reassign_to_user_id: reassignTo }),
                "Anggota dinonaktifkan dan tugasnya dialihkan.",
              );
            }}
          >
            Ya, nonaktifkan
          </Button>
          <Button type="button" variant="outline" onClick={() => setSuspendTarget(null)}>Batal</Button>
        </div>
      </Modal>
    </div>
  );
}
