/*
 * Runtime automation shared by the classes: conditional effects (armor, shields, wielded weapons), extra damage,
 * Midi optional-bonus riders (Execute, Paradise Waterfall, Stunning Strike, Dual Lineage Strike), ally reactions
 * (Interception, Protection), auras, initiative and dying triggers.
 */
import { MODULE, notify, esc, norm, mflag, classLevel, prof, mod, featureOf, hasFeature, strDexDC, kiDC, gm, registerOp, formDialog, confirm, choiceDialog,
  selectField, chat, tokenOf, distance, isResponsibleGM, activeGM, eff, C } from "./common.mjs";
import * as MK from "./marksman.mjs";

/* ---------------------------------------------------------------- */
/*  Equipment                                                         */
/* ---------------------------------------------------------------- */

const equipped = (a, pred) => a?.items.filter(i => i.system?.equipped && pred(i)) ?? [];
export const bodyArmor = a => equipped(a, i => i.type === "equipment" && ["light", "medium", "heavy"].includes(i.system.type?.value))[0] ?? null;
export const hasShield = a => equipped(a, i => i.type === "equipment" && i.system.type?.value === "shield").length > 0;
export const isMelee = w => w?.type === "weapon" && (/M$/.test(w.system.type?.value ?? "") || w.system.type?.value === "natural" && !w.system.range?.long);
export const heldWeapons = a => equipped(a, i => i.type === "weapon" && i.system.type?.value !== "natural");
const damageTypes = w => [...(w?.system.damage?.base?.types ?? [])];
export const infusionOf = w => w?.flags?.[MODULE]?.infusion ?? null;
/** Wielding two melee weapons that deal slashing damage (Ryuo techniques). */
export const twoSlashing = a => heldWeapons(a).filter(w => isMelee(w) && damageTypes(w).includes("slashing")).length >= 2;

const CONDITIONS = {
  armor: a => !!bodyArmor(a),
  noArmor: a => !bodyArmor(a),
  unarmored: a => !bodyArmor(a) && !hasShield(a),
  noHeavyNoShield: a => bodyArmor(a)?.system.type?.value !== "heavy" && !hasShield(a),
  oneMelee: a => { const w = heldWeapons(a); return w.length === 1 && isMelee(w[0]) && !w[0].system.properties?.has?.("two"); },
  infusedMelee: a => heldWeapons(a).some(w => isMelee(w) && infusionOf(w))
};

/** Turn feature effects with a `when` condition on or off to match what the actor is wearing and wielding. */
export async function syncConditions(actor) {
  if (!actor?.isOwner) return;
  for (const item of actor.items) for (const e of item.effects) {
    const when = e.flags?.[MODULE]?.when;
    if (!when || !CONDITIONS[when]) continue;
    const want = !CONDITIONS[when](actor);
    if (e.disabled !== want) await e.update({ disabled: want });
  }
  await syncDefensive(actor);
  await syncInfusionCharges(actor);
  if (classLevel(actor, "marksman")) await MK.syncScoping(actor);
}

/* ---------------------------------------------------------------- */
/*  Devilforged numbers                                              */
/* ---------------------------------------------------------------- */

/** The active infused weapon: the one chosen with Devil Swap if it is still wielded, else the first wielded one. */
export function activeInfused(a) {
  const held = heldWeapons(a).filter(w => infusionOf(w));
  const chosen = held.find(w => w.id === a.getFlag(MODULE, "activeWeapon"));
  return chosen ?? held[0] ?? null;
}
export const infusionTypes = w => infusionOf(w)?.categories ?? [];
async function syncInfusionCharges(actor) {
  const L = classLevel(actor, "devilforged");
  if (!L) return;
  const w = activeInfused(actor);
  const scale = actor.getRollData().scale?.devilforged ?? {};
  const n = L < 3 || !w ? 0 : Number(infusionTypes(w).includes("logia") ? scale["logia-charges"]?.value ?? scale["logia-charges"] : scale["paramecia-charges"]?.value ?? scale["paramecia-charges"]) || 0;
  if (actor.getFlag(MODULE, "infusionCharges") !== n) await actor.setFlag(MODULE, "infusionCharges", n);
}

/* ---------------------------------------------------------------- */
/*  Roll data: @ddfc.mainWeapon                                      */
/* ---------------------------------------------------------------- */

/** Damage of the main (first wielded melee) weapon as a formula, for features that deal "your weapon damage". */
export function mainWeaponFormula(a) {
  const w = heldWeapons(a).find(isMelee) ?? heldWeapons(a)[0];
  if (!w) return "1 + " + Math.max(mod(a, "str"), 0);
  const b = w.system.damage?.base ?? {};
  const dice = b.custom?.enabled ? String(b.custom.formula).replace(/@mod/g, "0") : `${b.number || 1}d${b.denomination || 4}`;
  const ab = w.system.properties?.has?.("fin") ? Math.max(mod(a, "str"), mod(a, "dex")) : mod(a, w.system.ability || "str");
  const bonus = Number(w.system.magicalBonus) || 0;
  return `${dice} + ${ab + bonus}`;
}
export function patchRollData() {
  const add = function (data) {
    try {
      if (this.type === "character" || this.type === "npc") {
        // Midi evaluates activation conditions in a sandbox that has the roll data but not globalThis, so the helpers ride along here.
        data.ddfc = { mainWeapon: mainWeaponFormula(this), twoSlashing: twoSlashing(this), hasShield: hasShield(this) };
        Object.defineProperty(data.ddfc, "api", { get: () => globalThis.DDFClasses, enumerable: false });
      }
    } catch (err) { /* sheet still works */ }
    return data;
  };
  if (globalThis.libWrapper) {
    libWrapper.register(MODULE, "CONFIG.Actor.documentClass.prototype.getRollData", function (wrapped, ...args) { return add.call(this, wrapped(...args)); }, "WRAPPER");
    return;
  }
  const cls = CONFIG.Actor.documentClass;
  const orig = cls.prototype.getRollData;
  cls.prototype.getRollData = function (...args) { return add.call(this, orig.apply(this, args)); };
}

/* ---------------------------------------------------------------- */
/*  Once-per-turn bookkeeping                                        */
/* ---------------------------------------------------------------- */

const turnKey = () => game.combat ? `${game.combat.id}:${game.combat.round}:${game.combat.turn}` : `t${Math.floor(Date.now() / 6000)}`;
const roundKey = () => game.combat ? `${game.combat.id}:${game.combat.round}` : `t${Math.floor(Date.now() / 6000)}`;
const onceMemo = new Map();
/** True the first time per turn for this actor and key (then false until the next turn). */
export function oncePerTurn(actor, key, per = "turn") {
  const k = `${actor.uuid}:${key}`, now = per === "round" ? roundKey() : turnKey();
  if (onceMemo.get(k) === now) return false;
  onceMemo.set(k, now);
  return true;
}
const isMyTurn = actor => !game.combat || game.combat.combatant?.actor?.uuid === actor.uuid || game.combat.combatant?.actorId === actor.id;

/* ---------------------------------------------------------------- */
/*  Attack classification (used in Midi conditions)                  */
/* ---------------------------------------------------------------- */

const isUnarmed = item => item?.type === "weapon" && (item.system.type?.value === "natural" || /unarmed|kick|punch/i.test(item.name));
const isMonkWeapon = (actor, item) => {
  if (!item || item.type !== "weapon") return false;
  if (isUnarmed(item) || item.flags?.[MODULE]?.soulWeapon) return true;
  const t = item.system.type?.value, base = item.system.type?.baseItem, p = item.system.properties;
  return base === "shortsword" || (t === "simpleM" && !p?.has?.("two") && !p?.has?.("hvy"));
};
export const DDF = {
  /**
   * The attack being made against this actor (by uuid) hits: for reactions such as Twin Peach Guard, where Midi passes no
   * workflow to the condition. Looks up the in-progress attack that targets the actor.
   */
  /** The attack in progress against this actor hits. With `withinRoll` (a die's faces), only if that die could still make it miss. */
  attackHitsMe: (uuid, withinRoll) => {
    const a = typeof uuid === "string" ? fromUuidSync(uuid) : uuid;
    if (!a) return false;
    const all = [...(globalThis.MidiQOL?.Workflow?.workflows?.values?.() ?? [])]
      .filter(w => w.attackRoll && [...(w.targets ?? [])].some(t => t.actor?.uuid === a.uuid));
    const w = all.find(x => !/Completed|Cleanup/.test(x.currentAction?.name ?? "")) ?? all.at(-1);
    if (!w) return false;
    if (w.isFumble) return false;
    const ac = a.system.attributes.ac.value ?? Infinity, total = w.attackTotal ?? -Infinity;
    if (total < ac) return false;
    if (w.isCritical) return !withinRoll; // a die to AC can't stop a critical hit
    return !withinRoll || total < ac + Number(withinRoll);
  },
  /** The attack hit a target. Uses Midi's hit check, or attack total vs AC when Midi isn't checking hits. */
  hit: w => {
    if (!w) return false;
    if (w.hitTargets?.size) return true;
    if (w.isFumble) return false;
    if (w.isCritical) return true;
    return [...(w.targets ?? [])].some(t => (w.attackTotal ?? -Infinity) >= (t.actor?.system.attributes.ac.value ?? Infinity));
  },
  twoSlashing: a => twoSlashing(a instanceof Actor ? a : a?.actor ?? game.actors.get(a?._id)),
  hasShield: a => hasShield(a instanceof Actor ? a : game.actors.get(a?._id) ?? a?.actor),
  monkAttack: w => !!w?.actor && w.activity?.actionType === "mwak" && isMonkWeapon(w.actor, w.item),
  kickAttack: w => /kick/i.test(w?.item?.name ?? ""),
  twinBladeAttack: w => !!w?.actor && w.activity?.actionType === "mwak" && (infusionOf(w.item)?.categories?.length ?? 0) >= 2,
  /** Deflect Projectile (class): a ranged weapon attack dealing bludgeoning, piercing or slashing (any type with Deflect Energy). */
  deflectable: (w, who) => {
    const actor = typeof who === "string" ? fromUuidSync(who) : who instanceof Actor ? who : null;
    if (w?.activity?.actionType !== "rwak" && w?.activity?.actionType !== "rsak") return false;
    const a = actor;
    if (a && hasFeature(a, "Deflect Energy")) return true;
    if (w.activity.actionType !== "rwak") return false;
    const types = (w.damageRolls ?? []).map(r => r.options?.type);
    return !types.length || types.every(t => ["bludgeoning", "piercing", "slashing"].includes(t));
  },
  mainWeapon: mainWeaponFormula
};

/* ---------------------------------------------------------------- */
/*  Extra damage that always applies (Midi DamageBonusMacro)         */
/* ---------------------------------------------------------------- */

const done = new Set();
/**
 * Called by Midi for every damage roll of an actor that has `function.DDFClasses.damageBonus` in flags.dnd5e.DamageBonusMacro.
 */
export async function damageBonus({ actor, workflow } = {}) {
  if (!actor || !workflow || done.has(workflow.id + ":" + workflow.damageRoll?.total)) return [];
  done.add(workflow.id + ":" + workflow.damageRoll?.total);
  const out = [];
  const item = workflow.item, act = workflow.activity, at = act?.actionType;
  const hit = workflow.hitTargets?.size > 0;
  const weaponAttack = ["mwak", "rwak"].includes(at) && item?.type === "weapon";
  const type = workflow.defaultDamageType ?? damageTypes(item)[0] ?? "bludgeoning";
  const add = (formula, flavor, t = type) => out.push({ damageRoll: String(formula), damageType: t, flavor });
  // Thrown Weapon Fighting: +2 on a ranged attack with a thrown weapon.
  if (hit && at === "rwak" && item?.system.properties?.has?.("thr") && hasFeature(actor, "Thrown Weapon Fighting")) add(2, "Thrown Weapon Fighting");
  // Two-Weapon Fighting / Twin Weapon Training: the off-hand attack adds the ability modifier (Twin Weapon Training: Strength).
  if (hit && weaponAttack && workflow.attackMode === "offhand") {
    const twt = hasFeature(actor, "Twin Weapon Training") ? mod(actor, "str") : null;
    const twf = hasFeature(actor, "Two-Weapon Fighting") ? mod(actor, item.system.abilityMod ?? "str") : null;
    const best = Math.max(twt ?? -99, twf ?? -99);
    if (best > 0) add(best, twt !== null && twt >= (twf ?? -99) ? "Twin Weapon Training" : "Two-Weapon Fighting");
  }
  // Stylish Boost: +2 on unarmed kicks, +2 more for each later kick hit on the same creature.
  const boost = actor.effects.find(e => e.flags?.[MODULE]?.stylish && !e.disabled);
  if (hit && boost && /kick/i.test(item?.name ?? "")) {
    // Counted per token id: a token uuid has dots, which Foundry would expand into nested flags (so the count never grew).
    const target = [...workflow.hitTargets][0]?.document?.id;
    const counts = Object.fromEntries(Object.entries(foundry.utils.flattenObject(boost.flags[MODULE].stylish.hits ?? {})).map(([k, v]) => [k.split(".").pop(), v]));
    const n = (Number(counts[target]) || 0) + 1;
    add(2 * n, n > 1 ? `Stylish Boost (hit ${n} on this creature)` : "Stylish Boost");
    if (target) await boost.update({ [`flags.${MODULE}.stylish.hits.${target}`]: n });
  }
  // Devilforged: Zoan Armament / Paramecia Proto (+INT once per turn), Aggression Calibration and Strength Modification (+PB once per turn).
  const inf = infusionOf(item);
  if (hit && weaponAttack && inf && classLevel(actor, "devilforged") && isMyTurn(actor)) {
    const cats = inf.categories ?? [];
    if ((cats.includes("zoan") && !inf.proto) || (inf.proto && cats.includes("paramecia"))) {
      if (oncePerTurn(actor, "armament")) add(Math.max(0, mod(actor, "int")), inf.proto ? "Paramecia Proto Infusion" : "Zoan Armament");
    }
    if (inf.calibration === "aggression" && oncePerTurn(actor, "aggression")) add(prof(actor), "Aggression Calibration", inf.damageType || type);
    if (inf.mods?.includes("strength") && oncePerTurn(actor, "strengthmod")) add(prof(actor), "Strength Modification");
    if (inf.calibration === "reinforce" && oncePerTurn(actor, "reinforce")) {
      const temp = prof(actor);
      if ((actor.system.attributes.hp.temp ?? 0) < temp) await actor.update({ "system.attributes.hp.temp": temp });
    }
    if (cats.includes("solidLogia") && oncePerTurn(actor, "shatter")) shatteringImpact(actor, workflow, inf);
  }
  // Marksman / Sniper: Lock-On, Empowered Bullet, Extreme Range.
  if (hit && classLevel(actor, "marksman")) await MK.damage(actor, workflow, add, type);
  // Diabolic Resilience: +1d8 to fire damage from your spells.
  if (item?.type === "spell" && hasFeature(actor, "Diabolic Resilience") && (workflow.damageRolls ?? []).some(r => r.options?.type === "fire")) add("1d8", "Diabolic Resilience", "fire");
  return critBonus(actor, workflow, out);
}

/** Midi rolls bonus damage as a normal roll; on a critical hit, hand it rolls already doubled (dice only, like the weapon's). */
async function critBonus(actor, workflow, out) {
  if (!workflow.isCritical) return out;
  const DR = CONFIG.Dice.DamageRoll, data = workflow.item?.getRollData?.() ?? actor.getRollData();
  return Promise.all(out.map(async e => {
    if (!/\d\s*d\s*\d|\)\s*d/i.test(e.damageRoll)) return e;
    try { return await new DR(e.damageRoll, data, { type: e.damageType, flavor: e.flavor, isCritical: true }).evaluate(); }
    catch (err) { console.warn(MODULE, err); return e; }
  }));
}

/** Solid Logia: fragments hit each other creature within 5 ft of the target (1d6 of the weapon's element). */
async function shatteringImpact(actor, workflow, inf) {
  const target = [...workflow.hitTargets][0];
  const self = tokenOf(actor);
  if (!target) return;
  const near = canvas.tokens.placeables.filter(t => t !== target && t !== self && t.actor && distance(t, target) <= 5 && t.document.disposition !== self?.document.disposition);
  if (!near.length) return;
  const roll = await new Roll("1d6").evaluate();
  for (const t of near) await gm("applyDamage", t.actor.uuid, [{ value: roll.total, type: inf.damageType || "force" }]);
  chat(actor, "Shattering Impact", `<p>${roll.total} ${esc(inf.damageType || "")} damage to ${near.map(t => esc(t.name)).join(", ")}.</p>`);
}

/* ---------------------------------------------------------------- */
/*  Midi optional-bonus riders                                       */
/* ---------------------------------------------------------------- */

const EXECUTE_RIDERS = {
  "execute searing strike": { type: "fire", label: "Searing Strike" },
  "execute thunderous execution": { type: "thunder", label: "Thunderous Execution" },
  "execute wrathful slash": { type: "psychic", label: "Wrathful Slash" },
  "execute branding judgement": { type: "radiant", label: "Branding Judgement" },
  "execute blinding wrath": { type: "radiant", label: "Blinding Wrath" }
};

/** Execute: pick an effect (5th level+), convert the damage type, then apply the effect to the creature hit. */
export async function executeRider({ actor, workflow, args } = {}) {
  const bonus = args?.[1]?.bonus ?? args?.[0]?.bonus ?? actor.getRollData().scale?.warrior?.execute?.formula ?? "1d6";
  const dice = String(typeof bonus === "object" ? bonus.formula : bonus).replace(/\[.*?\]/g, "");
  const owned = Object.entries(EXECUTE_RIDERS).filter(([k]) => actor.items.some(i => norm(i.name) === k));
  const weaponType = workflow?.defaultDamageType ?? damageTypes(workflow?.item)[0] ?? "slashing";
  if (classLevel(actor, "warrior") < 5 || !owned.length) return `${dice}[${weaponType}]`;
  const pick = await choiceDialog("Execute", "<p>Add an effect to this Execute? Its damage becomes that effect's type.</p>",
    owned.map(([k, r]) => ({ value: k, label: `${r.label} (${r.type})` })), { none: `None (${weaponType} damage)` });
  const rider = pick ? EXECUTE_RIDERS[pick] : null;
  if (!rider) return `${dice}[${weaponType}]`;
  const target = [...(workflow?.hitTargets ?? [])][0];
  if (target) setTimeout(() => applyExecute(actor, target, rider).catch(err => console.error(MODULE, err)), 50);
  return `${dice}[${rider.type}]`;
}

async function applyExecute(actor, target, rider) {
  const dc = strDexDC(actor);
  const t = target.actor;
  const origin = featureOf(actor, "Execute")?.uuid;
  switch (rider.label) {
    case "Searing Strike":
      await gm("createEffects", t.uuid, [eff({ name: "Searing Strike (burning)", img: "icons/magic/fire/flame-burning-creature-skeleton.webp", origin,
        changes: [C("flags.midi-qol.OverTime", "override", `turn=start, damageRoll=1d6, damageType=fire, label=Searing Strike`)],
        desc: "Takes 1d6 fire damage at the start of each of its turns until a creature uses an action to put out the flames, or it is doused." })]);
      return chat(actor, "Searing Strike", `<p>${esc(t.name)} catches fire (1d6 fire at the start of each of its turns until put out).</p>`);
    case "Thunderous Execution": {
      const r = await gm("rollSave", t.uuid, "str", dc, `Thunderous Execution (DC ${dc})`);
      if (r && !r.success) { await gm("addStatus", t.uuid, "prone"); await pushAway(actor, target, 10); }
      return chat(actor, "Thunderous Execution", `<p>${esc(t.name)} ${r?.success ? "holds its ground" : "is pushed 10 feet and knocked prone"}.</p>`);
    }
    case "Wrathful Slash": {
      const r = await gm("rollSave", t.uuid, "wis", dc, `Wrathful Slash (DC ${dc})`);
      if (r && !r.success) await gm("createEffects", t.uuid, [eff({ name: "Wrathful Slash (frightened)", statuses: ["frightened"], seconds: 60, origin,
        changes: [C("flags.midi-qol.OverTime", "override", `turn=end, saveAbility=wis, saveDC=${dc}, label=Wrathful Slash`)] })]);
      return chat(actor, "Wrathful Slash", `<p>${esc(t.name)} ${r?.success ? "resists" : "is frightened for 1 minute (Wisdom save at the end of each of its turns)"}.</p>`);
    }
    case "Branding Judgement":
      await gm("removeStatus", t.uuid, "invisible");
      await gm("createEffects", t.uuid, [eff({ name: "Branding Judgement", seconds: 60, origin, img: "icons/magic/light/explosion-star-small-blue-yellow.webp",
        changes: [C("ATL.light.dim", "upgrade", "5"), C("system.traits.ci.value", "add", "invisible")], desc: "Visible, sheds dim light in 5 ft, can't become invisible." })]);
      return chat(actor, "Branding Judgement", `<p>${esc(t.name)} is branded: visible, shedding dim light, and can't turn invisible for 1 minute.</p>`);
    case "Blinding Wrath": {
      const r = await gm("rollSave", t.uuid, "con", dc, `Blinding Wrath (DC ${dc})`);
      if (r && !r.success) await gm("createEffects", t.uuid, [eff({ name: "Blinding Wrath", statuses: ["blinded"], rounds: 1, origin })]);
      return chat(actor, "Blinding Wrath", `<p>${esc(t.name)} ${r?.success ? "resists" : "is blinded for 1 round"}.</p>`);
    }
  }
}

/** Move a token `feet` straight away from the actor's token (stops at walls). */
export async function pushAway(actor, target, feet) {
  const self = tokenOf(actor);
  if (!self || !target) return;
  const dx = target.center.x - self.center.x, dy = target.center.y - self.center.y;
  const len = Math.hypot(dx, dy) || 1;
  const px = (feet / canvas.grid.distance) * canvas.grid.size;
  const dest = { x: target.document.x + (dx / len) * px, y: target.document.y + (dy / len) * px };
  const snapped = canvas.grid.getSnappedPoint ? canvas.grid.getSnappedPoint(dest, { mode: CONST.GRID_SNAPPING_MODES.TOP_LEFT_CORNER }) : dest;
  const blocked = CONFIG.Canvas.polygonBackends.move.testCollision(target.center, { x: target.center.x + (dx / len) * px, y: target.center.y + (dy / len) * px }, { type: "move", mode: "any" });
  if (blocked) return;
  await gm("moveToken", target.document.uuid, snapped.x, snapped.y);
}

/** Paradise Waterfall: one Ryuo Die is spent by the button; spend more against larger creatures. */
export async function paradiseWaterfall({ actor, workflow } = {}) {
  const faces = actor.getRollData().scale?.["ryuo-samurai"]?.ryuo?.faces ?? 6;
  const dice = featureOf(actor, "Ryuo - Dice");
  const sizes = Object.keys(CONFIG.DND5E.actorSizes);
  const target = [...(workflow?.hitTargets ?? [])][0]?.actor;
  const diff = target ? sizes.indexOf(target.system.traits.size) - sizes.indexOf(actor.system.traits.size) : 0;
  // Midi spends the button's own die after this returns, so it isn't available for the extra dice.
  const left = Math.max(0, (dice?.system.uses.value ?? 0) - 1);
  let extra = 0;
  if (diff > 0 && left > 0) {
    const max = Math.min(diff, left);
    const r = await formDialog("Paradise Waterfall", `<p>${esc(target.name)} is ${diff} size${diff > 1 ? "s" : ""} larger: spend up to ${max} more Ryuo ${max > 1 ? "Dice" : "Die"} (${left} left).</p>
      <div class="form-group"><label>Extra dice</label><input type="number" name="n" value="${max}" min="0" max="${max}"></div>`, { ok: "Strike" });
    extra = Math.max(0, Math.min(max, Number(r?.n) || 0));
    if (extra) await dice.update({ "system.uses.spent": (dice.system.uses.spent ?? 0) + extra });
  }
  return `${1 + extra}d${faces}`;
}

/** Stunning Strike: the creature hit makes a Constitution save or is stunned until the start of your next turn. */
export async function stunningStrike({ actor, workflow } = {}) {
  const target = [...(workflow?.hitTargets ?? [])][0];
  if (target) setTimeout(async () => {
    const dc = kiDC(actor);
    const r = await gm("rollSave", target.actor.uuid, "con", dc, `Stunning Strike (DC ${dc})`);
    if (r && !r.success) await gm("createEffects", target.actor.uuid, [eff({ name: "Stunning Strike", statuses: ["stunned"], rounds: 1, special: ["turnStartSource"],
      origin: featureOf(actor, "Ki - Stunning Strike")?.uuid, flags: { untilTurnOf: actor.uuid } })]);
    chat(actor, "Stunning Strike", `<p>${esc(target.name)} ${r?.success ? "shrugs it off" : "is stunned until the start of your next turn"}.</p>`);
  }, 50);
  return "0";
}

/** Dual Lineage Strike: choose Split Impact, Hybrid Effect or Crossed Conduit. */
export async function dualLineage({ actor, workflow } = {}) {
  const mode = await choiceDialog("Dual Lineage Strike", "<p>Choose an effect for this hit.</p>", [
    { value: "split", label: "Split Impact (2 × INT to another creature within 5 ft)" },
    { value: "hybrid", label: "Hybrid Effect (activate a fruit effect; +PB damage)" },
    { value: "crossed", label: "Crossed Conduit (a cantrip in place of your next attack)" }]);
  if (!mode) return "0";
  const pick = { mode };
  const self = tokenOf(actor), primary = [...(workflow?.hitTargets ?? [])][0];
  if (pick.mode === "split") {
    const near = canvas.tokens.placeables.filter(t => t.actor && t !== self && t !== primary && self && distance(t, self) <= 5);
    if (!near.length) { notify("No other creature within 5 feet.", "warn"); return "0"; }
    const c = await formDialog("Split Impact", selectField("t", "Creature", near.map(t => ({ value: t.id, label: t.name })), near[0].id), { ok: "Hit" });
    const t = near.find(x => x.id === c?.t);
    const inf = infusionOf(workflow.item);
    if (t) {
      const dmg = 2 * Math.max(0, mod(actor, "int"));
      await gm("applyDamage", t.actor.uuid, [{ value: dmg, type: inf?.damageType || "force" }]);
      chat(actor, "Split Impact", `<p>${dmg} damage to ${esc(t.name)}.</p>`);
    }
    return "0";
  }
  if (pick.mode === "hybrid") { chat(actor, "Hybrid Effect", "<p>Activate one effect of a fruit sealed in the blade; a damaging one deals extra damage equal to your proficiency bonus of the other fruit's type.</p>"); return `${prof(actor)}`; }
  chat(actor, "Crossed Conduit", "<p>You can cast one cantrip from a Fruit Conduit fruit's spell list in place of your next attack this turn.</p>");
  return "0";
}

/* ---------------------------------------------------------------- */
/*  Damage dice changes (Martial Arts, Great Weapon Fighting, Flaming Leg) */
/* ---------------------------------------------------------------- */

function bumpFirstDie(formula, faces) {
  return formula.replace(/(\d*)d(\d+)/, (m, n, f) => (Number(f) < faces ? `${n || 1}d${faces}` : m));
}
export function preRollDamage(config) {
  try {
    const activity = config.subject, item = activity?.item, actor = item?.actor;
    if (!actor || !config.rolls?.length) return;
    const parts = config.rolls[0].parts;
    if (!parts?.length) return;
    // Martial Arts: roll your Martial Arts die in place of an unarmed strike's or martial artist weapon's damage.
    if (hasFeature(actor, "Martial Arts") && !bodyArmor(actor) && !hasShield(actor) && activity.actionType === "mwak" && isMonkWeapon(actor, item)) {
      const faces = actor.getRollData().scale?.["martial-artist"]?.arts?.faces;
      if (faces && !/@scale\.martial-artist/.test(item.system.damage?.base?.custom?.formula ?? "")) parts[0] = bumpFirstDie(parts[0], faces);
    }
    // Ryuo Master: both Black Blades count as magical (past resistance and immunity to nonmagical damage, like a Logia's).
    if (hasFeature(actor, "Ryuo Master") && activity.actionType === "mwak" && item.type === "weapon" && twoSlashing(actor)) {
      for (const r of config.rolls) { r.options ??= {}; r.options.properties = [...new Set([...(r.options.properties ?? []), "mgc"])]; }
    }
    // Great Weapon Fighting: reroll 1s and 2s on a two-handed (or versatile, used two-handed) melee weapon's damage dice.
    if (hasFeature(actor, "Great Weapon Fighting") && activity.actionType === "mwak" && item.type === "weapon") {
      const p = item.system.properties;
      if (p?.has?.("two") || (p?.has?.("ver") && config.attackMode === "twoHanded")) parts[0] = parts[0].replace(/(\d*d\d+)(?!r)/g, "$1r<3");
    }
    // Flaming Leg Technique: kicks deal fire and reroll 1s.
    if (/kick/i.test(item.name) && actor.effects.some(e => e.flags?.[MODULE]?.flamingLeg && !e.disabled)) {
      parts.forEach((p, i) => { parts[i] = p.replace(/(\d*d\d+)(?!r)/g, "$1r1"); });
      config.rolls.forEach(r => { r.options ??= {}; r.options.type = "fire"; r.options.types = ["fire"]; });
    }
  } catch (err) { console.warn(MODULE, err); }
}

/* ---------------------------------------------------------------- */
/*  Asking a player                                                  */
/* ---------------------------------------------------------------- */

/** The user who should answer for an actor: an active owning player, else the active GM. */
export function ownerUser(actor) {
  return game.users.find(u => u.active && u.character?.id === actor.id)
    ?? game.users.find(u => u.active && !u.isGM && actor.testUserPermission(u, "OWNER")) ?? activeGM();
}
let askSocket = null;
export function registerAsk(socket) { askSocket = socket; }
/** Ask the owner of `actor` a yes/no question (times out as "no" after 30 seconds). */
export async function askOwner(actor, title, html) {
  const user = ownerUser(actor);
  if (!user) return false;
  if (user.id === game.user.id || !askSocket) return askLocal(title, html);
  try { return await askSocket.executeAsUser("ddfcAsk", user.id, title, html); } catch { return false; }
}
async function askLocal(title, html) {
  return Promise.race([confirm(title, html), new Promise(r => setTimeout(() => r(false), 30000))]);
}
export const ASK_OPS = { ddfcAsk: askLocal };

/* ---------------------------------------------------------------- */
/*  Ally reactions: Interception, Protection                          */
/* ---------------------------------------------------------------- */

const reactionFree = a => !globalThis.MidiQOL?.hasUsedReaction?.(a);
const helpers = (target, feature, attacker) => canvas.tokens.placeables.filter(t => {
  const a = t.actor;
  if (!a || t === target || t === attacker || !hasFeature(a, feature) || !reactionFree(a)) return false;
  if ((a.system.attributes.hp.value ?? 0) <= 0 || a.statuses.has("incapacitated") || a.statuses.has("unconscious")) return false;
  return distance(t, target) <= 5 && t.document.disposition === target.document.disposition;
});

/** Protection (before the attack roll): impose disadvantage on an attack against an ally within 5 feet (needs a shield). */
export async function protection(workflow) {
  if (!isResponsibleGM() || workflow?.activity?.type !== "attack") return;
  const attacker = workflow.token;
  for (const target of workflow.targets ?? []) {
    if (!attacker || target === attacker || target.document.disposition === attacker.document.disposition) continue;
    for (const h of helpers(target, "Protection", attacker)) {
      if (!hasShield(h.actor)) continue;
      const yes = await askOwner(h.actor, "Protection", `<p><b>${esc(attacker?.name ?? "A creature")}</b> attacks <b>${esc(target.name)}</b>. Use your reaction to impose disadvantage?</p>`);
      if (!yes) continue;
      await globalThis.MidiQOL?.setReactionUsed?.(h.actor);
      await gm("createEffects", workflow.actor.uuid, [eff({ name: "Protection (disadvantage)", special: ["1Attack"], seconds: 6,
        changes: [C("flags.midi-qol.disadvantage.attack.all", "override", "1")] })]);
      chat(h.actor, "Protection", `<p>${esc(h.name)} shields ${esc(target.name)}: the attack has disadvantage.</p>`);
      return;
    }
  }
}

/** Interception (after a hit, before damage): reduce the damage to an ally within 5 feet by 1d10 + proficiency bonus. */
export async function interception(workflow) {
  if (!isResponsibleGM() || !workflow?.hitTargets?.size || workflow.activity?.type !== "attack") return;
  const attacker = workflow.token;
  for (const target of workflow.hitTargets) {
    if (!attacker || target === attacker || target.document.disposition === attacker.document.disposition) continue;
    for (const h of helpers(target, "Interception", attacker)) {
      if (!hasShield(h.actor) && !heldWeapons(h.actor).length) continue;
      const yes = await askOwner(h.actor, "Interception", `<p><b>${esc(target.name)}</b> is hit by <b>${esc(attacker?.name ?? "an attack")}</b>. Use your reaction to reduce the damage by 1d10 + ${prof(h.actor)}?</p>`);
      if (!yes) continue;
      await globalThis.MidiQOL?.setReactionUsed?.(h.actor);
      const r = await new Roll(`1d10 + ${prof(h.actor)}`).evaluate();
      await r.toMessage({ speaker: ChatMessage.getSpeaker({ actor: h.actor }), flavor: `Interception: damage to ${target.name} reduced` });
      await gm("createEffects", target.actor.uuid, [reductionEffect("Interception", r.total)]);
      break;
    }
  }
}

/** A short-lived damage reduction that Midi applies to the next damage the creature takes. */
export const reductionEffect = (name, amount) => eff({ name: `${name} (−${amount} damage)`, special: ["isDamaged"], seconds: 6,
  changes: [C("flags.midi-qol.DR.all", "add", String(amount))], img: "icons/magic/defensive/shield-barrier-blue.webp" });

/* ---------------------------------------------------------------- */
/*  Aura of Endurance                                                */
/* ---------------------------------------------------------------- */

/** dnd5e pre-save hook: +half proficiency (rounded up) to saves within 15 ft of a conscious warrior with Aura of Endurance, once a turn. */
export function auraOfEndurance(config) {
  const actor = config.subject;
  const me = tokenOf(actor);
  if (!me) return;
  let best = 0;
  for (const t of canvas.tokens.placeables) {
    const a = t.actor;
    if (!a || !hasFeature(a, "Aura of Endurance") || (a.system.attributes.hp.value ?? 0) <= 0 || a.statuses.has("unconscious")) continue;
    if (t !== me && (t.document.disposition !== me.document.disposition || distance(t, me) > 15)) continue;
    best = Math.max(best, Math.ceil(prof(a) / 2));
  }
  if (!best || !oncePerTurn(actor, "auraOfEndurance")) return;
  config.rolls?.[0]?.parts?.push(String(best));
}

/* ---------------------------------------------------------------- */
/*  Initiative                                                       */
/* ---------------------------------------------------------------- */

export async function onInitiative(actor) {
  if (!actor?.isOwner) return;
  // Ryuo Training: regain one expended Ryuo Die.
  const dice = featureOf(actor, "Ryuo - Dice") ?? featureOf(actor, "Ryuo Training");
  if (dice && (dice.system.uses.spent ?? 0) > 0) await dice.update({ "system.uses.spent": dice.system.uses.spent - 1 });
  // Sacral Chakra: with 3 ki or fewer, regain ki up to 4.
  const ki = featureOf(actor, "Ki");
  if (ki && hasFeature(actor, "Sacral Chakra") && (ki.system.uses.value ?? 0) <= 3) await ki.update({ "system.uses.spent": Math.max(0, ki.system.uses.max - 4) });
  // Masterwork Twin Devil Blade: with no Dual Lineage Strike uses left, regain one.
  const dls = featureOf(actor, "Dual Lineage Strike");
  if (dls && hasFeature(actor, "Masterwork Twin Devil Blade") && (dls.system.uses.value ?? 0) === 0) await dls.update({ "system.uses.spent": dls.system.uses.spent - 1 });
  // Devil Swap: draw an infused weapon when you roll initiative.
  if (hasFeature(actor, "Devil Swap")) {
    const sheathed = actor.items.filter(i => i.type === "weapon" && infusionOf(i) && !i.system.equipped);
    if (sheathed.length && !heldWeapons(actor).some(w => infusionOf(w))) {
      const r = await formDialog("Devil Swap", selectField("w", "Draw an infused weapon", [{ value: "", label: "Don't draw" }, ...sheathed.map(w => ({ value: w.id, label: w.name }))], sheathed[0].id), { ok: "Draw" });
      const w = sheathed.find(x => x.id === r?.w);
      if (w) await w.update({ "system.equipped": true });
    }
  }
}

/* ---------------------------------------------------------------- */
/*  Dying: Death Chakra, I Won't Abandon My Dreams, Dream Points      */
/* ---------------------------------------------------------------- */

const deathBusy = new Set();
export async function onHpZero(actor) {
  if (deathBusy.has(actor.uuid) || ownerUser(actor)?.id !== game.user.id) return;
  deathBusy.add(actor.uuid);
  try {
    // Death Chakra: spend ki (4, +2 per later use until a rest) to set hit points to four Martial Arts dice.
    const ki = featureOf(actor, "Ki");
    const dc = featureOf(actor, "Death Chakra");
    if (dc && ki) {
      const cost = 4 + 2 * (Number(dc.getFlag(MODULE, "uses")) || 0);
      if ((ki.system.uses.value ?? 0) >= cost && await askLocal("Death Chakra", `<p>You drop to 0 hit points. Spend <b>${cost} ki</b> to roll four Martial Arts dice and set your hit points to the total?</p>`)) {
        const faces = actor.getRollData().scale?.["martial-artist"]?.arts?.faces ?? 12;
        const r = await new Roll(`4d${faces}`).evaluate();
        await r.toMessage({ speaker: ChatMessage.getSpeaker({ actor }), flavor: "Death Chakra" });
        await ki.update({ "system.uses.spent": ki.system.uses.spent + cost });
        await dc.setFlag(MODULE, "uses", (Number(dc.getFlag(MODULE, "uses")) || 0) + 1);
        await actor.update({ "system.attributes.hp.value": r.total, "system.attributes.death.success": 0, "system.attributes.death.failure": 0 });
        for (const s of ["unconscious", "prone"]) if (actor.statuses.has(s)) await actor.toggleStatusEffect(s, { active: false });
      }
    }
  } finally { deathBusy.delete(actor.uuid); }
}

/** I Won't Abandon My Dreams: when you would die, roll a d20; on 12+ you stand back up with 1 hit point. */
export async function onDeath(actor, { exhaustion = false } = {}) {
  if (deathBusy.has(actor.uuid) || ownerUser(actor)?.id !== game.user.id) return;
  const feat = actor.items.find(i => norm(i.name).replace(/'/g, "") === "i wont abandon my dreams");
  if (!feat) return;
  deathBusy.add(actor.uuid);
  try {
    const r = await new Roll("1d20").evaluate();
    await r.toMessage({ speaker: ChatMessage.getSpeaker({ actor }), flavor: "I Won't Abandon My Dreams (12 or higher: you stand back up)" });
    if (r.total < 12) return;
    if (exhaustion) await actor.update({ "system.attributes.exhaustion": 5 });
    else {
      await actor.update({ "system.attributes.hp.value": 1, "system.attributes.death.success": 0, "system.attributes.death.failure": 0 });
      for (const s of ["dead", "unconscious", "prone"]) if (actor.statuses.has(s)) await actor.toggleStatusEffect(s, { active: false });
    }
    chat(actor, "I Won't Abandon My Dreams", `<p>${esc(actor.name)}'s dreams pull them back up${exhaustion ? " (exhaustion 5)" : " with 1 hit point"}!</p>`);
  } finally { deathBusy.delete(actor.uuid); }
}

/** Dream Points: after a failed death saving throw, spend one to turn it into a success. */
export async function dreamDeathSave(actor, roll) {
  if (!roll || roll.total >= 10 || ownerUser(actor)?.id !== game.user.id) return;
  const dp = actor.items.find(i => norm(i.name) === "dream points");
  if (!dp || (dp.system.uses.value ?? 0) < 1) return;
  if (!await askLocal("Dream Points", `<p>Spend a dream point to turn this failed death saving throw into a success? (${dp.system.uses.value} left)</p>`)) return;
  const d = actor.system.attributes.death;
  await dp.update({ "system.uses.spent": (dp.system.uses.spent ?? 0) + 1 });
  await actor.update({ "system.attributes.death.failure": Math.max(0, d.failure - (roll.isFumble ? 2 : 1)), "system.attributes.death.success": Math.min(3, d.success + 1) });
}

/* ---------------------------------------------------------------- */
/*  D&DF weapon properties                                            */
/* ---------------------------------------------------------------- */

/** The extra weapon properties from the D&DF Expanded equipment chapter. */
export const WEAPON_PROPERTIES = {
  concealed: "Concealed", concussing: "Concussing", defensive: "Defensive", finisher: "Finisher", push: "Push", ricochet: "Ricochet"
};
/** Make them selectable on weapons (dnd5e reads these when it builds the item data models, so this runs at init). */
export function registerWeaponProperties() {
  for (const [key, label] of Object.entries(WEAPON_PROPERTIES)) {
    CONFIG.DND5E.itemProperties[key] ??= { label };
    CONFIG.DND5E.validProperties.weapon.add(key);
  }
}

/** Defensive: each Defensive weapon you are wielding (equipped) gives +1 to AC. */
async function syncDefensive(actor) {
  if (ownerUser(actor)?.id !== game.user.id) return; // one client manages the effect
  const n = actor.items.filter(i => i.type === "weapon" && i.system.equipped && i.system.properties?.has?.("defensive")).length;
  const cur = actor.effects.find(e => e.flags?.[MODULE]?.defensive);
  if (!n) { if (cur) await cur.delete(); return; }
  const changes = [C("system.attributes.ac.bonus", "add", `+${n}`)];
  if (cur) { if (cur.changes[0]?.value !== changes[0].value) await cur.update({ changes }); return; }
  await actor.createEmbeddedDocuments("ActiveEffect", [{
    name: "Defensive Weapon", img: "icons/equipment/shield/buckler-wooden-boss-steel.webp", transfer: false, disabled: false, changes,
    description: "While wielding a defensive weapon, the weapon gives a +1 to AC.", flags: { [MODULE]: { defensive: true } }
  }]);
}
