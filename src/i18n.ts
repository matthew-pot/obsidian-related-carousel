import { getLanguage } from "obsidian";
import type { Strings } from "./locales/en";
import { LOCALES, resolveLocale, type Locale } from "./i18n-data";

type Key = keyof Strings;
type Args<K extends Key> = Strings[K] extends (...args: infer A) => string ? A : [];

let current: Strings | null = null;

function detectLanguage(): Locale {
  try {
    // getLanguage() exists from Obsidian 1.8.7, the minimum version.
    return resolveLocale(getLanguage());
  } catch {
    return "en";
  }
}

/** Look up a UI string. Function entries take arguments. */
export function t<K extends Key>(key: K, ...args: Args<K>): string {
  if (!current) current = LOCALES[detectLanguage()];
  const v: unknown = current[key] ?? LOCALES.en[key];
  if (typeof v === "function") return (v as (...a: Args<K>) => string)(...args);
  return typeof v === "string" ? v : key;
}
