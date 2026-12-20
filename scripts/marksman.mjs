/*
 * Marksman (Lock-On, Greater Lock-On, Trick Shot, One Shot One Kill, Prey Awareness, Adaptable Hunter, Ascended Awareness)
 * and Sniper (Scoping, Empowered Bullet, Sniper's Support, Extreme Range).
 */
import { MODULE, esc, notify, classLevel, prof, mod, featureOf, hasFeature, gm, chat, choiceDialog, eff, C, tokenOf, distance,
  isResponsibleGM } from "./common.mjs";

/** Tactic save DC: 8 + proficiency bonus + Wisdom modifier. */
export const tacticDC = a => 8 + prof(a) + mod(a, "wis");
const weaponAttack = w => ["mwak", "rwak"].includes(w?.activity?.actionType) && w?.item?.type === "weapon";
const FIREARM = /\b(gun|guns|pistol|rifle|musket|bazooka|shotgun|cannon|revolver|blunderbuss|flintlock|firearm|sling)\b/i;
/** Firearms and slings (D&DF has no firearm property: known by name, ranged weapons only). */
export const isFirearmOrSling = w => w?.type === "weapon" && (/R$/.test(w.system.type?.value ?? "") || !!w.system.range?.long)
  && FIREARM.test(`${w.name} ${w.system.type?.baseItem ?? ""}`);
// Outside combat, or not in the running combat, every turn counts as yours.
const isMyTurn = actor => !game.combat?.started || !game.combat.combatants.some(c => c.actorId === actor.id || c.actor?.uuid === actor.uuid)
  || game.combat.combatant?.actor?.uuid === actor.uuid || game.combat.combatant?.actorId === actor.id;
const turnKey = () => game.combat ? `${game.combat.id}:${game.combat.round}:${game.combat.turn}` : `t${Math.floor(Date.now() / 6000)}`;
const used = new Map();
const usedThisTurn = (actor, k) => used.get(`${actor.uuid}:${k}`) === turnKey();
const markUsed = (actor, k) => used.set(`${actor.uuid}:${k}`, turnKey());

/* ---------------------------------------------------------------- */
/*  Lock-On                                                          */
/* ---------------------------------------------------------------- */

const markOf = (t, actor) => t?.actor?.effects.find(e => !e.disabled && e.flags?.[MODULE]?.lockOn === actor.uuid) ?? null;
/** The token this actor has marked with Lock-On (on the current scene), if any. */
export const markedToken = actor => canvas.tokens?.placeables.find(t => markOf(t, actor)) ?? null;

/** Mark a creature (ending the mark on any other). */
export async function lockOn(actor, target) {
  for (const t of canvas.tokens.placeables) {
    const e = markOf(t, actor);
    if (e && t !== target) await gm("deleteEffects", t.actor.uuid, [e.id]);
  }
  if (!target?.actor || markOf(target, actor)) return;
  const support = hasFeature(actor, "Sniper's Support");
  await gm("createEffects", target.actor.uuid, [eff({
    name: `Locked On (${actor.name})`, img: "icons/skills/targeting/crosshair-pointed-orange.webp", seconds: 60, origin: featureOf(actor, "Lock-On")?.uuid,
    changes: support ? [C("ATL.light.dim", "upgrade", "10")] : [],
    flags: { lockOn: actor.uuid, support },
    desc: `Marked by ${actor.name}'s Lock-On for 1 minute.${support ? " Allies of the marksman have advantage on attack rolls against it; it sheds dim light in a 10-foot radius." : ""}`
  })]);
}

export async function endLockOn(actor) {
  for (const t of canvas.tokens.placeables) { const e = markOf(t, actor); if (e) await gm("deleteEffects", t.actor.uuid, [e.id]); }
}

/** Lock-On extra damage: the scale dice, plus Wisdom with Greater Lock-On. */
function lockOnFormula(actor) {
  const s = actor.getRollData().scale?.marksman?.["lock-on"];
  const L = classLevel(actor, "marksman");
  const dice = s?.formula ?? `${L >= 14 ? 4 : L >= 6 ? 3 : 2}d4`;
  const wis = hasFeature(actor, "Greater Lock-On") ? mod(actor, "wis") : 0;
  return wis ? `${dice} + ${wis}` : dice;
}

/* ---------------------------------------------------------------- */
/*  Damage riders (called from the damage bonus macro)               */
/* ---------------------------------------------------------------- */

/** Extra damage for a Marksman's hit: Lock-On, Empowered Bullet, Extreme Range. `add(formula, flavor, type)` collects it. */
export async function damage(actor, workflow, add, type) {
  if (!weaponAttack(workflow)) return;
  const target = [...(workflow.hitTargets ?? [])][0];
  if (!target?.actor) return;
  // Lock-On: a hit can mark the creature (moving the mark asks first); the first hit on your turn against the mark adds the dice.
  if (hasFeature(actor, "Lock-On")) {
    const current = markedToken(actor);
    if (current !== target) {
      const alive = current && (current.actor?.system.attributes.hp.value ?? 0) > 0;
      const move = !alive || (await choiceDialog("Lock-On", `<p>Move your Lock-On mark from <b>${esc(current.name)}</b> to <b>${esc(target.name)}</b>?</p>`,
        [{ value: "move", label: `Mark ${target.name}` }], { none: `Keep ${current.name} marked` })) === "move";
      if (move) await lockOn(actor, target);
    }
    if (markOf(target, actor) && isMyTurn(actor) && !usedThisTurn(actor, "lockon")) {
      markUsed(actor, "lockon");
      add(lockOnFormula(actor), "Lock-On", type);
    }
  }
  // Empowered Bullet (Sniper): spend a tactic slot on a firearm or sling hit: 2d6, +1d6 per slot level above 1st.
  if (hasFeature(actor, "Empowered Bullet") && isFirearmOrSling(workflow.item)) {
    const slots = [1, 2, 3, 4, 5].filter(n => (actor.system.spells?.[`spell${n}`]?.value ?? 0) > 0);
    if (slots.length) {
      const pick = await choiceDialog("Empowered Bullet", `<p>Expend a tactic slot for extra damage to <b>${esc(target.name)}</b>?</p>`,
        slots.map(n => ({ value: String(n), label: `Level ${n} slot: +${n + 1}d6 (${actor.system.spells[`spell${n}`].value} left)` })), { none: "None" });
      const n = Number(pick);
      if (n) {
        await actor.update({ [`system.spells.spell${n}.value`]: actor.system.spells[`spell${n}`].value - 1 });
        add(`${n + 1}d6`, `Empowered Bullet (level ${n} slot)`, type);
      }
    }
  }
  // Extreme Range (Sniper): +1 per 25 feet to the target on a ranged weapon hit.
  if (hasFeature(actor, "Extreme Range") && workflow.activity.actionType === "rwak") {
    const self = tokenOf(actor);
    const n = self ? Math.floor(distance(self, target) / 25) : 0;
    if (n > 0) add(n, `Extreme Range (${n * 25}+ ft)`, type);
  }
}

/* ---------------------------------------------------------------- */
/*  After the attack: Trick Shot, One Shot One Kill                  */
/* ---------------------------------------------------------------- */

const TRICK_SHOTS = {
  armshot: { label: "Armshot", text: "drop a held item of the marksman's choice" },
  bodyshot: { label: "Bodyshot", text: "have disadvantage on Dexterity saving throws and be unable to speak until the start of your next turn" },
  headshot: { label: "Headshot", text: "be disoriented, as if affected by the Confusion spell, until the start of your next turn" },
  legshot: { label: "Legshot", text: "fall prone" },
  wingshot: { label: "Wingshot", text: "have its flying speed reduced to 0 until the start of your next turn" }
};

export async function afterAttack(workflow) {
  const actor = workflow?.actor;
  if (!actor || !weaponAttack(workflow) || !classLevel(actor, "marksman")) return;
  const target = [...(workflow.hitTargets ?? [])][0];
  if (!target?.actor) return;
  await trickShot(actor, workflow, target);
  await oneShotOneKill(actor, workflow, target);
}

async function trickShot(actor, workflow, target) {
  const feat = featureOf(actor, "Trick Shot");
  if (!feat || workflow.activity.actionType !== "rwak" || usedThisTurn(actor, "trickshot")) return;
  const unlimited = classLevel(actor, "marksman") >= 20;
  const left = feat.system.uses?.value ?? 0;
  if (!unlimited && left <= 0) return;
  const choices = Object.entries(TRICK_SHOTS).filter(([k]) => k !== "wingshot" || (target.actor.system.attributes.movement?.fly ?? 0) > 0)
    .map(([k, t]) => ({ value: k, label: `${t.label}: ${t.text}` }));
  const pick = await choiceDialog("Trick Shot", `<p>Target a location on <b>${esc(target.name)}</b>? It makes a Constitution save (DC ${tacticDC(actor)}).${unlimited ? "" : ` ${left} use${left === 1 ? "" : "s"} left.`}</p>`,
    choices, { none: "None" });
  const shot = TRICK_SHOTS[pick];
  if (!shot) return;
  markUsed(actor, "trickshot");
  if (!unlimited) await feat.update({ "system.uses.spent": (feat.system.uses.spent ?? 0) + 1 });
  const dc = tacticDC(actor), t = target.actor, origin = feat.uuid;
  const r = await gm("rollSave", t.uuid, "con", dc, `Trick Shot: ${shot.label} (DC ${dc})`);
  if (r?.success) return chat(actor, `Trick Shot: ${shot.label}`, `<p>${esc(t.name)} resists.</p>`);
  const untilYourTurn = o => eff({ rounds: 1, special: ["turnStartSource"], origin, ...o });
  switch (pick) {
    case "bodyshot":
      await gm("createEffects", t.uuid, [untilYourTurn({ name: "Trick Shot: Bodyshot", img: "icons/skills/wounds/injury-body-pain-gray.webp",
        changes: [C("flags.midi-qol.disadvantage.ability.save.dex", "override", "1")], desc: "Disadvantage on Dexterity saving throws; can't speak." })]);
      break;
    case "headshot":
      await gm("createEffects", t.uuid, [untilYourTurn({ name: "Trick Shot: Headshot (disoriented)", img: "icons/magic/control/hypnosis-mesmerism-swirl.webp",
        desc: "Disoriented as if affected by Confusion: can't take reactions; at the start of its turn it rolls a d10 (1: moves in a random direction, no action; 2–6: doesn't move or act; 7–8: melee attacks a random creature in reach; 9–10: acts and moves normally)." })]);
      break;
    case "legshot": await gm("addStatus", t.uuid, "prone"); break;
    case "wingshot":
      await gm("createEffects", t.uuid, [untilYourTurn({ name: "Trick Shot: Wingshot", img: "icons/creatures/abilities/wing-batlike-white-blue.webp",
        changes: [C("system.attributes.movement.fly", "override", "0")] })]);
      break;
  }
  chat(actor, `Trick Shot: ${shot.label}`, `<p>${esc(t.name)} fails and must ${shot.text}.</p>`);
}

async function oneShotOneKill(actor, workflow, target) {
  if (!hasFeature(actor, "One Shot One Kill") || !isMyTurn(actor) || usedThisTurn(actor, "oneshot")) return;
  markUsed(actor, "oneshot");
  const t = target.actor, hp = t.system.attributes.hp.value ?? 0;
  if (hp <= 0 || hp > 50) return;
  const dc = tacticDC(actor);
  const r = await gm("rollSave", t.uuid, "con", dc, `One Shot One Kill (DC ${dc})`);
  if (r && !r.success) {
    await gm("updateActor", t.uuid, { "system.attributes.hp.value": 0 });
    await gm("addStatus", t.uuid, "dead");
  }
  chat(actor, "One Shot One Kill", `<p>${esc(t.name)} (${hp} HP) ${r?.success ? "survives the execution" : "dies instantly"}.</p>`);
}

/* ---------------------------------------------------------------- */
/*  Sniper's Support, Greater Lock-On saves                          */
/* ---------------------------------------------------------------- */

/** Before an attack roll: an ally of the marksman attacking the marked creature gets advantage (Sniper's Support). */
export async function snipersSupport(workflow) {
  if (!isResponsibleGM() || workflow?.activity?.type !== "attack") return;
  const attacker = workflow.token;
  if (!attacker?.actor) return;
  for (const target of workflow.targets ?? []) {
    const mark = target.actor?.effects.find(e => !e.disabled && e.flags?.[MODULE]?.support);
    if (!mark) continue;
    const marker = fromUuidSync(mark.flags[MODULE].lockOn);
    const mt = tokenOf(marker);
    if (!marker || marker.uuid === attacker.actor.uuid || !mt || mt.document.disposition !== attacker.document.disposition) continue;
    await gm("createEffects", attacker.actor.uuid, [eff({ name: "Sniper's Support (advantage)", special: ["1Attack"], seconds: 6,
      changes: [C("flags.midi-qol.advantage.attack.all", "override", "1")] })]);
    return;
  }
}

/** dnd5e pre-save: Greater Lock-On gives advantage on saves against the marked creature's spells and abilities. */
export function greaterLockOnSave(config) {
  const actor = config.subject;
  if (!actor || !hasFeature(actor, "Greater Lock-On")) return;
  const all = [...(globalThis.MidiQOL?.Workflow?.workflows?.values?.() ?? [])].filter(w => [...(w.targets ?? [])].some(t => t.actor?.uuid === actor.uuid));
  const w = all.find(x => !/Completed|Cleanup/.test(x.currentAction?.name ?? "")) ?? all.at(-1);
  const source = w?.token ?? tokenOf(w?.actor);
  if (!source || !markOf(source, actor)) return;
  config.advantage = true;
  for (const r of config.rolls ?? []) { r.options ??= {}; r.options.advantageMode = 1; }
}

/* ---------------------------------------------------------------- */
/*  Scoping, Adaptable Hunter                                        */
/* ---------------------------------------------------------------- */

/** Scoping: firearms and slings get at least 150/600 ft range (the old range is kept to restore it if Scoping goes). */
export async function syncScoping(actor) {
  const on = hasFeature(actor, "Scoping");
  for (const w of actor.items.filter(isFirearmOrSling)) {
    const saved = w.getFlag(MODULE, "scoping");
    const r = w.system.range ?? {};
    if (on && (Number(r.value) < 150 || Number(r.long) < 600)) {
      await w.update({ "system.range.value": Math.max(Number(r.value) || 0, 150), "system.range.long": Math.max(Number(r.long) || 0, 600),
        [`flags.${MODULE}.scoping`]: saved ?? { value: r.value ?? null, long: r.long ?? null } });
    } else if (!on && saved) {
      await w.update({ "system.range.value": saved.value, "system.range.long": saved.long, [`flags.${MODULE}.-=scoping`]: null });
    }
  }
}

/** Adaptable Hunter is once per combat encounter: its use comes back when a combat starts. */
export async function resetPerCombat(combat) {
  for (const c of combat.combatants) {
    const f = featureOf(c.actor, "Adaptable Hunter");
    if (f?.system.uses?.spent) await f.update({ "system.uses.spent": 0 });
  }
}

/* ---------------------------------------------------------------- */
/*  Activity handlers                                                */
/* ---------------------------------------------------------------- */

export const HANDLERS = {
  async lockOnMark(actor) {
    const target = [...game.user.targets][0];
    if (!target) return notify("Target the creature to mark first.", "warn");
    await lockOn(actor, target);
    chat(actor, "Lock-On", `<p>${esc(actor.name)} locks on to ${esc(target.name)}.</p>`);
  },
  async lockOnEnd(actor) { await endLockOn(actor); },
  async preyAwareness(actor) {
    const slots = [1, 2, 3, 4, 5].filter(n => (actor.system.spells?.[`spell${n}`]?.value ?? 0) > 0);
    if (!slots.length) return notify("Prey Awareness needs a tactic slot.", "warn");
    const n = Number(await choiceDialog("Prey Awareness", "<p>Expend a tactic slot: 1 minute of awareness per slot level.</p>",
      slots.map(s => ({ value: String(s), label: `Level ${s} slot: ${s} minute${s === 1 ? "" : "s"}` })), { none: "Cancel" }));
    if (!n) return;
    await actor.update({ [`system.spells.spell${n}.value`]: actor.system.spells[`spell${n}`].value - 1 });
    await actor.createEmbeddedDocuments("ActiveEffect", [eff({ name: "Prey Awareness", seconds: 60 * n, img: "icons/magic/perception/eye-ringed-glow-angry-small-red.webp",
      origin: featureOf(actor, "Prey Awareness")?.uuid, desc: "You sense how many humanoids are within 600 feet and whether they have hostile intent." })]);
    const self = tokenOf(actor);
    const near = self ? canvas.tokens.placeables.filter(t => t !== self && t.actor && distance(self, t) <= 600 && t.actor.system.details?.type?.value === "humanoid") : [];
    const hostile = near.filter(t => t.document.disposition === CONST.TOKEN_DISPOSITIONS.HOSTILE).length;
    ChatMessage.create({ speaker: ChatMessage.getSpeaker({ actor }), whisper: [game.user.id, ...game.users.filter(u => u.isGM).map(u => u.id)],
      content: `<div class="ddfc-card"><h3>Prey Awareness (${n} minute${n === 1 ? "" : "s"})</h3><p>${near.length ? `${near.length} humanoid${near.length === 1 ? "" : "s"} within 600 feet${hostile ? `; ${hostile} with hostile intent` : ", none hostile"}.` : "No humanoids within 600 feet."}</p><p class="hint">Their locations aren't revealed.</p></div>` });
  },
  adaptableHunter: actor => chat(actor, "Adaptable Hunter", `<p>${esc(actor.name)} gains one additional bonus action this turn.</p>`),
  silencerHide: actor => actor.rollSkill({ skill: "ste" }, {}, { data: { flavor: "Hide (Silencer Shot)" } }),
  async ascendedAwareness(actor, item) {
    if (item.getFlag(MODULE, "taken")) return notify(`${actor.name} already unlocked an advancement with Ascended Awareness (${item.getFlag(MODULE, "taken")}).`, "warn");
    const { pickSurge } = await import("./surges.mjs");
    const name = await pickSurge(actor.uuid, "veryRare", { haki: "observation", source: "Ascended Awareness" });
    if (name) await item.setFlag(MODULE, "taken", name);
  }
};
