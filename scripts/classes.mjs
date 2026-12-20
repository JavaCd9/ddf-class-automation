/*
 * Class items: builds the world compendium "D&DF Classes — Automated" from the installed Dungeons & Devilfruits Expanded
 * classes (their text is the book's), and upgrades sheets in place: existing class features get the automation, missing
 * ones are added, and every feature is linked to the class or subclass that grants it so it shows in the right section.
 */
import { MODULE, EXP_PACK, CLASS_PACK, notify, norm, esc, proficientWith } from "./common.mjs";
import { CLASSES, CLASS_FEATURES, UNIVERSAL, classKey, FIGHTING_STYLES } from "./specs.mjs";
import { aid, A, eid, passive } from "./activity.mjs";
import { C } from "./common.mjs";

/** Bump when the automation changes, so the compendium is rebuilt and sheets can be upgraded again. */
export const AUTOMATION_VERSION = 3;

/* ---------------------------------------------------------------- */
/*  Source items (installed D&DF Expanded)                           */
/* ---------------------------------------------------------------- */

let SOURCE = null;
export async function sourceItems() {
  if (SOURCE) return SOURCE;
  const pack = game.packs.get(EXP_PACK);
  if (!pack) throw new Error("Dungeons & Devilfruits Expanded isn't installed or active — the class text comes from it.");
  const docs = await pack.getDocuments();
  const cls = docs.find(d => d.name === "Expanded Character Classes");
  const uni = docs.find(d => d.name === "Special Reactions & Universal Features");
  if (!cls) throw new Error("Couldn't find \"Expanded Character Classes\" in Dungeons & Devilfruits Expanded.");
  const all = [...cls.items].map(i => i.toObject());
  SOURCE = { all, byId: new Map(all.map(i => [i._id, i])), universal: uni ? [...uni.items].map(i => i.toObject()) : [] };
  return SOURCE;
}

// A live item's system.advancement is an AdvancementCollection (Object.values gives nothing); read the stored data instead.
const advList = item => Object.values(item?._source?.system?.advancement ?? item?.system?.advancement ?? {});
const idFromUuid = uuid => String(uuid ?? "").split(".").pop();

/** The class definition, source class item, subclass items and the features each grants by level. */
export function familyOf(def, src) {
  const cls = src.all.find(i => i.type === "class" && i.system.identifier === def.identifier);
  if (!cls) return null;
  const subs = src.all.filter(i => i.type === "subclass" && def.subclasses.some(n => norm(n) === norm(i.name)));
  const grants = [];
  const collect = (owner, ownerType) => {
    for (const adv of advList(owner)) {
      if (adv.type !== "ItemGrant") continue;
      for (const ref of adv.configuration?.items ?? []) {
        const it = src.byId.get(idFromUuid(ref.uuid ?? ref));
        if (it && it.type !== "spell") grants.push({ level: Number(adv.level) || 1, item: it, ownerType, owner, advId: adv._id });
      }
    }
  };
  collect(cls, "class");
  for (const s of subs) collect(s, "subclass");
  return { def, cls, subs, grants };
}

/* ---------------------------------------------------------------- */
/*  Applying a spec to item data                                     */
/* ---------------------------------------------------------------- */

/** Consumption targets written as "@feature:Name" point at another feature (e.g. Ki); resolved per actor. */
function resolveTargets(itemData, actor) {
  const pending = {};
  for (const act of Object.values(itemData.system.activities ?? {})) {
    for (const [i, t] of (act.consumption?.targets ?? []).entries()) {
      if (!String(t.target).startsWith("@feature:")) continue;
      const name = t.target.slice(9);
      const found = actor?.items.find(x => x.type === "feat" && norm(x.name) === norm(name));
      pending[`${act._id}.${i}`] = name;
      t.target = found?.id ?? "";
    }
  }
  if (Object.keys(pending).length) itemData.flags[MODULE].targets = pending;
}

function weaponAttack(d, kind) {
  d.system.properties = [...new Set([...(d.system.properties ?? []), "fin"])];
  if (kind === "flamingKick" && d.system.damage?.base) d.system.damage.base.types = ["fire"];
  const has = Object.values(d.system.activities ?? {}).some(a => a.type === "attack");
  if (!has) {
    const a = A(`${kind}atk`, "attack", "Attack", { classification: "unarmed", attackType: "melee", includeBase: true, range: 5, affects: ["creature", 1] });
    a.range = { units: "ft", value: "", special: "", override: false };
    d.system.activities = { ...(d.system.activities ?? {}), [a._id]: a };
  }
}

/**
 * Returns a copy of `data` with the automation of `spec` applied. Keeps the item's id, name, picture and uses already spent;
 * the description comes from `textFrom` (the book text) when given.
 */
export function automate(data, key, spec, { actor, textFrom, featureType } = {}) {
  const d = foundry.utils.deepClone(data);
  d.flags ??= {};
  d.flags[MODULE] = { key, version: AUTOMATION_VERSION };
  if (textFrom?.system?.description) d.system.description = foundry.utils.deepClone(textFrom.system.description);
  if (featureType && d.type === "feat") d.system.type = { value: featureType.value, subtype: featureType.subtype ?? "" };
  if (spec.acts) d.system.activities = Object.fromEntries(spec.acts().map(a => [a._id, a]));
  else if (spec.fx || spec.uses) d.system.activities = {}; // the Midi option, effect or uses replace hand-made activities
  if (spec.uses) d.system.uses = { spent: Number(d.system.uses?.spent) || 0, max: spec.uses.max, recovery: spec.uses.per ? [{ period: spec.uses.per, type: "recoverAll" }] : [] };
  if (spec.fx) d.effects = spec.fx.map(e => ({ ...foundry.utils.deepClone(e), _id: e._id ?? eid(`${key}${e.name}`) }));
  for (const phase of ["post", "complete", "pre"]) if (spec[phase]) d.flags[MODULE][phase] = Object.fromEntries(Object.entries(spec[phase]).map(([k, v]) => [aid(k), v]));
  if (spec.special) d.flags[MODULE].special = spec.special;
  if (spec.weapon) weaponAttack(d, spec.weapon);
  resolveTargets(d, actor);
  return d;
}

/* ---------------------------------------------------------------- */
/*  Scale values and class item fixes                                */
/* ---------------------------------------------------------------- */

function scaleData(s) {
  const scale = {};
  for (const [lvl, v] of Object.entries(s.scale)) scale[lvl] = s.type === "dice" ? { number: v[0], faces: v[1] } : { value: v };
  return { _id: foundry.utils.randomID(), type: "ScaleValue", title: s.title, configuration: { identifier: s.identifier, type: s.type, distance: { units: "ft" }, scale }, value: {} };
}
/** Updates (dot paths) that give a class/subclass item our scale values and remove blank-identifier ones. */
function scaleUpdates(item, scales) {
  const up = {};
  for (const adv of advList(item)) {
    if (adv.type === "ScaleValue" && !adv.configuration?.identifier) up[`system.advancement.-=${adv._id}`] = null;
  }
  for (const s of scales ?? []) {
    const have = advList(item).find(a => a.type === "ScaleValue" && a.configuration?.identifier === s.identifier);
    const data = scaleData(s);
    if (have) { data._id = have._id; up[`system.advancement.${have._id}.configuration`] = data.configuration; up[`system.advancement.${have._id}.title`] = s.title; }
    else up[`system.advancement.${data._id}`] = data;
  }
  return up;
}

/* ---------------------------------------------------------------- */
/*  Compendium                                                       */
/* ---------------------------------------------------------------- */

export async function buildPack() {
  const src = await sourceItems();
  let pack = game.packs.get(`world.${CLASS_PACK}`);
  if (!pack) pack = await foundry.documents.collections.CompendiumCollection.createCompendium({ label: "D&DF Classes — Automated", name: CLASS_PACK, type: "Item", package: "world" });
  if (pack.locked) await pack.configure({ locked: false });
  const old = await pack.getIndex();
  if (old.size) await Item.deleteDocuments([...old.keys()], { pack: pack.collection });

  const out = [];
  const uuid = id => `Compendium.world.${CLASS_PACK}.Item.${id}`;
  const folderData = [];
  for (const def of CLASSES) {
    const fam = familyOf(def, src);
    if (!fam) { notify(`${def.name} wasn't found in Dungeons & Devilfruits Expanded.`, "warn"); continue; }
    const keep = new Set([fam.cls._id, ...fam.subs.map(s => s._id), ...fam.grants.map(g => g.item._id)]);
    const fix = item => {
      const d = foundry.utils.deepClone(item);
      const adv = {};
      for (const a of advList(d)) {
        if (a.type === "ItemGrant" || a.type === "ItemChoice") {
          const refs = (a.type === "ItemGrant" ? a.configuration.items : a.configuration.pool) ?? [];
          const mapped = refs.map(r => ({ ...r, uuid: String(r.uuid).startsWith("Compendium.") ? r.uuid : (keep.has(idFromUuid(r.uuid)) ? uuid(idFromUuid(r.uuid)) : null) })).filter(r => r.uuid);
          if (!mapped.length) continue; // Universal Features now come from the module settings.
          if (a.type === "ItemGrant") a.configuration.items = mapped; else a.configuration.pool = mapped;
        }
        if (a.type === "ScaleValue" && !a.configuration?.identifier) continue;
        adv[a._id] = a;
      }
      d.system.advancement = adv;
      return d;
    };
    const cls = fix(fam.cls);
    for (const s of def.scales) { const sd = scaleData(s); cls.system.advancement[sd._id] = sd; }
    if (def.spellcasting) cls.system.spellcasting = foundry.utils.mergeObject(cls.system.spellcasting ?? {}, def.spellcasting);
    out.push(cls);
    for (const sub of fam.subs) {
      const s = fix(sub);
      for (const sc of def.subclassScales?.[s.system.identifier] ?? []) { const sd = scaleData(sc); s.system.advancement[sd._id] = sd; }
      out.push(s);
    }
    for (const g of fam.grants) {
      const key = classKey(g.item.name);
      out.push(key ? automate(g.item, key, CLASS_FEATURES[key], { featureType: { value: "class" } }) : foundry.utils.deepClone(g.item));
    }
    // Fighting style choices.
    for (const a of advList(fam.cls).filter(a => a.type === "ItemChoice")) for (const r of a.configuration?.pool ?? []) {
      const it = src.byId.get(idFromUuid(r.uuid));
      if (!it || out.some(o => o._id === it._id)) continue;
      const key = classKey(it.name);
      out.push(key ? automate(it, key, CLASS_FEATURES[key], { featureType: { value: "class", subtype: "fightingStyle" } }) : foundry.utils.deepClone(it));
    }
  }
  for (const d of out) { delete d.folder; d._stats = { ...(d._stats ?? {}), compendiumSource: null }; }
  await Item.createDocuments(out, { pack: pack.collection, keepId: true });
  await game.settings.set(MODULE, "builtVersion", buildStamp());
  notify(`Built "D&DF Classes — Automated" (${out.length} items).`);
  return pack;
}
export const buildStamp = () => `${game.modules.get(MODULE).version}:${AUTOMATION_VERSION}`;

/* ---------------------------------------------------------------- */
/*  Upgrading a sheet in place                                       */
/* ---------------------------------------------------------------- */

const findFeat = (actor, name, used) => {
  const n = norm(name), k = classKey(name);
  return actor.items.find(i => !used.has(i.id) && ["feat", "weapon"].includes(i.type) && (norm(i.name) === n || (k && classKey(i.name) === k)));
};

/** dnd5e shows a feature in a class's section when it records the advancement that granted it; write that link. */
async function linkFeature(actor, owner, item, level, sourceUuid, report) {
  const origin = item.getFlag("dnd5e", "advancementOrigin");
  const shownBefore = origin?.split(".")[0] === owner.id;
  const owned = advList(owner).find(a => a.type === "ItemGrant" && a.value?.added?.[item.id]);
  if (owned && origin === `${owner.id}.${owned._id}`) return;
  let adv = owned ?? advList(owner).find(a => a.type === "ItemGrant" && Number(a.level) === level);
  const up = {};
  if (!adv) {
    adv = { _id: foundry.utils.randomID(), type: "ItemGrant", level, title: "Features", configuration: { items: [], optional: false, spell: null }, value: { added: {} } };
    up[`system.advancement.${adv._id}`] = adv;
  }
  up[`system.advancement.${adv._id}.value.added.${item.id}`] = sourceUuid ?? item.uuid;
  await owner.update(up);
  const root = owner.type === "subclass" ? (owner.getFlag("dnd5e", "advancementRoot") ?? `${owner.id}.${adv._id}`) : `${owner.id}.${adv._id}`;
  await item.update({ "flags.dnd5e.advancementOrigin": `${owner.id}.${adv._id}`, "flags.dnd5e.advancementRoot": root });
  if (!shownBefore) report.linked.push(`${item.name} → ${owner.name}`);
}

/**
 * Earlier versions couldn't see a class's existing advancements, so every upgrade added another copy of each scale value and
 * another one-feature "Features" grant. Keep one scale per identifier, fold the extra grants back into the book's grant for
 * that level (or one grant per level), and drop links to features that are gone.
 */
async function cleanAdvancements(actor, owner, report) {
  const list = advList(owner);
  const up = {}, origins = new Map(), seenScale = new Set();
  let removed = 0;
  for (const a of list) {
    if (a.type !== "ScaleValue" || !a.configuration?.identifier) continue;
    if (seenScale.has(a.configuration.identifier)) { up[`system.advancement.-=${a._id}`] = null; removed++; }
    else seenScale.add(a.configuration.identifier);
  }
  const grants = list.filter(a => a.type === "ItemGrant");
  const added = new Map(grants.map(a => [a._id, { ...(a.value?.added ?? {}) }]));
  const keepFor = new Map(); // level → grant id that holds our links
  for (const a of grants) {
    const ours = !(a.configuration?.items ?? []).length;
    const lvl = Number(a.level);
    for (const [id, uuid] of Object.entries(a.value?.added ?? {})) {
      if (!actor.items.get(id)) { delete added.get(a._id)[id]; continue; }
      if (!ours) continue;
      const book = grants.find(g => Number(g.level) === lvl && (g.configuration?.items ?? []).length
        && (g.value?.added?.[id] || g.configuration.items.some(r => r.uuid === uuid)));
      const target = book?._id ?? keepFor.get(lvl) ?? a._id;
      if (!book && !keepFor.has(lvl)) keepFor.set(lvl, a._id);
      if (target !== a._id) { added.get(target)[id] = uuid; delete added.get(a._id)[id]; }
      origins.set(id, target);
    }
  }
  for (const a of grants) {
    const now = added.get(a._id), before = a.value?.added ?? {};
    const ours = !(a.configuration?.items ?? []).length;
    if (ours && !Object.keys(now).length) { up[`system.advancement.-=${a._id}`] = null; removed++; continue; }
    if (Object.keys(now).length !== Object.keys(before).length || Object.keys(now).some(k => !before[k])) {
      up[`system.advancement.${a._id}.value.-=added`] = null;
      up[`system.advancement.${a._id}.value.added`] = now;
    }
  }
  if (!Object.keys(up).length) return;
  // Remove first (a "-=" and a set of the same key in one update don't mix), then write the merged links.
  const dels = Object.fromEntries(Object.entries(up).filter(([k]) => k.includes(".-=")));
  const sets = Object.fromEntries(Object.entries(up).filter(([k]) => !k.includes(".-=")));
  if (Object.keys(dels).length) await owner.update(dels);
  if (Object.keys(sets).length) await owner.update(sets);
  for (const [id, advId] of origins) {
    const it = actor.items.get(id);
    if (!it || it.getFlag("dnd5e", "advancementOrigin") === `${owner.id}.${advId}`) continue;
    const root = owner.type === "subclass" ? (owner.getFlag("dnd5e", "advancementRoot") ?? `${owner.id}.${advId}`) : `${owner.id}.${advId}`;
    await it.update({ "flags.dnd5e.advancementOrigin": `${owner.id}.${advId}`, "flags.dnd5e.advancementRoot": root });
  }
  if (removed) report.notes.push(`Removed ${removed} duplicate advancement${removed === 1 ? "" : "s"} left by earlier upgrades from ${owner.name}.`);
}

/** Consumption targets that name an item (or point at a deleted one) are pointed at the item with that name. */
async function repairTargets(actor, item) {
  const up = {};
  for (const act of item.system.activities ?? []) {
    const targets = act.toObject().consumption?.targets ?? [];
    let changed = false;
    for (const t of targets) {
      if (t.type !== "itemUses" || !t.target || actor.items.get(t.target)) continue;
      const named = actor.items.find(i => norm(i.name) === norm(t.target));
      if (named) { t.target = named.id; changed = true; }
    }
    if (changed) up[`system.activities.${act.id}.consumption.targets`] = targets;
  }
  if (Object.keys(up).length) await item.update(up);
}

/** Effects that the old item had and the automation replaces (kept when the spec doesn't define any). */
function replacedEffects(item, spec) { return spec?.fx ? item.effects.map(e => e.name) : []; }

/**
 * Upgrade one actor's classes. Returns a report { created, updated, linked, removedEffects, notes }.
 */
export async function upgradeActor(actor) {
  const src = await sourceItems();
  const report = { actor: actor.name, created: [], updated: [], linked: [], removedEffects: [], notes: [] };
  const used = new Set();
  for (const def of CLASSES) {
    const cls = actor.items.find(i => i.type === "class" && (i.system.identifier === def.identifier || norm(i.name) === norm(def.name)));
    if (!cls) continue;
    const fam = familyOf(def, src);
    if (!fam) continue;
    const level = Number(cls.system.levels) || 1;
    // Class item: identifier, scale values, spellcasting, description.
    const cup = scaleUpdates(cls, def.scales);
    if (cls.system.identifier !== def.identifier) cup["system.identifier"] = def.identifier;
    if (def.spellcasting) for (const [k, v] of Object.entries(foundry.utils.flattenObject(def.spellcasting))) cup[`system.spellcasting.${k}`] = v;
    cup["system.description.value"] = fam.cls.system.description.value;
    cup[`flags.${MODULE}.version`] = AUTOMATION_VERSION;
    await cls.update(cup);
    const sub = actor.items.find(i => i.type === "subclass" && fam.subs.some(s => norm(s.name) === norm(i.name)));
    const subSrc = sub && fam.subs.find(s => norm(s.name) === norm(sub.name));
    if (sub) {
      const sup = scaleUpdates(sub, def.subclassScales?.[subSrc.system.identifier]);
      sup["system.classIdentifier"] = def.identifier;
      if (sub.system.identifier !== subSrc.system.identifier) sup["system.identifier"] = subSrc.system.identifier;
      sup["system.description.value"] = subSrc.system.description.value;
      await sub.update(sup);
    }
    // Features the book grants at this level.
    for (const g of fam.grants) {
      if (g.level > level) continue;
      const owner = g.ownerType === "class" ? cls : (sub && norm(g.owner.name) === norm(sub.name) ? sub : null);
      if (!owner) continue;
      const key = classKey(g.item.name);
      const spec = key ? CLASS_FEATURES[key] : null;
      const packUuid = `Compendium.world.${CLASS_PACK}.Item.${g.item._id}`;
      let item = findFeat(actor, g.item.name, used);
      if (!item) {
        const data = spec ? automate(g.item, key, spec, { actor, featureType: { value: "class" } }) : foundry.utils.deepClone(g.item);
        delete data._id; delete data.folder;
        data._stats = { compendiumSource: packUuid };
        [item] = await actor.createEmbeddedDocuments("Item", [data]);
        report.created.push(item.name);
      } else if (spec || item.system.description?.value !== g.item.system.description?.value) {
        const removed = replacedEffects(item, spec);
        const data = spec ? automate(item.toObject(), key, spec, { actor, textFrom: g.item, featureType: item.type === "feat" ? { value: "class", subtype: item.system.type?.subtype } : null })
          : { ...item.toObject(), system: { ...item.toObject().system, description: g.item.system.description } };
        if (spec?.fx && item.effects.size) await item.deleteEmbeddedDocuments("ActiveEffect", item.effects.map(e => e.id));
        const { effects, _id, ...rest } = data;
        await item.update(rest, { diff: false, recursive: false });
        if (spec?.fx) await item.createEmbeddedDocuments("ActiveEffect", effects, { keepId: true });
        report.updated.push(item.name);
        if (removed.length) report.removedEffects.push(`${item.name}: ${removed.join(", ")}`);
      }
      await repairTargets(actor, item);
      used.add(item.id);
      await linkFeature(actor, owner, item, g.level, packUuid, report);
    }
    await cleanAdvancements(actor, cls, report);
    if (sub) await cleanAdvancements(actor, sub, report);
    // Fighting styles picked from the Warrior's choice list (or added by hand).
    if (def.identifier === "warrior" || def.identifier === "marksman") {
      for (const it of actor.items.filter(i => i.type === "feat" && FIGHTING_STYLES.includes(classKey(i.name)) && !used.has(i.id))) {
        const key = classKey(it.name), spec = CLASS_FEATURES[key];
        const srcIt = src.all.find(s => norm(s.name) === norm(it.name));
        const removed = replacedEffects(it, spec);
        const data = automate(it.toObject(), key, spec, { actor, textFrom: srcIt, featureType: { value: "class", subtype: "fightingStyle" } });
        if (spec.fx && it.effects.size) await it.deleteEmbeddedDocuments("ActiveEffect", it.effects.map(e => e.id));
        const { effects, _id, ...rest } = data;
        await it.update(rest, { diff: false, recursive: false });
        if (spec.fx) await it.createEmbeddedDocuments("ActiveEffect", effects, { keepId: true });
        if (removed.length) report.removedEffects.push(`${it.name}: ${removed.join(", ")}`);
        report.updated.push(it.name);
        used.add(it.id);
        await linkFeature(actor, cls, it, 1, srcIt ? `Compendium.world.${CLASS_PACK}.Item.${srcIt._id}` : null, report);
      }
    }
  }
  for (const it of actor.items) if (it.flags?.[MODULE]?.targets) await resolvePending(it);
  const notProf = actor.items.filter(i => i.type === "weapon" && i._source.system.proficient === 0 && proficientWith(actor, i)).map(i => i.name);
  if (notProf.length) report.notes.push(`${notProf.join(", ")} ${notProf.length > 1 ? "are" : "is"} set to Not Proficient on the item, but this character is proficient, so attacks lose the proficiency bonus. Set Proficiency to Automatic on the weapon's Details tab.`);
  await fixSturdyBuild(actor, report);
  // AC set outright (Flat AC, or an effect overriding the AC value) drops bonuses such as Mariner or Fiendish Skin.
  const acOverrides = actor.items.filter(i => !i.flags?.[MODULE]?.key).flatMap(i => [...i.effects].filter(e => e.transfer && !e.disabled
    && e.changes.some(c => /^system\.attributes\.ac\.(value|flat)$/.test(c.key) && c.mode === CONST.ACTIVE_EFFECT_MODES.OVERRIDE)).map(() => i.name));
  if (actor.system.attributes.ac.calc === "flat" || acOverrides.length) report.notes.push(`AC is set outright (${[actor.system.attributes.ac.calc === "flat" ? "Flat AC" : null, ...new Set(acOverrides)].filter(Boolean).join(", ")}), so AC bonuses from features such as Mariner won't add. Use an armor-class formula instead.`);
  await actor.setFlag(MODULE, "upgraded", AUTOMATION_VERSION);
  Hooks.callAll(`${MODULE}.upgraded`, actor, report);
  return report;
}

/** Characters with one of the automated classes. */
export const upgradable = () => game.actors.filter(a => a.type === "character" && a.items.some(i => i.type === "class" && CLASSES.some(d => d.identifier === i.system.identifier || norm(d.name) === norm(i.name))));

export function reportHtml(r) {
  const li = (label, list) => list.length ? `<p><b>${label}:</b> ${list.map(esc).join(", ")}</p>` : "";
  return `<h3>${esc(r.actor)}</h3>${li("Added (missing)", r.created)}${li("Automated", r.updated)}${li("Moved to their class section", r.linked)}${li("Replaced effects", r.removedEffects)}${li("Notes", r.notes)}`;
}

/** Fill "@feature:Name" consumption targets on items added later (drag from the compendium, level up). */
export async function resolvePending(item) {
  const pending = item.flags?.[MODULE]?.targets;
  const actor = item.actor;
  if (!pending || !actor) return;
  const up = {};
  // Saved as { "actId.index": name }, which Foundry expands to { actId: { index: name } }.
  for (const [path, name] of Object.entries(foundry.utils.flattenObject(pending))) {
    const [actId, idx] = path.split(".");
    if (typeof name !== "string" || idx === undefined) continue;
    const target = actor.items.find(x => x.type === "feat" && norm(x.name) === norm(name));
    const act = item.system.activities.get(actId);
    if (!target || !act) continue;
    const t = act.consumption.targets[Number(idx)];
    if (t && t.target !== target.id) {
      const targets = act.toObject().consumption.targets;
      targets[Number(idx)].target = target.id;
      up[`system.activities.${actId}.consumption.targets`] = targets;
    }
  }
  if (Object.keys(up).length) await item.update(up);
}

export { UNIVERSAL };

/**
 * Sturdy Build (species): "When not wearing armor, your AC is 13 + your Constitution modifier." Sheets often set this with an
 * effect that overwrites the AC value (sometimes with bonuses typed in) plus Flat AC, which throws away every AC bonus
 * (Mariner, Defensive weapons, shields). Replace it with an armor-class formula that bonuses add to.
 */
const STURDY_FORMULA = "13 + @abilities.con.mod";
async function fixSturdyBuild(actor, report) {
  const item = actor.items.find(i => i.type === "feat" && norm(i.name) === "sturdy build");
  if (!item) return;
  const wanted = passive("Sturdy Build", [C("system.attributes.ac.calc", "override", "custom"), C("system.attributes.ac.formula", "override", STURDY_FORMULA)],
    { when: "noArmor", desc: "When not wearing armor, your AC is 13 + your Constitution modifier." });
  const ok = item.effects.size === 1 && item.effects.contents[0].changes.some(c => c.key === "system.attributes.ac.formula" && c.value === STURDY_FORMULA);
  if (!ok) {
    const old = item.effects.contents.flatMap(e => e.changes.map(c => `${c.key} = ${c.value}`));
    if (item.effects.size) await item.deleteEmbeddedDocuments("ActiveEffect", item.effects.map(e => e.id));
    await item.createEmbeddedDocuments("ActiveEffect", [wanted]);
    report.updated.push("Sturdy Build");
    report.notes.push(`Sturdy Build now sets AC to 13 + CON when not wearing armor, so bonuses stack on it${old.length ? ` (was: ${old.join("; ")})` : ""}.`);
  }
  // Flat AC with no value was only there for the old effect; the normal calculation applies when wearing armor.
  const ac = actor._source.system.attributes.ac;
  if (ac.calc === "flat" && (ac.flat === null || ac.flat === undefined || ac.flat === "")) {
    await actor.update({ "system.attributes.ac.calc": "default", "system.attributes.ac.formula": "" });
    report.notes.push("AC calculation changed from Flat to Equipped Armor (the default), so AC bonuses apply.");
  }
}
