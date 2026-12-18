// A list of notifications, rendered in the reader's language.
// Used by the bell (latest few) and the Notifications page (everything).
import {
  Bell, CalendarClock, CreditCard, Megaphone, Newspaper, Shield, Sparkles, Trash2, UserPlus, type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18nContext";
import { dateLocale, notificationText, type NotificationIcon } from "@/lib/notificationText";
import type { AppNotification } from "@/types";

const ICONS: Record<NotificationIcon, LucideIcon> = {
  connection: UserPlus,
  followup: CalendarClock,
  billing: CreditCard,
  account: Sparkles,
  announcement: Megaphone,
  blog: Newspaper,
  admin: Shield,
  generic: Bell,
};

/** Calendar day in Manila, so "today" matches what the user sees on the wall. */
const manilaDay = (d: Date) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);

export function groupByDay(items: AppNotification[], now = new Date()) {
  const today = manilaDay(now);
  const out = { today: [] as AppNotification[], earlier: [] as AppNotification[] };
  for (const n of items) (manilaDay(new Date(n.created_at)) === today ? out.today : out.earlier).push(n);
  return out;
}

function useRelativeTime(now: Date) {
  const { t, lang } = useI18n();
  const rtf = new Intl.RelativeTimeFormat(dateLocale(lang), { numeric: "auto" });
  return (iso: string) => {
    const secs = Math.round((new Date(iso).getTime() - now.getTime()) / 1000);
    if (Number.isNaN(secs)) return "";
    const abs = Math.abs(secs);
    if (abs < 60) return t("notif.justNow");
    if (abs < 3600) return rtf.format(Math.round(secs / 60), "minute");
    if (abs < 86400) return rtf.format(Math.round(secs / 3600), "hour");
    if (abs < 7 * 86400) return rtf.format(Math.round(secs / 86400), "day");
    return new Intl.DateTimeFormat(dateLocale(lang), { dateStyle: "medium", timeZone: "Asia/Manila" }).format(new Date(iso));
  };
}

interface Props {
  items: AppNotification[];
  onOpen: (n: AppNotification) => void;
  onDelete?: (id: string) => void;
  /** Injected in tests; defaults to the current time. */
  now?: Date;
  compact?: boolean;
}

export function NotificationList({ items, onOpen, onDelete, now = new Date(), compact = false }: Props) {
  const { t, lang } = useI18n();
  const relative = useRelativeTime(now);

  if (items.length === 0) {
    return (
      <div className="px-4 py-10 text-center" data-testid="notifications-empty">
        <Bell className="mx-auto h-8 w-8 text-muted-foreground/60" aria-hidden />
        <p className="mt-3 text-sm font-medium">{t("notif.empty")}</p>
        <p className="dense mx-auto mt-1 max-w-xs text-xs text-muted-foreground">{t("notif.emptyBody")}</p>
      </div>
    );
  }

  return (
    <ul className="divide-y divide-border/60" data-testid="notifications-list">
      {items.map((n) => {
        const text = notificationText(n, t, lang);
        const Icon = ICONS[text.icon] ?? Bell;
        const unread = !n.read_at;
        return (
          <li key={n.id} className="group relative">
            <button
              type="button"
              onClick={() => onOpen(n)}
              data-testid={`notification-${n.id}`}
              className={cn(
                "flex w-full items-start gap-3 text-left transition-colors hover:bg-muted/40 focus-visible:bg-muted/40 focus-visible:outline-none",
                compact ? "px-3 py-2.5" : "px-4 py-3.5",
                onDelete && "pr-12",
              )}
            >
              <span
                className={cn(
                  "mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full",
                  unread ? "bg-primary/15 text-sky" : "bg-muted text-muted-foreground",
                )}
                aria-hidden
              >
                <Icon className="h-4 w-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className={cn("block text-sm leading-snug", unread ? "font-semibold" : "font-medium text-foreground/85")}>
                  {text.title}
                </span>
                {text.body && (
                  <span className={cn("dense mt-0.5 block text-xs text-muted-foreground", compact && "line-clamp-2")}>
                    {text.body}
                  </span>
                )}
                <span className="dense mt-1 block text-[0.7rem] text-muted-foreground">{relative(n.created_at)}</span>
              </span>
              {unread && (
                <span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-sky" data-testid="notification-unread-dot">
                  <span className="sr-only">Unread</span>
                </span>
              )}
            </button>
            {onDelete && (
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                aria-label={t("notif.delete")}
                title={t("notif.delete")}
                onClick={() => onDelete(n.id)}
                className="absolute right-2 top-3 opacity-100 sm:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100"
              >
                <Trash2 className="h-4 w-4" aria-hidden />
              </Button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
