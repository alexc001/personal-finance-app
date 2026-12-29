import { useEffect, useState } from 'react';

export type ThemePref = 'system' | 'light' | 'dark';
export type Accent = 'blue' | 'emerald' | 'violet' | 'teal' | 'rose' | 'amber' | 'graphite';
export type Surface = 'paper' | 'cool' | 'white';
export type Density = 'comfortable' | 'compact';
export type ScenePref = 'auto' | 'night' | 'clouds' | 'off';

export const ACCENTS: { key: Accent; label: string; light: string; dark: string }[] = [
  { key: 'blue', label: 'Blue', light: '#1f4fd1', dark: '#7aa2ff' },
  { key: 'emerald', label: 'Emerald', light: '#0f7b5a', dark: '#4fd1a5' },
  { key: 'violet', label: 'Violet', light: '#5b3fd6', dark: '#a493ff' },
  { key: 'teal', label: 'Teal', light: '#0e7490', dark: '#5ccfe6' },
  { key: 'rose', label: 'Rose', light: '#be185d', dark: '#f48fb8' },
  { key: 'amber', label: 'Amber', light: '#b45309', dark: '#f5b54a' },
  { key: 'graphite', label: 'Graphite', light: '#33383f', dark: '#c9ced6' },
];
export const SURFACES: { key: Surface; label: string; hint: string }[] = [
  { key: 'paper', label: 'Warm paper', hint: 'Soft off-white / charcoal' },
  { key: 'cool', label: 'Cool gray', hint: 'Blue-gray / midnight' },
  { key: 'white', label: 'Crisp', hint: 'Pure white / true black' },
];

/** Stored per browser. theme-init.js applies the same keys before the first paint. */
function useStored<T extends string>(key: string, attr: string, fallback: T, valid: readonly string[]) {
  const [v, setV] = useState<T>(() => {
    try {
      const s = localStorage.getItem(key);
      return (s && valid.includes(s) ? s : fallback) as T;
    } catch {
      return fallback;
    }
  });
  useEffect(() => {
    const root = document.documentElement;
    if (v === fallback) delete root.dataset[attr];
    else root.dataset[attr] = v;
    try { localStorage.setItem(key, v); } catch { /* applies for this session only */ }
  }, [v, key, attr, fallback]);
  return [v, setV] as const;
}

export const useTheme = () => useStored<ThemePref>('pfa.theme', 'theme', 'system', ['system', 'light', 'dark']);
export const useAccent = () => useStored<Accent>('pfa.accent', 'accent', 'blue', ACCENTS.map((a) => a.key));
export const useSurface = () => useStored<Surface>('pfa.surface', 'surface', 'paper', SURFACES.map((s) => s.key));
export const useDensity = () => useStored<Density>('pfa.density', 'density', 'comfortable', ['comfortable', 'compact']);
export const useScene = () => useStored<ScenePref>('pfa.scene', 'scene', 'auto', ['auto', 'night', 'clouds', 'off']);
