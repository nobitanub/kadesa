"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { markNotificationRead, markAllNotificationsRead } from "@/modules/platform/actions";
import { updateWorkspaceSettings } from "@/modules/workspace/actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatTanggal, formatJam } from "@/lib/utils";

export interface NotificationRow {
  id: string;
  type: string;
  title: string;
  body: string;
  readAt: string | null;
  createdAt: string;
}

const PREF_LABELS: { key: "task_assigned" | "task_status_changed" | "payment_status_changed" | "invitation_accepted" | "subscription_reminder"; label: string }[] = [
  { key: "task_assigned", label: "Tugas ditugaskan ke saya" },
  { key: "task_status_changed", label: "Status tugas berubah" },
  { key: "payment_status_changed", label: "Status pembayaran berubah" },
  { key: "invitation_accepted", label: "Undangan diterima" },
  { key: "subscription_reminder", label: "Pengingat masa aktif" },
];

/**
 * S17 — Notifikasi penuh + preferensi in-app (G3-R14). Tanpa toggle email:
 * notifikasi email menyusul (SMTP kustom menunggu keputusan). Preferensi
 * bersifat workspace (diatur Pemilik/Admin).
 */
export function NotificationList({
  workspaceId,
  notifications,
  prefs,
  canManagePrefs,
}: {
  workspaceId: string;
  notifications: NotificationRow[];
  prefs: Record<string, boolean>;
  canManagePrefs: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [localPrefs, setLocalPrefs] = useState<Record<string, boolean>>(prefs);
  const [message, setMessage] = useState<string | null>(null);
  const unread = notifications.filter((n) => !n.readAt).length;

  const markOne = (id: string) => {
    startTransition(async () => {
      const r = await markNotificationRead(workspaceId, id);
      if (r.ok) router.refresh();
    });
  };

  const markAll = () => {
    startTransition(async () => {
      const r = await markAllNotificationsRead(workspaceId);
      if (r.ok) router.refresh();
    });
  };

  const savePrefs = () => {
    startTransition(async () => {
      const r = await updateWorkspaceSettings(workspaceId, {
        notification_prefs: {
          task_assigned: localPrefs.task_assigned ?? true,
          task_status_changed: localPrefs.task_status_changed ?? true,
          payment_status_changed: localPrefs.payment_status_changed ?? true,
          invitation_accepted: localPrefs.invitation_accepted ?? true,
          subscription_reminder: localPrefs.subscription_reminder ?? true,
        },
      });
      if (r.ok) {
        setMessage("Preferensi notifikasi disimpan.");
        router.refresh();
      } else setMessage(r.error.message);
    });
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-ink-muted">{unread} belum dibaca dari {notifications.length} notifikasi.</p>
        {unread > 0 ? (
          <Button type="button" size="sm" variant="outline" onClick={markAll} disabled={pending}>
            Tandai semua dibaca
          </Button>
        ) : null}
      </div>
      {notifications.length === 0 ? (
        <Card>
          <CardContent className="p-6">
            <p className="font-semibold text-navy">Belum ada notifikasi</p>
            <p className="text-sm text-ink-muted">Notifikasi tugas, undangan, dan pembayaran akan muncul di sini.</p>
          </CardContent>
        </Card>
      ) : (
        <ul className="space-y-3">
          {notifications.map((n) => (
            <li key={n.id}>
              <Card className={n.readAt ? "opacity-70" : ""}>
                <CardContent className="flex flex-wrap items-start justify-between gap-3 p-4">
                  <div className="min-w-0">
                    <p className="font-semibold text-navy">
                      {n.readAt ? null : <span aria-label="Belum dibaca" className="mr-2 inline-block h-2 w-2 rounded-full bg-action" />}
                      {n.title}
                    </p>
                    {n.body ? <p className="mt-1 text-sm text-ink">{n.body}</p> : null}
                    <p className="mt-1 text-xs text-ink-muted">
                      {n.type} · {formatTanggal(n.createdAt)} · {formatJam(n.createdAt)}
                    </p>
                  </div>
                  {!n.readAt ? (
                    <Button type="button" size="sm" variant="outline" onClick={() => markOne(n.id)} disabled={pending}>
                      Tandai dibaca
                    </Button>
                  ) : null}
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      )}
      <Card>
        <CardHeader>
          <CardTitle>Preferensi notifikasi (in-app)</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-ink-muted">
            Preferensi ini berlaku untuk workspace. Notifikasi email menyusul — saat ini hanya
            notifikasi di dalam aplikasi.
          </p>
          {PREF_LABELS.map((p) => (
            <label key={p.key} className="flex min-h-11 cursor-pointer items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={localPrefs[p.key] ?? true}
                disabled={!canManagePrefs}
                onChange={(e) => setLocalPrefs((prev) => ({ ...prev, [p.key]: e.target.checked }))}
                className="h-4 w-4"
              />
              {p.label}
            </label>
          ))}
          {message ? <p role="status" className="text-sm text-success">{message}</p> : null}
          {canManagePrefs ? (
            <Button type="button" onClick={savePrefs} disabled={pending}>
              Simpan preferensi
            </Button>
          ) : (
            <p className="text-sm text-ink-muted">Hanya Pemilik/Admin yang bisa mengubah preferensi workspace.</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
