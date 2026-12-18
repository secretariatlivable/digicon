// One live notification feed per signed-in session, shared by every bell on the page.
// The desktop sidebar and the mobile header are both mounted, so a per-bell
// subscription would deliver each notification (and its toast) twice.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18nContext";
import {
  deleteNotification,
  listNotifications,
  markAllRead as markAllReadApi,
  markRead as markReadApi,
  subscribeNotifications,
  unreadCount,
} from "@/lib/notifications";
import { notificationText } from "@/lib/notificationText";
import { openNotificationLink } from "@/lib/notificationLinks";
import type { AppNotification } from "@/types";

const LIST_KEY = ["notifications", "list"] as const;
const UNREAD_KEY = ["notifications", "unread"] as const;

interface NotificationsValue {
  items: AppNotification[];
  unread: number;
  isLoading: boolean;
  isError: boolean;
  markRead: (id: string) => Promise<void>;
  markAllRead: () => Promise<void>;
  remove: (id: string) => Promise<void>;
}

const NotificationsContext = createContext<NotificationsValue | null>(null);

const stripCount = (title: string) => title.replace(/^\(\d+\+?\)\s+/, "");

export function NotificationsProvider({
  children,
  onOpen,
}: {
  children: ReactNode;
  /** Opens a notification's link (the app passes react-router's navigate). */
  onOpen?: (link: string) => void;
}) {
  const { user } = useAuth();
  const { t, lang } = useI18n();
  const qc = useQueryClient();
  const userId = user?.id;

  const list = useQuery({ queryKey: LIST_KEY, queryFn: () => listNotifications(50), enabled: Boolean(userId) });
  const count = useQuery({ queryKey: UNREAD_KEY, queryFn: unreadCount, enabled: Boolean(userId) });

  const refetch = useCallback(() => {
    void qc.invalidateQueries({ queryKey: ["notifications"] });
  }, [qc]);

  // Keep the latest translator/opener without re-subscribing on every language change.
  const latest = useRef({ t, lang, onOpen });
  latest.current = { t, lang, onOpen };

  useEffect(() => {
    if (!userId) return;
    const unsubscribe = subscribeNotifications(
      userId,
      (n) => {
        let isNew = false;
        qc.setQueryData<AppNotification[]>(LIST_KEY, (old = []) => {
          if (old.some((x) => x.id === n.id)) return old;
          isNew = true;
          return [n, ...old].slice(0, 50);
        });
        if (!isNew) return;
        if (!n.read_at) qc.setQueryData<number>(UNREAD_KEY, (c = 0) => c + 1);
        const { t: tr, lang: lg, onOpen: open } = latest.current;
        const text = notificationText(n, tr, lg);
        toast(text.title, {
          description: text.body || undefined,
          action: n.link && open ? { label: tr("notif.view"), onClick: () => open(n.link) } : undefined,
        });
      },
      // After a reconnect, anything that arrived while offline is fetched again.
      (status) => {
        if (status === "SUBSCRIBED") refetch();
      },
    );
    const onFocus = () => refetch();
    window.addEventListener("focus", onFocus);
    return () => {
      unsubscribe();
      window.removeEventListener("focus", onFocus);
    };
  }, [userId, qc, refetch]);

  const unread = count.data ?? 0;

  useEffect(() => {
    const base = stripCount(document.title);
    document.title = unread > 0 ? `(${unread > 99 ? "99+" : unread}) ${base}` : base;
  }, [unread]);

  useEffect(() => () => { document.title = stripCount(document.title); }, []);

  const markRead = useCallback(
    async (id: string) => {
      const items = qc.getQueryData<AppNotification[]>(LIST_KEY) ?? [];
      const target = items.find((n) => n.id === id);
      if (!target || target.read_at) return;
      const now = new Date().toISOString();
      qc.setQueryData<AppNotification[]>(LIST_KEY, items.map((n) => (n.id === id ? { ...n, read_at: now } : n)));
      qc.setQueryData<number>(UNREAD_KEY, (c = 0) => Math.max(0, c - 1));
      try {
        await markReadApi(id);
      } catch {
        refetch();
      }
    },
    [qc, refetch],
  );

  const markAllRead = useCallback(async () => {
    const now = new Date().toISOString();
    qc.setQueryData<AppNotification[]>(LIST_KEY, (old = []) => old.map((n) => (n.read_at ? n : { ...n, read_at: now })));
    qc.setQueryData<number>(UNREAD_KEY, 0);
    try {
      await markAllReadApi();
    } catch {
      refetch();
    }
  }, [qc, refetch]);

  const remove = useCallback(
    async (id: string) => {
      const items = qc.getQueryData<AppNotification[]>(LIST_KEY) ?? [];
      const target = items.find((n) => n.id === id);
      qc.setQueryData<AppNotification[]>(LIST_KEY, items.filter((n) => n.id !== id));
      if (target && !target.read_at) qc.setQueryData<number>(UNREAD_KEY, (c = 0) => Math.max(0, c - 1));
      try {
        await deleteNotification(id);
      } catch {
        refetch();
      }
    },
    [qc, refetch],
  );

  const value = useMemo<NotificationsValue>(
    () => ({
      items: list.data ?? [],
      unread,
      isLoading: list.isLoading,
      isError: list.isError,
      markRead,
      markAllRead,
      remove,
    }),
    [list.data, list.isLoading, list.isError, unread, markRead, markAllRead, remove],
  );

  return <NotificationsContext.Provider value={value}>{children}</NotificationsContext.Provider>;
}

export function useNotifications(): NotificationsValue {
  const ctx = useContext(NotificationsContext);
  if (!ctx) throw new Error("useNotifications must be used within NotificationsProvider");
  return ctx;
}

/** The provider wired to the router, so toast "View" actions navigate in-app. */
export function NotificationsRoot({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  return <NotificationsProvider onOpen={(link) => openNotificationLink(link, navigate)}>{children}</NotificationsProvider>;
}
