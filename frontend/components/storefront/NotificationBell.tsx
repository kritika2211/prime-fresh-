import { useCallback, useEffect, useRef, useState } from "react";
import { Bell, CheckCheck, ExternalLink, Package, X } from "lucide-react";
import {
  fetchMyNotificationsFn,
  markMyNotificationsReadFn,
} from "@backend/routes/customer.routes";
import type { CustomerNotificationRecord } from "@backend/models/types";

function formatNotificationTime(iso: string): string {
  if (!iso) return "";
  const d = new Date(iso.includes("T") ? iso : iso.replace(" ", "T") + "Z");
  if (Number.isNaN(d.getTime())) return iso;
  const diffMs = Date.now() - d.getTime();
  const diffMin = Math.floor(diffMs / 60_000);
  if (diffMin < 1) return "Just now";
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return d.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  });
}

const EVENT_LABELS: Record<string, string> = {
  order_received: "Order Received",
  order_accepted: "Order Accepted",
  status_updated: "Status Update",
  quotation_sent: "Quotation Ready",
  quotation_revised: "Quotation Revised",
  quotation_accepted: "Quotation Accepted",
  quotation_rejected: "Quotation Rejected",
  changes_requested: "Changes Requested",
  order_confirmed: "Order Confirmed",
  payment_received: "Payment Confirmed",
  processing_started: "Processing",
  ready_for_dispatch: "Ready for Dispatch",
  delivery_scheduled: "Dispatch Scheduled",
  order_dispatched: "Dispatched",
  order_delivered: "Delivered",
  order_cancelled: "Order Cancelled",
  enquiry_received: "Enquiry Received",
  account_welcome: "Account Verified",
  account_otp: "Verification OTP",
};

export function NotificationBell({
  refreshTrigger = 0,
  onOpenOrder,
  onOpenMyOrders,
}: {
  refreshTrigger?: number | undefined;
  onOpenOrder: (orderNumber: string | null) => void;
  onOpenMyOrders: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  const [notifications, setNotifications] = useState<CustomerNotificationRecord[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [markingAll, setMarkingAll] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const loadNotifications = useCallback(async (showSpinner = false) => {
    if (showSpinner) setLoading(true);
    try {
      const res = await fetchMyNotificationsFn();
      if (res.ok) {
        setAuthenticated(res.data.authenticated);
        setNotifications(res.data.notifications);
        setUnreadCount(res.data.unreadCount);
      }
    } catch {
      // Non-blocking
    } finally {
      if (showSpinner) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadNotifications(false);
  }, [loadNotifications, refreshTrigger]);

  useEffect(() => {
    if (!open) return;
    void loadNotifications(notifications.length === 0);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function handleOutsideClick(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", handleOutsideClick);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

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

  async function handleClickNotification(item: CustomerNotificationRecord) {
    if (!item.isRead) {
      const nowIso = new Date().toISOString();
      setNotifications((prev) =>
        prev.map((n) => (n.id === item.id ? { ...n, isRead: true, readAt: nowIso } : n)),
      );
      setUnreadCount((c) => Math.max(0, c - 1));
      void markMyNotificationsReadFn({ data: { notificationId: item.id } });
    }
    setOpen(false);
    onOpenOrder(item.orderNumber || null);
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={
          unreadCount > 0 ? `Notifications (${unreadCount} unread)` : "Notifications"
        }
        aria-expanded={open}
        aria-haspopup="dialog"
        className="relative inline-flex items-center justify-center rounded-lg border border-border px-2.5 py-2 text-xs sm:text-sm font-medium text-foreground transition hover:border-primary hover:text-primary cursor-pointer"
      >
        <Bell className="h-4 w-4 text-primary" />
        {unreadCount > 0 && (
          <span
            aria-label={`${unreadCount} unread notifications`}
            className="ml-1 inline-flex min-w-[18px] items-center justify-center rounded-full bg-gold px-1.5 py-0.5 text-[10px] font-semibold leading-none text-primary-foreground tabular-nums"
          >
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Notification Centre"
          className="fixed right-4 top-16 z-50 w-[calc(100vw-2rem)] max-w-sm rounded-xl border border-border bg-card shadow-2xl sm:absolute sm:right-0 sm:top-full sm:mt-2 sm:w-96"
        >
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <div className="flex items-center gap-2">
              <Bell className="h-4 w-4 text-primary" />
              <h3 className="text-sm font-semibold text-foreground">Notifications</h3>
              {unreadCount > 0 && (
                <span className="rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-medium text-primary tabular-nums">
                  {unreadCount} new
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={handleMarkAllRead}
                  disabled={markingAll}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline disabled:opacity-50 cursor-pointer"
                >
                  <CheckCheck className="h-3.5 w-3.5" />
                  Mark all read
                </button>
              )}
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close notifications"
                className="rounded-md p-1 text-muted-foreground transition hover:text-foreground cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="max-h-96 overflow-y-auto">
            {loading ? (
              <div className="px-4 py-8 text-center text-xs text-muted-foreground">
                Loading your updates…
              </div>
            ) : !authenticated ? (
              <div className="px-4 py-6 text-center space-y-3">
                <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full border border-border bg-background text-muted-foreground">
                  <Package className="h-4 w-4" />
                </div>
                <div className="space-y-1">
                  <p className="text-xs font-medium text-foreground">No active order session</p>
                  <p className="text-[11px] leading-relaxed text-muted-foreground">
                    Sign in with Email OTP or verify your order on Track Order to view your
                    real-time order confirmations, quotations, payment confirmations, and delivery
                    updates.
                  </p>
                </div>
                <div className="flex items-center justify-center gap-2 pt-1">
                  <a
                    href="/track"
                    className="inline-flex items-center gap-1 rounded-lg bg-gold px-3 py-1.5 text-xs font-medium text-primary-foreground shadow-gold hover:brightness-110"
                  >
                    Track Order <ExternalLink className="h-3 w-3" />
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      onOpenMyOrders();
                    }}
                    className="rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-foreground hover:border-primary hover:text-primary cursor-pointer"
                  >
                    My Orders
                  </button>
                </div>
              </div>
            ) : notifications.length === 0 ? (
              <div className="px-4 py-8 text-center space-y-1.5">
                <p className="text-xs font-medium text-foreground">All caught up</p>
                <p className="text-[11px] text-muted-foreground">
                  Order confirmations, quotations, and dispatch updates will appear here.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-border">
                {notifications.map((item) => {
                  const isUnread = !item.isRead;
                  const badgeLabel = EVENT_LABELS[item.eventType] ?? "Order Update";
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => void handleClickNotification(item)}
                        className={`w-full px-4 py-3 text-left transition hover:bg-background/70 cursor-pointer ${
                          isUnread ? "bg-primary/5" : ""
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            {isUnread && (
                              <span
                                className="h-2 w-2 shrink-0 rounded-full bg-primary"
                                aria-label="Unread"
                              />
                            )}
                            <span className="text-[10px] font-semibold uppercase tracking-wider text-primary">
                              {badgeLabel}
                            </span>
                            {item.orderNumber && (
                              <span className="rounded border border-border bg-background px-1.5 py-0.5 font-mono text-[10px] text-foreground">
                                {item.orderNumber}
                              </span>
                            )}
                          </div>
                          <span className="shrink-0 text-[10px] text-muted-foreground">
                            {formatNotificationTime(item.createdAt)}
                          </span>
                        </div>
                        <p className="mt-1 text-xs font-medium text-foreground line-clamp-1">
                          {item.subject.replace(/\s*\|\s*Prime Fresh Oil Mills$/i, "")}
                        </p>
                        <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground line-clamp-2">
                          {item.body}
                        </p>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {authenticated && (
            <div className="flex items-center justify-between border-t border-border px-4 py-2.5 text-[11px]">
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onOpenMyOrders();
                }}
                className="font-medium text-primary hover:underline cursor-pointer"
              >
                Open My Orders
              </button>
              <a href="/track" className="text-muted-foreground hover:text-foreground">
                Track Page →
              </a>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
