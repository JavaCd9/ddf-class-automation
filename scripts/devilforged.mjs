/*
 * Devilforged infused weapons. A weapon's infusion lives in flags.ddf-class-automation.infusion:
 *   { categories: ["paramecia", "bodyEnhancer", …], fruits: [names], rarity, damageType, proto, twin, calibration, mods: [], orig: {…} }
 * Every change is recomputed from `orig` (the weapon before infusing), so it can be removed cleanly.
 */
import { MODULE, notify, esc, classLevel, prof, mod, featureOf, subclassOf, formDialog, selectField, checkField, chat, proficientWith } from "./common.mjs";
import { infusionOf, heldWeapons, isMelee, syncConditions } from "./automation.mjs";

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
    "system.damage.base.bonus": o.damageBonus ?? "", "system.range.reach": o.reach ?? null, [`flags.${MODULE}.-=infusion`]: null };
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
