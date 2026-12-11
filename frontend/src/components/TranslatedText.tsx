import { useEffect, useState, type ImgHTMLAttributes } from "react";
import axiosClient from "../api/axiosClient";
import { lookupUiText, useLanguage, type Language } from "../contexts/LanguageContext";

interface TranslationResponse { success: boolean; translations: string[] }
interface TranslationOptions { ui?: boolean; preserve?: readonly string[] }

// One cache and in-flight registry for all pages, keyed by source + target language.
const cache = new Map<string, string>();
const pending = new Map<string, Promise<string>>();
// Do not retry a rate-limited source/target automatically during this page session.
const rateLimitedKeys = new Set<string>();
let pausedUntil = 0;

function recordRateLimit(error: unknown, key: string): void {
  if (typeof error !== "object" || error === null || !("response" in error)) return;
  const response = error.response;
  if (typeof response !== "object" || response === null || !("status" in response)
      || response.status !== 429) return;

  let delay = 60000;
  if ("headers" in response && typeof response.headers === "object" && response.headers !== null
      && "retry-after" in response.headers) {
    const value = response.headers["retry-after"];
    if (typeof value === "string" || typeof value === "number") {
      const seconds = Number(value);
      const milliseconds = Number.isFinite(seconds)
        ? seconds * 1000 : Date.parse(String(value)) - Date.now();
      if (Number.isFinite(milliseconds) && milliseconds > 0) delay = Math.max(delay, milliseconds);
    }
  }
  rateLimitedKeys.add(key);
  pausedUntil = Math.max(pausedUntil, Date.now() + delay);
}

function ensureRequestAllowed(key: string): void {
  if (rateLimitedKeys.has(key) || Date.now() < pausedUntil) {
    throw new Error("Translation requests paused after rate limiting");
  }
}
interface QueuedTranslation {
  key: string;
  language: Language;
  source: string;
  placeholders: Array<[string, string]>;
  resolve: (value: string) => void;
  reject: (error: unknown) => void;
}
const queue = new Map<string, QueuedTranslation>();
let batchTimer: ReturnType<typeof setTimeout> | undefined;
let batchRunning = false;

function scheduleBatch(): void {
  if (batchTimer !== undefined || batchRunning || queue.size === 0) return;
  batchTimer = setTimeout(() => { void flushBatch(); }, 100);
}

async function flushBatch(): Promise<void> {
  batchTimer = undefined;
  if (batchRunning) return;
  const first = queue.values().next().value;
  if (!first) return;
  const entries: QueuedTranslation[] = [];
  let totalLength = 0;
  for (const entry of queue.values()) {
    if (entry.language !== first.language) continue;
    if (entries.length >= 50 || totalLength + entry.source.length > 10000) break;
    queue.delete(entry.key);
    try {
      ensureRequestAllowed(entry.key);
      entries.push(entry);
      totalLength += entry.source.length;
    } catch (error: unknown) {
      entry.reject(error);
    }
  }
  if (entries.length === 0) { scheduleBatch(); return; }
  batchRunning = true;
  try {
    const { data } = await axiosClient.post<TranslationResponse>(
      "/translate",
      { texts: entries.map(entry => entry.source), targetLanguage: first.language },
      { timeout: 35000 }
    );
    if (!data.success || !Array.isArray(data.translations)
        || data.translations.length !== entries.length
        || !data.translations.every(value => typeof value === "string" && value.trim())) {
      throw new Error("Invalid translation batch response");
    }
    entries.forEach((entry, index) => {
      try {
        let translated = data.translations[index]!;
        for (const [marker, original] of entry.placeholders) {
          if (!translated.includes(marker)) throw new Error("Translation changed a protected value");
          translated = translated.split(marker).join(original);
        }
        cache.set(entry.key, translated);
        entry.resolve(translated);
      } catch (error: unknown) {
        entry.reject(error);
      }
    });
  } catch (error: unknown) {
    for (const entry of entries) {
      recordRateLimit(error, entry.key);
      entry.reject(error);
    }
    // Drop queued work during a quota pause; do not schedule a retry timer.
    if (Date.now() < pausedUntil) {
      for (const entry of queue.values()) entry.reject(error);
      queue.clear();
    }
  } finally {
    batchRunning = false;
    scheduleBatch();
  }
}

function loadTranslation(
  text: string,
  language: Language,
  key: string,
  _preserve: readonly string[]
): Promise<string> {
  const cached = cache.get(key);
  if (cached !== undefined) {
    return Promise.resolve(cached);
  }

  const existing = pending.get(key);
  if (existing) {
    return existing;
  }

  if (text.length > 10000) {
    return Promise.reject(
      new Error("Translation text is too long")
    );
  }

  try {
    ensureRequestAllowed(key);
  } catch (error: unknown) {
    return Promise.reject(error);
  }

  const request = new Promise<string>((resolve, reject) => {
    queue.set(key, {
      key,
      language,
      source: text,
      placeholders: [],
      resolve,
      reject,
    });

    scheduleBatch();
  }).finally(() => {
    pending.delete(key);
  });

  pending.set(key, request);

  return request;
}

export async function translateDisplayText(
  text: string, language: Language, options: TranslationOptions = {}
): Promise<string> {
  const staticText = options.ui ? lookupUiText(text, language) : undefined;
  if (staticText !== undefined) return staticText;
  if (!text.trim() || !/[\p{L}]/u.test(text)) return text;
  try {
    return await loadTranslation(text, language, JSON.stringify([language, text]), options.preserve ?? []);
  } catch {
    return text;
  }
}

export function useTranslatedText(text: string, options: TranslationOptions = {}): string {
  const { language } = useLanguage();
  const staticText = options.ui ? lookupUiText(text, language) : undefined;
  const key = JSON.stringify([language, text]);
  const protectedKey = JSON.stringify(options.preserve ?? []);
  const [result, setResult] = useState<{ key: string; text: string } | null>(null);

  useEffect(() => {
    if (!text.trim() || staticText !== undefined || !/[\p{L}]/u.test(text)) return;
    let active = true;
    const preserve: string[] = JSON.parse(protectedKey);
    void loadTranslation(text, language, key, preserve).then(
      translated => { if (active) setResult({ key, text: translated }); },
      () => { if (active) setResult({ key, text }); }
    );
    return () => { active = false; };
  }, [text, language, key, staticText, protectedKey]);

  return staticText ?? (text.trim() ? cache.get(key) ?? (result?.key === key ? result.text : text) : text);
}

export default function TranslatedText({ text, ui, preserve }: { text: string } & TranslationOptions) {
  return <>{useTranslatedText(text, { ui, preserve })}</>;
}

export function TranslatedImage({ alt = "", ...props }: ImgHTMLAttributes<HTMLImageElement>) {
  const translatedAlt = useTranslatedText(alt);
  return <img {...props} alt={translatedAlt} />;
}
