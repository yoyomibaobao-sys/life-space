"use client";

import { useSyncExternalStore } from "react";
import {
  getStoredLanguage,
  getTranslations,
  setStoredLanguage,
  type Language,
} from "@/lib/i18n";
import { getAuthPublicHardeningCopy } from "@/lib/i18n/auth-public-hardening";

const LANGUAGE_EVENT = "lifespace-language-change";

// The bundled dictionaries, language snapshot and listeners are shared by every card.
const listeners = new Set<() => void>();
let activeLanguage: Language | undefined;

function languageSnapshot() {
  return activeLanguage ?? getStoredLanguage();
}

function handleLanguageChange() {
  const next = getStoredLanguage();
  if (activeLanguage === next) return;
  activeLanguage = next;
  document.documentElement.lang = next === "zh" ? "zh-CN" : "en";
  listeners.forEach(listener => listener());
}

function handleStorage(event: StorageEvent) {
  if (event.key === "lang" || event.key === null) handleLanguageChange();
}

function subscribeToLanguage(onStoreChange: () => void) {
  if (!listeners.size) {
    handleLanguageChange();
    window.addEventListener(LANGUAGE_EVENT, handleLanguageChange);
    window.addEventListener("storage", handleStorage);
  }
  listeners.add(onStoreChange);
  return () => {
    listeners.delete(onStoreChange);
    if (listeners.size) return;
    window.removeEventListener(LANGUAGE_EVENT, handleLanguageChange);
    window.removeEventListener("storage", handleStorage);
    activeLanguage = undefined;
  };
}

function setLanguage(next: Language) {
  setStoredLanguage(next);
  window.dispatchEvent(new CustomEvent<Language>(LANGUAGE_EVENT, { detail: next }));
}

function buildCopy(language: Language) {
  const base = getTranslations(language);
  return { ...base, auth: { ...base.auth, ...getAuthPublicHardeningCopy(language) } };
}
const bundledCopy: Partial<Record<Language, ReturnType<typeof buildCopy>>> = {};

function getServerLanguage(): Language {
  return "zh";
}

export function useLanguage() {
  const language = useSyncExternalStore(
    subscribeToLanguage,
    languageSnapshot,
    getServerLanguage
  );

  const t = bundledCopy[language] ??= buildCopy(language);
  return { language, setLanguage, t };
}
