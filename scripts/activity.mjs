/* Activity and effect builders for the automated class features (dnd5e 5 activity schema; omitted fields use defaults). */
import { MODULE, C } from "./common.mjs";

/** Stable 16-character activity id from a key. */
export const aid = key => ("ddfc" + key.replace(/[^A-Za-z0-9]/g, "") + "0000000000000000").slice(0, 16);
export const part = (formula, types) => ({ number: null, denomination: null, bonus: "", types, custom: { enabled: true, formula }, scaling: { mode: "", number: null, formula: "" } });

/**
 * A(key, type, name, options)
 *  act: activation type ("action", "bonus", "reaction", "special", "none"); actCost: activation value (0 = a reaction that
 *       doesn't use your reaction, e.g. Special Reactions)
 *  uses: [max, period] on the activity; itemUses: amount of the item's own uses to spend (or a formula)
 *  consume: extra consumption targets
 *  range/reach, template: [type, size, width], affects: [type, count], minutes/rounds, useCond (Midi reaction condition)
 *  attack: { ability, type, classification }, damage: parts, save: { ability, dc formula, half }, heal: part
 */
export function A(key, type, name, o = {}) {
  const a = {
    _id: aid(key), type, name, img: o.img ?? "", sort: o.sort ?? 0,
    activation: { type: o.act ?? "action", value: o.actCost ?? (["none", "special"].includes(o.act) ? null : 1), condition: o.cond ?? "", override: false },
    consumption: { targets: [], scaling: { allowed: false, max: "" }, spellSlot: true },
    description: { chatFlavor: o.flavor ?? "" },
    duration: { units: "inst", value: "", special: "", concentration: false, override: false },
    range: { units: "self", value: "", special: "", override: false },
    target: { template: { count: "", contiguous: false, type: "", size: "", width: "", height: "", units: "ft" }, affects: { count: "", type: "", choice: false, special: "" }, prompt: true, override: false },
    uses: { spent: 0, max: "", recovery: [] },
    useConditionText: o.useCond ?? "",
    midiProperties: { confirmTargets: "default", automationOnly: !!o.hidden, ...(o.midi ?? {}) }
  };
  a.effects = (o.effects ?? []).map(id => ({ _id: id, onSave: false }));
  if (o.itemUses !== undefined) a.consumption.targets.push({ type: "itemUses", target: o.itemUsesTarget ?? "", value: String(o.itemUses), scaling: { mode: o.scaleUses ? "amount" : "", formula: "" } });
  if (o.scaleUses) a.consumption.scaling = { allowed: true, max: String(o.scaleUses) };
  for (const t of o.consume ?? []) a.consumption.targets.push({ scaling: { mode: "", formula: "" }, ...t });
  if (o.uses) {
    a.uses = { spent: 0, max: String(o.uses[0]), recovery: o.uses[1] ? [{ period: o.uses[1], type: "recoverAll" }] : [] };
    a.consumption.targets.push({ type: "activityUses", target: "", value: "1", scaling: { mode: "", formula: "" } });
  }
  if (o.range) a.range = { units: "ft", value: String(o.range), special: "", override: false };
  if (o.touch) a.range = { units: "touch", value: "", special: "", override: false };
  if (o.template) Object.assign(a.target.template, { type: o.template[0], size: String(o.template[1]), width: String(o.template[2] ?? "") });
  if (o.affects) Object.assign(a.target.affects, { type: o.affects[0] ?? "creature", count: String(o.affects[1] ?? ""), choice: !!o.affects[2] });
  // Features you use on yourself (no range, area or targets) target you, so Midi applies their effects and healing to you.
  else if (!o.template && !o.range && !o.touch && !["attack", "save"].includes(type)) a.target.affects.type = "self";
  if (o.minutes) a.duration = { units: "minute", value: String(o.minutes), special: "", concentration: false, override: false };
  if (o.rounds) a.duration = { units: "round", value: String(o.rounds), special: "", concentration: false, override: false };
  if (type === "attack") {
    a.attack = { ability: o.ability ?? "", bonus: o.attackBonus ?? "", critical: { threshold: null }, flat: false, type: { value: o.attackType ?? "melee", classification: o.classification ?? "weapon" } };
    a.damage = { critical: { bonus: "" }, includeBase: o.includeBase ?? true, parts: o.damage ?? [] };
  } else if (type === "save") {
    a.save = { ability: [].concat(o.save), dc: { calculation: "", formula: o.dc ?? "8 + @prof" } };
    a.damage = { onSave: o.half ? "half" : "none", parts: o.damage ?? [] };
  } else if (type === "damage") {
    a.damage = { critical: { allow: false, bonus: "" }, parts: o.damage ?? [] };
  } else if (type === "heal") {
    a.healing = o.heal;
  }
  return a;
}

/* ---------------------------------------------------------------- */
/*  Effects on feature items                                         */
/* ---------------------------------------------------------------- */

/** A passive effect carried by a feature (transfers to the actor). `when` names a condition checked by conditions.mjs. */
export function passive(name, changes, { img, when, id, statuses, desc } = {}) {
  const e = {
    name, img: img ?? "icons/svg/aura.svg", transfer: true, disabled: false, statuses: statuses ?? [], description: desc ?? "",
    changes, duration: {}, flags: { dae: { stackable: "noneName", showIcon: false, specialDuration: [] }, [MODULE]: when ? { when } : {} }
  };
  if (id) e._id = id;
  return e;
}

/** A non-transfer effect that an activity applies (to its target or yourself). */
export function applied(id, name, changes, { img, statuses, seconds, rounds, turns, special, desc, flags } = {}) {
  const duration = {};
  if (seconds) duration.seconds = seconds;
  if (rounds) duration.rounds = rounds;
  if (turns) duration.turns = turns;
  return {
    _id: id, name, img: img ?? "icons/svg/aura.svg", transfer: false, disabled: false, statuses: statuses ?? [], description: desc ?? "",
    changes, duration, flags: { dae: { stackable: "noneName", showIcon: true, specialDuration: special ?? [] }, [MODULE]: flags ?? {} }
  };
}

/** Effect id: 16 characters, stable per key. */
export const eid = key => ("ddfe" + key.replace(/[^A-Za-z0-9]/g, "") + "0000000000000000").slice(0, 16);

/**
 * Midi optional bonus (a button offered on the roll): opt("execute", "damage.mwak", "@scale.warrior.execute", { label,
 * count: "turn" | "each-round" | "reaction" | "ItemUses.Name", countAlt, activation: condition, macro: "function.…" }).
 */
/** Midi optional bonus. hit: only offered when the attack hit a target ("when you hit"). */
export function opt(name, kind, value, { label, count, countAlt, activation, macro, hit } = {}) {
  if (hit) activation = activation ? `(${activation}) && !!ddfc?.api?.hit(workflow)` : "!!ddfc?.api?.hit(workflow)";
  const k = `flags.midi-qol.optional.${name}`;
  const out = [C(`${k}.${kind}`, "custom", value)];
  if (label) out.push(C(`${k}.label`, "custom", label));
  if (count) out.push(C(`${k}.count`, "custom", count));
  if (countAlt) out.push(C(`${k}.countAlt`, "custom", countAlt));
  if (activation) out.push(C(`${k}.activation`, "custom", activation));
  if (macro) out.push(C(`${k}.macroToCall`, "custom", macro));
  // Extra damage dice double on a critical hit (Midi only re-rolls an optional damage bonus as a crit when this is set).
  if (kind.startsWith("damage.")) out.push(C(`${k}.criticalDamage`, "custom", "true"));
  return out;
}
