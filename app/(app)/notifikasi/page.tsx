import { redirect } from "next/navigation";
import { getAppContext } from "@/lib/app/context";
import { listNotifications } from "@/modules/platform/actions";
import { getWorkspace } from "@/modules/workspace/actions";
import { EntitlementBanner } from "@/components/billing/entitlement-banner";
import { NotificationList } from "@/components/notifications/notification-list";
import { hasCapability } from "@/lib/permissions/roles";

/** S17 — Notifikasi penuh + preferensi in-app. */
export default async function NotifikasiPage() {
  const ctx = await getAppContext();
  if (!ctx) redirect("/workspace/setup");
  const [result, wsResult] = await Promise.all([
    listNotifications(ctx.workspaceId),
    getWorkspace(ctx.workspaceId),
  ]);
  // Preferensi dibaca dari workspaces.notification_prefs (bila belum diatur, default aktif).
  const stored = wsResult.ok ? wsResult.data.notificationPrefs : {};
  const prefs = {
    task_assigned: stored.task_assigned ?? true,
    task_status_changed: stored.task_status_changed ?? true,
    payment_status_changed: stored.payment_status_changed ?? true,
    invitation_accepted: stored.invitation_accepted ?? true,
    subscription_reminder: stored.subscription_reminder ?? true,
  };
  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-2xl font-bold text-navy">Notifikasi</h1>
        <p className="text-sm text-ink-muted">Pemberitahuan aktivitas workspace Anda.</p>
      </header>
      <EntitlementBanner hasEntitlement={ctx.hasEntitlement} expiresAt={ctx.entitlementExpiresAt} />
      {!result.ok ? (
        <p role="alert" className="text-sm text-danger">{result.error.message}</p>
      ) : (
        <NotificationList
          workspaceId={ctx.workspaceId}
          notifications={result.data}
          prefs={prefs}
          canManagePrefs={hasCapability(ctx.role, "manageWorkspace")}
        />
      )}
    </div>
  );
}
