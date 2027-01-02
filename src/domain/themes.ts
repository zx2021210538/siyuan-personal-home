import type { HomeThemeColors, HomeThemePreset } from './types';

export const DEFAULT_THEME_ID = 'light-mono';

export const BUILTIN_LIGHT_THEMES: HomeThemePreset[] = [
  {
    id: 'light-mono',
    name: '素白极简',
    mode: 'light',
    description: '中性黑白灰与云雾柔光，纯粹耐看',
    builtIn: true,
    colors: {
      canvas: '#F5F6F8',
      surface: '#FFFFFF',
      wash: '#EAECEF',
      text: '#17181C',
      muted: '#6B707B',
      accent: '#2E3138',
    },
  },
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
    id: 'dark-mono',
    name: '玄墨极简',
    mode: 'dark',
    description: '纯粹石墨灰阶与银月微光，克制专注',
    builtIn: true,
    colors: {
      canvas: '#111214',
      surface: '#1A1B1E',
      wash: '#24262B',
      text: '#F1F2F5',
      muted: '#8E939E',
      accent: '#D6D9E0',
    },
  },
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

const BUILTIN_AURORA_ORBS: Record<string, [string, string, string]> = {
  'light-mono': ['#CFD6E4', '#E4E0DB', '#D5DCE6'],
  'light-parchment': ['#7CC4AE', '#F2C99A', '#9BC5D9'],
  'light-porcelain': ['#7EB6FF', '#C4B5FD', '#99E2D0'],
  'light-latte': ['#E8A07A', '#F3CFA0', '#E3B4C2'],
  'light-mist': ['#B4A0F5', '#F0B6D8', '#9CCBF5'],
  'dark-mono': ['#565C6B', '#4A4D56', '#666D7D'],
  'dark-obsidian': ['#3B6FF0', '#7C4DFF', '#1FA2A6'],
  'dark-forest': ['#2FA882', '#3B82A6', '#7A68C8'],
  'dark-espresso': ['#D97736', '#B85C7A', '#4A7C8C'],
  'dark-twilight': ['#8B6CE8', '#C95FA8', '#3F7BE0'],
};

function hexToHsl(hex: string): [number, number, number] {
  const safe = normalizeHexColor(hex, '#3E6B5C');
  const r = parseInt(safe.slice(1, 3), 16) / 255;
  const g = parseInt(safe.slice(3, 5), 16) / 255;
  const b = parseInt(safe.slice(5, 7), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  const l = (max + min) / 2;
  const s = d === 0 ? 0 : l > 0.5 ? d / (2 - max - min) : d / (max + min);
  if (d !== 0) {
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
    else if (max === g) h = ((b - r) / d + 2) / 6;
    else h = ((r - g) / d + 4) / 6;
  }
  return [h * 360, s, l];
}

function hslToHex(h: number, s: number, l: number): string {
  const hue = ((h % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = l - c / 2;
  let r1 = 0;
  let g1 = 0;
  let b1 = 0;
  if (hue < 60) [r1, g1, b1] = [c, x, 0];
  else if (hue < 120) [r1, g1, b1] = [x, c, 0];
  else if (hue < 180) [r1, g1, b1] = [0, c, x];
  else if (hue < 240) [r1, g1, b1] = [0, x, c];
  else if (hue < 300) [r1, g1, b1] = [x, 0, c];
  else [r1, g1, b1] = [c, 0, x];
  const toHex = (v: number) =>
    Math.round(Math.max(0, Math.min(255, (v + m) * 255)))
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(r1)}${toHex(g1)}${toHex(b1)}`.toUpperCase();
}

export function deriveAuroraOrbs(theme: HomeThemePreset): [string, string, string] {
  const preset = BUILTIN_AURORA_ORBS[theme.id];
  if (preset) return preset;
  const safeAccent = normalizeHexColor(theme.colors.accent, '#3E6B5C');
  const [h, s, l] = hexToHsl(safeAccent);
  const sat = Math.max(0.32, Math.min(0.68, s));
  const light = theme.mode === 'dark' ? Math.max(0.42, Math.min(0.58, l)) : Math.max(0.62, Math.min(0.76, l));
  return [
    hslToHex(h, sat, light),
    hslToHex(h + 48, Math.max(0.28, sat * 0.92), Math.min(0.8, light + 0.04)),
    hslToHex(h - 42, Math.max(0.26, sat * 0.86), Math.min(0.82, light + 0.06)),
  ];
}

export function buildThemeCssVars(theme: HomeThemePreset): Record<string, string> {
  const c = theme.colors;
  const isDark = theme.mode === 'dark';
  const accentFg = getContrastForeground(c.accent);
  const [orb1, orb2, orb3] = deriveAuroraOrbs(theme);

  const glassBg = isDark
    ? `color-mix(in oklab, ${c.surface} 62%, transparent)`
    : `color-mix(in oklab, ${c.surface} 66%, transparent)`;
  const glassBgStrong = isDark
    ? `color-mix(in oklab, ${c.surface} 82%, transparent)`
    : `color-mix(in oklab, ${c.surface} 82%, transparent)`;
  const glassBgHover = isDark
    ? `color-mix(in oklab, ${c.wash} 72%, transparent)`
    : `color-mix(in oklab, ${c.surface} 84%, transparent)`;

  return {
    colorScheme: theme.mode,
    '--sph-bg': c.canvas,
    '--sph-canvas': c.canvas,
    '--sph-card': c.surface,
    '--sph-surface': c.wash,
    '--sph-wash': c.wash,
    '--sph-wash-hover': `color-mix(in oklab, ${c.text} ${isDark ? '8%' : '5.5%'}, ${c.wash})`,
    '--sph-tile': c.wash,
    '--sph-tile-hover': `color-mix(in oklab, ${c.text} ${isDark ? '8.5%' : '6%'}, ${c.wash})`,
    '--sph-text': c.text,
    '--sph-muted': c.muted,
    '--sph-subtle': `color-mix(in oklab, ${c.muted} 76%, ${c.canvas})`,
    '--sph-hairline': `color-mix(in oklab, ${c.text} ${isDark ? '12%' : '8%'}, transparent)`,
    '--sph-border': `color-mix(in oklab, ${c.text} ${isDark ? '12%' : '8%'}, transparent)`,
    '--sph-border-strong': `color-mix(in oklab, ${c.text} ${isDark ? '22%' : '15%'}, transparent)`,
    '--sph-border-luminous': isDark ? 'rgba(255, 255, 255, 0.11)' : 'rgba(255, 255, 255, 0.76)',
    '--sph-hover': `color-mix(in oklab, ${c.text} ${isDark ? '7.5%' : '4.5%'}, transparent)`,

    '--sph-aurora-1': `color-mix(in oklab, ${orb1} 26%, transparent)`,
    '--sph-aurora-2': `color-mix(in oklab, ${orb2} ${isDark ? '22%' : '24%'}, transparent)`,
    '--sph-aurora-3': `color-mix(in oklab, ${orb3} ${isDark ? '18%' : '20%'}, transparent)`,
    '--sph-ambient-glow': `color-mix(in oklab, ${orb1} ${isDark ? '22%' : '20%'}, transparent)`,

    '--sph-anchor': isDark ? '#F3F5FA' : `color-mix(in oklab, ${c.text} 94%, #000000)`,
    '--sph-anchor-fg': isDark ? '#12151C' : '#FFFFFF',
    '--sph-anchor-hover': isDark ? '#FFFFFF' : `color-mix(in oklab, ${c.text} 82%, #000000)`,

    '--sph-glass-bg': glassBg,
    '--sph-glass-bg-strong': glassBgStrong,
    '--sph-glass-bg-hover': glassBgHover,
    '--sph-glass-border': isDark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(255, 255, 255, 0.78)',
    '--sph-glass-border-strong': isDark ? 'rgba(255, 255, 255, 0.2)' : 'rgba(255, 255, 255, 0.94)',
    '--sph-glass-highlight': isDark ? 'rgba(255, 255, 255, 0.14)' : 'rgba(255, 255, 255, 0.95)',

    '--sph-surface-sidebar': isDark
      ? `color-mix(in oklab, ${c.surface} 50%, transparent)`
      : `color-mix(in oklab, ${c.surface} 52%, transparent)`,
    '--sph-surface-raised': glassBg,
    '--sph-surface-raised-hover': glassBgHover,
    '--sph-surface-well': isDark
      ? 'color-mix(in oklab, #000000 28%, transparent)'
      : `color-mix(in oklab, ${c.text} 4.5%, transparent)`,
    '--sph-surface-modal': c.surface,
    '--sph-surface-popover': isDark
      ? `color-mix(in oklab, ${c.surface} 97%, transparent)`
      : `color-mix(in oklab, ${c.surface} 98%, transparent)`,
    '--sph-surface-lightbox': `color-mix(in oklab, ${c.canvas} 96%, transparent)`,
    '--sph-danger': isDark ? '#FB7185' : '#BE123C',
    '--sph-success': isDark ? '#34D399' : '#059669',
    '--sph-priority-high': isDark ? '#FB7185' : '#E11D48',
    '--sph-priority-high-bg': isDark ? 'rgba(251, 113, 133, 0.16)' : 'rgba(225, 29, 72, 0.12)',
    '--sph-priority-medium': isDark ? '#FBBF24' : '#D97706',
    '--sph-priority-medium-bg': isDark ? 'rgba(251, 191, 36, 0.16)' : 'rgba(217, 119, 6, 0.12)',
    '--sph-priority-low': isDark ? '#94A3B8' : '#475569',
    '--sph-priority-low-bg': isDark ? 'rgba(148, 163, 184, 0.16)' : 'rgba(100, 116, 139, 0.12)',
    '--sph-switch-thumb': isDark ? '#E2E5EE' : '#FFFFFF',
    '--sph-shadow-ink': isDark ? '#000000' : c.text,

    '--sph-shadow-panel': isDark
      ? 'inset 0 1px 0 rgba(255, 255, 255, 0.13), 0 24px 56px -22px rgba(0, 0, 0, 0.56), 0 4px 16px -6px rgba(0, 0, 0, 0.32)'
      : `inset 0 1px 0 rgba(255, 255, 255, 0.95), 0 20px 50px -24px color-mix(in oklab, ${c.text} 12%, transparent), 0 4px 14px -6px color-mix(in oklab, ${c.text} 6%, transparent)`,
    '--sph-shadow-card': isDark
      ? 'inset 0 1px 0 rgba(255, 255, 255, 0.11), 0 16px 38px -18px rgba(0, 0, 0, 0.48), 0 2px 10px -4px rgba(0, 0, 0, 0.28)'
      : `inset 0 1px 0 rgba(255, 255, 255, 0.92), 0 14px 36px -20px color-mix(in oklab, ${c.text} 10%, transparent), 0 2px 8px -4px color-mix(in oklab, ${c.text} 5%, transparent)`,
    '--sph-shadow-hover': isDark
      ? 'inset 0 1px 0 rgba(255, 255, 255, 0.18), 0 26px 56px -18px rgba(0, 0, 0, 0.62), 0 6px 18px -6px rgba(0, 0, 0, 0.36)'
      : `inset 0 1px 0 rgba(255, 255, 255, 0.98), 0 24px 48px -20px color-mix(in oklab, ${c.text} 15%, transparent), 0 6px 16px -6px color-mix(in oklab, ${c.text} 7%, transparent)`,
    '--sph-shadow-dock': isDark
      ? 'inset 0 1px 0 rgba(255, 255, 255, 0.18), 0 20px 52px -12px rgba(0, 0, 0, 0.72), 0 4px 16px -4px rgba(0, 0, 0, 0.45)'
      : `inset 0 1px 0 rgba(255, 255, 255, 0.96), 0 18px 46px -14px color-mix(in oklab, ${c.text} 18%, transparent), 0 4px 14px -4px color-mix(in oklab, ${c.text} 8%, transparent)`,
    '--sph-shadow-anchor': isDark
      ? 'inset 0 1px 0 rgba(255, 255, 255, 0.6), 0 8px 22px -6px rgba(0, 0, 0, 0.5)'
      : `inset 0 1px 0 rgba(255, 255, 255, 0.16), 0 10px 24px -8px color-mix(in oklab, ${c.text} 36%, transparent)`,
    '--sph-shadow-inset': isDark
      ? 'inset 0 1px 3px rgba(0, 0, 0, 0.36), inset 0 -1px 0 rgba(255, 255, 255, 0.06)'
      : `inset 0 1px 3px color-mix(in oklab, ${c.text} 5.5%, transparent), inset 0 -1px 0 rgba(255, 255, 255, 0.72)`,
    '--sph-shadow-btn': isDark
      ? 'inset 0 1px 0 rgba(255, 255, 255, 0.12), 0 6px 16px -6px rgba(0, 0, 0, 0.46)'
      : `inset 0 1px 0 rgba(255, 255, 255, 0.94), 0 6px 16px -8px color-mix(in oklab, ${c.text} 12%, transparent), 0 1px 3px color-mix(in oklab, ${c.text} 5%, transparent)`,
    '--sph-shadow-btn-active': isDark
      ? 'inset 0 2px 5px rgba(0, 0, 0, 0.48)'
      : `inset 0 2px 4px color-mix(in oklab, ${c.text} 10%, transparent)`,
    '--sph-shadow-accent': isDark
      ? `inset 0 1px 0 rgba(255, 255, 255, 0.22), 0 10px 24px -8px color-mix(in oklab, ${c.accent} 48%, transparent), 0 2px 8px -2px rgba(0, 0, 0, 0.35)`
      : `inset 0 1px 0 rgba(255, 255, 255, 0.32), 0 10px 22px -8px color-mix(in oklab, ${c.accent} 42%, transparent), 0 2px 6px -2px color-mix(in oklab, ${c.accent} 22%, transparent)`,
    '--sph-shadow-soft': isDark
      ? 'inset 0 1px 0 rgba(255, 255, 255, 0.1), 0 14px 32px -16px rgba(0, 0, 0, 0.48)'
      : `inset 0 1px 0 rgba(255, 255, 255, 0.9), 0 12px 30px -18px color-mix(in oklab, ${c.text} 10%, transparent)`,
    '--sph-shadow-float': isDark
      ? 'inset 0 1px 0 rgba(255, 255, 255, 0.14), 0 32px 72px -18px rgba(0, 0, 0, 0.72), 0 8px 24px -6px rgba(0, 0, 0, 0.44)'
      : `inset 0 1px 0 rgba(255, 255, 255, 0.98), 0 30px 68px -18px color-mix(in oklab, ${c.text} 18%, transparent), 0 8px 24px -8px color-mix(in oklab, ${c.text} 8%, transparent)`,
    '--sph-accent': c.accent,
    '--sph-accent-fg': accentFg,
    '--sph-accent-soft': `color-mix(in oklab, ${c.accent} ${isDark ? '18%' : '12%'}, transparent)`,
    '--sph-accent-medium': `color-mix(in oklab, ${c.accent} ${isDark ? '28%' : '20%'}, transparent)`,
    '--sph-accent-border': `color-mix(in oklab, ${c.accent} ${isDark ? '38%' : '28%'}, transparent)`,
    '--sph-heat-0': `color-mix(in oklab, ${c.text} ${isDark ? '8%' : '5.5%'}, transparent)`,
    '--sph-heat-1': `color-mix(in oklab, ${c.accent} 28%, transparent)`,
    '--sph-heat-2': `color-mix(in oklab, ${c.accent} 50%, transparent)`,
    '--sph-heat-3': `color-mix(in oklab, ${c.accent} 74%, transparent)`,
    '--sph-heat-4': c.accent,
    '--sph-backdrop': isDark ? 'rgba(0, 0, 0, 0.68)' : 'rgba(15, 23, 42, 0.44)',
  };
}
