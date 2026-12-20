/* Marksman and Sniper. Most of the class runs from marksman.mjs (Lock-On, Trick Shot, One Shot One Kill, Sniper riders). */
import { C } from "./common.mjs";
import { A, passive, applied, eid } from "./activity.mjs";

export const CLASS = {
  identifier: "marksman", name: "Marksman", subclasses: ["Sniper"],
  spellcasting: { progression: "half", ability: "wis", preparation: { formula: "" } },
  scales: [
    { identifier: "lock-on", title: "Lock-On", type: "dice", scale: { 1: [2, 4], 6: [3, 4], 14: [4, 4] } },
    { identifier: "tactics", title: "Tactics Known", type: "number", scale: { 2: 2, 3: 3, 5: 4, 7: 5, 9: 6, 11: 7, 13: 8, 15: 9, 17: 10, 19: 11 } }
  ]
};

/** The Marksman Spell List feature (by spell level). */
export const MARKSMAN_SPELLS = {
  1: ["Absorb Elements", "Alarm", "Animal Friendship", "Beast Bond", "Cure Wounds", "Detect Poison and Disease", "Ensnaring Strike", "Entangle",
    "Fog Cloud", "Hail of Thorns", "Hunter's Mark", "Jump", "Longstrider", "Searing Smite", "Snare", "Zephyr Strike"],
  2: ["Aid", "Air Bubble", "Animal Messenger", "Barkskin", "Beast Sense", "Cordon of Arrows", "Darkvision", "Enhance Ability", "Find Traps",
    "Gust of Wind", "Lesser Restoration", "Locate Animals or Plants", "Locate Object", "Magic Weapon", "Pass without Trace", "Protection from Poison",
    "Silence", "Spike Growth"],
  3: ["Ashardalon's Stride", "Conjure Barrage", "Daylight", "Elemental Weapon", "Flame Arrows", "Lightning Arrow", "Nondetection",
    "Protection from Energy", "Speak with Plants", "Water Breathing", "Wind Wall"],
  4: ["Freedom of Movement", "Grasping Vine", "Locate Creature", "Stoneskin"],
  5: ["Commune with Nature", "Conjure Volley", "Greater Restoration", "Steel Wind Strike", "Swift Quiver"]
};

export const FEATURES = {
  /* ---------- Marksman ---------- */
  "hawk eyed": { fx: [passive("Hawk-Eyed", [C("system.skills.prc.value", "upgrade", "2")],
    { desc: "Proficiency bonus doubled for Perception checks." })] },
  // No uses in the book text: mark on any weapon hit, +Lock-On dice the first time each of your turns you hit the marked creature.
  "lock on": {
    uses: { max: "", per: "" },
    acts: () => [A("lockon", "utility", "Lock-On: Mark Target", { act: "none" }), A("lockoff", "utility", "Lock-On: End Mark", { act: "none" })],
    post: { lockon: "lockOnMark", lockoff: "lockOnEnd" }
  },
  "marksman spell list": {
    acts: () => [A("learntactics", "utility", "Choose Tactics (Marksman Spell List)", { act: "none" })],
    post: { learntactics: "chooseMarksmanTactics" }
  },
  // Manual: the activity posts the feature; spend the tactic slot and run the sensing yourself.
  "prey awareness": { acts: () => [A("preyawareness", "utility", "Prey Awareness", { act: "action" })] },
  "adaptable hunter": {
    uses: { max: "1", per: "sr" },
    acts: () => [A("adaptable", "utility", "Adaptable Hunter (extra bonus action)", { act: "none", itemUses: 1 })],
    post: { adaptable: "adaptableHunter" }
  },
  "greater lock on": { acts: () => [] },
  "fleet of foot": {
    acts: () => [A("fleetfoot", "utility", "Dash (Fleet of Foot)", { act: "bonus", effects: [eid("fleetfoot")] })],
    fx: [applied(eid("fleetfoot"), "Dash (Fleet of Foot)", [C("system.attributes.movement.walk", "multiply", "2")],
      { rounds: 1, special: ["turnEndSource"], img: "icons/skills/movement/feet-winged-boots-brown.webp" })]
  },
  "trick shot": { uses: { max: "@prof", per: "lr" }, acts: () => [] },
  "silencer shot": {
    acts: () => [A("silencerhide", "utility", "Hide (Silencer Shot)", { act: "bonus" })],
    post: { silencerhide: "silencerHide" }
  },
  "ascended awareness": {
    acts: () => [A("ascended", "utility", "Ascended Awareness: Choose a Haki Advancement", { act: "none" })],
    post: { ascended: "ascendedAwareness" }
  },
  "one shot one kill": { acts: () => [] },

  /* ---------- Sniper ---------- */
  "scoping": { acts: () => [] },
  "empowered bullet": { acts: () => [] },
  "sniper's nest": {
    acts: () => [A("snipersnest", "utility", "Sniper's Nest", { act: "none", effects: [eid("snipersnest")] })],
    fx: [applied(eid("snipersnest"), "Sniper's Nest", [C("flags.midi-qol.sharpShooter", "override", "1")], {
      img: "icons/environment/settlement/watchtower-cliff.webp",
      desc: "Hidden firing position outside the battlefield: one ranged weapon attack per turn, ignoring range penalties. Delete this effect when you enter the battlefield, are moved into it, or can no longer see it." })]
  },
  "sniper's support": { acts: () => [] },
  "extreme range": { acts: () => [] }
};

export const ALIASES = { "hawkeyed": "hawk eyed", "lockon": "lock on", "greater lockon": "greater lock on", "snipers nest": "sniper's nest",
  "snipers support": "sniper's support", "one shot, one kill": "one shot one kill" };
