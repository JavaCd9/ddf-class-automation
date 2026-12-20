/* Shared helpers: class numbers, effects, GM socket, dialogs, canvas helpers. */
export const MODULE = "ddf-class-automation";
export const EXP_PACK = "dungeons-and-devilfruits-expanded-module.dungeons-and-devilfruits-expanded";
export const CLASS_PACK = "ddf-automated-classes";

export const notify = (msg, type = "info") => ui.notifications?.[type]?.(`D&DF Classes: ${msg}`);
export const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
export const mflag = doc => doc?.flags?.[MODULE] ?? {};
/** Names compared loosely: case, curly quotes, invisible characters and spacing don't matter. */
export const norm = s => String(s ?? "").normalize("NFKD").replace(/[⁠​-‍﻿]/g, "").replace(/[’‘`]/g, "'")
  .replace(/\s*\(.*?\)\s*/g, " ").replace(/[^a-z0-9']+/gi, " ").trim().toLowerCase();

/* ---------------------------------------------------------------- */
/*  Class numbers                                                    */
/* ---------------------------------------------------------------- */

export const classLevel = (actor, id) => Number(actor?.items.find(i => i.type === "class" && i.system.identifier === id)?.system.levels) || 0;
export const subclassOf = (actor, id) => actor?.items.find(i => i.type === "subclass" && i.system.identifier === id) ?? null;
export const prof = a => Number(a?.system.attributes.prof) || 2;
export const mod = (a, ab) => Number(a?.system.abilities?.[ab]?.mod) || 0;
export const hasFeature = (a, name) => !!featureOf(a, name);
export const featureOf = (a, name) => a?.items.find(i => i.type === "feat" && norm(i.name) === norm(name)) ?? null;
/** Warrior / Ryuo save DC: 8 + proficiency + Strength or Dexterity (the better). */
export const strDexDC = a => 8 + prof(a) + Math.max(mod(a, "str"), mod(a, "dex"));
export const kiDC = a => 8 + prof(a) + mod(a, "wis");
export const forgedDC = a => 8 + prof(a) + mod(a, "int");
export const ryuoDC = a => 8 + prof(a) + mod(a, "str");

/* ---------------------------------------------------------------- */
/*  Effects                                                          */
/* ---------------------------------------------------------------- */

const MODES = { custom: 0, multiply: 1, add: 2, downgrade: 3, upgrade: 4, override: 5 };
export const C = (key, type, value, priority = 20) => ({ key, mode: MODES[type] ?? MODES.add, value: String(value), priority });

/** Actor movement key (dnd5e 5: system.attributes.movement.walk). */
export const moveKey = k => `system.attributes.movement.${k}`;

/**
 * eff({ id?, name, img, changes, statuses, seconds|rounds, transfer, flags, special, desc, origin })
 * `special` are DAE special durations (e.g. "isDamaged"). Foundry 13 doesn't expire effects by itself; this module's
 * timed effects are ended by its own expiry check (see registerExpiry).
 */
export function eff(o) {
  const duration = { startTime: globalThis.game?.time?.worldTime ?? 0 };
  if (o.rounds) {
    const combat = globalThis.game?.combat;
    Object.assign(duration, { rounds: o.rounds, combat: combat?.id ?? null, startRound: combat?.round ?? 0, startTurn: combat?.turn ?? 0 });
  } else if (o.seconds) duration.seconds = o.seconds;
  const e = {
    name: o.name, img: o.img ?? "icons/svg/aura.svg", transfer: !!o.transfer, disabled: false,
    statuses: o.statuses ?? [], description: o.desc ?? "",
    changes: o.changes ?? [], duration,
    flags: { dae: { specialDuration: o.special ?? [], stackable: o.stackable ?? "noneName", showIcon: true }, [MODULE]: o.flags ?? {} }
  };
  if (o.id) e._id = o.id;
  if (o.origin) e.origin = o.origin;
  return e;
}

/* ---------------------------------------------------------------- */
/*  Effect expiry (Foundry 13 has none built in)                     */
/* ---------------------------------------------------------------- */

const expiryHandlers = [];
/** Register `fn(effect)` to run when one of this module's effects runs out; return true to keep the effect (handled). */
export const onEffectExpired = fn => expiryHandlers.push(fn);

const ending = new Set();
function timedOut(e) {
  const d = e._source?.duration ?? e.duration;
  if (!d || e.disabled || !(MODULE in (e.flags ?? {}))) return false;
  // Computed here: Foundry's duration.remaining is only refreshed when the effect is prepared again.
  if (d.seconds) return game.time.worldTime >= (d.startTime ?? 0) + d.seconds;
  if (d.rounds) {
    const combat = game.combats.get(d.combat) ?? game.combat;
    if (!combat) return false;
    const now = combat.round + (combat.turn ?? 0) / Math.max(1, combat.turns.length);
    const end = (d.startRound ?? 0) + d.rounds + (d.startTurn ?? 0) / Math.max(1, combat.turns.length);
    return now >= end;
  }
  return false;
}
async function sweepExpired() {
  if (!isResponsibleGM()) return;
  const actors = new Set([...game.actors, ...(canvas?.tokens?.placeables.filter(t => !t.document.actorLink).map(t => t.actor) ?? [])]);
  for (const a of actors) for (const e of a?.effects ?? []) {
    if (ending.has(e.uuid) || !timedOut(e)) continue;
    ending.add(e.uuid);
    try {
      let kept = false;
      for (const fn of expiryHandlers) if (await fn(e)) { kept = true; break; }
      if (!kept && a.effects.has(e.id)) await e.delete();
    } catch (err) { console.error(MODULE, "effect expiry", err); }
    finally { ending.delete(e.uuid); }
  }
}
/** End this module's timed effects when game time passes or combat turns advance. */
export function registerExpiry() {
  let queued = null;
  const sweep = () => { clearTimeout(queued); queued = setTimeout(() => sweepExpired().catch(err => console.error(MODULE, err)), 100); };
  Hooks.on("updateWorldTime", sweep);
  Hooks.on("updateCombat", sweep);
  Hooks.on("deleteCombat", sweep);
}

/* ---------------------------------------------------------------- */
/*  GM executor (socketlib)                                          */
/* ---------------------------------------------------------------- */

let socket;
const OPS = {
  async createEffects(actorUuid, effects) { const a = await fromUuid(actorUuid); return a ? (await a.createEmbeddedDocuments("ActiveEffect", effects)).map(e => e.id) : []; },
  async deleteEffects(actorUuid, ids) { const a = await fromUuid(actorUuid); const keep = ids.filter(id => a?.effects.has(id)); return keep.length ? a.deleteEmbeddedDocuments("ActiveEffect", keep) : null; },
  async updateEffect(effectUuid, update) { const e = await fromUuid(effectUuid); return e?.update(update); },
  async applyDamage(actorUuid, damages) { const a = await fromUuid(actorUuid); return a?.applyDamage(damages); },
  async updateActor(actorUuid, update) { const a = await fromUuid(actorUuid); return a?.update(update); },
  async createTiles(sceneId, tiles) { const s = game.scenes.get(sceneId); return s ? (await s.createEmbeddedDocuments("Tile", tiles)).map(t => t.id) : []; },
  async deleteTiles(sceneId, ids) { const s = game.scenes.get(sceneId); const keep = ids.filter(id => s?.tiles.has(id)); return keep.length ? s.deleteEmbeddedDocuments("Tile", keep) : null; },
  async addStatus(actorUuid, status) { const a = await fromUuid(actorUuid); if (a && !a.statuses.has(status)) await a.toggleStatusEffect(status, { active: true }); },
  async moveToken(tokenUuid, x, y) { const t = await fromUuid(tokenUuid); return t?.update({ x, y }, { animate: true }); },
  async rollSave(actorUuid, ability, dc, flavor) {
    const a = await fromUuid(actorUuid); if (!a) return null;
    const rolls = await a.rollSavingThrow({ ability, target: dc }, { configure: false }, { create: true, data: { flavor } });
    const r = rolls?.[0]; return r ? { total: r.total, success: r.total >= dc } : null;
  }
};

export const getSocket = () => socket;
export function registerSocket() {
  socket = globalThis.socketlib?.registerModule(MODULE);
  for (const [k, fn] of Object.entries(OPS)) socket?.register(k, fn);
}
/** Add a GM op from another file (works before or after socketlib is ready). */
export function registerOp(name, fn) {
  OPS[name] = fn;
  socket?.register(name, fn);
}
/** The active player who plays an actor (the one it's assigned to first, then any owner), or null. */
export function playerFor(actor) {
  if (!actor || !globalThis.game?.users) return null;
  const players = game.users.filter(u => u.active && !u.isGM);
  const baseId = actor.isToken ? actor.token?.actorId : actor.id;
  return players.find(u => u.character?.id === baseId && actor.testUserPermission(u, "OWNER"))
    ?? players.find(u => actor.testUserPermission(u, "OWNER")) ?? null;
}

/** Run an op as the active GM (locally when we are allowed to do it ourselves). A saving throw is rolled by the player
 *  who plays the creature, when one is online, so their own prompts (Dream Points, Midi bonuses) come up for them. */
export async function gm(op, ...args) {
  if (op === "rollSave" && socket) {
    const a = await fromUuid(args[0]).catch(() => null);
    const user = playerFor(a?.actor ?? a);
    if (user?.id === game.user.id) return OPS.rollSave(...args);
    if (user) {
      // If the player doesn't answer (closed tab, walked away), the GM rolls after 2 minutes.
      const res = await Promise.race([socket.executeAsUser("rollSave", user.id, ...args).catch(() => undefined), new Promise(r => setTimeout(() => r(undefined), 120000))]);
      if (res !== undefined) return res;
    }
  }
  if (game.user.isGM || !socket) return OPS[op](...args);
  return socket.executeAsGM(op, ...args);
}

export const activeGM = () => game.users.activeGM ?? game.users.find(u => u.isGM && u.active) ?? null;
export const isResponsibleGM = () => game.user.id === activeGM()?.id;

/* ---------------------------------------------------------------- */
/*  Dialogs                                                          */
/* ---------------------------------------------------------------- */

const DialogV2 = () => foundry.applications.api.DialogV2;

function readForm(form) {
  const out = {};
  for (const el of form.elements) {
    if (!el.name) continue;
    if (el.type === "checkbox") { out[el.name] ??= []; if (el.checked) out[el.name].push(el.value); }
    else if (el.type === "radio") { if (el.checked) out[el.name] = el.value; }
    else out[el.name] = el.value;
  }
  return out;
}

/**
 * `validate(data, form)` (optional) runs on every change: return an error string to grey out the OK button and show the
 * message, or "" when the choice is legal. `onChange(form)` can adjust the form (disable inputs, update counters).
 */
export async function formDialog(title, content, { ok = "Confirm", width = 460, validate, onChange } = {}) {
  try {
    return await DialogV2().wait({
      window: { title }, position: { width }, rejectClose: false,
      content: `<div class="ddfc-dialog">${content}${validate ? `<p class="ddfc-error" hidden></p>` : ""}</div>`,
      buttons: [
        { action: "ok", label: ok, default: true, callback: (ev, button) => {
          const data = readForm(button.form);
          const err = validate?.(data, button.form);
          if (err) { notify(err, "warn"); return null; }
          return data;
        } },
        { action: "cancel", label: "Cancel", callback: () => null }
      ],
      render: (ev, dialog) => {
        const el = dialog.element ?? dialog;
        const form = el.querySelector("form") ?? el;
        const okBtn = el.querySelector('button[data-action="ok"]');
        const msg = el.querySelector(".ddfc-error");
        const check = () => {
          onChange?.(form);
          if (!validate) return;
          const err = validate(readForm(form), form);
          if (okBtn) okBtn.disabled = !!err;
          if (msg) { msg.hidden = !err; msg.textContent = err ?? ""; }
        };
        form.addEventListener("change", check);
        check();
      }
    }) ?? null;
  } catch (err) { console.warn(MODULE, err); return null; }
}

/**
 * One button per choice, stacked, plus a separate "None" button. Resolves the chosen value, or "" for None (or if closed).
 * choices: [{ value, label, hint? }]
 */
export async function choiceDialog(title, intro, choices, { none = "None" } = {}) {
  try {
    const r = await DialogV2().wait({
      window: { title }, position: { width: 440 }, rejectClose: false, classes: ["ddfc-choice"],
      content: `<div class="ddfc-dialog">${intro ?? ""}</div>`,
      buttons: [
        ...choices.map((c, i) => ({ action: `choice${i}`, label: c.label, callback: () => c.value })),
        { action: "none", label: none, icon: "fas fa-ban", callback: () => "" }
      ]
    });
    return r ?? "";
  } catch (err) { console.warn(MODULE, err); return ""; }
}

export async function confirm(title, content) {
  try { return !!(await DialogV2().confirm({ window: { title }, content: `<div class="ddfc-dialog">${content}</div>`, rejectClose: false })); }
  catch { return false; }
}

export const selectField = (name, label, options, selected) =>
  `<div class="form-group"><label>${esc(label)}</label><div class="form-fields"><select name="${name}">${options.map(o =>
    `<option value="${esc(o.value)}" ${o.value === selected ? "selected" : ""}>${esc(o.label)}</option>`).join("")}</select></div></div>`;

export const checkField = (name, label, options) =>
  `<fieldset><legend>${esc(label)}</legend>${options.map(o =>
    `<label class="ddfc-check"><input type="checkbox" name="${name}" value="${esc(o.value)}" ${o.checked ? "checked" : ""}> ${esc(o.label)}</label>`).join("")}</fieldset>`;

export async function chat(actor, title, body) {
  return ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    content: `<div class="ddfc-card"><h3>${esc(title)}</h3>${body}</div>`
  });
}

/* ---------------------------------------------------------------- */
/*  Canvas helpers                                                   */
/* ---------------------------------------------------------------- */

export const tokenOf = actor => actor?.token?.object ?? actor?.getActiveTokens?.()[0] ?? null;

/** Grid distance (ft) between two tokens or points, edge-to-edge for tokens. */
export function distance(a, b) {
  const ca = a.center ?? a, cb = b.center ?? b;
  const d = canvas.grid.measurePath([ca, cb]).distance;
  const pad = t => (t?.document ? (Math.max(t.document.width, t.document.height) * canvas.grid.distance) / 2 - canvas.grid.distance / 2 : 0);
  return Math.max(0, d - pad(a) - pad(b));
}

export function tokensWithin(origin, feet, { exclude = [] } = {}) {
  return canvas.tokens.placeables.filter(t => t.actor && !exclude.includes(t) && !t.document.hidden && distance(origin, t) <= feet);
}

export function setTargets(tokens) {
  const ids = tokens.map(t => t.id);
  if (game.user.updateTokenTargets) game.user.updateTokenTargets(ids);
  else { game.user.targets.forEach(t => t.setTarget(false, { releaseOthers: false })); tokens.forEach(t => t.setTarget(true, { releaseOthers: false })); }
}

/** Let the user click a point on the canvas. Resolves {x,y} (snapped to grid centre) or null on right-click / Esc. */
export function pickPoint(hint) {
  if (!canvas.ready) return Promise.resolve(null);
  notify(`${hint} (right-click or Esc to cancel)`);
  return new Promise(resolve => {
    const done = v => {
      canvas.stage.off("pointerdown", onDown); canvas.stage.off("rightdown", onCancel);
      document.removeEventListener("keydown", onKey, true);
      resolve(v);
    };
    const onDown = ev => {
      if (ev.button !== 0) return;
      const p = ev.getLocalPosition(canvas.stage);
      const snapped = canvas.grid.getCenterPoint ? canvas.grid.getCenterPoint(p) : p;
      done({ x: snapped.x, y: snapped.y });
    };
    const onCancel = () => done(null);
    const onKey = ev => { if (ev.key === "Escape") { ev.stopPropagation(); done(null); } };
    canvas.stage.on("pointerdown", onDown);
    canvas.stage.on("rightdown", onCancel);
    document.addEventListener("keydown", onKey, true);
  });
}

/** Line of sight from one token to another (walls only). */
export function hasLineOfSight(from, to) {
  try {
    const backend = CONFIG.Canvas.polygonBackends.sight;
    return !backend.testCollision(from.center, to.center, { type: "sight", mode: "any" });
  } catch { return true; }
}

/**
 * A player character: a character sheet that a player owns, that is assigned to a user, or that has a class. (Characters
 * owned only by the GM, or by Assistant GM accounts, still count.)
 */
export const isPlayerCharacter = a => a?.type === "character"
  && (a.hasPlayerOwner || game.users.some(u => u.character?.id === a.id) || a.items.some(i => i.type === "class"));
/** The active user who plays this character (assigned character first, then an owning player), not counting this client's GM. */
export const playerOf = a => game.users.find(u => u.active && u.id !== game.user.id && u.character?.id === a.id)
  ?? game.users.find(u => u.active && !u.isGM && a.testUserPermission(u, "OWNER"));

/** Proficient with this weapon by the character's weapon proficiencies (ignores a "Not Proficient" override on the item). */
export function proficientWith(actor, w) {
  const set = actor?.system.traits?.weaponProf?.value ?? new Set();
  const t = w.system.type?.value ?? "";
  return (w.system.prof?.multiplier ?? 0) > 0 || set.has(w.system.type?.baseItem)
    || set.has(t.startsWith("simple") ? "sim" : t.startsWith("martial") ? "mar" : t);
}
