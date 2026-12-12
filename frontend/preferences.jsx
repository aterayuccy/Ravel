import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { getLocale, getTheme, LOCALE_KEY, THEME_KEY, normalizeLocale, normalizeTheme, savePreference, translate } from './preferences.js';

const PreferencesContext = createContext(null);
export function PreferencesProvider({children, onLocaleChange}) {
  const [locale, updateLocale] = useState(getLocale), [theme, updateTheme] = useState(getTheme);
  const setLocale = useCallback(value => {
    const next = savePreference('locale', value);
    if (onLocaleChange) onLocaleChange(next);
    else updateLocale(next);
  }, [onLocaleChange]);
  const setTheme = useCallback(value => updateTheme(savePreference('theme', value)), []);
  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#151d19' : '#f5f6f2');
  }, [locale, theme]);
  useEffect(() => {
    const sync = event => {
      // A localized guide keeps the language indicated by its own URL.
      if (event.key === LOCALE_KEY && !onLocaleChange) setLocale(normalizeLocale(event.newValue));
      if (event.key === THEME_KEY) setTheme(normalizeTheme(event.newValue));
    };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, [setLocale, setTheme, onLocaleChange]);
  const t = useCallback((en, zh, params) => translate(en, zh, params, locale), [locale]);
  const value = useMemo(() => ({locale, setLocale, theme, setTheme, t}), [locale, setLocale, theme, setTheme, t]);
  return <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>;
}
export function usePreferences() {
  const context = useContext(PreferencesContext);
  if (!context) throw new Error('PreferencesProvider is required.');
  return context;
}
