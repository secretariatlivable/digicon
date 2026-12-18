// Settings → notifications, language and theme. Each change saves straight away.
import { useMutation } from "@tanstack/react-query";
import { Bell, Globe, Moon, Sun, SunMoon, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { useTheme, type Theme } from "@/components/theme-provider";
import { apiPatch } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { Language, TranslationKey } from "@/lib/i18n";
import { useI18n } from "@/lib/i18nContext";
import { cn } from "@/lib/utils";
import type { NotificationPrefs, User } from "@/types";

type Switchable = keyof NotificationPrefs;

const CATEGORIES: { key: Switchable | "billing" | "account"; locked?: boolean; adminOnly?: boolean }[] = [
  { key: "connections" },
  { key: "followups" },
  { key: "announcements" },
  { key: "billing", locked: true },
  { key: "account", locked: true },
  { key: "admin", adminOnly: true },
];

function Switch({ id, checked, disabled, onChange, label }: {
  id: string; checked: boolean; disabled?: boolean; onChange: (v: boolean) => void; label: string;
}) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border border-transparent transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-60",
        checked ? "bg-primary" : "bg-muted",
      )}
    >
      <span className={cn("inline-block h-5 w-5 rounded-full bg-white shadow transition-transform", checked ? "translate-x-5" : "translate-x-0.5")} />
    </button>
  );
}

function Choice<T extends string>({ name, value, options, onChange }: {
  name: string; value: T; options: { value: T; label: string; icon?: LucideIcon }[]; onChange: (v: T) => void;
}) {
  return (
    <div role="radiogroup" aria-label={name} className="inline-flex flex-wrap gap-1 rounded-lg border border-border p-1">
      {options.map(({ value: v, label, icon: Icon }) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={value === v}
          onClick={() => onChange(v)}
          className={cn(
            "flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm transition-colors",
            value === v ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted/60",
          )}
        >
          {Icon && <Icon className="h-4 w-4" aria-hidden />}
          {label}
        </button>
      ))}
    </div>
  );
}

export function PreferencesSettings() {
  const { user, isAdmin, refreshProfile } = useAuth();
  const { t, lang, setLang } = useI18n();
  const { theme, setTheme } = useTheme();
  const prefs: NotificationPrefs = user?.notification_prefs ?? {};

  const save = useMutation({
    mutationFn: (patch: Partial<Pick<User, "notification_prefs" | "theme">>) => apiPatch<User>("/auth/profile", patch),
    onSuccess: async () => {
      await refreshProfile();
      toast.success(t("settings.prefsSaved"));
    },
    onError: () => toast.error(t("settings.prefsError")),
  });

  const toggle = (key: Switchable, on: boolean) => save.mutate({ notification_prefs: { ...prefs, [key]: on } });
  const chooseTheme = (next: Theme) => {
    setTheme(next);
    save.mutate({ theme: next });
  };

  return (
    <>
      <section id="notifications" className="glass scroll-mt-20 rounded-xl p-5" aria-labelledby="pref-notifications">
        <h2 id="pref-notifications" className="font-heading flex items-center gap-2 text-base font-bold">
          <Bell className="h-4 w-4 text-sky" aria-hidden /> {t("settings.notifications")}
        </h2>
        <p className="dense mt-1 text-sm text-muted-foreground">{t("settings.notificationsHelp")}</p>
        <ul className="mt-4 divide-y divide-border/60">
          {CATEGORIES.filter((c) => !c.adminOnly || isAdmin).map(({ key, locked }) => {
            const label = t(`notif.cat.${key}` as TranslationKey);
            const checked = locked ? true : prefs[key as Switchable] !== false;
            return (
              <li key={key} className="flex items-center justify-between gap-4 py-3">
                <label htmlFor={`pref-${key}`} className="min-w-0">
                  <span className="block text-sm font-medium">{label}</span>
                  <span className="dense block text-xs text-muted-foreground">
                    {t(`notif.cat.${key}Help` as TranslationKey)}
                    {locked && <> · {t("settings.alwaysOn")}</>}
                  </span>
                </label>
                <Switch
                  id={`pref-${key}`}
                  label={label}
                  checked={checked}
                  disabled={locked || save.isPending}
                  onChange={(v) => toggle(key as Switchable, v)}
                />
              </li>
            );
          })}
        </ul>
      </section>

      <section className="glass rounded-xl p-5" aria-labelledby="pref-language">
        <h2 id="pref-language" className="font-heading flex items-center gap-2 text-base font-bold">
          <Globe className="h-4 w-4 text-sky" aria-hidden /> {t("settings.language")}
        </h2>
        <p className="dense mb-3 mt-1 text-sm text-muted-foreground">{t("settings.languageHelp")}</p>
        <Choice<Language>
          name={t("settings.language")}
          value={lang}
          onChange={(v) => void setLang(v)}
          options={[
            { value: "en", label: t("settings.english") },
            { value: "fil", label: t("settings.filipino") },
          ]}
        />
      </section>

      <section className="glass rounded-xl p-5" aria-labelledby="pref-theme">
        <h2 id="pref-theme" className="font-heading flex items-center gap-2 text-base font-bold">
          <SunMoon className="h-4 w-4 text-sky" aria-hidden /> {t("settings.theme")}
        </h2>
        <p className="dense mb-3 mt-1 text-sm text-muted-foreground">{t("settings.themeHelp")}</p>
        <Choice<Theme>
          name={t("settings.theme")}
          value={theme}
          onChange={chooseTheme}
          options={[
            { value: "light", label: t("settings.light"), icon: Sun },
            { value: "dark", label: t("settings.dark"), icon: Moon },
            { value: "system", label: t("settings.system"), icon: SunMoon },
          ]}
        />
      </section>
    </>
  );
}
