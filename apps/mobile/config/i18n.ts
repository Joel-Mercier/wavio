// Hermes ships without a usable Intl.PluralRules; i18next then silently
// degrades to English-style one/other, breaking ru (_few/_many) and zh-CN
// (_other only). Must be imported before i18n.init.
import "intl-pluralrules";
import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import * as z from "zod";
import zodDe from "zod/v4/locales/de.js";
import zodEn from "zod/v4/locales/en.js";
import zodEs from "zod/v4/locales/es.js";
import zodFr from "zod/v4/locales/fr.js";
import zodIt from "zod/v4/locales/it.js";
import zodPl from "zod/v4/locales/pl.js";
import zodPtBr from "zod/v4/locales/pt-BR.js";
import zodRu from "zod/v4/locales/ru.js";
import zodTr from "zod/v4/locales/tr.js";
import zodCn from "zod/v4/locales/zh-CN.js";
import de from "@/i18n/de.json";
import en from "@/i18n/en.json";
import es from "@/i18n/es.json";
import fr from "@/i18n/fr.json";
import it from "@/i18n/it.json";
import pl from "@/i18n/pl.json";
import ptBr from "@/i18n/pt-BR.json";
import ru from "@/i18n/ru.json";
import tr from "@/i18n/tr.json";
import zhCn from "@/i18n/zh-CN.json";

const resources = {
  en,
  fr,
  de,
  it,
  es,
  "pt-BR": ptBr,
  "zh-CN": zhCn,
  ru,
  pl,
  tr,
};

export type TSupportedLanguages = keyof typeof resources;
export const SupportedLanguages = Object.keys(
  resources,
) as (keyof typeof resources)[];

export const LanguageNames: Record<TSupportedLanguages, string> = {
  en: "English",
  fr: "Français",
  de: "Deutsch",
  it: "Italiano",
  es: "Español",
  "pt-BR": "Português (Brasil)",
  "zh-CN": "简体中文",
  ru: "Русский",
  pl: "Polski",
  tr: "Türkçe",
};

const zodLocales = {
  en: zodEn,
  fr: zodFr,
  de: zodDe,
  "zh-CN": zodCn,
  ru: zodRu,
  it: zodIt,
  es: zodEs,
  "pt-BR": zodPtBr,
  pl: zodPl,
  tr: zodTr,
} satisfies Record<TSupportedLanguages, () => { localeError: unknown }>;

export function applyZodLocale(locale: TSupportedLanguages) {
  z.config(zodLocales[locale]());
}

i18n
  .use(initReactI18next) // passes i18n down to react-i18next
  .init({
    fallbackLng: "en",
    resources,
    debug: __DEV__,
    lng: "en", // language to use, more information here: https://www.i18next.com/overview/configuration-options#languages-namespaces-resources
    // you can use the i18n.changeLanguage function to change the language manually: https://www.i18next.com/overview/api#changelanguage
    // if you're using a language detector, do not define the lng option
    supportedLngs: SupportedLanguages,
    load: "currentOnly", // don't derive base codes (e.g. "zh" from "zh-CN"); we only support region-qualified locales
    interpolation: {
      escapeValue: false, // react already safes from xss
    },
  });

i18n.services?.formatter?.add("titlecase", (value) => {
  return `${value.charAt(0).toUpperCase()}${value.slice(1).toLowerCase()}`;
});

export default i18n;
