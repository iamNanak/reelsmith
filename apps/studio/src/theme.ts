// Light or dark: the person's saved choice, else their system's. index.html applies it before paint.
export type Theme = 'light' | 'dark';

export const THEME_KEY = 'reelsmith.theme';

export function initialTheme(saved: string | null, prefersLight: boolean): Theme {
  if (saved === 'light' || saved === 'dark') return saved;
  return prefersLight ? 'light' : 'dark';
}

export const otherTheme = (theme: Theme): Theme => (theme === 'light' ? 'dark' : 'light');

export function currentTheme(): Theme {
  return document.documentElement.dataset['theme'] === 'light' ? 'light' : 'dark';
}

export function setTheme(theme: Theme): void {
  document.documentElement.dataset['theme'] = theme;
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Private windows can refuse storage; the switch still applies for this visit.
  }
}
