import { useCallback, useEffect, useState, type CSSProperties } from 'react';

export type ThemePreference = 'light' | 'sepia' | 'dark' | 'system';

export interface ReaderSettings {
  theme: ThemePreference;
  fontSize: number;
  measure: number;
}

export const SETTINGS_STORAGE_KEY = 'local-reader:settings';
export const MIN_FONT_SIZE = 15;
export const MAX_FONT_SIZE = 26;
export const MEASURE_OPTIONS = [
  { value: 640, label: 'Узкая' },
  { value: 720, label: 'Средняя' },
  { value: 820, label: 'Широкая' },
] as const;

export const DEFAULT_SETTINGS: ReaderSettings = {
  theme: 'system',
  fontSize: 18,
  measure: 720,
};

const THEME_COLORS: Record<'light' | 'sepia' | 'dark', string> = {
  light: '#f7f4ee',
  sepia: '#f3ead9',
  dark: '#181715',
};

function validateTheme(value: unknown): ThemePreference {
  return value === 'light' || value === 'sepia' || value === 'dark' || value === 'system'
    ? value
    : DEFAULT_SETTINGS.theme;
}

function loadSettings(): ReaderSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<ReaderSettings>;
    const fontSize =
      typeof parsed.fontSize === 'number' && Number.isFinite(parsed.fontSize)
        ? Math.min(MAX_FONT_SIZE, Math.max(MIN_FONT_SIZE, Math.round(parsed.fontSize)))
        : DEFAULT_SETTINGS.fontSize;
    const measure = MEASURE_OPTIONS.some((option) => option.value === parsed.measure)
      ? (parsed.measure as number)
      : DEFAULT_SETTINGS.measure;
    return { theme: validateTheme(parsed.theme), fontSize, measure };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function useSettings() {
  const [settings, setSettings] = useState<ReaderSettings>(loadSettings);

  useEffect(() => {
    try {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // Storage can be unavailable in private mode; settings simply won't persist.
    }
  }, [settings]);

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const resolved = settings.theme === 'system' ? (media.matches ? 'dark' : 'light') : settings.theme;
      const root = document.documentElement;
      root.dataset.theme = resolved;
      root.style.colorScheme = resolved === 'dark' ? 'dark' : 'light';
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLORS[resolved]);
    };
    apply();
    if (settings.theme !== 'system') return;
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [settings.theme]);

  const updateSettings = useCallback((patch: Partial<ReaderSettings>) => {
    setSettings((current) => ({ ...current, ...patch }));
  }, []);

  const style = {
    '--reader-font-size': `${settings.fontSize}px`,
    '--reader-measure': `${settings.measure}px`,
  } as CSSProperties;

  return { settings, updateSettings, style };
}
