/*
 * Universal Features & Special Reactions: toggled per world in Module Settings → "Universal Features". The GM's client adds
 * the enabled ones to every player character (with the book text and automation) and removes the ones it added when they
 * are turned off. Features players added by hand are automated in place and never removed.
 */
import { MODULE, EXP_PACK, notify, esc, norm, isResponsibleGM, formDialog, isPlayerCharacter } from "./common.mjs";
import { UNIVERSAL, EXTRA_REACTIONS } from "./specs.mjs";
import { automate, sourceItems, AUTOMATION_VERSION } from "./classes.mjs";

const GROUPS = { universal: "Universal Features", reactions: "Special Reactions" };
const key = n => norm(n).replace(/'/g, "");

export function enabledMap() {
  const saved = game.settings.get(MODULE, "universal") ?? {};
  const out = {};
  for (const [k, spec] of Object.entries(UNIVERSAL)) out[k] = saved[k] ?? spec.default;
  for (const n of EXTRA_REACTIONS) out[`extra:${n}`] = saved[`extra:${n}`] ?? false;
  return out;
}

export async function openUniversalMenu() {
  if (!game.user.isGM) return;
  const on = enabledMap();
  const src = await sourceItems().catch(() => null);
  const have = n => !src || src.universal.some(i => key(i.name) === key(n));
  const row = (id, label) => `<label class="ddfc-check ${have(label) ? "" : "ddfc-missing"}"><input type="checkbox" name="on" value="${esc(id)}" ${on[id] ? "checked" : ""}> ${esc(label)}${have(label) ? "" : " — not in D&DF Expanded"}</label>`;
  const groups = Object.entries(GROUPS).map(([g, title]) => `<fieldset><legend>${title}</legend>${Object.entries(UNIVERSAL).filter(([, s]) => s.group === g).map(([k, s]) => row(k, s.label)).join("")}</fieldset>`).join("");
  const extras = `<fieldset><legend>Extra Special Reactions (D&DF Expanded, text only)</legend>${EXTRA_REACTIONS.map(n => row(`extra:${n}`, n)).join("")}</fieldset>`;
  const r = await formDialog("Universal Features", `<p>Enabled features are added to every player character; turning one off removes the copies this module added.</p>
    <div class="ddfc-scroll">${groups}${extras}</div>
    <label class="ddfc-check"><input type="checkbox" name="sync" value="1" ${game.settings.get(MODULE, "universalAutoSync") ? "checked" : ""}> Keep player characters in sync automatically</label>`, { ok: "Save and apply", width: 520 });
  if (!r) return;
  const chosen = new Set(r.on ?? []);
  const next = Object.fromEntries(Object.keys(on).map(k => [k, chosen.has(k)]));
  await game.settings.set(MODULE, "universal", next);
  await game.settings.set(MODULE, "universalAutoSync", !!r.sync?.length);
  const n = await syncAll();
  notify(`Universal features applied to ${n} character${n === 1 ? "" : "s"}.`);
}

/** A settings-menu entry needs an Application class; this one just opens the dialog. */
export class UniversalMenu extends foundry.applications.api.ApplicationV2 {
  async render() { openUniversalMenu(); return this; }
}

const targets = () => game.actors.filter(isPlayerCharacter);

export async function syncAll() {
  let n = 0;
  for (const a of targets()) if (await syncActor(a)) n++;
  return n;
}

/** Add enabled universal features, automate hand-added copies, remove module-added copies of disabled ones. */
export async function syncActor(actor) {
  const src = await sourceItems().catch(() => null);
  if (!src) return false;
  const on = enabledMap();
  const create = [], remove = [];
  let changed = false;
  const wanted = [...Object.entries(UNIVERSAL).map(([k, s]) => ({ id: k, name: s.label, spec: s, key: k })),
    ...EXTRA_REACTIONS.map(n => ({ id: `extra:${n}`, name: n, spec: null }))];
  for (const w of wanted) {
    const srcItem = src.universal.find(i => key(i.name) === key(w.name)) ?? src.universal.find(i => key(i.name).startsWith(key(w.name).split(" (")[0]));
    const owned = actor.items.filter(i => i.type === "feat" && i.system.type?.value !== "class" && !i.flags?.dnd5e?.advancementOrigin && (key(i.name) === key(w.name) || (srcItem && key(i.name) === key(srcItem.name)) || i.flags?.[MODULE]?.universal === w.id));
    if (!on[w.id]) {
      remove.push(...owned.filter(i => i.flags?.[MODULE]?.universal === w.id).map(i => i.id));
      continue;
    }
    if (!srcItem) continue;
    if (!owned.length) {
      const data = w.spec ? automate(srcItem, w.key, w.spec, { actor }) : foundry.utils.deepClone(srcItem);
      delete data._id; delete data.folder;
      data.flags = { ...(data.flags ?? {}), [MODULE]: { ...(data.flags?.[MODULE] ?? {}), universal: w.id } };
      data._stats = { compendiumSource: null };
      if (actor.items.some(i => i.system.type?.value === "class" && key(i.name) === key(data.name))) data.name = `${data.name} (Special Reaction)`;
      create.push(data);
      continue;
    }
    // Keep one copy: the player's own if there is one, and drop extra copies this module added (e.g. after importing a sheet).
    owned.sort((a, b) => (a.flags?.[MODULE]?.universal ? 1 : 0) - (b.flags?.[MODULE]?.universal ? 1 : 0));
    const extra = owned.slice(1).filter(i => i.flags?.[MODULE]?.universal);
    if (extra.length) remove.push(...extra.map(i => i.id));
    const it = owned[0];
    // Hand-added copies, and copies automated by an older version of this module.
    if (w.spec && (it.flags?.[MODULE]?.version ?? -1) < AUTOMATION_VERSION) {
      const data = automate(it.toObject(), w.key, w.spec, { actor, textFrom: srcItem });
      if (data.flags?.[MODULE] && it.flags?.[MODULE]?.universal) data.flags[MODULE].universal = it.flags[MODULE].universal;
      if (data.system?.uses && it.system.uses?.spent) data.system.uses.spent = it.system.uses.spent;
      const { effects, _id, ...rest } = data;
      if (w.spec.fx && it.effects.size) await it.deleteEmbeddedDocuments("ActiveEffect", it.effects.map(e => e.id));
      await it.update(rest, { diff: false, recursive: false });
      if (w.spec.fx) await it.createEmbeddedDocuments("ActiveEffect", effects, { keepId: true });
      changed = true;
    }
  }
  if (remove.length) { await actor.deleteEmbeddedDocuments("Item", remove); changed = true; }
  if (create.length) { await actor.createEmbeddedDocuments("Item", create); changed = true; }
  return changed;
}

export function registerUniversalSync() {
  const timers = new Map();
  const later = a => { clearTimeout(timers.get(a.id)); timers.set(a.id, setTimeout(() => { timers.delete(a.id); if (isResponsibleGM() && isPlayerCharacter(a) && game.settings.get(MODULE, "universalAutoSync")) syncActor(a).catch(err => console.error(MODULE, err)); }, 3000)); };
  Hooks.on("createActor", a => { if (a.type === "character") later(a); });
  Hooks.on("updateActor", (a, ch) => { if (a.type === "character" && ch.ownership) later(a); });
}
