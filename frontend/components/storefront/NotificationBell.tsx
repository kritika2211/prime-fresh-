import { useCallback, useEffect, useRef, useState } from "react";
import {
  Bell,
  CheckCheck,
  CheckCircle2,
  Clock,
  CreditCard,
  FileText,
  Package,
  Truck,
  X,
  XCircle,
} from "lucide-react";
import {
  fetchMyNotificationsFn,
  markMyNotificationsReadFn,
} from "@backend/routes/customer.routes";
import type { CustomerNotificationRecord } from "@backend/models/types";

export function formatNotificationTime(iso: string): string {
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
    timeZone: "Asia/Kolkata",
  });
}

export function getCompactNotificationCopy(item: CustomerNotificationRecord): {
  title: string;
  description: string;
  icon: "package" | "file" | "check" | "clock" | "truck" | "payment" | "cancel";
} {
  const ref = item.orderNumber ? ` ${item.orderNumber}` : "";
  switch (item.eventType) {
    case "order_received":
      return {
        title: "Order Received",
        description: ref ? `We've received your order${ref}.` : "We've received your order.",
        icon: "package",
      };
    case "quotation_sent":
    case "quotation_revised":
      return {
        title: "Quotation Ready",
        description: ref
          ? `Your quotation for${ref} is ready for review.`
          : "Your quotation is ready for review.",
        icon: "file",
      };
    case "quotation_accepted":
      return {
        title: "Quotation Accepted",
        description: "Your quotation has been accepted.",
        icon: "check",
      };
    case "quotation_rejected":
      return {
        title: "Quotation Declined",
        description: ref ? `Quotation for${ref} was declined.` : "Your quotation was declined.",
        icon: "cancel",
      };
    case "changes_requested":
      return {
        title: "Changes Requested",
        description: "Your quotation change request was sent.",
        icon: "file",
      };
    case "order_confirmed":
    case "order_accepted":
      return {
        title: "Order Confirmed",
        description: ref ? `Your order${ref} is confirmed.` : "Your order is confirmed.",
        icon: "check",
      };
    case "processing_started":
      return {
        title: "Order Processing",
        description: "Your order is being prepared.",
        icon: "clock",
      };
    case "ready_for_dispatch":
    case "delivery_scheduled":
      return {
        title: "Ready for Dispatch",
        description: "Your order is scheduled for dispatch.",
        icon: "truck",
      };
    case "order_dispatched":
      return {
        title: "Order Dispatched",
        description: "Your order has been dispatched.",
        icon: "truck",
      };
    case "order_delivered":
      return {
        title: "Order Delivered",
        description: "Your order has been delivered.",
        icon: "check",
      };
    case "payment_received":
      return {
        title: "Payment Received",
        description: "Your payment has been received.",
        icon: "payment",
      };
    case "order_cancelled":
      return {
        title: "Order Cancelled",
        description: ref ? `Your order${ref} was cancelled.` : "Your order was cancelled.",
        icon: "cancel",
      };
    case "account_welcome":
      return {
        title: "Account Ready",
        description: "Your buyer account is active.",
        icon: "check",
      };
    default: {
      const cleanSubject = item.subject.replace(/\s*\|\s*Prime Fresh Oil Mills$/i, "").trim();
      return {
        title: cleanSubject || "Order Update",
        description: ref ? `Update on order${ref}.` : "Your order has been updated.",
        icon: "package",
      };
    }
  }
}

export function dedupeNotifications(
  items: CustomerNotificationRecord[],
): CustomerNotificationRecord[] {
  const result: CustomerNotificationRecord[] = [];
  const seenKeys = new Map<string, number>();
  for (const item of items) {
    const key = item.orderNumber ? `${item.orderNumber}::${item.eventType}` : item.id;
    const existingIdx = seenKeys.get(key);
    if (existingIdx === undefined) {
      seenKeys.set(key, result.length);
      result.push(item);
    } else if (!item.isRead && result[existingIdx]?.isRead) {
      // Preserve unread state if a duplicate record in the same group is unread
      result[existingIdx] = { ...result[existingIdx]!, isRead: false, readAt: null };
    }
  }
  return result;
}

function NotificationIcon({
  kind,
}: {
  kind: "package" | "file" | "check" | "clock" | "truck" | "payment" | "cancel";
}) {
  const cls = "h-3.5 w-3.5 shrink-0 text-primary";
  switch (kind) {
    case "file":
      return <FileText className={cls} />;
    case "check":
      return <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />;
    case "clock":
      return <Clock className={cls} />;
    case "truck":
      return <Truck className={cls} />;
    case "payment":
      return <CreditCard className="h-3.5 w-3.5 shrink-0 text-emerald-400" />;
    case "cancel":
      return <XCircle className="h-3.5 w-3.5 shrink-0 text-rose-400" />;
    default:
      return <Package className={cls} />;
  }
}

export function CompactNotificationList({
  items,
  onSelect,
}: {
  items: CustomerNotificationRecord[];
  onSelect: (item: CustomerNotificationRecord) => void;
}) {
  const deduped = dedupeNotifications(items);
  return (
    <ul className="divide-y divide-border/70">
      {deduped.map((item) => {
        const isUnread = !item.isRead;
        const copy = getCompactNotificationCopy(item);
        return (
          <li key={item.id}>
            <button
              type="button"
              onClick={() => onSelect(item)}
              className={`flex w-full items-start gap-2.5 px-3 py-2.5 text-left transition hover:bg-background/70 cursor-pointer ${
                isUnread ? "bg-primary/5" : ""
              }`}
            >
              <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-border bg-background">
                <NotificationIcon kind={copy.icon} />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 min-w-0">
                    <span className="truncate text-xs font-semibold text-foreground">
                      {copy.title}
                    </span>
                    {isUnread && (
                      <span
                        className="h-1.5 w-1.5 shrink-0 rounded-full bg-primary"
                        aria-label="Unread"
                      />
                    )}
                  </span>
                  <span className="shrink-0 text-[10px] text-muted-foreground/80">
                    {formatNotificationTime(item.createdAt)}
                  </span>
                </div>
                <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                  {copy.description}
                </p>
              </div>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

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
        const deduped = dedupeNotifications(res.data.notifications);
        setNotifications(deduped);
        setUnreadCount(deduped.filter((n) => !n.isRead).length);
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
          className="fixed right-3 top-14 z-50 w-[calc(100vw-1.5rem)] max-w-xs sm:max-w-sm rounded-xl border border-border bg-card shadow-2xl sm:absolute sm:right-0 sm:top-full sm:mt-2 sm:w-80"
        >
          <div className="flex items-center justify-between border-b border-border px-3 py-2.5">
            <div className="flex items-center gap-1.5">
              <h3 className="text-xs font-semibold text-foreground">Notifications</h3>
              {unreadCount > 0 && (
                <span className="rounded-full bg-primary/15 px-1.5 py-0.5 text-[10px] font-medium text-primary tabular-nums">
                  {unreadCount}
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
                  <CheckCheck className="h-3 w-3" />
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

          <div className="max-h-80 overflow-y-auto">
            {loading ? (
              <div className="px-3 py-6 text-center text-xs text-muted-foreground">
                Loading…
              </div>
            ) : !authenticated ? (
              <div className="px-4 py-5 text-center space-y-2.5">
                <p className="text-xs font-medium text-foreground">Sign in for order updates</p>
                <div className="flex items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      onOpenMyOrders();
                    }}
                    className="rounded-lg bg-gold px-3 py-1.5 text-xs font-medium text-primary-foreground shadow-gold hover:brightness-110 cursor-pointer"
                  >
                    My Orders
                  </button>
                  <a
                    href="/track"
                    className="rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-foreground hover:border-primary hover:text-primary"
                  >
                    Track Order
                  </a>
                </div>
              </div>
            ) : notifications.length === 0 ? (
              <div className="px-4 py-6 text-center text-xs text-muted-foreground">
                No notifications yet.
              </div>
            ) : (
              <CompactNotificationList items={notifications} onSelect={handleClickNotification} />
            )}
          </div>

          {authenticated && (
            <div className="flex items-center justify-between border-t border-border px-3 py-2 text-[11px]">
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onOpenMyOrders();
                }}
                className="font-medium text-primary hover:underline cursor-pointer"
              >
                My Orders
              </button>
              <a href="/track" className="text-muted-foreground hover:text-foreground">
                Track Order →
              </a>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
