/*
 * Spell lists: spells are looked up by name in your world items first (including anything you imported yourself, e.g. with
 * Plutonium), then the dnd5e and Yaisoula compendiums, then any other spell compendium.
 */
import { MODULE, notify, esc, norm, classLevel, subclassOf, formDialog } from "./common.mjs";
import { PRIEST_SPELLS, DOMAIN_SPELLS, MARKSMAN_SPELLS } from "./specs.mjs";

const PRIORITY = ["dnd5e.spells", "yaisoulas-book-of-spells.yaisoulas-book-of-spells", "dnd5e.spells24"];
let INDEX = null;
const key = n => norm(String(n).replace(/\(ritual\)/i, "")).replace(/'/g, "");

async function buildIndex() {
  const map = new Map();
  const put = (n, uuid, rank) => { const k = key(n); const cur = map.get(k); if (!cur || rank < cur.rank) map.set(k, { uuid, rank }); };
  for (const i of game.items) if (i.type === "spell") put(i.name, i.uuid, 0);
  const packs = game.packs.filter(p => p.documentName === "Item");
  for (const p of packs) {
    const pr = PRIORITY.indexOf(p.collection);
    const rank = pr >= 0 ? 1 + pr : (p.metadata.packageName === "chris-premades" ? 50 : 10);
    try {
      const idx = await p.getIndex({ fields: ["type"] });
      for (const e of idx) if (e.type === "spell") put(e.name, e.uuid, rank);
    } catch { /* unreadable pack */ }
  }
  return map;
}
export async function findSpell(name) {
  INDEX ??= await buildIndex();
  const hit = INDEX.get(key(name));
  return hit ? fromUuid(hit.uuid) : null;
}
export const resetSpellIndex = () => { INDEX = null; };

const ownedSpell = (actor, name) => actor.items.find(i => i.type === "spell" && key(i.name) === key(name));

async function addSpell(actor, name, { sourceItem, prepared }) {
  const doc = await findSpell(name);
  if (!doc) return null;
  const data = doc.toObject();
  delete data._id;
  data.system.sourceItem = sourceItem;
  data.system.method = "spell";
  data.system.prepared = prepared;
  data._stats = { ...(data._stats ?? {}), compendiumSource: doc.uuid };
  data.flags = { ...(data.flags ?? {}), [MODULE]: { spellList: sourceItem } };
  const [it] = await actor.createEmbeddedDocuments("Item", [data]);
  return it;
}

/** Highest spell level with slots for a full caster of this level. */
const maxLevelFor = L => Math.min(9, Math.ceil(L / 2));

/** Domain holy powers: always prepared from the levels in the domain table. */
export async function syncDomainSpells(actor) {
  const L = classLevel(actor, "priest");
  if (!L) return [];
  const added = [], missing = [];
  for (const [id, table] of Object.entries(DOMAIN_SPELLS)) {
    if (!subclassOf(actor, id)) continue;
    for (const [lvl, names] of Object.entries(table)) {
      if (Number(lvl) > L) continue;
      for (const n of names) {
        const have = ownedSpell(actor, n);
        if (have) {
          if (have.system.prepared !== 2 || have.system.sourceItem !== `subclass:${id}`) await have.update({ "system.prepared": 2, "system.sourceItem": `subclass:${id}`, "system.method": "spell" });
          continue;
        }
        const it = await addSpell(actor, n, { sourceItem: `subclass:${id}`, prepared: 2 });
        (it ? added : missing).push(n);
      }
    }
  }
  if (missing.length) notify(`Couldn't find these domain spells in your world or compendiums: ${missing.join(", ")}.`, "warn");
  return added;
}

/** Choose Priest holy powers from the book's Priest list (cantrips known and prepared count shown). */
export async function choosePriestSpells(actor) {
  const L = classLevel(actor, "priest");
  if (!L) return notify("Only a priest can use the Priest spell list.", "warn");
  const max = maxLevelFor(L);
  const prepMax = Math.max(1, (actor.system.abilities.wis?.mod ?? 0) + L);
  const cantripMax = Number(actor.getRollData().scale?.priest?.cantrips?.value ?? actor.getRollData().scale?.priest?.cantrips) || (L >= 10 ? 5 : L >= 4 ? 4 : 3);
  INDEX = null;
  const rows = [];
  for (let lvl = 0; lvl <= max; lvl++) {
    const opts = [];
    for (const n of PRIEST_SPELLS[lvl] ?? []) {
      const have = ownedSpell(actor, n);
      const found = have || await findSpell(n);
      const always = have?.system.prepared === 2;
      opts.push(`<label class="ddfc-check ${found ? "" : "ddfc-missing"}"><input type="checkbox" ${always ? "" : `name="s${lvl}"`} value="${esc(n)}" ${have && (have.system.prepared >= 1 || lvl === 0) ? "checked" : ""} ${!found || always ? "disabled" : ""}>
        ${esc(n)}${always ? " (always prepared)" : ""}${found ? "" : " — not found"}</label>`);
    }
    rows.push(`<fieldset class="ddfc-spells"><legend>${lvl ? `Level ${lvl}` : `Natural Abilities (cantrips) — know ${cantripMax}`}</legend>${opts.join("")}</fieldset>`);
  }
  const count = (d, from) => Object.entries(d).filter(([k]) => k.startsWith("s") && Number(k.slice(1)) >= from).reduce((n, [, v]) => n + (v?.length ?? 0), 0);
  const r = await formDialog("Priest Holy Powers", `<p>Prepare up to <b>${prepMax}</b> holy powers of 1st to ${max}${max === 1 ? "st" : max === 2 ? "nd" : max === 3 ? "rd" : "th"} level (Wisdom modifier + priest level). Domain holy powers don't count.</p>
    <div class="ddfc-scroll">${rows.join("")}</div>`, {
    ok: "Save", width: 560,
    validate: d => (count({ s0: d.s0 }, 0) > cantripMax ? `You know ${cantripMax} natural abilities (cantrips).` : count(d, 1) > prepMax ? `You can prepare ${prepMax} holy powers.` : "")
  });
  if (!r) return;
  const want = new Map();
  for (let lvl = 0; lvl <= max; lvl++) for (const n of r[`s${lvl}`] ?? []) want.set(key(n), n);
  // Unprepare / remove priest-list spells that were unticked (cantrips are removed, leveled spells unprepared).
  for (const s of actor.items.filter(i => i.type === "spell" && i.system.sourceItem === "class:priest" && i.system.prepared !== 2)) {
    if (want.has(key(s.name))) { if (s.system.prepared !== 1 && s.system.level > 0) await s.update({ "system.prepared": 1 }); continue; }
    if (PRIEST_SPELLS[s.system.level]?.some(n => key(n) === key(s.name))) {
      if (s.system.level === 0) await s.delete(); else if (s.system.prepared !== 0) await s.update({ "system.prepared": 0 });
    }
  }
  const missing = [];
  for (const [k, n] of want) {
    const have = ownedSpell(actor, n);
    if (have) { if (have.system.prepared === 0) await have.update({ "system.prepared": 1, "system.sourceItem": have.system.sourceItem || "class:priest" }); continue; }
    if (!await addSpell(actor, n, { sourceItem: "class:priest", prepared: 1 })) missing.push(n);
  }
  if (missing.length) notify(`Not found: ${missing.join(", ")}.`, "warn");
  else notify("Holy powers updated.");
}

/** Highest tactic level for a half caster (Marksman) of this level. */
const halfMaxLevel = L => (L < 2 ? 0 : L < 5 ? 1 : L < 9 ? 2 : L < 13 ? 3 : L < 17 ? 4 : 5);

/** Choose Marksman tactics (known spells) from the Marksman Spell List, up to the Tactics Known for the level. */
export async function chooseMarksmanTactics(actor) {
  const L = classLevel(actor, "marksman");
  if (L < 2) return notify("Marksmen learn tactics from 2nd level.", "warn");
  const max = halfMaxLevel(L);
  const sd = actor.getRollData().scale?.marksman?.tactics;
  const known = Number(sd?.value ?? sd) || [0, 0, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11][L];
  INDEX = null;
  const rows = [];
  for (let lvl = 1; lvl <= max; lvl++) {
    const opts = [];
    for (const n of MARKSMAN_SPELLS[lvl] ?? []) {
      const have = ownedSpell(actor, n);
      const found = have || await findSpell(n);
      opts.push(`<label class="ddfc-check ${found ? "" : "ddfc-missing"}"><input type="checkbox" name="s${lvl}" value="${esc(n)}" ${have ? "checked" : ""} ${found ? "" : "disabled"}>
        ${esc(n)}${found ? "" : " — not found"}</label>`);
    }
    rows.push(`<fieldset class="ddfc-spells"><legend>Level ${lvl}</legend>${opts.join("")}</fieldset>`);
  }
  const count = d => Object.entries(d).filter(([k]) => /^s\d$/.test(k)).reduce((n, [, v]) => n + (v?.length ?? 0), 0);
  const r = await formDialog("Marksman Tactics", `<p>Know up to <b>${known}</b> tactics of 1st to ${max}${max === 1 ? "st" : max === 2 ? "nd" : max === 3 ? "rd" : "th"} level (Tactics Known for a level ${L} marksman). Wisdom is your tactic ability.</p>
    <div class="ddfc-scroll">${rows.join("")}</div>`, {
    ok: "Save", width: 560, validate: d => (count(d) > known ? `You know ${known} tactics.` : "")
  });
  if (!r) return;
  const want = new Map();
  for (let lvl = 1; lvl <= max; lvl++) for (const n of r[`s${lvl}`] ?? []) want.set(key(n), n);
  // Known spells: unticked tactics from this list are forgotten (removed).
  for (const s of actor.items.filter(i => i.type === "spell" && i.system.sourceItem === "class:marksman")) {
    if (!want.has(key(s.name))) await s.delete();
  }
  const missing = [];
  for (const [, n] of want) {
    const have = ownedSpell(actor, n);
    if (have) { if (have.system.sourceItem !== "class:marksman") await have.update({ "system.sourceItem": "class:marksman", "system.method": "spell", "system.prepared": 1 }); continue; }
    if (!await addSpell(actor, n, { sourceItem: "class:marksman", prepared: 1 })) missing.push(n);
  }
  if (missing.length) notify(`Not found: ${missing.join(", ")}.`, "warn");
  else notify("Tactics updated.");
}
