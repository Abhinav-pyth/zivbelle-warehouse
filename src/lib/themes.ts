export type ThemeKey = 'classic' | 'ocean' | 'forest' | 'sunset' | 'rose' | 'violet' | 'midnight';

export interface ThemeDef {
  key: ThemeKey;
  name: string;
  mode: 'light' | 'dark';
  accent: string;
  paper: string;
}

export const THEMES: readonly ThemeDef[] = [
  { key: 'classic', name: 'Classic', mode: 'light', accent: '#0a0a0a', paper: '#f6f6f5' },
  { key: 'ocean', name: 'Ocean', mode: 'light', accent: '#0b3d66', paper: '#edf4fb' },
  { key: 'forest', name: 'Forest', mode: 'light', accent: '#14532d', paper: '#f0f7f2' },
  { key: 'sunset', name: 'Sunset', mode: 'light', accent: '#9a3412', paper: '#fdf4ec' },
  { key: 'rose', name: 'Rose', mode: 'light', accent: '#9d174d', paper: '#fdf1f6' },
  { key: 'violet', name: 'Violet', mode: 'light', accent: '#4c1d95', paper: '#f4f1fb' },
  { key: 'midnight', name: 'Midnight', mode: 'dark', accent: '#e2e8f0', paper: '#0b0f14' },
];

export const DEFAULT_THEME: ThemeKey = 'classic';
export const THEME_STORAGE_KEY = 'ziv_theme';
export const THEME_KEYS: readonly ThemeKey[] = THEMES.map((t) => t.key);

export function isThemeKey(value: unknown): value is ThemeKey {
  return typeof value === 'string' && (THEME_KEYS as readonly string[]).includes(value);
}
