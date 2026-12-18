// Bell with an unread badge; opens the latest notifications in a popover.
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Bell } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useNotifications } from "@/hooks/useNotifications";
import { useI18n } from "@/lib/i18nContext";
import { openNotificationLink } from "@/lib/notificationLinks";
import { cn } from "@/lib/utils";
import type { AppNotification } from "@/types";
import { NotificationList } from "./NotificationList";

const PREVIEW = 8;

/** Marks a notification read and follows its link (in-app path, or https in a new tab). */
export function useOpenNotification() {
  const { markRead } = useNotifications();
  const navigate = useNavigate();
  return (n: AppNotification) => {
    void markRead(n.id);
    if (n.link) openNotificationLink(n.link, navigate);
  };
}

export function NotificationBell({ testId = "notification-bell", className }: { testId?: string; className?: string }) {
  const { items, unread, markAllRead } = useNotifications();
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const openNotification = useOpenNotification();
  const label = unread > 0 ? t("notif.bellLabelUnread", { count: unread }) : t("notif.bellLabel");

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button variant="ghost" size="icon-sm" aria-label={label} data-testid={testId} className={cn("relative", className)}>
            <Bell className="h-5 w-5" aria-hidden />
            {unread > 0 && (
              <span
                className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[0.6rem] font-bold leading-none text-white"
                data-testid={`${testId}-badge`}
                aria-hidden
              >
                {unread > 9 ? "9+" : unread}
              </span>
            )}
          </Button>
        }
      />
      <PopoverContent align="end" className="w-[min(92vw,22rem)] gap-0 p-0">
        <div className="flex items-center justify-between border-b border-border/60 px-3 py-2.5">
          <p className="font-heading text-sm font-bold">{t("notif.title")}</p>
          {unread > 0 && (
            <button type="button" onClick={() => void markAllRead()} className="dense text-xs font-medium text-sky hover:underline">
              {t("notif.markAllRead")}
            </button>
          )}
        </div>
        <div className="max-h-[60vh] overflow-y-auto">
          <NotificationList
            compact
            items={items.slice(0, PREVIEW)}
            onOpen={(n) => {
              setOpen(false);
              openNotification(n);
            }}
          />
        </div>
        <Link
          to="/notifications"
          onClick={() => setOpen(false)}
          className="block border-t border-border/60 px-3 py-2.5 text-center text-xs font-medium text-sky hover:underline"
          data-testid={`${testId}-see-all`}
        >
          {t("notif.seeAll")}
        </Link>
      </PopoverContent>
    </Popover>
  );
}
