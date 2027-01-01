import type { HomeThemeColors, HomeThemePreset } from './types';

export const DEFAULT_THEME_ID = 'light-parchment';

export const BUILTIN_LIGHT_THEMES: HomeThemePreset[] = [
  {
    id: 'light-parchment',
    name: '宣纸素笺',
    mode: 'light',
    description: '温润纸感与黛青绿，久读不累',
    builtIn: true,
    colors: {
      canvas: '#FAF8F4',
      surface: '#FFFFFF',
      wash: '#F2EFE8',
      text: '#26231F',
      muted: '#736C62',
      accent: '#3E6B5C',
    },
  },
  {
    id: 'light-porcelain',
    name: '青瓷云白',
    mode: 'light',
    description: '清透画廊白与北欧晴空蓝',
    builtIn: true,
    colors: {
      canvas: '#F7F9FC',
      surface: '#FFFFFF',
      wash: '#EEF2F7',
      text: '#1D2430',
      muted: '#647084',
      accent: '#3B6FD8',
    },
  },
  {
    id: 'light-latte',
    name: '焦糖拿铁',
    mode: 'light',
    description: '暖奶油书房与赤陶琥珀色',
    builtIn: true,
    colors: {
      canvas: '#FBF6EE',
      surface: '#FFFDF9',
      wash: '#F3E9DD',
      text: '#2E231C',
      muted: '#7D695B',
      accent: '#B85D36',
    },
  },
  {
    id: 'light-mist',
    name: '暮霭丁香',
    mode: 'light',
    description: '柔雾雪白与克制藕荷紫',
    builtIn: true,
    colors: {
      canvas: '#F8F7FC',
      surface: '#FFFFFF',
      wash: '#F0EEF7',
      text: '#242030',
      muted: '#6E6882',
      accent: '#6F56B8',
    },
  },
];

export const BUILTIN_DARK_THEMES: HomeThemePreset[] = [
  {
    id: 'dark-obsidian',
    name: '静夜墨石',
    mode: 'dark',
    description: '深邃石墨灰与静谧星海蓝',
    builtIn: true,
    colors: {
      canvas: '#15181E',
      surface: '#1C2029',
      wash: '#232834',
      text: '#E6EAF2',
      muted: '#8F98AC',
      accent: '#6B96F0',
    },
  },
  {
    id: 'dark-forest',
    name: '幽林松烟',
    mode: 'dark',
    description: '松烟暗青与温润青瓷玉',
    builtIn: true,
    colors: {
      canvas: '#131918',
      surface: '#1A2220',
      wash: '#212C29',
      text: '#E3EBE7',
      muted: '#8CA198',
      accent: '#5EB091',
    },
  },
  {
    id: 'dark-espresso',
    name: '深夜咖啡',
    mode: 'dark',
    description: '暖深烘焙棕与柔光蜜琥珀',
    builtIn: true,
    colors: {
      canvas: '#1A1614',
      surface: '#231E1B',
      wash: '#2C2622',
      text: '#EFE6DC',
      muted: '#A39486',
      accent: '#DA8F55',
    },
  },
  {
    id: 'dark-twilight',
    name: '暮色紫檀',
    mode: 'dark',
    description: '丝绒夜幕紫与柔和紫藤光',
    builtIn: true,
    colors: {
      canvas: '#171520',
      surface: '#201D2C',
      wash: '#292538',
      text: '#EBE7F5',
      muted: '#9991B0',
      accent: '#9E82EF',
    },
  },
];

export const BUILTIN_THEMES: HomeThemePreset[] = [
  ...BUILTIN_LIGHT_THEMES,
  ...BUILTIN_DARK_THEMES,
];

export function normalizeHexColor(raw: string | undefined, fallback: string): string {
  if (!raw || typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed.toUpperCase();
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    const [, r, g, b] = trimmed;
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  return fallback;
}

export function getContrastForeground(hex: string): '#FFFFFF' | '#18181B' {
  const safe = normalizeHexColor(hex, '#3E6B5C');
  const r = parseInt(safe.slice(1, 3), 16) / 255;
  const g = parseInt(safe.slice(3, 5), 16) / 255;
  const b = parseInt(safe.slice(5, 7), 16) / 255;
  const toLinear = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const lum = 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
  return lum > 0.56 ? '#18181B' : '#FFFFFF';
}

export function sanitizeThemeColors(
  colors: Partial<HomeThemeColors> | undefined,
  fallback: HomeThemeColors = BUILTIN_LIGHT_THEMES[0].colors,
): HomeThemeColors {
  return {
    canvas: normalizeHexColor(colors?.canvas, fallback.canvas),
    surface: normalizeHexColor(colors?.surface, fallback.surface),
    wash: normalizeHexColor(colors?.wash, fallback.wash),
    text: normalizeHexColor(colors?.text, fallback.text),
    muted: normalizeHexColor(colors?.muted, fallback.muted),
    accent: normalizeHexColor(colors?.accent, fallback.accent),
  };
}

export function resolveActiveTheme(
  activeThemeId?: string,
  customThemes?: HomeThemePreset[],
): HomeThemePreset {
  const customList = Array.isArray(customThemes) ? customThemes : [];
  const all = [...BUILTIN_THEMES, ...customList];
  const found = activeThemeId ? all.find((t) => t.id === activeThemeId) : undefined;
  if (found) {
    const fallback = found.mode === 'dark' ? BUILTIN_DARK_THEMES[0].colors : BUILTIN_LIGHT_THEMES[0].colors;
    return {
      ...found,
      colors: sanitizeThemeColors(found.colors, fallback),
    };
  }
  return BUILTIN_LIGHT_THEMES[0];
}

export function buildThemeCssVars(theme: HomeThemePreset): Record<string, string> {
  const c = theme.colors;
  const isDark = theme.mode === 'dark';
  const accentFg = getContrastForeground(c.accent);

  return {
    colorScheme: theme.mode,
    '--sph-bg': c.canvas,
    '--sph-canvas': c.canvas,
    '--sph-card': c.surface,
    '--sph-surface': c.wash,
    '--sph-wash': c.wash,
    '--sph-wash-hover': `color-mix(in oklab, ${c.text} ${isDark ? '7.5%' : '5.2%'}, ${c.wash})`,
    '--sph-tile': c.wash,
    '--sph-tile-hover': `color-mix(in oklab, ${c.text} ${isDark ? '8%' : '5.5%'}, ${c.wash})`,
    '--sph-text': c.text,
    '--sph-muted': c.muted,
    '--sph-subtle': `color-mix(in oklab, ${c.muted} 78%, ${c.canvas})`,
    '--sph-hairline': `color-mix(in oklab, ${c.text} ${isDark ? '11.5%' : '8.5%'}, transparent)`,
    '--sph-border': `color-mix(in oklab, ${c.text} ${isDark ? '11.5%' : '8.5%'}, transparent)`,
    '--sph-border-strong': `color-mix(in oklab, ${c.text} ${isDark ? '20%' : '16%'}, transparent)`,
    '--sph-border-luminous': isDark
      ? 'color-mix(in oklab, #FFFFFF 8.5%, transparent)'
      : `color-mix(in oklab, ${c.text} 6.5%, transparent)`,
    '--sph-hover': `color-mix(in oklab, ${c.text} ${isDark ? '6.5%' : '4.5%'}, transparent)`,
    '--sph-ambient-glow': `color-mix(in oklab, ${c.accent} ${isDark ? '10%' : '5.5%'}, transparent)`,
    '--sph-surface-sidebar': isDark
      ? `color-mix(in oklab, ${c.surface} 62%, ${c.canvas})`
      : `color-mix(in oklab, ${c.wash} 52%, ${c.canvas})`,
    '--sph-surface-raised': isDark
      ? `linear-gradient(180deg, color-mix(in oklab, ${c.wash} 52%, ${c.surface}) 0%, ${c.surface} 100%)`
      : `linear-gradient(180deg, color-mix(in oklab, #FFFFFF 72%, ${c.surface}) 0%, ${c.surface} 100%)`,
    '--sph-surface-raised-hover': isDark
      ? `linear-gradient(180deg, color-mix(in oklab, ${c.wash} 68%, ${c.surface}) 0%, color-mix(in oklab, ${c.wash} 25%, ${c.surface}) 100%)`
      : `linear-gradient(180deg, color-mix(in oklab, #FFFFFF 88%, ${c.surface}) 0%, color-mix(in oklab, #FFFFFF 28%, ${c.surface}) 100%)`,
    '--sph-surface-well': isDark
      ? `color-mix(in oklab, #000000 24%, ${c.canvas})`
      : `color-mix(in oklab, ${c.wash} 84%, ${c.canvas})`,
    '--sph-shadow-panel': isDark
      ? 'inset 0 1px 0 rgba(255, 255, 255, 0.065), 0 10px 26px -12px rgba(0, 0, 0, 0.46), 0 1px 5px -1px rgba(0, 0, 0, 0.3)'
      : `inset 0 1px 0 rgba(255, 255, 255, 0.88), 0 8px 24px -14px color-mix(in oklab, ${c.text} 9%, transparent), 0 1px 4px -1px color-mix(in oklab, ${c.text} 4.5%, transparent)`,
    '--sph-shadow-card': isDark
      ? 'inset 0 1px 0 rgba(255, 255, 255, 0.06), 0 6px 16px -8px rgba(0, 0, 0, 0.38), 0 1px 3px rgba(0, 0, 0, 0.24)'
      : `inset 0 1px 0 rgba(255, 255, 255, 0.86), 0 4px 14px -8px color-mix(in oklab, ${c.text} 8%, transparent), 0 1px 2px color-mix(in oklab, ${c.text} 4%, transparent)`,
    '--sph-shadow-hover': isDark
      ? 'inset 0 1px 0 rgba(255, 255, 255, 0.1), 0 14px 30px -12px rgba(0, 0, 0, 0.56), 0 3px 10px -2px rgba(0, 0, 0, 0.36)'
      : `inset 0 1px 0 rgba(255, 255, 255, 0.96), 0 12px 26px -12px color-mix(in oklab, ${c.text} 12%, transparent), 0 3px 8px -2px color-mix(in oklab, ${c.text} 5.5%, transparent)`,
    '--sph-shadow-inset': isDark
      ? 'inset 0 2px 6px rgba(0, 0, 0, 0.44), inset 0 -1px 0 rgba(255, 255, 255, 0.055)'
      : `inset 0 2px 5px color-mix(in oklab, ${c.text} 7.5%, transparent), inset 0 -1px 0 rgba(255, 255, 255, 0.82)`,
    '--sph-shadow-btn': isDark
      ? 'inset 0 1px 0 rgba(255, 255, 255, 0.085), 0 4px 10px -3px rgba(0, 0, 0, 0.46)'
      : `inset 0 1px 0 rgba(255, 255, 255, 0.92), 0 3px 9px -3px color-mix(in oklab, ${c.text} 11%, transparent), 0 1px 2px color-mix(in oklab, ${c.text} 5.5%, transparent)`,
    '--sph-shadow-btn-active': isDark
      ? 'inset 0 2px 5px rgba(0, 0, 0, 0.5)'
      : `inset 0 2px 4px color-mix(in oklab, ${c.text} 10%, transparent)`,
    '--sph-shadow-accent': isDark
      ? `inset 0 1px 0 rgba(255, 255, 255, 0.2), 0 8px 22px -6px color-mix(in oklab, ${c.accent} 50%, transparent), 0 2px 6px -1px rgba(0, 0, 0, 0.38)`
      : `inset 0 1px 0 rgba(255, 255, 255, 0.3), 0 8px 20px -6px color-mix(in oklab, ${c.accent} 44%, transparent), 0 2px 6px -1px color-mix(in oklab, ${c.accent} 24%, transparent)`,
    '--sph-shadow-soft': isDark
      ? 'inset 0 1px 0 rgba(255, 255, 255, 0.07), 0 8px 20px -8px rgba(0, 0, 0, 0.48)'
      : `inset 0 1px 0 rgba(255, 255, 255, 0.88), 0 7px 18px -8px color-mix(in oklab, ${c.text} 10%, transparent)`,
    '--sph-shadow-float': isDark
      ? 'inset 0 1px 0 rgba(255, 255, 255, 0.1), 0 24px 56px -14px rgba(0, 0, 0, 0.72), 0 4px 16px -4px rgba(0, 0, 0, 0.45)'
      : `inset 0 1px 0 rgba(255, 255, 255, 0.96), 0 24px 56px -14px color-mix(in oklab, ${c.text} 18%, transparent), 0 6px 18px -6px color-mix(in oklab, ${c.text} 9%, transparent)`,
    '--sph-accent': c.accent,
    '--sph-accent-fg': accentFg,
    '--sph-accent-soft': `color-mix(in oklab, ${c.accent} ${isDark ? '16%' : '11%'}, transparent)`,
    '--sph-accent-medium': `color-mix(in oklab, ${c.accent} ${isDark ? '26%' : '19%'}, transparent)`,
    '--sph-accent-border': `color-mix(in oklab, ${c.accent} ${isDark ? '38%' : '28%'}, transparent)`,
    '--sph-heat-0': `color-mix(in oklab, ${c.text} ${isDark ? '7.5%' : '5.5%'}, transparent)`,
    '--sph-heat-1': `color-mix(in oklab, ${c.accent} 26%, transparent)`,
    '--sph-heat-2': `color-mix(in oklab, ${c.accent} 48%, transparent)`,
    '--sph-heat-3': `color-mix(in oklab, ${c.accent} 72%, transparent)`,
    '--sph-heat-4': c.accent,
    '--sph-backdrop': isDark ? 'rgba(0, 0, 0, 0.58)' : 'rgba(15, 23, 42, 0.3)',
  };
}
