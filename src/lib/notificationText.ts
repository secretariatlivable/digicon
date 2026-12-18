// Turns a notification row (kind + data) into text in the reader's language.
// System notifications are stored without text so a language switch also
// translates the ones already received; announcements are shown as written.
import type { Language, Translate, TranslationKey } from "@/lib/i18n";
import type { AppNotification } from "@/types";

export type NotificationIcon =
  | "connection" | "followup" | "billing" | "account" | "announcement" | "blog" | "admin" | "generic";

export interface NotificationText {
  title: string;
  body: string;
  icon: NotificationIcon;
}

const str = (v: unknown): string => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
const num = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};

export const dateLocale = (lang: Language) => (lang === "fil" ? "fil-PH" : "en-PH");

function formatDate(value: unknown, lang: Language): string {
  const d = new Date(str(value));
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat(dateLocale(lang), { dateStyle: "medium", timeZone: "Asia/Manila" }).format(d);
}

function planName(value: unknown, t: Translate): string {
  const plan = str(value);
  if (plan === "business") return t("notif.plan.business");
  if (plan === "free") return t("notif.plan.free");
  return t("notif.plan.pro");
}

export function notificationText(n: AppNotification, t: Translate, lang: Language): NotificationText {
  const d = n.data ?? {};
  const name = str(d.name) || t("notif.someone");
  const plan = planName(d.plan, t);
  const count = num(d.count) ?? 0;
  const plural = (one: TranslationKey, many: TranslationKey) => (count === 1 ? t(one) : t(many, { count }));

  switch (n.kind) {
    case "connection.new":
      return {
        title: t("notif.connection.new.title", { name }),
        body: str(d.message) || str(d.company) || t("notif.connection.new.bodyDefault"),
        icon: "connection",
      };
    case "connection.nudge":
      return { title: t("notif.connection.nudge.title", { name }), body: t("notif.connection.nudge.body"), icon: "connection" };
    case "followups.due":
      return { title: plural("notif.followups.due.one", "notif.followups.due.many"), body: t("notif.followups.body"), icon: "followup" };
    case "followups.overdue":
      return { title: plural("notif.followups.overdue.one", "notif.followups.overdue.many"), body: t("notif.followups.body"), icon: "followup" };
    case "billing.activated": {
      const date = formatDate(d.expires_at, lang);
      return {
        title: t("notif.billing.activated.title", { plan }),
        body: date ? t("notif.billing.activated.body", { date }) : t("notif.billing.activated.bodyOpen", { plan }),
        icon: "billing",
      };
    }
    case "billing.expiring": {
      const days = num(d.days) ?? 7;
      return {
        title: days <= 1 ? t("notif.billing.expiring.one", { plan }) : t("notif.billing.expiring.many", { plan, days }),
        body: t("notif.billing.expiring.body", { plan }),
        icon: "billing",
      };
    }
    case "billing.expired":
      return { title: t("notif.billing.expired.title", { plan }), body: t("notif.billing.expired.body"), icon: "billing" };
    case "billing.changed":
      return { title: t("notif.billing.changed.title", { plan }), body: t("notif.billing.changed.body"), icon: "billing" };
    case "account.welcome":
      return { title: t("notif.account.welcome.title"), body: t("notif.account.welcome.body"), icon: "account" };
    case "blog.published":
      return { title: t("notif.blog.published.title"), body: str(d.title) || t("notif.blog.published.bodyDefault"), icon: "blog" };
    case "admin.signup":
      return { title: t("notif.admin.signup.title", { name }), body: t("notif.admin.signup.body"), icon: "admin" };
    case "admin.paid":
      return { title: t("notif.admin.paid.title", { name, plan }), body: t("notif.admin.paid.body"), icon: "admin" };
    case "announcement":
      return { title: str(n.title) || t("notif.generic.title"), body: str(n.body), icon: "announcement" };
    default:
      // A kind this build doesn't know yet (e.g. added server-side later).
      return { title: str(n.title) || t("notif.generic.title"), body: str(n.body), icon: "generic" };
  }
}
