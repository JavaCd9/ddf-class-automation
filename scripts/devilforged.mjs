/*
 * Devilforged infused weapons. A weapon's infusion lives in flags.ddf-class-automation.infusion:
 *   { categories: ["paramecia", "bodyEnhancer", …], fruits: [names], rarity, damageType, proto, twin, calibration, mods: [], orig: {…} }
 * Every change is recomputed from `orig` (the weapon before infusing), so it can be removed cleanly.
 */
import { MODULE, notify, esc, classLevel, prof, mod, featureOf, subclassOf, formDialog, selectField, checkField, chat, proficientWith } from "./common.mjs";
import { infusionOf, heldWeapons, isMelee, syncConditions } from "./automation.mjs";
import { A, aid } from "./activity.mjs";

export const SUBTYPES = {
  bodyEnhancer: { label: "Body Enhancer Paramecia", family: "paramecia", die: true, bonus: 2 },
  environmentAltering: { label: "Environment Altering Paramecia", family: "paramecia", bonus: 1, conduit: 1 },
  substanceGenerator: { label: "Substance Generator Paramecia", family: "paramecia", bonus: 1, conduit: 1 },
  specialParamecia: { label: "Special Paramecia", family: "paramecia", conduit: 2 },
  zoan: { label: "Zoan", family: "zoan", die: true, bonus: 2, reach: 5 },
  gaseousLogia: { label: "Gaseous Logia", family: "logia", element: true, reach: 10, conduit: 2 },
  liquidLogia: { label: "Liquid Logia", family: "logia", element: true, conduit: 2 },
  solidLogia: { label: "Solid Logia", family: "logia", element: true, conduit: 2 },
  specialLogia: { label: "Special Logia", family: "logia", element: true, conduit: 2 }
};
const RARITIES = ["uncommon", "rare", "veryRare", "legendary", "infernal"];
const RARITY_LABEL = { uncommon: "Uncommon", rare: "Rare", veryRare: "Very Rare", legendary: "Legendary", infernal: "Infernal" };
const DIE = [4, 6, 8, 10, 12];
const ELEMENTS = ["acid", "cold", "fire", "force", "lightning", "necrotic", "poison", "psychic", "radiant", "thunder"];

/** Highest fruit rarity you can bind (Devil Fruit Rarity Limit). */
function rarityLimit(level, family) {
  if (level >= 10) return "infernal";
  if (level >= 5 || family === "logia") return "veryRare";
  return "rare";
}
const maxInfused = a => Number(a.getRollData().scale?.devilforged?.["infused-weapons"]?.value ?? a.getRollData().scale?.devilforged?.["infused-weapons"]) || 1;
const infusedCount = a => a.items.filter(i => infusionOf(i) && !infusionOf(i).proto).reduce((n, i) => n + (infusionOf(i).twin ? 2 : 1), 0);
const protoCount = a => a.items.filter(i => infusionOf(i)?.proto).reduce((n, i) => n + (infusionOf(i).twin ? 2 : 1), 0);

/** The weapon's attack activity id. */
const attackOf = w => w.system.activities.find(a => a.type === "attack");

/** Recompute a weapon from its original data and its infusion. */
export async function applyInfusion(w, inf) {
  inf = await linkFeatures(w.actor, inf);
  const orig = inf.orig;
  const subs = inf.categories.filter(c => SUBTYPES[c]).map(c => SUBTYPES[c]);
  const up = { [`flags.${MODULE}.infusion`]: inf };
  up.name = `${orig.name} [${inf.proto ? `Proto ${inf.categories.map(c => c[0].toUpperCase() + c.slice(1)).join(" / ")}` : `Infused: ${inf.fruits.join(" + ")}`}]`;
  const props = new Set(orig.properties);
  if (!inf.proto) props.add("mgc");
  up["system.properties"] = [...props];
  let bonus = Math.max(Number(orig.magicalBonus) || 0, ...subs.map(s => s.bonus ?? 0));
  if (inf.mods?.includes("accuracy")) bonus += 1;
  up["system.magicalBonus"] = bonus || null;
  let den = Number(orig.denomination) || 0;
  const step = d => DIE[Math.min(DIE.length - 1, DIE.indexOf(d) + 1)] ?? d;
  if (den && subs.some(s => s.die)) den = step(den);
  let flatBonus = orig.damageBonus ?? "";
  if (inf.mods?.includes("material")) { if (den === 12) flatBonus = `${flatBonus ? flatBonus + " + " : ""}2`; else if (den) den = step(den); }
  if (den) up["system.damage.base.denomination"] = den;
  up["system.damage.base.bonus"] = flatBonus;
  featureActivities(w, inf, up);
  up["system.range.reach"] = (Number(orig.reach) || 5) + Math.max(0, ...subs.map(s => s.reach ?? 0)) || null;
  const atk = attackOf(w);
  if (atk) {
    const parts = foundry.utils.deepClone(orig.extraParts ?? []);
    if (subs.some(s => s.element) && !inf.proto) parts.push({ number: 1, denomination: 6, bonus: "", types: [inf.damageType || "force"], custom: { enabled: false, formula: "" }, scaling: { mode: "", number: null, formula: "" } });
    up[`system.activities.${atk.id}.damage.parts`] = parts;
    const useInt = (inf.categories.includes("zoan") || inf.categories.includes("paramecia")) && mod(w.actor, "int") >= Math.max(mod(w.actor, "str"), mod(w.actor, "dex"));
    up[`system.activities.${atk.id}.attack.ability`] = useInt ? "int" : (orig.ability ?? "");
    up[`system.activities.${atk.id}.attack.bonus`] = inf.calibration === "control" ? `${orig.attackBonus ? orig.attackBonus + " + " : ""}1` : (orig.attackBonus ?? "");
  }
  await w.update(up);
  await syncInfusionSpells(w.actor);
}

function snapshot(w) {
  const atk = attackOf(w);
  return { name: w.name, properties: [...w.system.properties], magicalBonus: w.system.magicalBonus, denomination: w.system.damage.base.denomination,
    damageBonus: w.system.damage.base.bonus, reach: w.system.range.reach, ability: atk?.attack.ability ?? "", attackBonus: atk?.attack.bonus ?? "",
    extraParts: atk ? atk.toObject().damage.parts : [] };
}

async function restore(w) {
  const inf = infusionOf(w);
  if (!inf) return;
  const o = inf.orig, atk = attackOf(w);
  const up = { name: o.name, "system.properties": o.properties, "system.magicalBonus": o.magicalBonus ?? null, "system.damage.base.denomination": o.denomination,
    "system.damage.base.bonus": o.damageBonus ?? "", "system.range.reach": o.reach ?? null, [`flags.${MODULE}.-=infusion`]: null, [`flags.${DFA}.-=pre`]: null, [`flags.${DFA}.-=post`]: null, [`flags.${DFA}.-=complete`]: null, [`flags.${DFA}.-=targeting`]: null };
  for (const a of w.system.activities) if (a.id.startsWith(FEAT_PREFIX) || a.id.startsWith("dfa")) { up[`system.activities.-=${a.id}`] = null; up[`flags.${MODULE}.post.-=${a.id}`] = null; }
  if (atk) Object.assign(up, { [`system.activities.${atk.id}.damage.parts`]: o.extraParts ?? [], [`system.activities.${atk.id}.attack.ability`]: o.ability ?? "",
    [`system.activities.${atk.id}.attack.bonus`]: o.attackBonus ?? "" });
  await w.update(up);
}

const subtypeOptions = family => Object.entries(SUBTYPES).filter(([, s]) => !family || s.family === family).map(([k, s]) => ({ value: k, label: s.label }));

/** Plain text of an item's description. */
const textOf = item => String(item?.system?.description?.value ?? "").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
/** Looks like a Devil Fruit (by name, Devil Fruit Automation flags, or a "Devil Fruit, Rare Type." header). */
export const isDevilFruit = item => !!item && (/\bno mi\b/i.test(item.name ?? "") || !!item.flags?.["devil-fruit-automation"]?.fruit || /^Devil Fruit,/i.test(textOf(item)));
/**
 * Name, subtype and rarity of a Devil Fruit item, read from its header ("Devil Fruit, Rare Type. Environment Altering
 * Paramecia Fruit appearance ..."). Subtype or rarity is null when the text doesn't say.
 */
export function fruitInfo(item) {
  if (!isDevilFruit(item)) return null;
  const text = textOf(item);
  const head = (text.match(/^.{0,240}?(?=Fruit appearance|Appearance\.|Description\.)/i)?.[0] ?? text.slice(0, 240)).toLowerCase();
  const word = head.match(/devil fruit,\s*(uncommon|rare|very rare|legendary|infernal)/)?.[1];
  const flagged = item.flags?.["devil-fruit-automation"]?.rarity;
  const rarity = RARITIES.includes(flagged) ? flagged : word ? { uncommon: "uncommon", rare: "rare", "very rare": "veryRare", legendary: "legendary", infernal: "infernal" }[word]
    : RARITIES.includes(item.system?.rarity) ? item.system.rarity : null;
  const sub = [[/body enhanc/, "bodyEnhancer"], [/environment alter/, "environmentAltering"], [/substance generat/, "substanceGenerator"],
    [/special paramecia/, "specialParamecia"], [/gaseous logia/, "gaseousLogia"], [/liquid logia/, "liquidLogia"], [/solid logia/, "solidLogia"],
    [/logia/, "specialLogia"], [/zoan/, "zoan"], [/paramecia/, "specialParamecia"]].find(([re]) => re.test(head))?.[1] ?? null;
  return { uuid: item.uuid, name: item.name.replace(/\s*\[Automated\]\s*$/i, "").trim(), subtype: sub, rarity };
}

/** Fill a fruit slot of the infusion form from a Devil Fruit item. */
function fillFruit(form, n, info) {
  const set = (name, v) => { const el = form.querySelector(`[name="${name}"]`); if (el && v != null) el.value = v; };
  set(`fruit${n}`, info.name); set(`fruitUuid${n}`, info.uuid); set(`type${n}`, info.subtype); set(`rarity${n}`, info.rarity);
  if (n === 2) { const twin = form.querySelector('[name="twin"]'); if (twin) twin.checked = true; }
  const zone = form.querySelector(`.ddfc-drop[data-n="${n}"]`);
  if (zone) zone.innerHTML = `<i class="fas fa-check"></i> ${esc(info.name)}${info.subtype ? "" : " (set the type below)"}`;
  form.dispatchEvent(new Event("change", { bubbles: true }));
}

/**
 * Infuse Devil Fruit. Fruits can be typed in, or dragged from a compendium, the Items sidebar or a sheet onto a fruit slot.
 * fruits: Devil Fruit items (or uuids) to pre-fill, e.g. one dropped on the character sheet.
 */
export async function infuseWeapon(actor, { fruits = [] } = {}) {
  const pre = (await Promise.all(fruits.map(f => (typeof f === "string" ? fromUuid(f) : f)))).map(fruitInfo).filter(Boolean);
  const L = classLevel(actor, "devilforged");
  const twinOK = !!subclassOf(actor, "devil-blade");
  const weapons = actor.items.filter(i => i.type === "weapon" && isMelee(i) && !infusionOf(i) && !i.system.properties.has("mgc") && i.system.type?.value !== "natural");
  if (!weapons.length) return notify("No nonmagical melee weapon to infuse.", "warn");
  const fruitBlock = n => `<fieldset><legend>Devil Fruit ${n}</legend>
    <div class="ddfc-drop" data-n="${n}"><i class="fas fa-download"></i> Drag a Devil Fruit here (compendium, Items sidebar or sheet)</div>
    <input type="hidden" name="fruitUuid${n}" value="">
    <div class="form-group"><label>Fruit</label><input type="text" name="fruit${n}" placeholder="e.g. Mera Mera no Mi"></div>
    ${selectField(`type${n}`, "Type", subtypeOptions(), "bodyEnhancer")}
    ${selectField(`rarity${n}`, "Rarity", RARITIES.map(r => ({ value: r, label: RARITY_LABEL[r] })), "uncommon")}</fieldset>`;
  const r = await formDialog("Infuse Devil Fruit", `${selectField("w", "Nonmagical melee weapon", weapons.map(w => ({ value: w.id, label: w.name })), weapons[0].id)}
    ${fruitBlock(1)}${twinOK ? `<label class="ddfc-check"><input type="checkbox" name="twin" value="1"> Twin Devil Blade: seal a second fruit (counts as two infused weapons)</label>${fruitBlock(2)}` : ""}
    ${selectField("element", "Elemental damage type (Logia)", ELEMENTS.map(e => ({ value: e, label: CONFIG.DND5E.damageTypes[e]?.label ?? e })), "fire")}
    <p class="hint">Infused weapons: ${infusedCount(actor)} of ${maxInfused(actor)}. The fruit is consumed; the weapon becomes magical.</p>`, {
    ok: "Infuse", width: 480,
    onChange: form => {
      if (form.dataset.ddfcDrop) return;
      form.dataset.ddfcDrop = "1";
      for (const zone of form.querySelectorAll(".ddfc-drop")) {
        zone.addEventListener("dragover", ev => { ev.preventDefault(); zone.classList.add("hover"); });
        zone.addEventListener("dragleave", () => zone.classList.remove("hover"));
        zone.addEventListener("drop", async ev => {
          ev.preventDefault(); ev.stopPropagation(); zone.classList.remove("hover");
          const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(ev);
          const item = data?.type === "Item" ? await fromUuid(data.uuid) : null;
          const info = fruitInfo(item);
          if (!info) return notify(item ? `${item.name} isn't a Devil Fruit.` : "Drop a Devil Fruit item.", "warn");
          fillFruit(form, Number(zone.dataset.n), info);
        });
      }
      pre.forEach((info, i) => fillFruit(form, i + 1, info));
    },
    validate: d => {
      const twin = twinOK && d.twin?.length;
      const n = twin ? 2 : 1;
      for (let i = 1; i <= n; i++) {
        if (!d[`fruit${i}`]?.trim()) return `Name Devil Fruit ${i}.`;
        const fam = SUBTYPES[d[`type${i}`]].family, lim = rarityLimit(L, fam);
        if (RARITIES.indexOf(d[`rarity${i}`]) > RARITIES.indexOf(lim)) return `At devilforged level ${L} you can bind ${fam} fruits up to ${RARITY_LABEL[lim]}.`;
      }
      if (infusedCount(actor) + n > maxInfused(actor)) return `You can maintain ${maxInfused(actor)} infused weapon${maxInfused(actor) > 1 ? "s" : ""}; remove an infusion first.`;
      return "";
    }
  });
  if (!r) return;
  const w = weapons.find(x => x.id === r.w);
  const twin = twinOK && !!r.twin?.length;
  const types = twin ? [r.type1, r.type2] : [r.type1];
  const fruitUuids = (twin ? [r.fruitUuid1, r.fruitUuid2] : [r.fruitUuid1]).map(u => u || null);
  const inf = { categories: [...new Set(types.flatMap(t => [SUBTYPES[t].family, t]))], fruits: twin ? [r.fruit1.trim(), r.fruit2.trim()] : [r.fruit1.trim()],
    fruitUuids,
    rarity: twin ? [r.rarity1, r.rarity2] : [r.rarity1], damageType: r.element, twin, proto: false, mods: [], orig: snapshot(w) };
  await applyInfusion(w, inf);
  // The fruit is consumed: one dragged from this character's own sheet is removed (compendium fruits are untouched).
  const eaten = fruitUuids.map(u => u && fromUuidSync(u)).filter(i => i?.parent === actor).map(i => i.id);
  if (eaten.length) await actor.deleteEmbeddedDocuments("Item", eaten);
  await syncConditions(actor);
  chat(actor, "Infuse Devil Fruit", `<p>${esc(inf.fruits.join(" and "))} sealed into <b>${esc(inf.orig.name)}</b> (${types.map(t => SUBTYPES[t].label).join(" + ")}).</p>`);
  const infused = actor.items.get(w.id);
  if (featureSlots(actor, infusionOf(infused)).length) await infusionFeatures(actor, infused);
  if (infusionOf(infused)?.categories.includes("logia") && logiaLimits(L)) await chooseLogiaSpells(actor, actor.items.get(w.id));
}

export async function protoWeapon(actor) {
  const weapons = actor.items.filter(i => i.type === "weapon" && !infusionOf(i) && i.system.type?.value !== "natural" && proficientWith(actor, i));
  if (!weapons.length) return notify("No weapon you are proficient with to make into a Proto Weapon.", "warn");
  const twinOK = !!subclassOf(actor, "devil-blade");
  const r = await formDialog("Proto Weapon", `${selectField("w", "Weapon", weapons.map(w => ({ value: w.id, label: w.name })), weapons[0].id)}
    ${selectField("type", "Proto Infusion", ["paramecia", "zoan", "logia"].map(t => ({ value: t, label: t[0].toUpperCase() + t.slice(1) })), "paramecia")}
    ${twinOK ? `${selectField("type2", "Proto Twin Blade: second type (melee, counts as two)", [{ value: "", label: "None" }, ...["paramecia", "zoan", "logia"].map(t => ({ value: t, label: t[0].toUpperCase() + t.slice(1) }))], "")}` : ""}
    <p class="hint">Proto Weapons: ${protoCount(actor)} of 3.</p>`, {
    ok: "Create",
    validate: d => (protoCount(actor) + (d.type2 ? 2 : 1) > 3 ? "You can have up to three Proto Weapons; remove one first." : (d.type2 && d.type2 === d.type ? "Pick two different types." : ""))
  });
  if (!r) return;
  const w = weapons.find(x => x.id === r.w);
  const inf = { categories: r.type2 ? [r.type, r.type2] : [r.type], fruits: [], proto: true, twin: !!r.type2, mods: [], orig: snapshot(w) };
  await applyInfusion(w, inf);
  await syncConditions(actor);
  if (inf.categories.includes("logia")) notify("Logia Proto Weapon: use \"Infusion Spells\" on Infuse Devil Fruit to choose three 1st-level spells cast with Logia Infusion Charges.");
}

export async function removeInfusion(actor) {
  const list = actor.items.filter(i => infusionOf(i));
  if (!list.length) return notify("You have no infused or Proto weapons.", "warn");
  const r = await formDialog("Remove an Infusion", selectField("w", "Weapon", list.map(w => ({ value: w.id, label: w.name })), list[0].id), { ok: "Remove" });
  const w = list.find(x => x.id === r?.w);
  if (!w) return;
  const fruits = infusionOf(w).fruits;
  await restore(w);
  await syncInfusionSpells(actor);
  await syncConditions(actor);
  if (fruits?.length) chat(actor, "Infusion Removed", `<p>${esc(fruits.join(" and "))} ${subclassOf(actor, "devil-blade") && fruits.length > 1 ? "reconstitute" : "disappear"} from ${esc(w.name)}.</p>`);
}

export async function devilSwap(actor) {
  const list = actor.items.filter(i => infusionOf(i));
  if (!list.length) return notify("You have no infused weapons.", "warn");
  const cur = actor.getFlag(MODULE, "activeWeapon");
  const r = await formDialog("Devil Swap", selectField("w", "Active infused weapon (drawn and wielded)", list.map(w => ({ value: w.id, label: w.name })), cur ?? list[0].id), { ok: "Swap" });
  const w = list.find(x => x.id === r?.w);
  if (!w) return;
  for (const o of list) if (o !== w && o.system.equipped && heldWeapons(actor).length > 1) await o.update({ "system.equipped": false });
  if (!w.system.equipped) await w.update({ "system.equipped": true });
  await actor.setFlag(MODULE, "activeWeapon", w.id);
  await syncConditions(actor);
}

const CALIBRATIONS = {
  reinforce: "Reinforce (temp HP = PB the first time each turn you deal damage)",
  aggression: "Aggression (+PB damage once per turn)",
  control: "Control (+1 to attack rolls)",
  conduction: "Conduction (−half PB to one target's first save)"
};
export async function fieldCalibration(actor) {
  const list = actor.items.filter(i => infusionOf(i));
  if (!list.length) return notify("You have no infused weapons.", "warn");
  const r = await formDialog("Field Calibration", `${selectField("w", "Weapon", list.map(w => ({ value: w.id, label: w.name })), list[0].id)}
    ${selectField("c", "Calibration", Object.entries(CALIBRATIONS).map(([k, v]) => ({ value: k, label: v })), "aggression")}`, { ok: "Calibrate" });
  const w = list.find(x => x.id === r?.w);
  if (!w) return;
  for (const o of list) if (o !== w && infusionOf(o).calibration) await applyInfusion(o, { ...infusionOf(o), calibration: null });
  await applyInfusion(w, { ...infusionOf(w), calibration: r.c });
  chat(actor, "Field Calibration", `<p>${esc(w.name)}: ${esc(CALIBRATIONS[r.c])}.</p>`);
}

const MODS = {
  accuracy: { label: "Accuracy (+1 attack and damage)", req: ["paramecia", "zoan"] },
  amplification: { label: "Amplification (+INT to one damage roll of a spell)", req: ["logia"] },
  barrier: { label: "Barrier (temp HP when you cast through it)", req: ["logia"] },
  defense: { label: "Defense (+2 AC after a Paramecia Armament bonus action)", req: ["paramecia"] },
  efficiency: { label: "Efficiency (−1 charge cost, once per turn)", req: ["logia"] },
  evolution: { label: "Evolution (Zoan rarity +1 step, beast HP 9 × level)", req: ["zoan"] },
  evolution2: { label: "Evolution² (Zoan rarity +1 step, beast HP 10 × level)", req: ["zoan"], needs: "evolution" },
  material: { label: "Material (damage die +1 size, or +2 damage at d12)", req: ["zoan"] },
  range: { label: "Range (+10 ft range, or +5 ft area)", req: ["paramecia", "logia"] },
  speed: { label: "Speed (move 10 ft after a Paramecia Armament bonus action)", req: ["paramecia"] },
  stabilization: { label: "Stabilization (+1 spell attack and DC)", req: ["paramecia", "logia"] },
  strength: { label: "Strength (+PB damage once per turn)", req: ["paramecia", "zoan"] }
};
export async function arsenalMods(actor) {
  const list = actor.items.filter(i => infusionOf(i) && !infusionOf(i).proto);
  if (!list.length) return notify("You have no Devil Fruit-infused weapons.", "warn");
  const points = Number(actor.getRollData().scale?.devilforged?.["arsenal-points"]?.value ?? actor.getRollData().scale?.devilforged?.["arsenal-points"]) || 1;
  const pick = await formDialog("Arsenal Modifications", selectField("w", "Weapon", list.map(w => ({ value: w.id, label: w.name })), list[0].id), { ok: "Next" });
  const w = list.find(x => x.id === pick?.w);
  if (!w) return;
  const inf = infusionOf(w);
  const ok = Object.entries(MODS).filter(([, m]) => m.req.some(r => inf.categories.includes(r)));
  const r = await formDialog(`Arsenal Modifications — ${w.name}`, `${checkField("m", `Install up to ${points} (one of each)`, ok.map(([k, m]) => ({ value: k, label: m.label, checked: inf.mods?.includes(k) })))}`, {
    ok: "Install", validate: d => ((d.m?.length ?? 0) > points ? `This weapon has ${points} Arsenal Modification Point${points > 1 ? "s" : ""}.` : (d.m?.includes("evolution2") && !d.m.includes("evolution") ? "Evolution² needs Evolution." : ""))
  });
  if (!r) return;
  await applyInfusion(w, { ...inf, mods: r.m ?? [] });
  chat(actor, "Arsenal Modifications", `<p>${esc(w.name)}: ${(r.m ?? []).map(k => esc(MODS[k].label)).join(", ") || "none"}.</p>`);
}

/** Choose spells cast through the infused weapon with Devil Fruit Infusion Charges (cost = spell level, INT). */
export async function bindInfusionSpells(actor) {
  const inf = featureOf(actor, "Infuse Devil Fruit");
  const spells = actor.items.filter(i => i.type === "spell");
  if (!spells.length) return notify("Add the infused fruit's spells to your sheet first (Spells tab), then bind them here.", "warn");
  const r = await formDialog("Infusion Spells", `${checkField("s", "Cast through your infused weapon (Infusion Charges = spell level; Intelligence; Devilforged DC)",
    spells.sort((a, b) => a.system.level - b.system.level || a.name.localeCompare(b.name)).map(s => ({ value: s.id, label: `${s.name} (${s.system.level ? `level ${s.system.level}` : "cantrip"})`, checked: !!s.flags?.[MODULE]?.infusionSpell })))}`, { ok: "Save", width: 480 });
  if (!r) return;
  const chosen = new Set(r.s ?? []);
  for (const s of spells) {
    const was = !!s.flags?.[MODULE]?.infusionSpell, want = chosen.has(s.id);
    if (was === want) continue;
    const up = { [`flags.${MODULE}.infusionSpell`]: want, "system.ability": want ? "int" : (s.flags?.[MODULE]?.oldAbility ?? "") };
    if (want) up[`flags.${MODULE}.oldAbility`] = s.system.ability ?? "";
    for (const a of s.system.activities) {
      const targets = a.toObject().consumption.targets.filter(t => !(t.type === "itemUses" && t.target === inf?.id));
      if (want && s.system.level > 0 && inf) targets.push({ type: "itemUses", target: inf.id, value: String(s.system.level), scaling: { mode: "amount", formula: "" } });
      up[`system.activities.${a.id}.consumption.targets`] = targets;
      up[`system.activities.${a.id}.consumption.spellSlot`] = !want;
    }
    await s.update(up);
  }
  notify("Infusion spells updated.");
}

/* ---------------------------------------------------------------- */
/*  Infusion features: Fruit Effect, Substance Generation, Green Blood */
/* ---------------------------------------------------------------- */

const EFFECT_TYPES = new Set(["bodyEnhancer", "environmentAltering", "specialParamecia", "liquidLogia", "specialLogia"]);
const SUBSTANCE_TYPES = new Set(["substanceGenerator", "specialParamecia"]);
/** Bold labels in a fruit's text that aren't features you can pick. */
const NOT_FEATURE = /^(type|fruit appearance|appearance|description|sea weakness|weakness|devil fruit charges|paramecia charges|logia charges|charges|spells?\b|awakening)/i;
const FEAT_PREFIX = "ddfcifeat";

/** A Devil Fruit's features as [{ name, html }], from its bold "Label." paragraphs (Awakenings, spells and rules text left out). */
export function fruitFeatures(item) {
  const html = item?.system?.description?.value;
  if (!html) return [];
  const root = new DOMParser().parseFromString(`<div>${html}</div>`, "text/html").body.firstElementChild;
  const blocks = [...root.querySelectorAll("p, ul, ol, table")].filter(el => !el.parentElement.closest("p, ul, ol, table"));
  const out = [];
  let cur = null;
  for (const el of blocks) {
    const label = el.tagName === "P" ? el.querySelector("strong, b")?.textContent.trim() : null;
    if (label && el.textContent.trim().startsWith(label)) { cur = { name: label.replace(/[.:]\s*$/, ""), html: "" }; out.push(cur); }
    if (cur) cur.html += el.outerHTML;
  }
  return out.filter(f => !NOT_FEATURE.test(f.name));
}

/** The feature choices a weapon's infusion gives (by fruit type, and Green Blood Infusion for Paramecia). */
export function featureSlots(actor, inf) {
  if (!inf || inf.proto) return [];
  const types = inf.categories.filter(c => SUBTYPES[c]);
  const L = classLevel(actor, "devilforged");
  const slots = [];
  if (types.some(t => EFFECT_TYPES.has(t))) slots.push({ slot: "fx", label: "Fruit Effect" });
  if (types.some(t => SUBSTANCE_TYPES.has(t))) slots.push({ slot: "sg", label: "Substance Generation" });
  if (inf.categories.includes("paramecia") && L >= 3) {
    slots.push({ slot: "gb1", label: "Green Blood" });
    if (L >= 11) slots.push({ slot: "gb2", label: "Green Blood (11th level)" });
  }
  return slots;
}

const fruitKey = n => String(n ?? "").replace(/\s*\[Automated\]\s*$/i, "").trim().toLowerCase();
/** The fruit items sealed in a weapon: by the uuid it was dragged from, else by name (world items, then compendiums). */
async function fruitsOf(inf) {
  const out = [];
  for (const [i, name] of (inf.fruits ?? []).entries()) {
    let item = inf.fruitUuids?.[i] ? await fromUuid(inf.fruitUuids[i]).catch(() => null) : null;
    if (!item) item = game.items.find(x => fruitKey(x.name) === fruitKey(name)) ?? null;
    if (!item) {
      for (const pack of game.packs.filter(p => p.documentName === "Item")) {
        const e = (await pack.getIndex()).find(x => fruitKey(x.name) === fruitKey(name));
        if (e) { item = await pack.getDocument(e._id); break; }
      }
    }
    out.push({ name, item });
  }
  return out;
}

const textHtml = t => String(t ?? "").split(/\n\s*\n/).map(p => p.trim()).filter(Boolean).map(p => `<p>${esc(p).replace(/\n/g, "<br>")}</p>`).join("");

/**
 * Choose the weapon's Fruit Effect / Substance Generation / Green Blood features from the fruit's own features, or write
 * your own when the fruit doesn't have enough (Green Blood: "you may create a new feature with your DM's approval").
 * Each chosen feature becomes an activity on the weapon that posts its text.
 */
export async function infusionFeatures(actor, weapon = null) {
  let w = weapon && infusionOf(weapon) && !infusionOf(weapon).proto ? weapon : null;
  if (!w) {
    const list = actor.items.filter(i => featureSlots(actor, infusionOf(i)).length);
    if (!list.length) return notify("None of your infused weapons has a Fruit Effect, Substance Generation or Green Blood feature to choose.", "warn");
    if (list.length === 1) w = list[0];
    else {
      const p = await formDialog("Infusion Features", selectField("w", "Weapon", list.map(x => ({ value: x.id, label: x.name })), list[0].id), { ok: "Next" });
      w = list.find(x => x.id === p?.w);
      if (!w) return;
    }
  }
  const inf = infusionOf(w), slots = featureSlots(actor, inf);
  if (!slots.length) return notify(`${w.name}'s fruit type has no feature to choose.`, "warn");
  const fruits = await fruitsOf(inf);
  const feats = fruits.flatMap((f, i) => fruitFeatures(f.item).map(x => ({ ...x, key: `${i}:${x.name}`, label: fruits.length > 1 ? `${f.name}: ${x.name}` : x.name })));
  const have = Object.fromEntries((inf.features ?? []).map(f => [f.slot, f]));
  const opts = [{ value: "", label: "— not chosen —" }, ...feats.map(f => ({ value: f.key, label: f.label })), { value: "custom", label: "Write my own feature…" }];
  const block = s => {
    const h = have[s.slot];
    const sel = !h ? "" : h.custom ? "custom" : (feats.find(f => f.key === h.key)?.key ?? feats.find(f => f.name === h.name)?.key ?? "custom");
    const own = h && sel === "custom";
    return `<fieldset><legend>${esc(s.label)}</legend>${selectField(`sel_${s.slot}`, "Feature", opts, sel)}
      <div class="ddfc-custom" data-slot="${s.slot}">
        <div class="form-group"><label>Name</label><input type="text" name="name_${s.slot}" value="${esc(own ? h.name : "")}" placeholder="e.g. Genie's Grasp"></div>
        <textarea name="text_${s.slot}" rows="4" placeholder="What it does (your DM approves it)">${esc(own ? (h.text ?? "") : "")}</textarea>
      </div></fieldset>`;
  };
  const missing = fruits.filter(f => !f.item).map(f => f.name);
  const short = feats.length < slots.length;
  const r = await formDialog(`Infusion Features — ${w.name}`, `${slots.map(block).join("")}
    <p class="hint">Pick non-Awakening features from ${esc(inf.fruits.join(" and "))}, with your DM's approval (no resistance or immunity to damage).
    ${missing.length ? `Couldn't find ${esc(missing.join(", "))} in your items or compendiums, so write the features in. ` : ""}${!missing.length && short ? `The fruit has only ${feats.length} feature${feats.length === 1 ? "" : "s"} to pick from: choose <b>Write my own feature…</b> for the rest. ` : ""}Each feature becomes an action on the weapon.</p>`, {
    ok: "Save", width: 540,
    onChange: form => { for (const div of form.querySelectorAll(".ddfc-custom")) div.hidden = form.querySelector(`[name="sel_${div.dataset.slot}"]`)?.value !== "custom"; },
    validate: d => {
      const picked = slots.map(s => d[`sel_${s.slot}`]).filter(v => v && v !== "custom");
      if (new Set(picked).size < picked.length) return "Choose a different feature for each slot.";
      const unnamed = slots.find(s => d[`sel_${s.slot}`] === "custom" && !d[`name_${s.slot}`]?.trim());
      return unnamed ? `Name your ${unnamed.label} feature.` : "";
    }
  });
  if (!r) return;
  const features = slots.flatMap(s => {
    const v = r[`sel_${s.slot}`];
    if (!v) return [];
    if (v === "custom") return [{ slot: s.slot, label: s.label, name: r[`name_${s.slot}`].trim(), text: r[`text_${s.slot}`] ?? "", html: textHtml(r[`text_${s.slot}`]) || "<p>(No description.)</p>", custom: true }];
    const f = feats.find(x => x.key === v);
    return f ? [{ slot: s.slot, label: s.label, key: f.key, name: f.name, html: f.html, custom: false }] : [];
  });
  await applyInfusion(w, { ...inf, features });
  chat(actor, "Infusion Features", `<p><b>${esc(w.name)}</b>: ${features.map(f => `${esc(f.label)}: ${esc(f.name)}${f.custom ? " (custom)" : ""}`).join("; ") || "none chosen"}.</p>`);
}

const DFA = "devil-fruit-automation";
const PHASES = ["pre", "post", "complete", "targeting"];
/** The Devil Fruit Automation version of a fruit (the item itself, or the same fruit in "Devil Fruits — Automated"). */
async function automatedFruit(item, name) {
  if (item?.flags?.[DFA]?.fruit) return item;
  const pack = game.packs.get("world.ddf-automated-fruits");
  const e = pack && (await pack.getIndex()).find(x => fruitKey(x.name) === fruitKey(name ?? item?.name));
  return e ? pack.getDocument(e._id) : null;
}
/**
 * The automated fruit's actions for a chosen feature, copied onto the weapon with their automation hooks.
 * Fruit charges they would spend come from your Devil Fruit Infusion Charges. Null when the fruit isn't automated.
 */
async function linkedActivities(actor, fruitItem, fruitName, featureName) {
  const auto = await automatedFruit(fruitItem, fruitName);
  const ids = auto ? (game.devilFruits?.featureActivityIds?.(auto, featureName) ?? []) : [];
  if (!ids.length) return null;
  const pool = featureOf(actor, "Infuse Devil Fruit");
  const flags = auto.flags[DFA] ?? {}, hooks = {};
  const acts = ids.map(id => {
    const a = auto.system.activities.get(id).toObject();
    a.consumption.targets = a.consumption.targets.map(t => (t.type === "itemUses" && !t.target ? { ...t, target: pool?.id ?? "" } : t)).filter(t => t.type !== "itemUses" || t.target);
    for (const ph of PHASES) if (flags[ph]?.[id]) (hooks[ph] ??= {})[id] = flags[ph][id];
    return a;
  });
  return { acts, hooks };
}
/** Link each fruit feature that hasn't been linked yet to the fruit's automated actions. */
export async function linkFeatures(actor, inf) {
  if (!inf?.features?.some(f => !f.custom && f.acts === undefined)) return inf;
  const fruits = await fruitsOf(inf);
  const features = [];
  for (const f of inf.features) {
    if (f.custom || f.acts !== undefined) { features.push(f); continue; }
    const i = Number(String(f.key ?? "0").split(":")[0]) || 0;
    const link = await linkedActivities(actor, fruits[i]?.item, fruits[i]?.name ?? inf.fruits[0], f.name);
    features.push({ ...f, acts: link?.acts ?? null, hooks: link?.hooks ?? null });
  }
  return { ...inf, features };
}

/** Activities on the weapon for its chosen features (and the chooser), and the update that removes stale ones. */
function featureActivities(w, inf, up) {
  const want = {}, post = {};
  if (featureSlots(w.actor, inf).length) {
    const a = A("ifeatpick", "utility", "Infusion Features: Choose", { act: "none", img: "icons/sundries/scrolls/scroll-bound-green.webp", sort: 900 });
    want[a._id] = a; post[a._id] = "infusionFeatures";
  }
  if (!inf.proto && inf.categories.includes("logia") && classLevel(w.actor, "devilforged") >= 3) {
    const a = A("ifeatlogia", "utility", "Logia Spells: Choose", { act: "none", img: "icons/sundries/books/book-red-exclamation.webp", sort: 899 });
    want[a._id] = a; post[a._id] = "logiaSpells";
  }
  let sort = 901;
  for (const f of inf.proto ? [] : inf.features ?? []) {
    if (f.acts?.length) {
      // The fruit's own automated actions, run by Devil Fruit Automation.
      for (const src of f.acts) want[src._id] = { ...foundry.utils.deepClone(src), sort: sort++ };
      for (const [ph, map] of Object.entries(f.hooks ?? {})) for (const [id, h] of Object.entries(map)) up[`flags.${DFA}.${ph}.${id}`] = h;
      continue;
    }
    const a = A(`ifeat${f.slot}`, "utility", `${f.label}: ${f.name}`, { img: "icons/magic/symbols/elements-air-earth-fire-water.webp", sort: sort++ });
    want[a._id] = a; post[a._id] = "infusionFeature";
  }
  for (const a of w.system.activities) {
    if (want[a.id] || !(a.id.startsWith(FEAT_PREFIX) || a.id.startsWith("dfa"))) continue;
    up[`system.activities.-=${a.id}`] = null;
    up[`flags.${MODULE}.post.-=${a.id}`] = null;
    for (const ph of PHASES) up[`flags.${DFA}.${ph}.-=${a.id}`] = null;
  }
  for (const [id, a] of Object.entries(want)) up[`system.activities.${id}`] = a;
  for (const [id, h] of Object.entries(post)) up[`flags.${MODULE}.post.${id}`] = h;
}

/** A chosen feature used from the weapon: post its text. */
export function useInfusionFeature(actor, weapon, activity) {
  const f = (infusionOf(weapon)?.features ?? []).find(x => aid(`ifeat${x.slot}`) === activity.id);
  if (f) chat(actor, `${f.label}: ${f.name}`, f.html);
}

/* ---------------------------------------------------------------- */
/*  Fruit Spells: weapons with the Fruit Conduit property             */
/* ---------------------------------------------------------------- */

/** Green Blood Infusion, Logia table: [devilforged level, cantrips, spells, highest spell level]. */
const LOGIA_TABLE = [[17, 4, 6, 5], [11, 3, 5, 5], [9, 2, 4, 4], [7, 2, 3, 3], [5, 2, 2, 2], [3, 2, 1, 1]];
export const logiaLimits = L => { const r = LOGIA_TABLE.find(([l]) => L >= l); return r ? { cantrips: r[1], spells: r[2], maxLevel: r[3] } : null; };
/** Spell attack bonus of a weapon's Fruit Conduit (+1 or +2), 0 when it has none. */
const conduitOf = inf => Math.max(0, ...inf.categories.map(c => SUBTYPES[c]?.conduit ?? 0));

/** A fruit's spell list: its automated cast activities and the spells its text links to (Awakenings left out). */
async function fruitSpellList(fruit, name) {
  const out = new Map();
  const add = async uuid => { const s = await fromUuid(uuid).catch(() => null); if (s?.type === "spell" && !out.has(s.name.toLowerCase())) out.set(s.name.toLowerCase(), s); };
  const auto = await automatedFruit(fruit, name);
  for (const src of [auto, fruit].filter(Boolean)) {
    for (const a of src.system.activities ?? []) if (a.type === "cast" && a.spell?.uuid && !/awaken/i.test(a.name)) await add(a.spell.uuid);
    const html = String(src.system.description?.value ?? "");
    const cut = html.search(/<strong>\s*Awakening/i);
    for (const m of (cut >= 0 ? html.slice(0, cut) : html).matchAll(/@UUID\[([^\]]+)\]/g)) await add(m[1]);
  }
  return [...out.values()];
}
async function weaponSpellList(inf) {
  const seen = new Map();
  for (const f of await fruitsOf(inf)) for (const s of await fruitSpellList(f.item, f.name)) if (!seen.has(s.name.toLowerCase())) seen.set(s.name.toLowerCase(), s);
  return [...seen.values()].sort((a, b) => a.system.level - b.system.level || a.name.localeCompare(b.name));
}

/** A spell cast through an infused weapon: Intelligence, Infusion Charges equal to its level, the conduit's spell attack bonus. */
function conduitSpell(s, w, pool, bonus) {
  const d = s.toObject();
  delete d._id; delete d.folder;
  d.system.method = "innate"; d.system.prepared = 2; d.system.ability = "int";
  const lvl = Number(d.system.level) || 0;
  for (const a of Object.values(d.system.activities ?? {})) {
    a.consumption ??= {};
    a.consumption.spellSlot = false;
    a.consumption.scaling = { allowed: false, max: "" };
    a.consumption.targets = (a.consumption.targets ?? []).filter(t => t.type !== "spellSlots" && t.type !== "itemUses");
    if (lvl > 0 && pool) a.consumption.targets.push({ type: "itemUses", target: pool.id, value: String(lvl), scaling: { mode: "", formula: "" } });
    if (a.attack && bonus) a.attack.bonus = [a.attack.bonus, String(bonus)].filter(Boolean).join(" + ");
  }
  d.system.description.value = `<p><em>Fruit Spell: cast through ${esc(w.name)} while you wield it${lvl ? `, for ${lvl} Devil Fruit Infusion Charge${lvl > 1 ? "s" : ""}` : ""}. Intelligence; +${bonus} to its spell attack rolls.</em></p>${d.system.description.value ?? ""}`;
  d.flags = { ...(d.flags ?? {}), [MODULE]: { ...(d.flags?.[MODULE] ?? {}), infusionSpell: true, infusionWeapon: w.id, infusionSpellName: s.name } };
  d._stats = { ...(d._stats ?? {}), compendiumSource: s.uuid };
  return d;
}

const syncing = new Map();
/**
 * Keep the sheet's Fruit Spells in step with the infused weapons (Devil Fruit Infusion Charges, 3rd level): every spell of a
 * Paramecia Fruit Conduit's fruit, and the chosen Logia Spells of a Logia weapon. Spells of weapons no longer infused go away.
 */
export function syncInfusionSpells(actor) {
  const run = (syncing.get(actor.uuid) ?? Promise.resolve()).then(() => doSync(actor)).catch(err => console.error(MODULE, err));
  syncing.set(actor.uuid, run);
  return run;
}
async function doSync(actor) {
  const L = classLevel(actor, "devilforged");
  const pool = featureOf(actor, "Infuse Devil Fruit");
  // Nothing above your highest Fruit Spell level (1st at 3rd level … 5th at 11th).
  const maxLevel = logiaLimits(L)?.maxLevel ?? 0;
  const want = new Map();
  if (L >= 3) for (const w of actor.items.filter(i => infusionOf(i) && !infusionOf(i).proto)) {
    const inf = infusionOf(w), bonus = conduitOf(inf);
    if (!bonus) continue;
    let list = (await weaponSpellList(inf)).filter(s => (Number(s.system.level) || 0) <= maxLevel);
    if (inf.categories.includes("logia")) { const chosen = new Set(inf.logiaSpells ?? []); list = list.filter(s => chosen.has(s.name)); }
    for (const s of list) want.set(`${w.id}|${s.name}`, { w, s, bonus });
  }
  const have = actor.items.filter(i => i.flags?.[MODULE]?.infusionWeapon);
  const key = i => `${i.flags[MODULE].infusionWeapon}|${i.flags[MODULE].infusionSpellName}`;
  const stale = have.filter(i => !want.has(key(i))).map(i => i.id);
  if (stale.length) await actor.deleteEmbeddedDocuments("Item", stale);
  const kept = new Set(have.filter(i => want.has(key(i))).map(key));
  const add = [...want.entries()].filter(([k]) => !kept.has(k)).map(([, v]) => conduitSpell(v.s, v.w, pool, v.bonus));
  if (add.length) await actor.createEmbeddedDocuments("Item", add);
}

/** Green Blood Infusion (Logia): choose the weapon's Logia Spells from the fruit's spell list, as the table allows. */
export async function chooseLogiaSpells(actor, weapon = null) {
  const L = classLevel(actor, "devilforged"), lim = logiaLimits(L);
  if (!lim) return notify("Logia Spells come with Green Blood Infusion at 3rd level.", "warn");
  let w = weapon && infusionOf(weapon)?.categories.includes("logia") && !infusionOf(weapon).proto ? weapon : null;
  if (!w) {
    const list = actor.items.filter(i => infusionOf(i)?.categories.includes("logia") && !infusionOf(i).proto);
    if (!list.length) return notify("You have no Logia-infused weapon.", "warn");
    if (list.length === 1) w = list[0];
    else { const p = await formDialog("Logia Spells", selectField("w", "Weapon", list.map(x => ({ value: x.id, label: x.name })), list[0].id), { ok: "Next" }); w = list.find(x => x.id === p?.w); if (!w) return; }
  }
  const inf = infusionOf(w), all = await weaponSpellList(inf);
  if (!all.length) return notify(`No spells found on ${inf.fruits.join(" and ")}'s spell list.`, "warn");
  const have = new Set(inf.logiaSpells ?? []);
  const cantrips = all.filter(s => !s.system.level), spells = all.filter(s => s.system.level > 0 && s.system.level <= lim.maxLevel);
  const opt = s => ({ value: s.name, label: `${s.name}${s.system.level ? ` (level ${s.system.level}: ${s.system.level} charge${s.system.level > 1 ? "s" : ""})` : ""}`, checked: have.has(s.name) });
  const r = await formDialog(`Logia Spells — ${w.name}`, `${cantrips.length ? checkField("c", `Cantrips (choose ${lim.cantrips})`, cantrips.map(opt)) : ""}
    ${spells.length ? checkField("s", `Logia Spells (choose ${lim.spells}, up to level ${lim.maxLevel})`, spells.map(opt)) : ""}
    <p class="hint">Cast them while you wield the weapon, spending Devil Fruit Infusion Charges equal to the spell's level.</p>`, {
    ok: "Save", width: 500,
    validate: d => ((d.c?.length ?? 0) > lim.cantrips ? `Choose at most ${lim.cantrips} cantrips.` : (d.s?.length ?? 0) > lim.spells ? `Choose at most ${lim.spells} Logia Spells.` : "")
  });
  if (!r) return;
  await applyInfusion(w, { ...inf, logiaSpells: [...(r.c ?? []), ...(r.s ?? [])] });
  chat(actor, "Logia Spells", `<p><b>${esc(w.name)}</b>: ${[...(r.c ?? []), ...(r.s ?? [])].map(esc).join(", ") || "none"}.</p>`);
}

/* Hoya Hoya no Mi (Genie Lamp): its spells are cast by the genie. */
export const isGenieWeapon = w => (infusionOf(w)?.fruits ?? []).some(n => /hoya hoya/i.test(n));
/**
 * Cast a Fruit Spell of a Hoya weapon through the summoned genie (Devil Fruit Automation's Genie Abilities, paid from your
 * Infusion Charges). Always returns false so your own cast doesn't happen.
 */
export function castThroughGenie(actor, spell) {
  const e = actor.effects.find(x => x.flags?.[DFA]?.genie && !x.disabled);
  const genie = game.actors.get(e?.flags[DFA].genie.actor ?? "");
  if (!genie) { notify("The genie casts these spells: summon it first (Genie Manifestation).", "warn"); return false; }
  const abilities = genie.items.find(i => i.flags?.[DFA]?.genieAbilities);
  const act = abilities?.system.activities.find(a => a.name.toLowerCase().startsWith(spell.name.toLowerCase()));
  if (!act) { notify(`Your genie can't cast ${spell.name}; dismiss and re-summon it.`, "warn"); return false; }
  const tok = genie.getActiveTokens()[0];
  if (tok && !tok.controlled) tok.control({ releaseOthers: true });
  setTimeout(() => Promise.resolve(act.use()).catch(err => console.error(MODULE, err)), 50);
  return false;
}
