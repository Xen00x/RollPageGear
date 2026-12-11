import {
  Anvil,
  Axe,
  BookOpen,
  Brain,
  Crosshair,
  Eye,
  Flame,
  Hand,
  Leaf,
  Music2,
  ShieldCheck,
  Skull,
  Sparkles,
  Sun,
  Swords,
  UserRound,
  VenetianMask,
  Zap,
  type LucideIcon,
} from 'lucide-react';

const CLASS_ICONS = new Map<string, LucideIcon>([
  ['artificer', Anvil],
  ['barbarian', Axe],
  ['bard', Music2],
  ['cleric', Sun],
  ['death knight', Skull],
  ['demon hunter', Eye],
  ['druid', Leaf],
  ['evoker', Flame],
  ['fighter', Swords],
  ['hunter', Crosshair],
  ['mage', Sparkles],
  ['monk', Hand],
  ['mystic', Brain],
  ['paladin', ShieldCheck],
  ['priest', Sun],
  ['ranger', Crosshair],
  ['rogue', VenetianMask],
  ['shaman', Zap],
  ['sorcerer', Flame],
  ['warlock', Eye],
  ['warrior', Axe],
  ['wizard', BookOpen],
]);

export function getClassIcon(className?: string | null): LucideIcon {
  if (!className) return UserRound;
  const normalized = className
    .replace(/_(?:[a-z0-9-]+_)?(x?phb|dmg|xdmg|tce|xge|efa|frhof|bmt|ftd|idrotf|wow|uathemysticclass)$/i, '')
    .replace(/[-_]+/g, ' ')
    .trim()
    .toLowerCase();
  return CLASS_ICONS.get(normalized) ?? UserRound;
}
