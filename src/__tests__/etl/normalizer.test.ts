import { describe, expect, it } from 'vitest';
import {
  detectEdition,
  makeEntityId,
  normalizeBackground,
  normalizeClass,
  normalizeFeat,
  normalizeItem,
  normalizeRule,
  normalizeSpecies,
  normalizeSpell,
  normalizeSubclass,
  slugify,
} from '@/etl/normalizer';

describe('normalizer utilities', () => {
  it('slugify normalizes names, accents, apostrophes, and + bonuses', () => {
    expect(slugify('Fireball')).toBe('fireball');
    expect(slugify('+1 Longsword')).toBe('plus-1-longsword');
    expect(slugify("Thieves' Tools")).toBe('thieves-tools');
    expect(slugify('  Magic   Missile  ')).toBe('magic-missile');
  });

  it('detectEdition accurately separates 2014 and 2024 sources', () => {
    expect(detectEdition('XPHB')).toBe('2024');
    expect(detectEdition('XDMG')).toBe('2024');
    expect(detectEdition('XMM')).toBe('2024');
    expect(detectEdition('EFA')).toBe('2024');
    expect(detectEdition('FRHoF')).toBe('2024');

    expect(detectEdition('PHB')).toBe('2014');
    expect(detectEdition('DMG')).toBe('2014');
    expect(detectEdition('MM')).toBe('2014');
    expect(detectEdition('XGE')).toBe('2014');
    expect(detectEdition('TCE')).toBe('2014');
    expect(detectEdition('MTF')).toBe('2014');
    expect(detectEdition('VGM')).toBe('2014');
    expect(detectEdition('MPMM')).toBe('2014');
  });

  it('makeEntityId builds deterministic IDs with optional qualifier', () => {
    expect(makeEntityId('Fireball', 'XPHB')).toBe('fireball_xphb');
    expect(makeEntityId('Champion', 'XPHB', 'Fighter')).toBe('champion_fighter_xphb');
    expect(makeEntityId('Fighter', 'PHB')).toBe('fighter_phb');
  });

  it('normalizes raw 5e.tools spell into CompendiumSpell', () => {
    const spell = normalizeSpell({
      name: 'Fireball',
      source: 'XPHB',
      level: 3,
      school: 'V',
      time: [{ number: 1, unit: 'action' }],
      range: { type: 'point', distance: { type: 'feet', amount: 150 } },
      components: { v: true, s: true, m: 'a ball of bat guano and sulfur' },
      duration: [{ type: 'instant' }],
      classes: { fromClassList: [{ name: 'Wizard' }, { name: 'Sorcerer' }] },
      damageInflict: ['fire'],
      savingThrow: ['dex'],
      entries: ['Bright streak flashes and deals {@damage 8d6} fire damage.'],
      entriesHigherLevel: ['Increases by {@damage 1d6} per slot above 3rd.'],
    });

    expect(spell.id).toBe('fireball_xphb');
    expect(spell.edition).toBe('2024');
    expect(spell.school).toBe('evocation');
    expect(spell.castingTime).toBe('1 action');
    expect(spell.range).toBe('150 feet');
    expect(spell.components).toEqual({
      verbal: true,
      somatic: true,
      material: 'a ball of bat guano and sulfur',
    });
    expect(spell.classes).toEqual(['Wizard', 'Sorcerer']);
    expect(spell.tags).toContain('fire');
  });

  it('normalizes raw class and subclass', () => {
    const cls = normalizeClass({
      name: 'Wizard',
      source: 'PHB',
      hd: { number: 1, faces: 6 },
      proficiency: ['int', 'wis'],
      spellcastingAbility: 'int',
      casterProgression: 'full',
      subclassTitle: 'Arcane Tradition',
      classFeatures: [
        'Spellcasting|Wizard|PHB|1',
        { classFeature: 'Arcane Tradition|Wizard|PHB|2', gainSubclassFeature: true },
      ],
      startingProficiencies: {
        skills: [{ choose: { from: ['arcana', 'history', 'investigation'], count: 2 } }],
      },
      entries: ['Masters of arcane magic.'],
    });

    expect(cls.id).toBe('wizard_phb');
    expect(cls.edition).toBe('2014');
    expect(cls.hitDie).toBe(6);
    expect(cls.subclassLevel).toBe(2);
    expect(cls.spellcastingAbility).toBe('int');

    const sub = normalizeSubclass({
      name: 'School of Evocation',
      shortName: 'Evocation',
      className: 'Wizard',
      classSource: 'PHB',
      source: 'PHB',
      entries: ['Evocation spells.'],
    });

    expect(sub.id).toBe('school-of-evocation_wizard_phb');
    expect(sub.classId).toBe('wizard_phb');
  });

  it('normalizes species (with 2014 abilityBonuses and without for 2024)', () => {
    const elf2014 = normalizeSpecies({
      name: 'Elf',
      source: 'PHB',
      size: ['M'],
      speed: 30,
      darkvision: 60,
      ability: [{ dex: 2 }],
      languageProficiencies: [{ common: true, elvish: true }],
      entries: [{ type: 'entries', name: 'Fey Ancestry', entries: ['Advantage vs charm.'] }],
    });

    expect(elf2014.edition).toBe('2014');
    expect(elf2014.abilityBonuses).toEqual({ dex: 2 });

    const elf2024 = normalizeSpecies({
      name: 'Elf',
      source: 'XPHB',
      size: ['M'],
      speed: 30,
      darkvision: 60,
      ability: [{ dex: 2 }],
      languageProficiencies: [{ common: true, elvish: true }],
      entries: [{ type: 'entries', name: 'Fey Ancestry', entries: ['Advantage vs charm.'] }],
    });

    expect(elf2024.edition).toBe('2024');
    expect(elf2024.abilityBonuses).toBeUndefined();
  });

  it('normalizes background, feat, item, and rule', () => {
    const bg = normalizeBackground({
      name: 'Sage',
      source: 'XPHB',
      skillProficiencies: [{ arcana: true, history: true }],
      ability: [{ choose: { weighted: { from: ['con', 'int', 'wis'], weights: [2, 1] } } }],
      feats: [{ 'magic initiate (wizard)|xphb': true }],
      entries: ['Scholar background.'],
    });
    expect(bg.id).toBe('sage_xphb');
    expect(bg.skillProficiencies).toEqual(['arcana', 'history']);
    expect(bg.abilityBonusOptions).toEqual(['con', 'int', 'wis']);
    expect(bg.originFeatId).toBe('magic-initiate-wizard_xphb');

    const feat = normalizeFeat({
      name: 'Alert',
      source: 'XPHB',
      category: 'O',
      entries: ['Add PB to Initiative.'],
    });
    expect(feat.category).toBe('origin');

    const item = normalizeItem({
      name: 'Longsword',
      source: 'XPHB',
      type: 'M',
      weaponCategory: 'martial',
      dmg1: '1d8',
      dmgType: 'S',
      dmg2: '1d10',
      property: ['V'],
      mastery: ['Sap|XPHB'],
      weight: 3,
      value: 1500,
      entries: ['A versatile blade.'],
    });
    expect(item.type).toBe('weapon');
    expect(item.weapon?.mastery).toBe('Sap');
    expect(item.weapon?.damageType).toBe('slashing');

    const rule = normalizeRule(
      {
        name: 'Prone',
        source: 'PHB',
        entries: ['A prone creature crawls.'],
      },
      'condition',
    );
    expect(rule.category).toBe('condition');
  });
});
