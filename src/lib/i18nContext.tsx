// Interface language for the whole app (English / Filipino).
// Signed in: the profile's language, saved to the profile so it follows the user.
// Signed out: the browser's stored choice, else the device language.
// A choice made while signed out is carried into the account at sign-up or
// sign-in (it's the person's most recent, explicit choice).
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { apiPatch } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { translate, type Language, type Translate } from "@/lib/i18n";
import { dateLocale } from "@/lib/notificationText";

const STORAGE_KEY = "digicon.language";
/** Set when the language was picked while signed out; cleared once saved to a profile. */
const PENDING_KEY = "digicon.language.pending";

function readPending(): Language | null {
  try {
    const pending = window.localStorage.getItem(PENDING_KEY);
    return isLanguage(pending) ? pending : null;
  } catch {
    return null;
  }
}

interface I18nValue {
  lang: Language;
  setLang: (next: Language) => Promise<void>;
  t: Translate;
  locale: "en-PH" | "fil-PH";
}

const I18nContext = createContext<I18nValue | null>(null);

const isLanguage = (v: unknown): v is Language => v === "en" || v === "fil";

function initialLanguage(profileLang: unknown): Language {
  if (isLanguage(profileLang)) return profileLang;
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (isLanguage(stored)) return stored;
  } catch {
    // Storage unavailable (private mode): fall through.
  }
  const device = typeof navigator !== "undefined" ? navigator.language.toLowerCase() : "";
  return device.startsWith("fil") || device.startsWith("tl") ? "fil" : "en";
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const profileLang = user?.language;
  const [lang, setLangState] = useState<Language>(() => initialLanguage(profileLang));

  // Adopt the profile's language when the account loads or changes, unless the
  // person just picked one while signed out: then save that to the account.
  useEffect(() => {
    if (!user?.id) return;
    const pending = readPending();
    if (pending) {
      setLangState(pending);
      try {
        window.localStorage.removeItem(PENDING_KEY);
      } catch {
        // Nothing to clear.
      }
      if (pending !== profileLang) {
        apiPatch("/auth/profile", { language: pending }).catch((error) =>
          console.warn("[DigiCon] Couldn't save the language to your profile:", error),
        );
      }
      return;
    }
    if (isLanguage(profileLang)) setLangState(profileLang);
  }, [profileLang, user?.id]);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const userId = user?.id;
  const setLang = useCallback(
    async (next: Language) => {
      setLangState(next);
      try {
        window.localStorage.setItem(STORAGE_KEY, next);
        if (userId) window.localStorage.removeItem(PENDING_KEY);
        else window.localStorage.setItem(PENDING_KEY, next);
      } catch {
        // Kept in memory for this visit.
      }
      if (userId) {
        try {
          await apiPatch("/auth/profile", { language: next });
        } catch (error) {
          console.warn("[DigiCon] Couldn't save the language to your profile:", error);
        }
      }
    },
    [userId],
  );

  const value = useMemo<I18nValue>(
    () => ({ lang, setLang, t: (key, vars) => translate(key, lang, vars), locale: dateLocale(lang) }),
    [lang, setLang],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nValue {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error("useI18n must be used within I18nProvider");
  return ctx;
}

/** The older `[lang, setLang]` shape some pages use. */
export function useLanguage(): [Language, (next: Language) => void] {
  const { lang, setLang } = useI18n();
  return [lang, (next) => void setLang(next)];
}
