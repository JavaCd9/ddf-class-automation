/* Devilforged and Devil Blade. Infused weapons are marked with flags.ddf-class-automation.infusion (see devilforged.mjs). */
import { C } from "./common.mjs";
import { A, passive, opt } from "./activity.mjs";

const TWIN = `!!ddfc?.api?.twinBladeAttack(workflow)`;

export const CLASS = {
  identifier: "devilforged", name: "Devilforged", subclasses: ["Devil Blade"],
  scales: [
    { identifier: "infused-weapons", title: "Max Infused Weapons", type: "number", scale: { 1: 1, 3: 2, 8: 3, 13: 4, 17: 5 } },
    { identifier: "arsenal-points", title: "Arsenal Modification Points", type: "number", scale: { 6: 1, 11: 2, 14: 3 } },
    { identifier: "paramecia-charges", title: "Paramecia Infusion Charges", type: "number", scale: { 3: 2, 5: 3, 8: 5, 12: 7, 16: 9 } },
    { identifier: "logia-charges", title: "Logia Infusion Charges", type: "number", scale: { 3: 3, 5: 5, 8: 7, 12: 9, 16: 11 } }
  ]
};

export const FEATURES = {
  "infuse devil fruit": {
    uses: { max: "@flags.ddf-class-automation.infusionCharges", per: "sr" },
    acts: () => [
      A("infuse", "utility", "Infuse a Weapon", { act: "none" }),
      A("uninfuse", "utility", "Remove an Infusion", { act: "none" }),
      A("bindspells", "utility", "Infusion Spells (cast with Infusion Charges)", { act: "none" })
    ],
    post: { infuse: "infuseWeapon", uninfuse: "removeInfusion", bindspells: "bindInfusionSpells" },
    special: "infusion"
  },
  "proto weapon": {
    acts: () => [A("protoweapon", "utility", "Create a Proto Weapon", { act: "none" })],
    post: { protoweapon: "protoWeapon" }
  },
  "infused arsenal": {
    uses: { max: "@prof", per: "lr" },
    acts: () => [A("paramarmament", "utility", "Paramecia Armament: Feature as a Bonus Action", { act: "bonus", itemUses: 1 })],
    pre: { paramarmament: "needsParamecia" }, special: "infusedArsenal"
  },
  "devil swap": {
    acts: () => [A("devilswap", "utility", "Devil Swap: Choose Active Infused Weapon", { act: "none" })],
    post: { devilswap: "devilSwap" }, special: "devilSwap"
  },
  "field calibration": {
    acts: () => [A("calibrate", "utility", "Field Calibration", { act: "none" })],
    post: { calibrate: "fieldCalibration" }, special: "calibration"
  },
  "green blood infusion": {
    uses: { max: "1", per: "lr" },
    acts: () => [A("zoanbeast", "utility", "Green Blood: Release the Zoan Beast", { act: "bonus", itemUses: 1 })],
    pre: { zoanbeast: "needsZoan" }, post: { zoanbeast: "zoanBeast" }
  },
  "arsenal modifications": {
    acts: () => [A("arsenalmods", "utility", "Install Arsenal Modifications", { act: "none" })],
    post: { arsenalmods: "arsenalMods" }, special: "arsenalMods"
  },
  "lineage imitation": {
    uses: { max: "1", per: "sr" },
    acts: () => [A("lineageimitation", "utility", "Lineage Imitation", { act: "reaction", range: 60, itemUses: 1 })]
  },
  "devil's bounty": {
    uses: { max: "1", per: "lr" },
    acts: () => [A("devilsbounty", "utility", "Devil's Bounty", { act: "special", itemUses: 1 })],
    post: { devilsbounty: "devilsBounty" }
  },

  /* ---------- Devil Blade ---------- */
  "twin devil blade": {},
  "hell's duelist": { fx: [passive("Hell's Duelist", [C("system.attributes.ac.bonus", "add", "+1")], { when: "infusedMelee" })] },
  "dual lineage strike": {
    uses: { max: "@prof", per: "sr" },
    fx: [passive("Dual Lineage Strike", opt("duallineage", "damage.mwak", "function.DDFClasses.dualLineage", {
      label: "Dual Lineage Strike", hit: true, count: "turn", countAlt: "ItemUses.Dual Lineage Strike", activation: TWIN }))]
  },
  "volatile fusion": {
    uses: { max: "@prof", per: "sr" },
    acts: () => [A("volatilefusion", "utility", "Volatile Fusion", { act: "special", itemUses: 1, range: 60, affects: ["creature", 1] })],
    post: { volatilefusion: "volatileFusion" }
  },
  "masterwork twin devil blade": { special: "masterwork" }
};

export const ALIASES = { "hells duelist": "hell's duelist", "devils bounty": "devil's bounty" };
