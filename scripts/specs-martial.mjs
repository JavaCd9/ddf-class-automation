/* Martial Artist and Black Leg Style. */
import { C } from "./common.mjs";
import { A, part, passive, applied, opt, eid } from "./activity.mjs";

const KI_DC = "8 + @prof + @abilities.wis.mod";
const KI = "@feature:Ki";
/** Midi condition: an unarmed strike or martial artist weapon attack. */
const MONK_ATTACK = `globalThis.DDFClasses?.monkAttack(workflow)`;
const KICK = `globalThis.DDFClasses?.kickAttack(workflow)`;

export const CLASS = {
  identifier: "martial-artist", name: "Martial Artist", subclasses: ["Black Leg Style"],
  scales: [
    { identifier: "arts", title: "Martial Arts", type: "dice", scale: { 1: [1, 6], 5: [1, 8], 11: [1, 10], 17: [1, 12] } },
    { identifier: "ki", title: "Ki Points", type: "number", scale: Object.fromEntries(Array.from({ length: 19 }, (_, i) => [i + 2, i + 2])) },
    { identifier: "unarmored-movement", title: "Unarmored Movement", type: "distance", scale: { 2: 10, 6: 15, 10: 20, 14: 25, 18: 30 } }
  ]
};

export const FEATURES = {
  "unarmored defense": { fx: [passive("Unarmored Defense", [C("system.attributes.ac.calc", "override", "unarmoredMonk")], { when: "unarmored" })] },
  "martial arts": { special: "martialArts" },
  "unarmored movement": { fx: [passive("Unarmored Movement", [C("system.attributes.movement.walk", "add", "@scale.martial-artist.unarmored-movement")], { when: "unarmored" })] },
  "ki": { uses: { max: "@scale.martial-artist.ki", per: "sr" } },
  "ki swift barrage": { acts: () => [A("swiftbarrage", "utility", "Swift Barrage", { act: "bonus", itemUses: 1, itemUsesTarget: KI })] },
  "ki shifting body": {
    acts: () => [A("shiftingbody", "utility", "Shifting Body", { act: "bonus", itemUses: 1, itemUsesTarget: KI, effects: [eid("shiftingbody")] })],
    fx: [applied(eid("shiftingbody"), "Dodge (Shifting Body)", [], { statuses: ["dodging"], rounds: 1, special: ["turnStartSource"] })]
  },
  "ki whirlwind step": {
    acts: () => [A("whirlwind", "utility", "Whirlwind Step", { act: "bonus", itemUses: 1, itemUsesTarget: KI, effects: [eid("whirlwind")] })],
    fx: [applied(eid("whirlwind"), "Whirlwind Step", [
      C("system.attributes.movement.walk", "multiply", "2"), C("flags.midi-qol.ignoreOpportunity", "override", "1")],
      { rounds: 1, special: ["turnEndSource"], desc: "Disengage and Dash; jump distance doubled this turn." })]
  },
  "soul weapon": {
    acts: () => [A("soulweapon", "utility", "Soul Weapon", { act: "none" })],
    post: { soulweapon: "soulWeapon" }
  },
  "deflect projectile": {
    acts: () => [A("deflectmissile", "utility", "Deflect Projectile", { act: "reaction",
      useCond: `reaction === "isDamaged" && globalThis.DDFClasses?.deflectable(workflow, actor)` })],
    post: { deflectmissile: "deflectProjectile" }
  },
  "ki fueled attack": { fx: [passive("Ki-Fueled Attack", opt("kifueled", "damage.mwak", "1d@scale.martial-artist.arts.faces", {
    label: "Ki-Fueled Attack (1 ki: +1 damage die)", countAlt: "ItemUses.Ki", count: "every", activation: MONK_ATTACK }))] },
  "slow fall": {
    acts: () => [A("slowfall", "utility", "Slow Fall", { act: "reaction", flavor: "Falling damage reduced by 5 × your martial artist level." })],
    post: { slowfall: "slowFall" }
  },
  "heart chakra": {
    acts: () => [A("heartchakra", "heal", "Heart Chakra", { itemUses: 2, itemUsesTarget: KI, heal: part("@scale.martial-artist.arts + @prof", ["healing"]) })]
  },
  "ki stunning strike": { fx: [passive("Stunning Strike", opt("stunningstrike", "damage.mwak", "function.DDFClasses.stunningStrike", {
    label: "Stunning Strike (1 ki)", count: "every", countAlt: "ItemUses.Ki" }))] },
  "ki focused aim": { fx: [passive("Focused Aim", [1, 2, 3].flatMap(n => opt(`focusedaim${n}`, "attack.all", "+2", {
    label: `Focused Aim: +2 (ki ${n} of 3)`, count: "every", countAlt: "ItemUses.Ki" })))] },
  "solar plexus chakra": { special: "solarPlexus" },
  "evasion": { fx: [passive("Evasion", [C("flags.midi-qol.superSaver.dex", "override", "1")])] },
  "stomach chakra": {
    uses: { max: "1", per: "lr" },
    acts: () => [A("stomachchakra", "utility", "Stomach Chakra", { act: "none", itemUses: 1 })],
    post: { stomachchakra: "stomachChakra" }
  },
  "acrobatic movement": {},
  "root chakra": {
    acts: () => [A("rootchakra", "utility", "Root Chakra", { act: "bonus" })],
    post: { rootchakra: "rootChakra" }
  },
  "throat chakra": { fx: [passive("Throat Chakra", [C("system.traits.languages.communication.telepathy.value", "upgrade", "30")])] },
  "deflect energy": {},
  "crown chakra": { fx: [passive("Crown Chakra", [
    ...["str", "dex", "con", "int", "wis", "cha"].map(k => C(`system.abilities.${k}.proficient`, "upgrade", "1")),
    ...opt("crownchakra", "save.fail.all", "reroll", { label: "Crown Chakra (1 ki: reroll the failed save)", count: "every", countAlt: "ItemUses.Ki" })])] },
  "sacral chakra": { special: "sacralChakra" },
  "third eye chakra": {
    acts: () => [A("thirdeye", "utility", "Third Eye Chakra", { itemUses: 3, itemUsesTarget: KI, minutes: 1, effects: [eid("thirdeye")] })],
    fx: [applied(eid("thirdeye"), "Third Eye Chakra", ["acid", "bludgeoning", "cold", "fire", "lightning", "necrotic", "piercing", "poison", "psychic", "radiant", "slashing", "thunder"]
      .map(t => C("system.traits.dr.value", "add", t)), { seconds: 60, special: ["isIncapacitated"] })]
  },
  "death chakra": { special: "deathChakra" },

  /* ---------- Black Leg Style ---------- */
  "black leg combatant": {
    uses: { max: "@prof", per: "sr" },
    acts: () => [A("blacklegmove", "utility", "Black Leg Combatant: Move 15 ft", { act: "bonus", itemUses: 1, effects: [eid("blacklegmove")] })],
    fx: [applied(eid("blacklegmove"), "Black Leg Step", [C("flags.midi-qol.ignoreOpportunity", "override", "1")], { rounds: 1, special: ["turnEndSource"],
      desc: "Move up to 15 feet without provoking opportunity attacks." })]
  },
  "stylish boost": {
    uses: { max: "1", per: "sr" },
    acts: () => [A("stylishboost", "utility", "Stylish Boost", { itemUses: 1 })],
    post: { stylishboost: "stylishBoost" }, special: "stylishBoost"
  },
  "unarmed kick": { weapon: "kick" },
  "sky step": {
    uses: { max: "@prof", per: "lr" },
    acts: () => [A("skystep", "utility", "Sky Step", { act: "bonus", itemUses: 1, effects: [eid("skystep")] }),
      A("skystephold", "utility", "Sky Step: Stay Aloft", { act: "bonus", effects: [eid("skystep")] })],
    fx: [passive("Sky Step: Speed", [C("system.attributes.movement.walk", "add", "10")]),
      applied(eid("skystep"), "Sky Step (Hovering)", [C("system.attributes.movement.fly", "upgrade", "@attributes.movement.walk"), C("system.attributes.movement.hover", "override", "true")],
        { rounds: 1, special: ["turnStartSource"] })]
  },
  "flaming leg technique": {
    uses: { max: "1", per: "sr" },
    acts: () => [A("flamingleg", "utility", "Flaming Leg Technique", { act: "reaction", itemUses: 1, minutes: 1, effects: [eid("flamingleg")] })],
    fx: [applied(eid("flamingleg"), "Flaming Leg Technique", [], { seconds: 60, flags: { flamingLeg: true } })], special: "flamingLeg"
  },
  "unarmed kick flaming leg technique": { weapon: "flamingKick" },
  "windmill kick": {},
  "hell's fury": {
    uses: { max: "1", per: "lr" },
    acts: () => [A("hellsfury", "utility", "Hell's Fury", { itemUses: 1, range: 5, affects: ["creature", 1] })],
    post: { hellsfury: "hellsFury" }
  }
};

export const ALIASES = { "ki fueled attack": "ki fueled attack", "ki-fueled attack": "ki fueled attack", "stunning strike": "ki stunning strike",
  "focused aim": "ki focused aim", "swift barrage": "ki swift barrage", "shifting body": "ki shifting body", "whirlwind step": "ki whirlwind step",
  "hells fury": "hell's fury", "deflect missiles": "deflect projectile" };
export { KI_DC };
