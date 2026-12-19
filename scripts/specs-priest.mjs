/* Priest and Infernal Domain. */
import { C } from "./common.mjs";
import { A, part, passive, opt } from "./activity.mjs";

const SPELL_DC = "@attributes.spell.dc";
const CD = "@feature:Channel Divinity";

export const CLASS = {
  identifier: "priest", name: "Priest", subclasses: ["Infernal Domain"],
  spellcasting: { progression: "full", ability: "wis", preparation: { formula: "max(1, @abilities.wis.mod + @classes.priest.levels)" } },
  scales: [
    { identifier: "channel-divinity", title: "Channel Divinity", type: "number", scale: { 2: 2, 6: 3, 18: 4 } },
    { identifier: "cantrips", title: "Natural Abilities Known", type: "number", scale: { 1: 3, 4: 4, 10: 5 } }
  ]
};

/** Chapter 4: Updated Spell Lists — Priest Spells (by level). */
export const PRIEST_SPELLS = {
  0: ["Guidance", "Light", "Mending", "Resistance", "Sacred Flame", "Spare the Dying", "Thaumaturgy", "Toll the Dead", "Word of Radiance"],
  1: ["Bane", "Bless", "Ceremony", "Command", "Cure Wounds", "Detect Evil and Good", "Detect Poison and Disease", "Guiding Bolt", "Healing Word",
    "Inflict Wounds", "Purify Food and Drink", "Sanctuary", "Shield of Faith"],
  2: ["Aid", "Augury", "Blindness/Deafness", "Borrowed Knowledge", "Calm Emotions", "Continual Flame", "Enhance Ability", "Find Traps", "Gentle Repose",
    "Hold Person", "Lesser Restoration", "Locate Object", "Prayer of Healing", "Protection from Poison", "Warding Bond", "Zone of Truth"],
  3: ["Aura of Vitality", "Beacon of Hope", "Bestow Curse", "Clairvoyance", "Create Food and Water", "Daylight", "Fast Friends", "Feign Death",
    "Glyph of Warding", "Incite Greed", "Life Transference", "Mass Healing Word", "Motivational Speech", "Protection from Energy", "Remove Curse",
    "Sending", "Spirit Guardians", "Spirit Shroud"],
  4: ["Aura of Life", "Aura of Purity", "Death Ward", "Divination", "Freedom of Movement", "Guardian of Faith", "Locate Creature"],
  5: ["Commune", "Contagion", "Dawn", "Dispel Evil and Good", "Geas", "Greater Restoration", "Hallow", "Holy Weapon", "Insect Plague", "Mass Cure Wounds"],
  6: ["Find the Path", "Forbiddance", "Harm", "Heal", "Heroes' Feast", "Sunbeam", "True Seeing"],
  7: ["Divine Word", "Fire Storm", "Regenerate", "Symbol"],
  8: ["Earthquake", "Holy Aura", "Sunburst"],
  9: ["Mass Heal", "Power Word Heal"]
};

/** Domain holy powers by priest level (always prepared). */
export const DOMAIN_SPELLS = {
  "infernal-domain": { 1: ["Burning Hands", "Hellish Rebuke"], 3: ["Blindness/Deafness", "Scorching Ray"], 5: ["Fireball", "Stinking Cloud"],
    7: ["Fire Shield", "Wall of Fire"], 9: ["Hold Monster", "Immolation"] }
};

export const FEATURES = {
  "priest spell list": {
    acts: () => [A("learnpowers", "utility", "Choose Holy Powers (Priest Spell List)", { act: "none" })],
    post: { learnpowers: "choosePriestSpells" }
  },
  "channel divinity": { uses: { max: "@scale.priest.channel-divinity", per: "sr" } },
  "channel divinity will of divine": {
    acts: () => [A("willofdivine", "save", "Will of Divine", { itemUses: 1, itemUsesTarget: CD, template: ["radius", 30], affects: ["enemy"],
      save: "wis", dc: SPELL_DC })],
    complete: { willofdivine: "willOfDivine" }
  },
  "kami's will": {
    uses: { max: "5 * @classes.priest.levels", per: "lr" },
    fx: [passive("Kami's Will", [C("system.traits.ci.value", "add", "poisoned"), C("system.traits.ci.value", "add", "diseased"), C("system.traits.dr.value", "add", "poison")])],
    acts: () => [
      A("kamiheal", "heal", "Kami's Will: Restore Hit Points", { touch: true, affects: ["creature", 1], itemUses: 1, scaleUses: "@item.uses.value - 1",
        heal: part("@scaling", ["healing"]) }),
      A("kamicure", "utility", "Kami's Will: Cure Disease or Poison (5 HP)", { touch: true, affects: ["creature", 1], itemUses: 5 })
    ],
    post: { kamicure: "kamiCure" }
  },
  "blessed strikes": { fx: [passive("Blessed Strikes", opt("blessedstrikes", "damage.all", "1d8[radiant]", {
    label: "Blessed Strikes (1d8 radiant)", count: "each-round",
    activation: `["mwak","rwak"].includes(workflow?.activity?.actionType) || (workflow?.item?.type === "spell" && workflow?.item?.system?.level === 0)` }))] },
  "overwhelming willpower": {},
  "spiritual willpower": {
    uses: { max: "1", per: "lr" },
    acts: () => [A("spiritualwill", "utility", "Spiritual Willpower", { itemUses: 1 })],
    pre: { spiritualwill: "spiritualWillpowerReady" }, post: { spiritualwill: "spiritualWillpower" }
  },
  "dispelling hand": {
    uses: { max: "max(1, @abilities.wis.mod)", per: "lr" },
    acts: () => [A("dispellinghand", "utility", "Dispelling Hand", { touch: true, affects: ["creature", 1], itemUses: 1 })],
    post: { dispellinghand: "dispellingHand" }
  },

  /* ---------- Infernal Domain ---------- */
  "infernal domain holy powers": { special: "domainSpells" },
  "fiendish skin": { fx: [passive("Fiendish Skin", [C("system.attributes.ac.calc", "override", "custom"),
    C("system.attributes.ac.formula", "override", "10 + @prof + @abilities.wis.mod")], { when: "noArmor" })] },
  "channel divinity flaming aura": {
    acts: () => [A("flamingaura", "utility", "Flaming Aura", { itemUses: 1, itemUsesTarget: CD, minutes: 1 })],
    post: { flamingaura: "flamingAura" }, special: "flamingAura"
  },
  "diabolic resilience": { fx: [passive("Diabolic Resilience", [C("system.traits.dr.value", "add", "fire"), C("system.traits.dr.value", "add", "necrotic")])],
    special: "diabolicResilience" },
  "unholy strike": { fx: [passive("Unholy Strike", opt("unholystrike", "damage.all", "(1 + floor(@classes.priest.levels / 14))d8[fire]", {
    label: "Unholy Strike (fire)", hit: true, count: "turn", activation: `["mwak","rwak"].includes(workflow?.activity?.actionType)` }))] },
  "hellfire": { special: "hellfire" }
};

export const ALIASES = { "kamis will": "kami's will", "blessed strike": "blessed strikes", "will of divine": "channel divinity will of divine",
  "flaming aura": "channel divinity flaming aura" };
