import { format as _format } from "date-fns/format";
import { formatDistanceToNow as _formatDistanceToNow } from "date-fns/formatDistanceToNow";
import type { Locale } from "date-fns/locale";
import { de } from "date-fns/locale/de";
import { enUS as en } from "date-fns/locale/en-US";
import { es } from "date-fns/locale/es";
import { fr } from "date-fns/locale/fr";
import { it } from "date-fns/locale/it";
import { pl } from "date-fns/locale/pl";
import { ptBR } from "date-fns/locale/pt-BR";
import { ru } from "date-fns/locale/ru";
import { tr } from "date-fns/locale/tr";
import { zhCN } from "date-fns/locale/zh-CN";
import i18n from "@/config/i18n";

const locales: Record<string, Locale> = {
  en,
  fr,
  "zh-CN": zhCN,
  ru,
  de,
  it,
  es,
  "pt-BR": ptBR,
  pl,
  tr,
};

export const formatDistanceToNow = (date: Date) => {
  return _formatDistanceToNow(date, {
    locale: locales[i18n.language],
  });
};

export const format = (date: Date, formatString: string) => {
  return _format(date, formatString, {
    locale: locales[i18n.language],
  });
};

export const formatDuration = (seconds: number) => {
  const totalMinutes = Math.round(
    (Number.isFinite(seconds) ? seconds : 0) / 60,
  );
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;

  const parts: string[] = [];
  if (days > 0) {
    parts.push(i18n.t("app.shared.duration.day", { count: days }));
  }
  if (days > 0 || hours > 0) {
    parts.push(i18n.t("app.shared.duration.hour", { count: hours }));
  }
  parts.push(i18n.t("app.shared.duration.minute", { count: minutes }));

  return parts.join(" ");
};

export const formatSeconds = (seconds: number) => {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const total = Math.floor(seconds);
  const minutes = Math.floor(total / 60);
  const remaining = total % 60;
  return `${minutes}:${remaining.toString().padStart(2, "0")}`;
};

// Follows the device's 12/24-hour setting, which the app language doesn't carry.
export const formatClockTime = (
  ms: number,
  uses24hourClock: boolean | null | undefined,
) => {
  const pattern =
    uses24hourClock == null ? "p" : uses24hourClock ? "HH:mm" : "h:mm a";
  return format(new Date(ms), pattern);
};

// h:mm:ss once past the hour, for positions in a book.
export const formatLongSeconds = (seconds: number) => {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const total = Math.floor(seconds);
  const hours = Math.floor(total / 3600);
  if (hours === 0) return formatSeconds(total);
  const minutes = Math.floor((total % 3600) / 60);
  const remaining = total % 60;
  return `${hours}:${minutes.toString().padStart(2, "0")}:${remaining.toString().padStart(2, "0")}`;
};
