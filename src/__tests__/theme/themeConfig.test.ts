import { describe, expect, it } from 'vitest';
import {
  DEFAULT_THEME_CONFIG,
  THEME_BORDERS_VALUES,
  ThemeConfigSchema,
  applyThemeToDom,
} from '@/theme/themeConfig';

describe('themeConfig border variants', () => {
  it('defaults missing border to gothic for backwards compatibility', () => {
    const parsed = ThemeConfigSchema.parse({
      skin: 'tavern',
      accent: 'emerald',
    });

    expect(parsed).toEqual({
      skin: 'tavern',
      accent: 'emerald',
      border: 'gothic',
    });
  });

  it('accepts all 6 ornamental border variants', () => {
    for (const border of THEME_BORDERS_VALUES) {
      const parsed = ThemeConfigSchema.parse({
        skin: 'grimoire',
        accent: 'silver',
        border,
      });
      expect(parsed.border).toBe(border);
    }
  });

  it('defaults to Obsidian Grimoire + Silver + Gothic', () => {
    expect(DEFAULT_THEME_CONFIG).toEqual({
      skin: 'grimoire',
      accent: 'silver',
      border: 'gothic',
    });
  });

  it('applies skin, accent, and border dataset attributes to documentElement', () => {
    applyThemeToDom({
      skin: 'grimoire',
      accent: 'sapphire',
      border: 'frost',
    });

    expect(document.documentElement.dataset.skin).toBe('grimoire');
    expect(document.documentElement.dataset.accent).toBe('sapphire');
    expect(document.documentElement.dataset.border).toBe('frost');

    applyThemeToDom(DEFAULT_THEME_CONFIG);
    expect(document.documentElement.dataset.skin).toBe('grimoire');
    expect(document.documentElement.dataset.accent).toBe('silver');
    expect(document.documentElement.dataset.border).toBe('gothic');
  });
});
