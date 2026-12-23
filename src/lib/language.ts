import { malayMessages } from "./malay-messages";

export type Language = "en" | "ms";
export type Message = keyof typeof malayMessages;
export type MessageValue = string | number;

export const LANGUAGE_COOKIE = "aras-air-language";
export const languageTag = { en: "en-MY", ms: "ms-MY" } satisfies Record<Language, string>;
export const manifestPath = { en: "/manifest.webmanifest", ms: "/manifest-ms.webmanifest" } satisfies Record<Language, string>;

export function parseLanguage(value: string | undefined): Language {
  return value === "ms" ? "ms" : "en";
}

export function translate(language: Language, message: Message, ...values: MessageValue[]): string {
  const template = language === "ms" ? malayMessages[message] : message;
  return template.replace(/\{(\d+)\}/g, (placeholder, index) => String(values[Number(index)] ?? placeholder));
}

export function translateLabel(language: Language, label: string): string {
  return Object.hasOwn(malayMessages, label) ? translate(language, label as Message) : label;
}

const feedbackTemplates = [
  "Synced {0} queued update(s).",
  "Snapshot saved with {0} map tiles.",
  "Report published in {0}.",
  "Vote failed (HTTP {0}).",
  "Map centred on {0}.",
  "Spam cooldown active. Wait {0}s before posting again.",
  "Too many sign-in attempts. Try again in {0} minutes.",
  "Too many requests. Try again in {0}s.",
  "The server could not save your update (HTTP {0}). Please try again.",
  "Unknown zone \"{0}\".",
  "This location is outside {0}. Adjust the pin or choose a zone that covers it.",
  "A zone with slug \"{0}\" already exists.",
] as const satisfies readonly Message[];

const feedbackPatterns = feedbackTemplates.map((message) => {
  const pattern = message.split("{0}")
    .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("(.+?)");
  return { message, pattern: new RegExp(`^${pattern}$`) };
});

// Existing API responses and offline queue entries store feedback in English.
export function translateFeedback(language: Language, feedback: string, fallback?: Message): string {
  if (language === "en") return feedback;
  if (Object.hasOwn(malayMessages, feedback)) return translate(language, feedback as Message);

  for (const { message, pattern } of feedbackPatterns) {
    const match = pattern.exec(feedback);
    if (match) return translate(language, message, ...match.slice(1));
  }

  return fallback ? translate(language, fallback) : feedback;
}
