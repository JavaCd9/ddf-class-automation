import { MODULE, notify, esc, norm, mflag, classLevel, featureOf, hasFeature, registerSocket, getSocket, registerOp, registerExpiry, isResponsibleGM,
  formDialog, chat, tokenOf, distance, gm, eff } from "./common.mjs";
import { aid } from "./activity.mjs";
import { HANDLERS, PRE } from "./handlers.mjs";
import * as AU from "./automation.mjs";
import { registerTracking } from "./tracking.mjs";
import * as DF from "./devilforged.mjs";
import * as MK from "./marksman.mjs";
import { buildPack, buildStamp, upgradeActor, upgradable, reportHtml, resolvePending } from "./classes.mjs";
import { syncDomainSpells, choosePriestSpells, resetSpellIndex } from "./spells.mjs";
import { awardSurge, registerSurgeSocket } from "./surges.mjs";
import { UniversalMenu, openUniversalMenu, registerUniversalSync, syncActor as syncUniversal } from "./universal.mjs";

/* ---------------------------------------------------------------- */
/*  Settings and API                                                 */
/* ---------------------------------------------------------------- */

Hooks.once("init", () => {
  AU.registerWeaponProperties();
  game.settings.register(MODULE, "builtVersion", { scope: "world", config: false, type: String, default: "" });
  game.settings.register(MODULE, "universal", { scope: "world", config: false, type: Object, default: {} });
  game.settings.register(MODULE, "universalAutoSync", { scope: "world", config: false, type: Boolean, default: true });
  game.settings.registerMenu(MODULE, "universalMenu", {
    name: "Universal Features", label: "Choose Universal Features", hint: "Turn Universal Features and Special Reactions on or off for every player character.",
    icon: "fas fa-star", type: UniversalMenu, restricted: true
  });
  game.settings.register(MODULE, "autoBuild", {
    name: "Rebuild the class compendium automatically", hint: "When the module updates, rebuild \"D&DF Classes — Automated\" from D&DF Expanded on the next GM login.",
    scope: "world", config: true, type: Boolean, default: true
  });

  globalThis.DDFClasses = {
    ...AU.DDF,
    damageBonus: AU.damageBonus,
    executeRider: AU.executeRider, paradiseWaterfall: AU.paradiseWaterfall, stunningStrike: AU.stunningStrike, dualLineage: AU.dualLineage,
    upgradeActor, upgradeAll: openUpgrade, buildPack, awardSurge, choosePriestSpells, openUniversalMenu
  };
  game.modules.get(MODULE).api = globalThis.DDFClasses;
});

Hooks.once("setup", () => AU.patchRollData());

let askSocket = null;
Hooks.once("socketlib.ready", () => {
  registerSocket();
  askSocket = getSocket();
  for (const [k, fn] of Object.entries(AU.ASK_OPS)) askSocket.register(k, fn);
  AU.registerAsk(askSocket);
  registerSurgeSocket(askSocket);
});
registerOp("removeStatus", async (actorUuid, status) => { const a = await fromUuid(actorUuid); if (a?.statuses.has(status)) await a.toggleStatusEffect(status, { active: false }); });

Hooks.once("ready", async () => {
  registerExpiry();
  registerTracking();
  registerUniversalSync();
  if (!game.modules.get("midi-qol")?.active) notify("Midi-QOL isn't active: reactions, bonus options and damage riders won't run.", "warn");
  if (isResponsibleGM() && game.settings.get(MODULE, "autoBuild") && game.settings.get(MODULE, "builtVersion") !== buildStamp()) {
    try { await buildPack(); } catch (err) { console.error(MODULE, err); notify(err.message, "error"); }
  }
  for (const a of game.actors.filter(a => a.isOwner && a.type === "character")) {
    AU.syncConditions(a).catch(() => {});
    ensureDamageMacro(a).catch(() => {});
    // Ki, Channel Divinity and similar costs on features added since the last load.
    if (isResponsibleGM()) for (const it of a.items) if (it.flags?.[MODULE]?.targets) resolvePending(it).catch(err => console.error(MODULE, err));
    // Infused weapons whose chosen fruit features aren't linked to the fruit's automated actions yet.
    // Fruit Spells of infused weapons (added since the last load, or after an update).
    if (isResponsibleGM() && classLevel(a, "devilforged") >= 3) DF.syncInfusionSpells(a);
    if (isResponsibleGM()) for (const w of a.items) if (w.flags?.[MODULE]?.infusion?.features?.some(f => !f.custom && f.acts === undefined)) DF.applyInfusion(w, w.flags[MODULE].infusion).catch(err => console.error(MODULE, err));
  }
});

/* ---------------------------------------------------------------- */
/*  Activity dispatch                                                */
/* ---------------------------------------------------------------- */

const handlerFor = (activity, phase) => mflag(activity?.item)?.[phase]?.[activity?.id];
const fail = err => { console.error(MODULE, err); notify(err.message, "error"); };

// A Devilforged level change can unlock (or remove) Fruit Spells of a higher level.
Hooks.on("updateItem", (item, changes) => {
  if (item.type === "class" && item.system.identifier === "devilforged" && "levels" in (changes.system ?? {}) && item.actor && isResponsibleGM()) DF.syncInfusionSpells(item.actor);
});

Hooks.on("dnd5e.preUseActivity", (activity) => {
  // Fruit Spells only work while you wield the weapon they come from.
  const fromWeapon = activity?.item?.flags?.[MODULE]?.infusionWeapon;
  if (fromWeapon && activity.actor) {
    const w = activity.actor.items.get(fromWeapon);
    if (!w?.system.equipped) { notify(`Wield ${w?.name ?? "the infused weapon"} to cast ${activity.item.name} through it.`, "warn"); return false; }
    // Hoya Hoya no Mi (Genie Lamp): the genie casts the fruit's spells (and concentrates on them); you pay the charges.
    if (DF.isGenieWeapon(w)) return DF.castThroughGenie(activity.actor, activity.item);
  }
  const name = handlerFor(activity, "pre");
  if (!name || !activity.actor) return;
  if (PRE[name]?.(activity.actor, activity.item, activity) === false) return false;
});

const recent = new Map();
Hooks.on("dnd5e.postUseActivity", (activity) => {
  const name = handlerFor(activity, "post");
  if (!name || !activity.actor) return;
  const now = Date.now();
  if ((recent.get(activity.uuid) ?? 0) > now - 1500) return;
  recent.set(activity.uuid, now);
  Promise.resolve(HANDLERS[name]?.(activity.actor, activity.item, activity)).catch(fail);
});

Hooks.on("midi-qol.RollComplete", (workflow) => {
  const activity = workflow?.activity;
  const name = handlerFor(activity, "complete");
  if (!name || !activity.actor) return;
  Promise.resolve(HANDLERS[name]?.(activity.actor, activity.item, activity, workflow)).catch(fail);
});

/* Ally reactions: Protection before the attack roll, Interception after a hit. */
Hooks.on("midi-qol.preAttackRoll", async (workflow) => { try { await AU.protection(workflow); await MK.snipersSupport(workflow); } catch (err) { console.error(MODULE, err); } });
/* Marksman: Trick Shot and One Shot One Kill after a hit; Adaptable Hunter returns when a combat starts. */
Hooks.on("midi-qol.RollComplete", (workflow) => { MK.afterAttack(workflow).catch(err => console.error(MODULE, err)); });
Hooks.on("combatStart", (combat) => { if (isResponsibleGM()) MK.resetPerCombat(combat).catch(err => console.error(MODULE, err)); });
Hooks.on("midi-qol.preDamageRollComplete", async (workflow) => { try { await AU.interception(workflow); } catch (err) { console.error(MODULE, err); } });

/* Damage dice changes and saving throw bonuses. */
Hooks.on("dnd5e.preRollDamageV2", (config) => AU.preRollDamage(config));
Hooks.on("dnd5e.preRollSavingThrowV2", (config) => { try { AU.auraOfEndurance(config); MK.greaterLockOnSave(config); } catch (err) { console.error(MODULE, err); } });
Hooks.on("dnd5e.preRollAttackV2", (config) => {
  // Ryuo Master: +2 to attack rolls with your dual Black Blades.
  const actor = config.subject?.actor;
  if (actor && hasFeature(actor, "Ryuo Master") && AU.twoSlashing(actor) && config.subject?.actionType === "mwak") config.rolls?.[0]?.parts?.push("2");
});

/* The always-on extra damage runs through Midi's damage bonus macro. */
const BONUS = "function.DDFClasses.damageBonus";
async function ensureDamageMacro(actor) {
  if (!actor.isOwner || !actor.items.some(i => i.flags?.[MODULE]?.key)) return;
  const cur = String(actor.getFlag("dnd5e", "DamageBonusMacro") ?? "");
  if (cur.split(",").map(s => s.trim()).includes(BONUS)) return;
  await actor.setFlag("dnd5e", "DamageBonusMacro", cur ? `${cur},${BONUS}` : BONUS);
}

/* ---------------------------------------------------------------- */
/*  Keeping sheets current                                           */
/* ---------------------------------------------------------------- */

const pending = new Map();
function soon(actor) {
  if (!actor?.isOwner) return;
  clearTimeout(pending.get(actor.uuid));
  pending.set(actor.uuid, setTimeout(() => { pending.delete(actor.uuid); AU.syncConditions(actor).catch(err => console.error(MODULE, err)); }, 150));
}
Hooks.on("updateItem", (item, change) => {
  const actor = item.actor;
  if (!actor) return;
  if ("system" in change && ("equipped" in change.system || "type" in change.system || "properties" in change.system)) soon(actor);
  // A priest who levels up gets their new domain holy powers.
  if (item.type === "class" && change.system?.levels !== undefined && isOwnerUser(actor)) syncDomainSpells(actor).catch(err => console.error(MODULE, err));
});
Hooks.on("createItem", (item, opts, userId) => {
  const actor = item.actor;
  if (!actor || userId !== game.user.id) return;
  soon(actor);
  if (item.flags?.[MODULE]?.key) ensureDamageMacro(actor).catch(() => {});
  // "@feature:Ki"-style consumption targets: fill this item's, and any item that was waiting for this one.
  for (const it of actor.items) if (it.flags?.[MODULE]?.targets) resolvePending(it).catch(err => console.error(MODULE, err));
  if (item.type === "spell" || item.type === "feat") resetSpellIndex();
});
Hooks.on("deleteItem", (item) => soon(item.actor));
// Dropping a Devil Fruit on a Devilforged character's sheet: infuse it into a weapon, or add it to the sheet as usual.
Hooks.on("dropActorSheetData", (actor, sheet, data) => {
  if (data?.type !== "Item" || !data.uuid || !actor?.isOwner || !classLevel(actor, "devilforged")) return;
  const entry = fromUuidSync(data.uuid);
  if (!entry || entry.parent === actor || !(/\bno mi\b/i.test(entry.name ?? "") || entry.flags?.["devil-fruit-automation"]?.fruit)) return;
  (async () => {
    const item = await fromUuid(data.uuid);
    if (!DF.isDevilFruit(item)) return actor.createEmbeddedDocuments("Item", [item.toObject()]);
    const shown = item.name.replace(/\s*\[Automated\]\s*$/i, "");
    const choice = await foundry.applications.api.DialogV2.wait({
      window: { title: shown }, rejectClose: false,
      content: `<p>${esc(actor.name)} is a Devilforged. What should happen to <b>${esc(shown)}</b>?</p>`,
      buttons: [{ action: "infuse", label: "Infuse into a weapon", icon: "fas fa-hammer", default: true },
        { action: "add", label: "Add to the sheet", icon: "fas fa-plus" }]
    }).catch(() => null);
    if (choice === "infuse") return DF.infuseWeapon(actor, { fruits: [item] });
    if (choice === "add") {
      const d = item.toObject();
      if (item.pack) d._stats = { ...(d._stats ?? {}), compendiumSource: item.uuid };
      return actor.createEmbeddedDocuments("Item", [d]);
    }
  })().catch(err => console.error(MODULE, err));
  return false;
});
Hooks.on("createItem", (item) => { if (!item.actor && item.type === "spell") resetSpellIndex(); });
const isOwnerUser = actor => AU.ownerUser(actor)?.id === game.user.id;

/* Initiative: Ryuo Dice, Sacral Chakra, Masterwork, Devil Swap. */
Hooks.on("dnd5e.rollInitiative", (actor) => { if (isOwnerUser(actor)) AU.onInitiative(actor).catch(err => console.error(MODULE, err)); });

/* Hit points and death. Only a real change counts: an update that merely repeats "0 hp" or "3 failures"
   (a sheet save, a rest, an edit on another scene) must not re-trigger Death Chakra or the revive roll.
   The client making the update notes what changed; Foundry passes the options on to every client. */
Hooks.on("preUpdateActor", (actor, change, options) => {
  const a = actor.system.attributes ?? {};
  const hp = foundry.utils.getProperty(change, "system.attributes.hp.value");
  const fails = foundry.utils.getProperty(change, "system.attributes.death.failure");
  const exh = foundry.utils.getProperty(change, "system.attributes.exhaustion");
  const ev = {};
  if (hp === 0 && (a.hp?.value ?? 0) > 0) ev.zero = true;
  if (fails >= 3 && (a.death?.failure ?? 0) < 3) ev.dead = true;
  if (exh >= 6 && (a.exhaustion ?? 0) < 6) ev.exhausted = true;
  if (Object.keys(ev).length) options.ddfcDeath = ev;
});
Hooks.on("updateActor", (actor, change, options) => {
  const ev = options?.ddfcDeath;
  if (!ev) return;
  if (ev.zero && hasFeature(actor, "Death Chakra")) AU.onHpZero(actor).catch(err => console.error(MODULE, err));
  if (ev.dead && !dreamPrompt.has(actor.uuid)) setTimeout(() => {
    if (!dreamPrompt.has(actor.uuid) && actor.system.attributes.death.failure >= 3) AU.onDeath(actor).catch(err => console.error(MODULE, err));
  }, 800);
  if (ev.exhausted) AU.onDeath(actor, { exhaustion: true }).catch(err => console.error(MODULE, err));
});
const dreamPrompt = new Set();
Hooks.on("dnd5e.postRollDeathSave", async (rolls, { subject: actor }) => {
  if (!actor || !isOwnerUser(actor)) return;
  dreamPrompt.add(actor.uuid);
  try { await AU.dreamDeathSave(actor, rolls?.[0]); } catch (err) { console.error(MODULE, err); } finally { dreamPrompt.delete(actor.uuid); }
  // The update that brought failures to 3 waits for this prompt; if Dream Points didn't turn it around, roll to come back now.
  if (actor.system.attributes.death.failure >= 3) AU.onDeath(actor).catch(err => console.error(MODULE, err));
});
Hooks.on("dnd5e.restCompleted", (actor) => {
  const dc = featureOf(actor, "Death Chakra");
  if (dc?.getFlag(MODULE, "uses") && actor.isOwner) dc.unsetFlag(MODULE, "uses");
});

/* Flaming Aura: hostile creatures that start their turn within 30 feet save or burn. */
Hooks.on("updateCombat", async (combat, change) => {
  if (!isResponsibleGM() || !("turn" in change || "round" in change)) return;
  const token = combat.combatant?.token?.object;
  if (!token?.actor) return;
  for (const t of canvas.tokens.placeables) {
    const aura = t.actor?.effects.find(e => !e.disabled && e.flags?.[MODULE]?.aura?.kind === "flamingAura");
    if (!aura || t === token || t.document.disposition === token.document.disposition || distance(t, token) > aura.flags[MODULE].aura.radius) continue;
    const { dc, formula } = aura.flags[MODULE].aura;
    const r = await gm("rollSave", token.actor.uuid, "wis", dc, `Flaming Aura (DC ${dc})`);
    const dmg = Math.max(0, Number(formula) || 0);
    const value = r?.success ? Math.floor(dmg / 2) : dmg;
    if (value) await token.actor.applyDamage([{ value, type: "fire" }]);
    chat(t.actor, "Flaming Aura", `<p>${esc(token.name)} ${r?.success ? "saves" : "fails"} and takes ${value} fire damage.</p>`);
  }
});

/* ---------------------------------------------------------------- */
/*  GM tools: upgrade sheets, Spirit Surges, Universal Features     */
/* ---------------------------------------------------------------- */

export async function openUpgrade() {
  if (!game.user.isGM) return notify("Only the GM can upgrade sheets.", "warn");
  const list = upgradable();
  if (!list.length) return notify("No characters with a D&DF Expanded class (Warrior, Martial Artist, Priest, Devilforged, Marksman).", "warn");
  const r = await formDialog("Upgrade D&DF Class Sheets", `<p>Updates each sheet's class, subclass and class features in place: features get the book text and
    automation, missing features are added, and every feature is moved under the class that grants it. Nothing else on the sheet changes.</p>
    <fieldset><legend>Characters</legend>${list.map(a => `<label class="ddfc-check"><input type="checkbox" name="who" value="${a.id}" checked> ${esc(a.name)}
      <small>(${a.items.filter(i => i.type === "class").map(c => `${esc(c.name)} ${c.system.levels}`).join(", ")})${a.getFlag(MODULE, "upgraded") ? " — upgraded before" : ""}</small></label>`).join("")}</fieldset>`,
    { ok: "Upgrade", width: 520, validate: d => (d.who?.length ? "" : "Choose at least one character.") });
  if (!r) return;
  if (game.settings.get(MODULE, "builtVersion") !== buildStamp()) await buildPack();
  const out = [];
  for (const id of r.who) {
    const a = game.actors.get(id);
    try {
      const rep = await upgradeActor(a);
      const spells = await syncDomainSpells(a);
      if (spells.length) rep.created.push(...spells.map(s => `${s} (domain spell)`));
      await syncUniversal(a);
      await ensureDamageMacro(a);
      await AU.syncConditions(a);
      out.push(reportHtml(rep));
    } catch (err) { console.error(MODULE, err); out.push(`<h3>${esc(a.name)}</h3><p>Failed: ${esc(err.message)}</p>`); }
  }
  ChatMessage.create({ whisper: [game.user.id], speaker: { alias: "D&DF Classes" }, content: `<div class="ddfc-card ddfc-report"><h2>Sheet upgrade</h2>${out.join("")}</div>` });
  notify(`Upgraded ${r.who.length} sheet${r.who.length === 1 ? "" : "s"} — the report is in chat.`);
}

Hooks.on("renderActorDirectory", (app, html) => {
  if (!game.user.isGM) return;
  const root = html instanceof HTMLElement ? html : html[0];
  if (!root || root.querySelector(".ddfc-tools")) return;
  const bar = document.createElement("div");
  bar.className = "ddfc-tools action-buttons flexrow";
  bar.innerHTML = `<button type="button" data-ddfc="upgrade"><i class="fas fa-arrow-up-right-dots"></i> Upgrade D&DF Classes</button>
    <button type="button" data-ddfc="surge"><i class="fas fa-bolt"></i> Spirit Surge</button>
    <button type="button" data-ddfc="universal"><i class="fas fa-star"></i> Universal Features</button>`;
  bar.addEventListener("click", ev => {
    const b = ev.target.closest("button[data-ddfc]");
    if (!b) return;
    ({ upgrade: openUpgrade, surge: awardSurge, universal: openUniversalMenu })[b.dataset.ddfc]?.();
  });
  (root.querySelector(".header-actions") ?? root.querySelector("header") ?? root).after?.(bar);
});
