/* Warrior and Ryuo Samurai: automation added to the D&DF Expanded feature items (their text is kept as is). */
import { C } from "./common.mjs";
import { A, part, passive, opt } from "./activity.mjs";

const DC = "8 + @prof + max(@abilities.str.mod, @abilities.dex.mod)";
const WEAPON_TYPES = ["slashing", "piercing", "bludgeoning"];
/** Midi condition: the attack is a melee weapon attack. */
const MELEE_WEAPON = `workflow?.activity?.actionType === "mwak"`;
const TWO_SLASHING = `!!ddfc?.twoSlashing`;

export const CLASS = {
  identifier: "warrior", name: "Warrior", subclasses: ["Ryuo Samurai"],
  scales: [
    { identifier: "execute", title: "Execute Dice", type: "dice", scale: { 2: [1, 6], 4: [2, 6], 8: [3, 6], 12: [4, 6], 16: [5, 6] } }
  ],
  subclassScales: {
    "ryuo-samurai": [{ identifier: "ryuo", title: "Ryuo Die", type: "dice", scale: { 3: [1, 6], 5: [1, 8], 11: [1, 10], 17: [1, 12] } }]
  }
};

export const FEATURES = {
  /* ---------- Fighting styles ---------- */
  "aiming": { fx: [passive("Aiming", [C("system.bonuses.rwak.attack", "add", "+1")])] },
  "close quarters shooter": { fx: [passive("Close Quarters Shooter", [
    C("system.bonuses.rwak.attack", "add", "+1"), C("flags.midi-qol.ignoreNearbyFoes", "override", "1")])] },
  "defense": { fx: [passive("Defense", [C("system.attributes.ac.bonus", "add", "+1")], { when: "armor" })] },
  "dueling": { fx: [passive("Dueling", [C("system.bonuses.mwak.damage", "add", "+2")], { when: "oneMelee" })] },
  "great weapon fighting": { special: "gwf" },
  "interception": {
    acts: () => [A("interception", "utility", "Interception", { act: "reaction", hidden: true })],
    special: "interception"
  },
  "mariner": { fx: [passive("Mariner", [
    C("system.attributes.ac.bonus", "add", "+1"),
    C("system.attributes.movement.swim", "upgrade", "@attributes.movement.walk"),
    C("system.attributes.movement.climb", "upgrade", "@attributes.movement.walk")], { when: "noHeavyNoShield" })] },
  "protection": {
    acts: () => [A("protection", "utility", "Protection", { act: "reaction", hidden: true })],
    special: "protection"
  },
  "thrown weapon fighting": { special: "thrownStyle" },
  "two weapon fighting": { special: "twoWeaponStyle" },

  /* ---------- Warrior ---------- */
  "second wind": {
    uses: { max: "1", per: "sr" },
    acts: () => [A("secondwind", "heal", "Second Wind", { act: "bonus", itemUses: 1, heal: part("1d10 + @classes.warrior.levels", ["healing"]) })]
  },
  "action surge": {
    uses: { max: "1 + floor(@classes.warrior.levels / 17)", per: "sr" },
    acts: () => [A("actionsurge", "utility", "Action Surge", { act: "none", itemUses: 1 })],
    post: { actionsurge: "actionSurge" }
  },
  "execute": {
    uses: { max: "@prof", per: "lr" },
    fx: [passive("Execute", opt("execute", "damage.mwak", "@scale.warrior.execute", {
      label: "Execute (extra weapon damage)", count: "each-turn", countAlt: "ItemUses.Execute", hit: true,
      activation: MELEE_WEAPON, macro: "function.DDFClasses.executeRider" }))]
  },
  "dashing strike": {
    uses: { max: "@prof", per: "lr" },
    acts: () => [A("dashingstrike", "save", "Dashing Strike", { itemUses: 1, template: ["line", 20, 15], affects: ["creature"],
      save: "dex", dc: DC, damage: [part("2d8 + @abilities.str.mod", WEAPON_TYPES)] })],
    complete: { dashingstrike: "dashToTemplateEnd" }
  },
  "crescent strike": {
    uses: { max: "@prof", per: "lr" },
    acts: () => [A("crescentstrike", "save", "Crescent Strike", { itemUses: 1, template: ["cone", 15], affects: ["creature"],
      save: "dex", dc: DC, damage: [part("3d6 + max(@abilities.str.mod, @abilities.dex.mod)", WEAPON_TYPES)] })]
  },
  "aura of endurance": { special: "auraOfEndurance" },
  "hawk strike": {
    acts: () => [A("hawkstrike", "save", "Hawk Strike", { template: ["line", 30, 5], affects: ["creature"], save: "dex", dc: DC,
      damage: [part("@ddfc.mainWeapon", ["force"])] })]
  },

  /* ---------- Ryuo Samurai ---------- */
  "twin weapon training": { special: "twinWeaponTraining" },
  "ryuo dice": { uses: { max: "@prof * 2", per: "lr" }, special: "ryuoInitiative" },
  "ryuo paradise waterfall": {
    fx: [passive("Paradise Waterfall", opt("paradisewaterfall", "damage.mwak", "@scale.ryuo-samurai.ryuo", {
      label: "Paradise Waterfall (spend Ryuo Dice)", count: "every", countAlt: "ItemUses.Ryuo - Dice", hit: true,
      activation: `${MELEE_WEAPON} && ${TWO_SLASHING}`, macro: "function.DDFClasses.paradiseWaterfall" }))]
  },
  "ryuo twin peach guard": {
    fx: [passive("Twin Peach Guard", [
      ...opt("twinpeachac", "ac", "@scale.ryuo-samurai.ryuo", { label: "Twin Peach Guard (Ryuo Die to AC)", count: "reaction", countAlt: "ItemUses.Ryuo - Dice",
        activation: `!!target?.ddfc?.twoSlashing && !!target?.ddfc?.api?.attackHitsMe(targetActorUuid, target?.scale?.["ryuo-samurai"]?.ryuo?.faces ?? 6)` }),
      ...opt("twinpeachsave", "save.all", "@scale.ryuo-samurai.ryuo", { label: "Twin Peach Guard (Ryuo Die to the save)", count: "reaction", countAlt: "ItemUses.Ryuo - Dice", activation: TWO_SLASHING })])]
  },
  "ryuo gun quasi demon": {
    acts: () => [A("gunquasi", "attack", "Gun Quasi Demon", { attackType: "melee", classification: "weapon", affects: ["creature", "", true],
      itemUses: 1, itemUsesTarget: "@feature:Ryuo - Dice", includeBase: false,
      damage: [part("@ddfc.mainWeapon + @scale.ryuo-samurai.ryuo", ["slashing"])] })],
    pre: { gunquasi: "ryuoTechnique" }
  },
  "ryuo great spirit of the samurai": {
    acts: () => [A("greatspirit", "save", "Great Spirit of the Samurai", { template: ["radius", 10], affects: ["creature"], save: "dex",
      dc: "8 + @prof + @abilities.str.mod", half: true, itemUses: 1, itemUsesTarget: "@feature:Ryuo - Dice", scaleUses: "2",
      damage: [part("@ddfc.mainWeapon + (@scaling)d@scale.ryuo-samurai.ryuo.faces", ["slashing"])] })],
    pre: { greatspirit: "ryuoTechnique" }
  },
  "two weapon expert": { fx: [passive("Two Weapon Expert", [C("system.traits.dr.value", "add", "slashing")])] },
  "ryuo peach meadow ten fists": {
    acts: () => [A("peachmeadow", "attack", "Peach Meadow Ten Fists", { attackType: "melee", classification: "weapon", affects: ["creature", 1],
      includeBase: false, damage: [part("@ddfc.mainWeapon", ["slashing"])] })],
    pre: { peachmeadow: "ryuoTechnique" }, complete: { peachmeadow: "peachMeadow" }
  },
  "ryuo master": { special: "ryuoMaster" }
};

/** Names on sheets that are older spellings of the same feature. */
export const ALIASES = { "ryuo training": "ryuo dice", "paradise waterfall": "ryuo paradise waterfall", "twin peach guard": "ryuo twin peach guard",
  "gun quasi demon": "ryuo gun quasi demon", "great spirit of the samurai": "ryuo great spirit of the samurai", "peach meadow ten fists": "ryuo peach meadow ten fists",
  "two weapon style": "two weapon fighting" };
