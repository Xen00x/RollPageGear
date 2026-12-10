import { z } from 'zod';
import { userDb, type UserDataDB } from '@/db/userDb';

export const THEME_SKINS_VALUES = ['grimoire', 'tavern'] as const;
export const ThemeSkinSchema = z.enum(THEME_SKINS_VALUES);
export type ThemeSkin = z.infer<typeof ThemeSkinSchema>;

export const THEME_ACCENTS_VALUES = [
  'crimson',
  'emerald',
  'violet',
  'silver',
  'sapphire',
] as const;
export const ThemeAccentSchema = z.enum(THEME_ACCENTS_VALUES);
export type ThemeAccent = z.infer<typeof ThemeAccentSchema>;

export const THEME_BORDERS_VALUES = [
  'gothic',
  'arcane',
  'necro',
  'druid',
  'frost',
  'minimal',
] as const;
export const ThemeBorderSchema = z.enum(THEME_BORDERS_VALUES);
export type ThemeBorder = z.infer<typeof ThemeBorderSchema>;

export const ThemeConfigSchema = z.object({
  skin: ThemeSkinSchema,
  accent: ThemeAccentSchema,
  border: ThemeBorderSchema.default('gothic'),
});
export type ThemeConfig = z.infer<typeof ThemeConfigSchema>;

export const DEFAULT_THEME_CONFIG: ThemeConfig = {
  skin: 'grimoire',
  accent: 'silver',
  border: 'gothic',
};

export const THEME_SETTINGS_KEY = 'themeConfig';

export interface ThemeSkinOption {
  id: ThemeSkin;
  name: string;
  description: string;
  backdropHex: string;
  frameHex: string;
}

export const THEME_SKINS: readonly ThemeSkinOption[] = [
  {
    id: 'grimoire',
    name: 'Obsidian Grimoire',
    description:
      'Deep obsidian-charcoal cards with sharp ornamental borders, subtle bevels, and antique serif headings.',
    backdropHex: '#131112',
    frameHex: '#7c2d23',
  },
  {
    id: 'tavern',
    name: 'Iron Tavern Gate',
    description:
      'Aged-oak wood-plank backdrop with hammered wrought-iron frames, steel rivets, and flat forged buttons.',
    backdropHex: '#1a120b',
    frameHex: '#5a5046',
  },
] as const;

export interface ThemeAccentOption {
  id: ThemeAccent;
  label: string;
  swatch: string;
  strongSwatch: string;
  glowSwatch: string;
}

export const THEME_ACCENTS: readonly ThemeAccentOption[] = [
  {
    id: 'crimson',
    label: 'Crimson',
    swatch: '#b92b27',
    strongSwatch: '#7f1d1d',
    glowSwatch: 'rgba(185, 43, 39, 0.35)',
  },
  {
    id: 'emerald',
    label: 'Emerald',
    swatch: '#22a54f',
    strongSwatch: '#14532d',
    glowSwatch: 'rgba(34, 165, 79, 0.35)',
  },
  {
    id: 'violet',
    label: 'Violet',
    swatch: '#8b5cf6',
    strongSwatch: '#4c1d95',
    glowSwatch: 'rgba(139, 92, 246, 0.35)',
  },
  {
    id: 'silver',
    label: 'Silver',
    swatch: '#cbd5e1',
    strongSwatch: '#64748b',
    glowSwatch: 'rgba(203, 213, 225, 0.32)',
  },
  {
    id: 'sapphire',
    label: 'Sapphire',
    swatch: '#3b82f6',
    strongSwatch: '#1e3a8a',
    glowSwatch: 'rgba(59, 130, 246, 0.35)',
  },
] as const;

export interface ThemeBorderOption {
  id: ThemeBorder;
  label: string;
  subtitle: string;
}

export const THEME_BORDERS: readonly ThemeBorderOption[] = [
  {
    id: 'gothic',
    label: 'Gothic',
    subtitle: 'Cathedral filigree',
  },
  {
    id: 'arcane',
    label: 'Arcane',
    subtitle: 'Astrolabe runes',
  },
  {
    id: 'necro',
    label: 'Necro',
    subtitle: 'Crypt thorns',
  },
  {
    id: 'druid',
    label: 'Druid',
    subtitle: 'Carved foliage',
  },
  {
    id: 'frost',
    label: 'Frost',
    subtitle: 'Ice shards',
  },
  {
    id: 'minimal',
    label: 'Minimal',
    subtitle: 'Iron brackets',
  },
] as const;

/**
 * Applies the selected skin, accent palette, and ornamental border style
 * directly onto `<html>` and updates the mobile PWA `<meta name="theme-color">` tag.
 */
export function applyThemeToDom(config: ThemeConfig): void {
  if (typeof document === 'undefined') {
    return;
  }

  const parsed = ThemeConfigSchema.safeParse(config);
  const resolved = parsed.success ? parsed.data : DEFAULT_THEME_CONFIG;

  const root = document.documentElement;
  root.dataset.skin = resolved.skin;
  root.dataset.accent = resolved.accent;
  root.dataset.border = resolved.border;

  const themeColor = resolved.skin === 'tavern' ? '#1a120b' : '#141110';
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute('content', themeColor);
  }
}

/**
 * Loads the persisted theme configuration from `userDb.settings`, returning
 * `DEFAULT_THEME_CONFIG` when absent or malformed.
 */
export async function loadThemeConfig(db: UserDataDB = userDb): Promise<ThemeConfig> {
  try {
    const record = await db.settings.get(THEME_SETTINGS_KEY);
    const parsed = ThemeConfigSchema.safeParse(record?.value);
    return parsed.success ? parsed.data : DEFAULT_THEME_CONFIG;
  } catch {
    return DEFAULT_THEME_CONFIG;
  }
}

/**
 * Validates and persists the active theme configuration in `userDb.settings`.
 */
export async function saveThemeConfig(
  config: ThemeConfig,
  db: UserDataDB = userDb,
): Promise<void> {
  const validated = ThemeConfigSchema.parse(config);
  await db.settings.put({
    key: THEME_SETTINGS_KEY,
    value: validated,
  });
}
