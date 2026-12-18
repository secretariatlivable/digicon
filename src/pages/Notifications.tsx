// Notifications: everything DigiCon has told you, with filters.
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Settings2 } from "lucide-react";
import { ErrorState, LoadingState, SectionHeading } from "@/components/kit";
import { NotificationList, groupByDay } from "@/components/notifications/NotificationList";
import { useOpenNotification } from "@/components/notifications/NotificationBell";
import { Button } from "@/components/ui/button";
import { useNotifications } from "@/hooks/useNotifications";
import { useI18n } from "@/lib/i18nContext";
import { cn } from "@/lib/utils";
import type { NotificationCategory } from "@/types";

const CATEGORIES: NotificationCategory[] = ["connections", "followups", "billing", "account", "announcements", "admin"];

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
        active ? "border-primary bg-primary text-primary-foreground" : "border-border text-muted-foreground hover:bg-muted/50",
      )}
    >
      {children}
    </button>
  );
}

export default function NotificationsPage() {
  const { items, unread, isLoading, isError, markAllRead, remove } = useNotifications();
  const { t } = useI18n();
  const openNotification = useOpenNotification();
  const [onlyUnread, setOnlyUnread] = useState(false);
  const [category, setCategory] = useState<NotificationCategory | null>(null);

  // Only offer the categories this user actually has.
  const present = useMemo(() => CATEGORIES.filter((c) => items.some((n) => n.category === c)), [items]);
  const shown = items.filter((n) => (!onlyUnread || !n.read_at) && (!category || n.category === category));
  const groups = groupByDay(shown);

  return (
    <div className="mx-auto max-w-2xl" data-testid="notifications-page">
      <SectionHeading
        eyebrow={t("notif.title")}
        title={t("notif.subtitle")}
        action={
          <Button variant="ghost" size="sm" render={<Link to="/settings#notifications" />} aria-label={t("settings.notifications")}>
            <Settings2 className="h-4 w-4" aria-hidden />
          </Button>
        }
      />

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Chip active={!onlyUnread} onClick={() => setOnlyUnread(false)}>{t("notif.filter.all")}</Chip>
        <Chip active={onlyUnread} onClick={() => setOnlyUnread(true)}>{t("notif.filter.unread")}</Chip>
        {present.length > 1 && <span className="mx-1 h-4 w-px bg-border" aria-hidden />}
        {present.length > 1 &&
          present.map((c) => (
            <Chip key={c} active={category === c} onClick={() => setCategory(category === c ? null : c)}>
              {t(`notif.cat.${c}`)}
            </Chip>
          ))}
        {unread > 0 && (
          <Button variant="ghost" size="sm" className="ml-auto" onClick={() => void markAllRead()}>
            {t("notif.markAllRead")}
          </Button>
        )}
      </div>

      {isLoading && <LoadingState testId="notifications-loading" />}
      {isError && <ErrorState label={t("notif.loadError")} testId="notifications-error" />}

      {!isLoading && !isError && (
        <div className="glass overflow-hidden rounded-xl">
          {shown.length === 0 ? (
            <NotificationList items={[]} onOpen={openNotification} />
          ) : (
            (["today", "earlier"] as const).map((g) =>
              groups[g].length > 0 ? (
                <section key={g} aria-label={t(`notif.group.${g}`)}>
                  <p className="label-caps border-b border-border/60 bg-muted/20 px-4 py-2">{t(`notif.group.${g}`)}</p>
                  <NotificationList items={groups[g]} onOpen={openNotification} onDelete={(id) => void remove(id)} />
                </section>
              ) : null,
            )
          )}
        </div>
      )}
    </div>
  );
}
