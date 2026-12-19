import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, Bell, CheckCheck } from "lucide-react";
import {
  fetchMyNotificationsFn,
  markMyNotificationsReadFn,
} from "@backend/routes/customer.routes";
import type { CustomerNotificationRecord } from "@backend/models/types";
import {
  CompactNotificationList,
  dedupeNotifications,
} from "@frontend/components/storefront/NotificationBell";

export function NotificationsPage() {
  const [loading, setLoading] = useState(true);
  const [authenticated, setAuthenticated] = useState(false);
  const [notifications, setNotifications] = useState<CustomerNotificationRecord[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [markingAll, setMarkingAll] = useState(false);

  const loadNotifications = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchMyNotificationsFn();
      if (res.ok) {
        setAuthenticated(res.data.authenticated);
        const deduped = dedupeNotifications(res.data.notifications);
        const unread = deduped.filter((n) => !n.isRead).length;
        setNotifications(deduped);
        setUnreadCount(unread);

        // Automatically mark viewed notifications as read so bell badge updates immediately
        if (res.data.authenticated && unread > 0) {
          const markRes = await markMyNotificationsReadFn({ data: {} });
          if (markRes.ok) {
            const nowIso = new Date().toISOString();
            setNotifications((prev) =>
              prev.map((n) => (n.isRead ? n : { ...n, isRead: true, readAt: nowIso })),
            );
            setUnreadCount(0);
          }
        }
      }
    } catch {
      // Non-blocking
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadNotifications();
  }, [loadNotifications]);

  function handleBack() {
    if (typeof window !== "undefined" && window.history.length > 1) {
      window.history.back();
      return;
    }
    if (typeof window !== "undefined") {
      window.location.assign("/");
    }
  }

  async function handleMarkAllRead() {
    if (unreadCount === 0 || markingAll) return;
    setMarkingAll(true);
    try {
      const res = await markMyNotificationsReadFn({ data: {} });
      if (res.ok) {
        const nowIso = new Date().toISOString();
        setNotifications((prev) =>
          prev.map((n) => (n.isRead ? n : { ...n, isRead: true, readAt: nowIso })),
        );
        setUnreadCount(0);
      }
    } finally {
      setMarkingAll(false);
    }
  }

  function handleSelectNotification(item: CustomerNotificationRecord) {
    if (!item.isRead) {
      const nowIso = new Date().toISOString();
      setNotifications((prev) =>
        prev.map((n) => (n.id === item.id ? { ...n, isRead: true, readAt: nowIso } : n)),
      );
      setUnreadCount((c) => Math.max(0, c - 1));
      void markMyNotificationsReadFn({ data: { notificationId: item.id } });
    }
    if (typeof window !== "undefined") {
      const target = item.orderNumber
        ? `/track?ref=${encodeURIComponent(item.orderNumber)}`
        : "/";
      window.location.assign(target);
    }
  }

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="sticky top-0 z-40 border-b border-border bg-background/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={handleBack}
              aria-label="Back"
              className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-foreground transition hover:border-primary hover:text-primary cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back
            </button>
            <h1 className="truncate font-display text-lg sm:text-xl leading-tight">
              Notifications
            </h1>
          </div>
          {unreadCount > 0 && (
            <button
              type="button"
              onClick={() => void handleMarkAllRead()}
              disabled={markingAll}
              className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline disabled:opacity-50 cursor-pointer"
            >
              <CheckCheck className="h-3.5 w-3.5" />
              Mark all read
            </button>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-4 py-5">
        {loading ? (
          <div className="rounded-xl border border-border bg-card py-12 text-center text-xs text-muted-foreground">
            Loading notifications…
          </div>
        ) : !authenticated ? (
          <div className="rounded-xl border border-border bg-card p-6 text-center space-y-3">
            <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full border border-border bg-background text-primary">
              <Bell className="h-4 w-4" />
            </div>
            <p className="text-sm font-medium text-foreground">Sign in to view notifications</p>
            <p className="mx-auto max-w-xs text-xs text-muted-foreground">
              Order updates, quotations, and dispatch alerts appear here once you sign in or verify
              your order.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <a
                href="/"
                className="inline-flex items-center justify-center rounded-lg bg-gold px-4 py-2 text-xs font-medium text-primary-foreground shadow-gold hover:brightness-110"
              >
                Go to Storefront
              </a>
              <a
                href="/track"
                className="inline-flex items-center justify-center rounded-lg border border-border px-4 py-2 text-xs font-medium text-foreground hover:border-primary hover:text-primary"
              >
                Track Order
              </a>
            </div>
          </div>
        ) : notifications.length === 0 ? (
          <div className="rounded-xl border border-border bg-card py-12 px-4 text-center space-y-1">
            <p className="text-sm font-medium text-foreground">No notifications yet</p>
            <p className="text-xs text-muted-foreground">
              Order confirmations, quotations, and dispatch updates will appear here.
            </p>
          </div>
        ) : (
          <div className="overflow-hidden rounded-xl border border-border bg-card">
            <CompactNotificationList items={notifications} onSelect={handleSelectNotification} />
          </div>
        )}
      </main>
    </div>
  );
}
