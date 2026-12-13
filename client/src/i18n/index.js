/**
 * Minimal i18n: flat JSON dictionaries, t(key, vars) with {name}
 * placeholders, English fallback per key.
 *
 * Language choice:
 *  - Inside a club scheduler the club's language always applies. The club's
 *    administrators set it (Administration > Club details), so every page and
 *    every email for that club stays in one language.
 *  - On the main site: the visitor's choice (localStorage 'rrs.lang', set by the
 *    picker in the header), then navigator.languages, then 'en'. That choice is
 *    also the default language of a club created from Get Started.
 */
import { createContext, createElement, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import en from './en.json';
import fr from './fr.json';
import de from './de.json';
import it from './it.json';
import es from './es.json';
import pt from './pt.json';
import nl from './nl.json';
import da from './da.json';
import sv from './sv.json';
import fi from './fi.json';
import hr from './hr.json';
import el from './el.json';
import ja from './ja.json';
import zh from './zh.json';

export const SUPPORTED = ['en', 'fr', 'de', 'it', 'es', 'pt', 'nl', 'da', 'sv', 'fi', 'hr', 'el', 'ja', 'zh'];
const DICTS = { en, fr, de, it, es, pt, nl, da, sv, fi, hr, el, ja, zh };
const STORAGE_KEY = 'rrs.lang';

function normalise(code) {
  if (!code) return null;
  const base = String(code).toLowerCase().split(/[-_]/)[0];
  return SUPPORTED.includes(base) ? base : null;
}

function storedLang() {
  try {
    return normalise(window.localStorage.getItem(STORAGE_KEY));
  } catch {
    return null;
  }
}

function browserLang() {
  const list = (typeof navigator !== 'undefined' && (navigator.languages || [navigator.language])) || [];
  for (const code of list) {
    const found = normalise(code);
    if (found) return found;
  }
  return null;
}

/** The language to use given an optional club language. */
export function resolveLang(clubLang) {
  return normalise(clubLang) || storedLang() || browserLang() || 'en';
}

function interpolate(text, vars) {
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (match, name) => (name in vars ? String(vars[name]) : match));
}

/** Translate for a given language (English fallback per key). */
export function translate(lang, key, vars) {
  const text = DICTS[lang]?.[key] ?? en[key] ?? key;
  return interpolate(text, vars);
}

/** True when the key exists in English or the language. */
export function hasKey(lang, key) {
  return key in (DICTS[lang] || {}) || key in en;
}

/**
 * Substitute React nodes for {name} placeholders:
 * tNodes(lang, 'start.accept', { terms: <Link>..</Link> }) -> array of nodes.
 */
export function translateNodes(lang, key, nodes) {
  const text = DICTS[lang]?.[key] ?? en[key] ?? key;
  const parts = text.split(/(\{\w+\})/g);
  return parts.map((part, i) => {
    const m = /^\{(\w+)\}$/.exec(part);
    if (m && m[1] in nodes) return createElement('span', { key: i, className: 'i18n-node' }, nodes[m[1]]);
    return part;
  });
}

const I18nContext = createContext(null);

export function I18nProvider({ children }) {
  const [clubLang, setClubLang] = useState(null);
  const [override, setOverride] = useState(0); // bumped when the stored choice changes
  const lang = useMemo(() => resolveLang(clubLang), [clubLang, override]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const setLang = useCallback((code) => {
    const next = normalise(code);
    if (!next) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      /* private mode: the choice lasts until reload */
    }
    setOverride((n) => n + 1);
  }, []);

  const value = useMemo(() => {
    const t = (key, vars) => translate(lang, key, vars);
    const tx = (key, nodes) => translateNodes(lang, key, nodes);
    // Message for an ApiError: error.<code> if known, else the server's English message.
    const errorText = (err) => {
      if (!err) return '';
      const code = err.code || err.data?.error;
      const key = `error.${code}`;
      if (code && hasKey(lang, key)) {
        const field = err.data?.field;
        return t(key, {
          field: field ? (hasKey(lang, `field.${field}`) ? t(`field.${field}`) : field) : '',
          count: err.data?.reservations ?? '',
        });
      }
      return err.data?.message || err.message || t('error.generic');
    };
    // inClub: the language is fixed by the club, so the picker is hidden.
    return { lang, t, tx, errorText, setLang, setClubLang, inClub: !!normalise(clubLang) };
  }, [lang, setLang, clubLang]);

  return createElement(I18nContext.Provider, { value }, children);
}

export function useI18n() {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error('useI18n must be used inside <I18nProvider>');
  return ctx;
}
