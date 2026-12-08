"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { updateCandidateProfile, publishCandidateProfile } from "@/modules/candidate/profile-actions";
import { inisial } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

export interface ProfileData {
  id: string;
  publicName: string;
  biography: string;
  publicEmail: string | null;
  publicPhone: string | null;
  publicSlug: string;
  publicationStatus: string;
  publishedAt: string | null;
}

/**
 * S05 — Form profil calon. Validasi inline persis A2 §1.3 (client +
 * server): nama 3–80, bio 20–500, telepon 9–15 digit (spasi/strip
 * diizinkan, titik/kurung ditolak), slug lowercase alfanumerik+hyphen.
 * Slug hanya bisa diubah manual oleh Owner/Admin. Avatar selalu inisial
 * (tanpa foto). Pratinjau berlabel "PRATINJAU — BUKAN HALAMAN PUBLIK".
 * Form mempertahankan input saat galat server.
 */
export function ProfileForm({
  workspaceId,
  profile,
  canEdit,
  canPublish,
  canEditSlug,
}: {
  workspaceId: string;
  profile: ProfileData | null;
  canEdit: boolean;
  canPublish: boolean;
  canEditSlug: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [name, setName] = useState(profile?.publicName ?? "");
  const [bio, setBio] = useState(profile?.biography ?? "");
  const [email, setEmail] = useState(profile?.publicEmail ?? "");
  const [phone, setPhone] = useState(profile?.publicPhone ?? "");
  const [slug, setSlug] = useState(profile?.publicSlug ?? "");
  const [slugManual, setSlugManual] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [okMsg, setOkMsg] = useState<string | null>(null);

  const slugify = (v: string) =>
    v
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 80);

  const onNameChange = (v: string) => {
    setName(v);
    if (!slugManual && !profile) setSlug(slugify(v));
  };

  const validate = (): boolean => {
    const e: Record<string, string> = {};
    if (name.trim().length < 3 || name.trim().length > 80)
      e.public_name = "Nama publik harus 3–80 karakter.";
    if (bio.trim().length < 20 || bio.trim().length > 500)
      e.biography = "Biografi harus 20–500 karakter.";
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
      e.public_email = "Masukkan alamat email yang valid.";
    if (phone && !/^\+?[0-9][0-9\s-]{7,14}$/.test(phone.trim()))
      e.public_phone = "Nomor telepon harus 9–15 digit (spasi/strip diizinkan, titik/kurung tidak).";
    if (slug && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug))
      e.public_slug = "Slug hanya huruf kecil, angka, dan tanda hubung.";
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const save = () => {
    if (!validate()) return;
    setMessage(null);
    setOkMsg(null);
    startTransition(async () => {
      const r = await updateCandidateProfile(workspaceId, {
        public_name: name.trim(),
        biography: bio.trim(),
        public_email: email.trim() ? email.trim() : null,
        public_phone: phone.trim() ? phone.trim() : null,
        ...(slug.trim() ? { public_slug: slug.trim() } : {}),
      });
      if (r.ok) {
        setOkMsg("Profil disimpan sebagai draf.");
        router.refresh();
      } else {
        const fe: Record<string, string> = {};
        if (r.error.fieldErrors) {
          for (const [k, v] of Object.entries(r.error.fieldErrors)) fe[k] = v[0];
        }
        setErrors(fe);
        setMessage(r.error.message);
      }
    });
  };

  const publish = () => {
    setMessage(null);
    startTransition(async () => {
      const r = await publishCandidateProfile(workspaceId, { confirm: true });
      if (r.ok) {
        setOkMsg("Profil diterbitkan.");
        router.refresh();
      } else setMessage(r.error.message);
    });
  };

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader>
          <CardTitle>Profil Calon</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {profile ? (
            <p className="text-sm text-ink-muted">
              Status:{" "}
              <Badge variant={profile.publicationStatus === "published" ? "success" : "secondary"}>
                {profile.publicationStatus === "published" ? "Diterbitkan" : "Draf"}
              </Badge>
              {profile.publishedAt ? ` · Diterbitkan ${new Date(profile.publishedAt).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Jakarta" })}` : ""}
            </p>
          ) : (
            <p className="text-sm text-ink-muted">Profil belum diisi. Lengkapi profil di bawah ini.</p>
          )}
          <div className="flex items-center gap-3">
            <span aria-hidden className="flex h-14 w-14 items-center justify-center rounded-full bg-navy text-lg font-bold text-white">
              {name.trim() ? inisial(name.trim()) : "–"}
            </span>
            <p className="text-sm text-ink-muted">
              Avatar otomatis dari inisial nama. Tanpa foto.
            </p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="public_name">Nama publik *</Label>
            <Input id="public_name" value={name} onChange={(e) => onNameChange(e.target.value)} disabled={!canEdit} aria-invalid={Boolean(errors.public_name)} aria-describedby={errors.public_name ? "err-name" : undefined} />
            {errors.public_name ? <p id="err-name" role="alert" className="text-sm text-danger">{errors.public_name}</p> : null}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="biography">Biografi * ({bio.trim().length}/500)</Label>
            <textarea
              id="biography"
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              disabled={!canEdit}
              rows={5}
              aria-invalid={Boolean(errors.biography)}
              className="flex w-full rounded-md border border-input bg-surface px-3 py-2 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
            {errors.biography ? <p role="alert" className="text-sm text-danger">{errors.biography}</p> : null}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="public_email">Email publik (opsional)</Label>
              <Input id="public_email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} disabled={!canEdit} aria-invalid={Boolean(errors.public_email)} />
              {errors.public_email ? <p role="alert" className="text-sm text-danger">{errors.public_email}</p> : null}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="public_phone">Telepon publik (opsional)</Label>
              <Input id="public_phone" value={phone} onChange={(e) => setPhone(e.target.value)} disabled={!canEdit} placeholder="0812-3456-7890" aria-invalid={Boolean(errors.public_phone)} />
              {errors.public_phone ? <p role="alert" className="text-sm text-danger">{errors.public_phone}</p> : null}
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="public_slug">Slug publik</Label>
            <Input
              id="public_slug"
              value={slug}
              onChange={(e) => {
                setSlug(e.target.value);
                setSlugManual(true);
              }}
              disabled={!canEdit || !canEditSlug}
              aria-invalid={Boolean(errors.public_slug)}
            />
            <p className="text-xs text-ink-muted">
              {canEditSlug ? "Slug otomatis mengikuti nama; bisa diubah manual." : "Slug hanya bisa diubah oleh Pemilik/Admin."}
            </p>
            {errors.public_slug ? <p role="alert" className="text-sm text-danger">{errors.public_slug}</p> : null}
          </div>
          <p className="text-sm text-ink-muted">Jabatan tampil: Calon Kepala Desa.</p>
          {message ? <p role="alert" className="text-sm text-danger">{message}</p> : null}
          {okMsg ? <p role="status" className="text-sm text-success">{okMsg}</p> : null}
          <div className="flex flex-wrap gap-2">
            {canEdit ? (
              <Button type="button" onClick={save} disabled={pending}>
                {pending ? "Menyimpan…" : "Simpan profil"}
              </Button>
            ) : null}
            {canPublish && profile ? (
              <Button type="button" variant="outline" onClick={publish} disabled={pending}>
                Terbitkan
              </Button>
            ) : null}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Pratinjau</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="mb-3 inline-block rounded bg-warning/10 px-2 py-1 text-xs font-bold text-warning">
            PRATINJAU — BUKAN HALAMAN PUBLIK
          </p>
          <div className="flex items-start gap-3">
            <span aria-hidden className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-navy text-lg font-bold text-white">
              {name.trim() ? inisial(name.trim()) : "–"}
            </span>
            <div className="min-w-0">
              <p className="font-bold text-navy">{name.trim() || "Nama belum diisi"}</p>
              <p className="text-sm text-ink-muted">Calon Kepala Desa</p>
              <p className="mt-2 text-sm text-ink">{bio.trim() || "Biografi belum diisi."}</p>
              {email.trim() ? <p className="mt-2 text-sm text-ink-muted">Email: {email.trim()}</p> : null}
              {phone.trim() ? <p className="text-sm text-ink-muted">Telepon: {phone.trim()}</p> : null}
              {slug.trim() ? <p className="text-sm text-ink-muted">Slug: {slug.trim()}</p> : null}
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
