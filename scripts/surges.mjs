/*
 * Spirit Surges: the GM awards a rarity, the player picks one Spiritual Advancement they qualify for, and it is added to
 * their sheet with the book text. Eligibility: rarity (Amateur Haki for Common), prerequisites (linked advancements and
 * Qualities of a King owned, character level, Devil Fruit type), Haki tiers (Tier 2 needs 4 of that color, Tier 3 needs 6;
 * Amateur doesn't count) and "can be chosen multiple times".
 */
import { MODULE, EXP_PACK, notify, esc, norm, formDialog, selectField, chat, gm, registerOp, activeGM, isPlayerCharacter, playerOf } from "./common.mjs";

export const RARITIES = [
  { value: "common", label: "Common (Amateur Haki)" }, { value: "uncommon", label: "Uncommon" }, { value: "rare", label: "Rare" },
  { value: "veryRare", label: "Very Rare" }, { value: "legendary", label: "Legendary" }
];
/** Rarity order: a surge of a rarity lets you take an advancement of that rarity or lower. */
const RANK = { common: 0, uncommon: 1, rare: 2, veryRare: 3, legendary: 4 };
// Amateur Haki is the Common tier; "rarity equals your Devil Fruit's" (Evolutions) starts at Uncommon.
const rankOf = c => (c.category === "amateur" ? 0 : c.rarity === "variable" ? 1 : RANK[c.rarity] ?? 0);
const RARITY_NAME = { common: "Common", uncommon: "Uncommon", rare: "Rare", veryRare: "Very Rare", legendary: "Legendary", variable: "Rarity of your Devil Fruit" };
const RARITY_WORD = { common: "common", uncommon: "uncommon", rare: "rare", "very rare": "veryRare", legendary: "legendary" };
const FRUITS = [{ value: "", label: "None" }, { value: "paramecia", label: "Paramecia" }, { value: "zoan", label: "Zoan" }, { value: "logia", label: "Logia" }];
const strip = h => String(h ?? "").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
const plain = s => strip(s).replace(/@UUID\[[^\]]*\]\{([^}]*)\}/g, "$1");
/** The book text, enriched; cross-references Foundry can't open (ids inside the D&DF adventure) become plain text. */
const bookText = item => String(item.system.description.value ?? "").replace(/@UUID\[([^\]]+)\]\{([^}]*)\}/g,
  (m, id, label) => (fromUuidSync(id, { relative: item, strict: false }) ? m : label));
async function bookHtml(item) {
  return foundry.applications.ux.TextEditor.implementation.enrichHTML(bookText(item), { relativeTo: item });
}

let CATALOG = null;
/** Parse the "Expanded Spiritual Advancements" items into { item, category, color, rarity, tier, prereq, multi }. */
export async function catalog() {
  if (CATALOG) return CATALOG;
  const pack = game.packs.get(EXP_PACK);
  const docs = pack ? await pack.getDocuments() : [];
  const adv = docs.find(d => d.name === "Expanded Spiritual Advancements");
  if (!adv) throw new Error("Couldn't find \"Expanded Spiritual Advancements\" in Dungeons & Devilfruits Expanded.");
  const byId = new Map([...adv.items].map(i => [i.id, i]));
  CATALOG = [];
  for (const item of adv.items) {
    if (item.system.type?.value === "monster" || item.type !== "feat") continue;
    const html = item.system.description.value ?? "";
    const text = strip(html);
    const head = text.match(/^(Amateur|Armament|Observation|King[’']s|Devil Fruit|Standard) (?:Haki )?Advancement,\s*(Common|Uncommon|Rare|Very Rare|Legendary|Rarity[^—@]*)/i);
    if (!head) continue;
    const category = head[1].toLowerCase().replace(/[’']/g, "").replace("kings", "king");
    const rarityText = head[2].toLowerCase().trim();
    const tier = Number(text.match(/\{Tier (\d)\}/)?.[1]) || 0;
    const preM = text.match(/Prerequisites?\s*:\s*(.*?)(?=\s(?:You|Your|Through|Being|By|When|If|As|With|Harnessing|Gain|Learn|Double|Add)\b)/);
    const prereqText = preM?.[1] ?? "";
    const links = [...prereqText.matchAll(/@UUID\[Item\.([^\]]+)\]\{([^}]+)\}/g)].map(m => byId.get(m[1])?.name ?? m[2]);
    const anyOf = /\bor\b/.test(prereqText.replace(/@UUID\[[^\]]*\]\{[^}]*\}/g, "X")) && links.length > 1;
    const lvl = prereqText.match(/Character level (\d+)\s*-\s*(\d+)/i);
    const fruit = /Devil Fruit/i.test(head[1]) ? ["paramecia", "zoan", "logia"].filter(f => new RegExp(f, "i").test(prereqText)) : [];
    CATALOG.push({
      item, name: item.name, category, color: ["armament", "observation", "king"].includes(category) ? category : null,
      rarity: RARITY_WORD[rarityText] ?? (category === "amateur" ? "common" : "variable"), tier,
      links, anyOf, levelRange: lvl ? [Number(lvl[1]), Number(lvl[2])] : null, fruit, nonHito: /Non-Hito/i.test(prereqText),
      fruitRarity: /Uncommon, Rare, or Very Rare/i.test(prereqText), spellcaster: /Spellcaster/i.test(prereqText),
      prereqText: plain(prereqText), multi: /chosen multiple times/i.test(text)
    });
  }
  return CATALOG;
}

const owns = (actor, name) => actor.items.some(i => norm(i.name) === norm(name));
/** Count of an actor's advancements of each Haki color (Amateur doesn't count). */
async function hakiCounts(actor) {
  const cat = await catalog();
  const counts = { armament: 0, observation: 0, king: 0 };
  for (const i of actor.items) {
    const e = cat.find(c => norm(c.name) === norm(i.name));
    if (e?.color) counts[e.color]++;
  }
  return counts;
}
export function fruitTypeOf(actor) {
  const set = actor.getFlag(MODULE, "fruitType");
  if (set !== undefined) return set;
  for (const i of actor.items) {
    const dfa = i.flags?.["devil-fruit-automation"];
    if (i.type !== "feat" || i.system.type?.value === "class" || i.flags?.[MODULE] || !(/no mi|devil fruit|\bfruit\b/i.test(i.name) || (dfa?.fruit && !dfa.linked))) continue;
    // The first fruit type the name or text mentions.
    const t = (i.name + " " + strip(i.system.description?.value)).toLowerCase();
    const hits = ["logia", "zoan", "paramecia"].map(f => [f, t.indexOf(f)]).filter(([, n]) => n >= 0).sort((a, b) => a[1] - b[1]);
    if (hits.length) return hits[0][0];
  }
  return "";
}

/** The advancements this actor may take with a surge of this rarity (that rarity or lower). */
export async function eligible(actor, rarity, { haki } = {}) {
  const cat = await catalog();
  const counts = await hakiCounts(actor);
  const level = Number(actor.system.details.level) || 1;
  const fruit = fruitTypeOf(actor);
  const casts = actor.items.some(i => i.type === "spell") || Object.values(actor.system.spells ?? {}).some(s => s.max > 0);
  // Ahead of the Curve (Marksman 3rd level): once, an Uncommon or Rare surge can take an Observation Haki advancement one rarity higher (up to Very Rare).
  const ahead = actor.items.find(i => norm(i.name) === "ahead of the curve");
  const boost = ahead && !ahead.getFlag(MODULE, "used") && !haki && ["uncommon", "rare"].includes(rarity) ? RANK[rarity] + 1 : -1;
  const list = cat.filter(c => {
    if (haki && !c.color) return false;
    const r = rankOf(c);
    if (r > (RANK[rarity] ?? 0) && !(c.color === "observation" && r === boost)) return false;
    if (!c.multi && owns(actor, c.name)) return false;
    if (c.levelRange && (level < c.levelRange[0] || level > c.levelRange[1])) return false;
    if (c.links.length && !(c.anyOf ? c.links.some(n => owns(actor, n)) : c.links.every(n => owns(actor, n)))) return false;
    if (c.category === "devil fruit" && !fruit) return false;
    if (c.fruit.length && !c.fruit.includes(fruit)) return false;
    if (c.spellcaster && !casts) return false;
    if (c.color && c.tier >= 2 && counts[c.color] < (c.tier === 2 ? 4 : 6)) return false;
    return true;
  }).map(c => (rankOf(c) > (RANK[rarity] ?? 0) ? { ...c, boosted: true } : c));
  // Ascended Awareness: Observation Haki first; another color only once every Very Rare or lower Observation advancement is taken.
  if (haki) { const own = list.filter(c => c.color === haki); return own.length ? own : list; }
  return list;
}

/* ---------------------------------------------------------------- */
/*  Player side                                                      */
/* ---------------------------------------------------------------- */

const CATEGORY_LABEL = { amateur: "Amateur Haki", armament: "Armament Haki", observation: "Observation Haki", king: "King's Haki", "devil fruit": "Devil Fruit", standard: "Standard" };

/** Show the picker to this user; returns the chosen advancement's name (or null). */
export async function pickSurge(actorUuid, rarity, { haki, source } = {}) {
  const actor = await fromUuid(actorUuid);
  if (!actor) return null;
  const list = await eligible(actor, rarity, { haki });
  const label = RARITIES.find(r => r.value === rarity)?.label ?? rarity;
  if (!list.length) { notify(`${actor.name} has no Spiritual Advancement of ${label} rarity or lower that they qualify for.`, "warn"); return null; }
  const descs = new Map(await Promise.all(list.map(async c => [c.item.id, await bookHtml(c.item)])));
  const groups = {};
  for (const c of list) (groups[c.category] ??= []).push(c);
  const counts = await hakiCounts(actor);
  const rows = Object.entries(groups).map(([cat, cs]) => `<fieldset><legend>${esc(CATEGORY_LABEL[cat] ?? cat)}${counts[cat] !== undefined ? ` — you have ${counts[cat]}` : ""}</legend>
    ${cs.sort((a, b) => rankOf(b) - rankOf(a) || a.tier - b.tier || a.name.localeCompare(b.name)).map(c => `<div class="ddfc-surge-row"><label class="ddfc-surge"><input type="radio" name="pick" value="${esc(c.item.id)}">
      <span><b>${esc(c.name)}</b> <span class="ddfc-rarity ddfc-r-${c.category === "amateur" ? "common" : c.rarity}">${esc(c.category === "amateur" ? "Common" : RARITY_NAME[c.rarity] ?? c.rarity)}</span>${c.tier ? ` <i>Tier ${c.tier}</i>` : ""}${c.multi ? " <i>(repeatable)</i>" : ""}${c.boosted ? " <i>(Ahead of the Curve: one rarity higher, once)</i>" : ""}
      ${c.prereqText ? `<br><small>Prerequisite: ${esc(c.prereqText)}</small>` : ""}</span></label>
      <details class="ddfc-surge-desc"><summary>Description</summary>${descs.get(c.item.id)}</details></div>`).join("")}</fieldset>`).join("");
  const r = await formDialog(`${source ?? "Spirit Surge"} — ${actor.name} (${label})`, `<p>Choose one ${haki ? "Haki advancement" : "Spiritual Advancement"} of ${esc(label)} rarity or lower.</p><div class="ddfc-scroll">${rows}</div>`, {
    ok: "Take it", width: 680, validate: d => (d.pick ? "" : "Choose an advancement.")
  });
  const pick = list.find(c => c.item.id === r?.pick);
  if (!pick) return null;
  if (pick.boosted) await actor.items.find(i => norm(i.name) === "ahead of the curve")?.setFlag(MODULE, "used", pick.name);
  return grantSurge(actor, pick, rarity);
}

async function grantSurge(actor, c, rarity) {
  const data = c.item.toObject();
  delete data._id;
  data.system.description.value = bookText(c.item);
  data.system.type = { value: "feat", subtype: "" };
  data._stats = { ...(data._stats ?? {}), compendiumSource: c.item.uuid };
  data.flags = { ...(data.flags ?? {}), [MODULE]: { surge: { rarity, takenAt: actor.system.details.level } } };
  await actor.createEmbeddedDocuments("Item", [data]);
  const own = c.category === "amateur" ? "Common" : RARITY_NAME[c.rarity] ?? c.rarity;
  const surge = RARITIES.find(r => r.value === rarity)?.label ?? rarity;
  const desc = await bookHtml(c.item);
  chat(actor, "Spirit Surge", `<p>${esc(actor.name)} gains <b>${esc(c.name)}</b> (${esc(own)}) from a ${esc(surge)} Spirit Surge.</p><details class="ddfc-surge-desc" open><summary>Description</summary>${desc}</details>`);
  return c.name;
}

/* ---------------------------------------------------------------- */
/*  GM side                                                          */
/* ---------------------------------------------------------------- */

let socket = null;
export function registerSurgeSocket(s) { socket = s; s?.register("ddfcPickSurge", pickSurge); }
const ownerOf = actor => playerOf(actor);

export async function awardSurge() {
  if (!game.user.isGM) return notify("Only the GM awards Spirit Surges.", "warn");
  const pcs = game.actors.filter(isPlayerCharacter).sort((a, b) => a.name.localeCompare(b.name));
  if (!pcs.length) return notify("No characters found (character sheets with a class, an owner or an assigned player).", "warn");
  const r = await formDialog("Award a Spirit Surge", `
    <div class="ddfc-scroll">${pcs.map(a => `<div class="form-group"><label class="ddfc-check"><input type="checkbox" name="who" value="${a.id}"> ${esc(a.name)} <small>(${esc(playerOf(a)?.name ?? "you pick")})</small></label>
      <select name="fruit-${a.id}" title="Devil Fruit type (for Devil Fruit advancements)">${FRUITS.map(f => `<option value="${f.value}" ${fruitTypeOf(a) === f.value ? "selected" : ""}>${f.label}</option>`).join("")}</select></div>`).join("")}</div>
    ${selectField("rarity", "Rarity", RARITIES, "uncommon")}
    <p class="hint">Each player gets a list of the advancements they qualify for at this rarity or lower. If they aren't online, you pick for them.</p>`, {
    ok: "Award", width: 480, validate: d => (d.who?.length ? "" : "Choose at least one character.")
  });
  if (!r) return;
  for (const id of r.who) {
    const a = game.actors.get(id);
    if ((r[`fruit-${id}`] ?? "") !== fruitTypeOf(a)) await a.setFlag(MODULE, "fruitType", r[`fruit-${id}`] ?? "");
    const user = ownerOf(a);
    const run = user && socket ? socket.executeAsUser("ddfcPickSurge", user.id, a.uuid, r.rarity) : pickSurge(a.uuid, r.rarity);
    run.then(name => notify(name ? `${a.name} took ${name}.` : `${a.name} didn't pick a Spirit Surge.`)).catch(err => console.error(MODULE, err));
  }
}
