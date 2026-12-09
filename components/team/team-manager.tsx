"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  createMemberAccount,
  resetMemberPassword,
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

export interface MemberRow {
  userId: string;
  role: Role;
  status: string;
  billingAccess: boolean;
  displayName: string | null;
  username: string | null;
}

type CreatableRole = "admin" | "editor" | "coordinator" | "member" | "auditor";

/**
 * S14 — Tim (model anggota langsung, 2026-12-09). Owner/admin membuatkan
 * akun anggota: nama + username + peran, sistem membuat kata sandi
 * sementara yang tampil SEKALI. Tanpa undangan email. Nonaktifkan wajib
 * alih tugas aktif. Owner tidak bisa diubah perannya/dinonaktifkan.
 */
export function TeamManager({
  workspaceId,
  members,
  currentUserId,
  currentRole,
}: {
  workspaceId: string;
  members: MemberRow[];
  currentUserId: string;
  currentRole: Role;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [role, setRole] = useState<CreatableRole>("member");
  const [error, setError] = useState<string | null>(null);
  const [okMsg, setOkMsg] = useState<string | null>(null);
  const [credential, setCredential] = useState<{
    username: string;
    temporaryPassword: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);
  const [suspendTarget, setSuspendTarget] = useState<MemberRow | null>(null);
  const [resetTarget, setResetTarget] = useState<MemberRow | null>(null);
  const [reassignTo, setReassignTo] = useState("");

  const act = (
    fn: () => Promise<{ ok: boolean; error?: { message: string } }>,
    okText: string,
  ) => {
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

  const addMember = () => {
    setError(null);
    setOkMsg(null);
    setCredential(null);
    setCopied(false);
    startTransition(async () => {
      const r = await createMemberAccount(workspaceId, {
        name: name.trim(),
        username: username.trim(),
        role,
      });
      if (r.ok) {
        setCredential({
          username: r.data.username,
          temporaryPassword: r.data.temporaryPassword,
        });
        setName("");
        setUsername("");
        setRole("member");
        router.refresh();
      } else {
        setError(r.error.message);
      }
    });
  };

  const resetPassword = (target: MemberRow) => {
    setError(null);
    setOkMsg(null);
    setCredential(null);
    setCopied(false);
    startTransition(async () => {
      const r = await resetMemberPassword(workspaceId, {
        member_user_id: target.userId,
      });
      if (r.ok) {
        setCredential({
          username: r.data.username ?? target.username ?? target.displayName ?? "",
          temporaryPassword: r.data.temporaryPassword,
        });
        router.refresh();
      } else {
        setError(r.error.message);
      }
    });
  };

  const copyCredential = async () => {
    if (!credential) return;
    try {
      await navigator.clipboard.writeText(
        `Username: ${credential.username}\nKata sandi sementara: ${credential.temporaryPassword}`,
      );
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  const activeMembers = members.filter((m) => m.status === "active");
  const creatableRoles: CreatableRole[] =
    currentRole === "owner"
      ? ["admin", "editor", "coordinator", "member", "auditor"]
      : ["editor", "coordinator", "member"];

  return (
    <div className="space-y-5">
      <p className="text-sm text-ink-muted">{members.length} anggota</p>

      {credential ? (
        <Card>
          <CardHeader>
            <CardTitle>Kata sandi sementara</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-sm text-ink">
              Berikan ke anggota. Kata sandi ini{" "}
              <strong>hanya tampil sekali</strong> — setelah anggota masuk,
              ia wajib membuat kata sandi sendiri.
            </p>
            <div className="rounded-md bg-page px-4 py-3 text-base">
              <p>
                Username: <strong>{credential.username}</strong>
              </p>
              <p>
                Kata sandi sementara:{" "}
                <strong>{credential.temporaryPassword}</strong>
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" onClick={copyCredential}>
                {copied ? "Sudah disalin" : "Salin"}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setCredential(null)}
              >
                Sudah saya berikan, tutup
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Tambah anggota</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-ink-muted">
            Isi nama, username, dan peran. Sistem membuatkan kata sandi
            sementara untuk diberikan ke anggota. Anggota langsung bisa
            masuk pakai username itu.
          </p>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="member-name">Nama anggota</Label>
              <Input
                id="member-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="mis. nama lengkap anggota"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="member-username">Username</Label>
              <Input
                id="member-username"
                type="text"
                autoCapitalize="none"
                autoCorrect="off"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="mis. nama.anggota"
              />
              <p className="text-xs text-ink-muted">
                Huruf kecil, angka, titik, underscore. 3–30 karakter.
              </p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="member-role">Peran</Label>
              <select
                id="member-role"
                value={role}
                onChange={(e) => setRole(e.target.value as CreatableRole)}
                className="flex h-11 w-full rounded-md border border-input bg-surface px-3 py-2 text-sm shadow-sm"
              >
                {creatableRoles.map((r) => (
                  <option key={r} value={r}>
                    {ROLE_LABELS[r]}
                  </option>
                ))}
              </select>
            </div>
          </div>
          {error ? (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          ) : null}
          {okMsg ? (
            <p role="status" className="text-sm text-success">
              {okMsg}
            </p>
          ) : null}
          <Button type="button" onClick={addMember} disabled={pending}>
            {pending ? "Menyimpan…" : "Simpan anggota"}
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Anggota tim</CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="divide-y divide-line">
            {members.map((m) => (
              <li
                key={m.userId}
                className="flex flex-wrap items-center justify-between gap-3 py-3"
              >
                <div className="min-w-0">
                  <p className="font-semibold text-navy">
                    {m.displayName ?? "Anggota"}
                  </p>
                  <p className="text-sm text-ink-muted">
                    {m.username ? `@${m.username} · ` : ""}
                    {ROLE_LABELS[m.role]} ·{" "}
                    {m.status === "active" ? "Aktif" : "Nonaktif"}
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
                          () =>
                            updateMemberRole(workspaceId, {
                              member_user_id: m.userId,
                              role: e.target.value as CreatableRole,
                            }),
                          "Peran diubah.",
                        )
                      }
                      className="flex h-11 rounded-md border border-input bg-surface px-2 py-1 text-sm shadow-sm"
                    >
                      {(
                        [
                          "admin",
                          "editor",
                          "coordinator",
                          "member",
                          "auditor",
                        ] as const
                      ).map((r) => (
                        <option key={r} value={r}>
                          {ROLE_LABELS[r]}
                        </option>
                      ))}
                    </select>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={pending}
                      onClick={() => setResetTarget(m)}
                    >
                      Reset kata sandi
                    </Button>
                    {m.status === "active" ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setSuspendTarget(m);
                          setReassignTo("");
                        }}
                      >
                        Nonaktifkan
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          act(
                            () =>
                              reactivateMember(workspaceId, {
                                member_user_id: m.userId,
                              }),
                            "Anggota diaktifkan kembali.",
                          )
                        }
                      >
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

      <Modal
        title="Reset kata sandi anggota?"
        open={resetTarget !== null}
        onClose={() => setResetTarget(null)}
      >
        <p className="text-sm text-ink">
          Kata sandi lama “{resetTarget?.displayName}” langsung tidak
          berlaku dan sesinya dikeluarkan. Sistem membuat kata sandi
          sementara baru yang tampil sekali untuk diberikan ke anggota.
        </p>
        <div className="mt-4 flex gap-2">
          <Button
            type="button"
            disabled={pending}
            onClick={() => {
              if (!resetTarget) return;
              const target = resetTarget;
              setResetTarget(null);
              resetPassword(target);
            }}
          >
            Ya, reset kata sandi
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => setResetTarget(null)}
          >
            Batal
          </Button>
        </div>
      </Modal>

      <Modal
        title="Nonaktifkan anggota?"
        open={suspendTarget !== null}
        onClose={() => setSuspendTarget(null)}
      >
        <p className="text-sm text-ink">
          Anggota “{suspendTarget?.displayName}” akan dinonaktifkan: tidak
          bisa masuk dan tidak bisa ditugaskan lagi. Tugas dan agenda
          aktifnya WAJIB dialihkan ke anggota aktif lain sebelum
          penonaktifan. Sesi anggota di perangkat lain dicabut.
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
            {activeMembers
              .filter((m) => m.userId !== suspendTarget?.userId)
              .map((m) => (
                <option key={m.userId} value={m.userId}>
                  {m.displayName ?? m.userId} ({ROLE_LABELS[m.role]})
                </option>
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
                () =>
                  suspendMember(workspaceId, {
                    member_user_id: target.userId,
                    reassign_to_user_id: reassignTo,
                  }),
                "Anggota dinonaktifkan dan tugasnya dialihkan.",
              );
            }}
          >
            Ya, nonaktifkan
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => setSuspendTarget(null)}
          >
            Batal
          </Button>
        </div>
      </Modal>
    </div>
  );
}
