import { describe, expect, it } from 'vitest';
import {
  BUILTIN_DARK_THEMES,
  BUILTIN_LIGHT_THEMES,
  buildThemeCssVars,
  getContrastForeground,
  normalizeHexColor,
  resolveActiveTheme,
} from '../../src/domain/themes';
import type { HomeThemePreset } from '../../src/domain/types';

describe('Independent Home Theme System', () => {
  it('ships 5 built-in light themes and 5 built-in dark themes with valid hex colors', () => {
    expect(BUILTIN_LIGHT_THEMES.length).toBe(5);
    expect(BUILTIN_DARK_THEMES.length).toBe(5);
    for (const theme of [...BUILTIN_LIGHT_THEMES, ...BUILTIN_DARK_THEMES]) {
      for (const hex of Object.values(theme.colors)) {
        expect(hex).toMatch(/^#[0-9A-F]{6}$/);
      }
    }
    expect(getContrastForeground('#2E3138')).toBe('#FFFFFF');
    expect(getContrastForeground('#D6D9E0')).toBe('#18181B');
  });

  it('normalizes 3-digit and 6-digit hex colors and calculates readable accent foreground contrast', () => {
    expect(normalizeHexColor('#abc', '#000000')).toBe('#AABBCC');
    expect(normalizeHexColor('invalid', '#123456')).toBe('#123456');
    expect(getContrastForeground('#3E6B5C')).toBe('#FFFFFF');
    expect(getContrastForeground('#FACC15')).toBe('#18181B');
  });

  it('resolves built-in and custom themes and emits SiYuan-independent CSS vars', () => {
    const custom: HomeThemePreset = {
      id: 'custom-sage',
      name: '豆沙护眼',
      mode: 'light',
      colors: {
        canvas: '#EDF3EE',
        surface: '#F7FAF7',
        wash: '#E2ECE4',
        text: '#1F2A22',
        muted: '#5D6E62',
        accent: '#2E7D5B',
      },
    };
    const resolved = resolveActiveTheme('custom-sage', [custom]);
    expect(resolved.name).toBe('豆沙护眼');

    const vars = buildThemeCssVars(resolved);
    expect(vars['--sph-canvas']).toBe('#EDF3EE');
    expect(vars['--sph-card']).toBe('#F7FAF7');
    expect(vars['--sph-accent']).toBe('#2E7D5B');
    expect(Object.values(vars).join(' ')).not.toContain('--b3-theme-');

    const fallback = resolveActiveTheme('non-existent-id', []);
    expect(fallback.id).toBe('light-mono');
  });

  it('emits neutral Aurora orb tokens for light-mono and dark-mono themes', () => {
    const lightMonoVars = buildThemeCssVars(resolveActiveTheme('light-mono', []));
    const darkMonoVars = buildThemeCssVars(resolveActiveTheme('dark-mono', []));
    expect(lightMonoVars['--sph-aurora-1']).toContain('#CFD6E4');
    expect(darkMonoVars['--sph-aurora-1']).toContain('#565C6B');
    expect(lightMonoVars['--sph-accent-fg']).toBe('#FFFFFF');
    expect(darkMonoVars['--sph-accent-fg']).toBe('#18181B');
  });

  it('emits soft neumorphic elevation and inset shadow tokens for both light and dark themes', () => {
    const lightVars = buildThemeCssVars(BUILTIN_LIGHT_THEMES[0]);
    const darkVars = buildThemeCssVars(BUILTIN_DARK_THEMES[0]);
    const requiredTokens = [
      '--sph-surface-raised',
      '--sph-surface-well',
      '--sph-shadow-panel',
      '--sph-shadow-card',
      '--sph-shadow-inset',
      '--sph-shadow-accent',
      '--sph-ambient-glow',
    ];
    for (const token of requiredTokens) {
      expect(lightVars[token]).toBeTruthy();
      expect(darkVars[token]).toBeTruthy();
    }
    expect(Object.values(lightVars).join(' ')).not.toContain('--b3-theme-');
    expect(Object.values(darkVars).join(' ')).not.toContain('--b3-theme-');
  });
});
