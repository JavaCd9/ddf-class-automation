/* Universal Features and Special Reactions (Chapter 1), enabled per world in the module settings. */
import { C } from "./common.mjs";
import { A, passive, opt } from "./activity.mjs";

/** Special Reactions don't use your reaction (activation cost 0); each is limited to proficiency bonus uses per short rest. */
const SR = { act: "reaction", actCost: 0 };

export const UNIVERSAL = {
  "dream points": {
    group: "universal", label: "Dream Points", default: true,
    uses: { max: "@details.level", per: null },
    fx: [passive("Dream Points", ["attack.all", "check.all", "save.all"].flatMap((k, i) => opt(`dreampoints${i}`, k, "1d6", {
      label: "Dream Point (+1d6)", count: "every", countAlt: "ItemUses.Dream Points" })))],
    special: "dreamPoints"
  },
  "i won't abandon my dreams": {
    group: "universal", label: "I Won't Abandon My Dreams", default: true, special: "wontAbandon",
    acts: () => [A("wontabandon", "utility", "I Won't Abandon My Dreams", { act: "special" })],
    post: { wontabandon: "wontAbandon" }
  },
  "healing surge": {
    group: "universal", label: "Healing Surge", default: true,
    uses: { max: "1", per: "sr" },
    acts: () => [A("healingsurge", "utility", "Healing Surge", { act: "bonus", itemUses: 1 })],
    post: { healingsurge: "healingSurge" }
  },
  "special reaction rules": { group: "reactions", label: "Special Reaction Rules (2 per round)", default: true },
  "counter strike": {
    group: "reactions", label: "Counter Strike", default: true, uses: { max: "@prof", per: "sr" },
    acts: () => [A("counterstrike", "utility", "Counter Strike", { ...SR, itemUses: 1, useCond: `reaction === "isMissed"` })],
    pre: { counterstrike: "specialReaction" }, post: { counterstrike: "counterStrike" }
  },
  "deflect projectile": {
    group: "reactions", label: "Deflect Projectile", default: true, uses: { max: "@prof", per: "sr" },
    acts: () => [A("srdeflect", "utility", "Deflect Projectile (Special Reaction)", { ...SR, itemUses: 1,
      useCond: `reaction === "isDamaged" && ["rwak","rsak"].includes(workflow?.activity?.actionType)` })],
    pre: { srdeflect: "specialReaction" }, post: { srdeflect: "reduceByLevel" }
  },
  "flash step": {
    group: "reactions", label: "Flash Step", default: true, uses: { max: "@prof", per: "sr" },
    acts: () => [A("flashstep", "utility", "Flash Step", { ...SR, itemUses: 1, useCond: `reaction === "isHit" && (target?.attributes?.movement?.walk ?? 30) > 0` })],
    pre: { flashstep: "specialReaction" }, post: { flashstep: "flashStep" }
  },
  "parry blow": {
    group: "reactions", label: "Parry Blow", default: true, uses: { max: "@prof", per: "sr" },
    acts: () => [A("parryblow", "utility", "Parry Blow", { ...SR, itemUses: 1,
      useCond: `reaction === "isDamaged" && ["mwak","msak"].includes(workflow?.activity?.actionType)` })],
    pre: { parryblow: "specialReaction" }, post: { parryblow: "reduceByLevel" }
  },
  "shield bash": {
    group: "reactions", label: "Shield Bash", default: true, uses: { max: "@prof", per: "sr" },
    acts: () => [A("shieldbash", "attack", "Shield Bash", { ...SR, itemUses: 1, ability: "str", attackType: "melee", classification: "weapon", range: 5,
      affects: ["creature", 1], includeBase: false, useCond: `reaction === "isHit" && !!target?.ddfc?.hasShield`,
      damage: [{ number: 1, denomination: 4, bonus: "@mod", types: ["bludgeoning"], custom: { enabled: false, formula: "" }, scaling: { mode: "", number: null, formula: "" } }] })],
    pre: { shieldbash: "specialReaction" }, complete: { shieldbash: "shieldBashProne" }
  },
  "pirate prestige": { group: "universal", label: "Pirate Prestige (Inspiration Dice alternative)", default: false }
};

/** Extra special reactions shipped in D&DF Expanded beyond the book's five: offered as text-only features, off by default. */
export const EXTRA_REACTIONS = ["Unstoppable Charge", "Endure", "Punch Through", "Ruthless Tactician", "Side Step", "Unshakable Will", "Aerial Thrust",
  "Burst Dodge", "Conqueror’s Presence", "Crumble Earth", "Misdirect Attack", "Advanced Armament Counter (Strength)",
  "Advanced Armament Counter (Dexterity)", "Honed Precognition", "Unyielding Titan"];

export const ALIASES = { "i wont abandon my dreams": "i won't abandon my dreams" };
