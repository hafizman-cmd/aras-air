"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { LANGUAGE_COOKIE, languageTag, manifestPath, parseLanguage, translate, type Language, type Message, type MessageValue } from "@/lib/language";

type Translation = (message: Message, ...values: MessageValue[]) => string;

const LanguageContext = createContext<{
  language: Language;
  setLanguage: (language: Language) => void;
  t: Translation;
}>({ language: "en", setLanguage: () => {}, t: (message, ...values) => translate("en", message, ...values) });

export function LanguageProvider({ initialLanguage, children }: { initialLanguage: Language; children: ReactNode }) {
  const [language, setLanguage] = useState(initialLanguage);

  useEffect(() => {
    // The cached offline shell may have been saved with a different language.
    const preference = document.cookie.split("; ").find((entry) => entry.startsWith(`${LANGUAGE_COOKIE}=`));
    setLanguage(parseLanguage(preference?.slice(LANGUAGE_COOKIE.length + 1)));
  }, []);

  useEffect(() => {
    document.documentElement.lang = languageTag[language];
    document.querySelector('link[rel="manifest"]')?.setAttribute("href", manifestPath[language]);
  }, [language]);

  function updateLanguage(next: Language) {
    document.cookie = `${LANGUAGE_COOKIE}=${next}; Path=/; Max-Age=31536000; SameSite=Lax`;
    setLanguage(next);
  }

  return (
    <LanguageContext.Provider value={{ language, setLanguage: updateLanguage, t: (message, ...values) => translate(language, message, ...values) }}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage() {
  return useContext(LanguageContext);
}

export function Localized({ message, values = [] }: { message: Message; values?: MessageValue[] }) {
  return useLanguage().t(message, ...values);
}
