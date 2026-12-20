/* Handlers run after (post), at the end of (complete) or before (pre) a feature's activity. Signature (actor, item, activity, workflow). */
import { MODULE, notify, esc, norm, classLevel, prof, mod, featureOf, hasFeature, kiDC, gm, formDialog, confirm, selectField, checkField,
  chat, tokenOf, distance, tokensWithin, pickPoint, eff, C, subclassOf } from "./common.mjs";
import { heldWeapons, isMelee, twoSlashing, reductionEffect, pushAway, infusionOf, activeInfused, syncConditions } from "./automation.mjs";
import { lastAttackOn } from "./tracking.mjs";
import * as DF from "./devilforged.mjs";
import { choosePriestSpells, chooseMarksmanTactics } from "./spells.mjs";
import * as MK from "./marksman.mjs";

const refund = async item => { if (item?.system.uses?.spent > 0) await item.update({ "system.uses.spent": item.system.uses.spent - 1 }); };
const statusChoices = (actor, ids) => ids.filter(s => actor.statuses.has(s)).map(s => ({ value: s, label: CONFIG.statusEffects.find(e => e.id === s)?.name ? game.i18n.localize(CONFIG.statusEffects.find(e => e.id === s).name) : s }));
const firstTarget = () => [...game.user.targets][0] ?? null;

export const PRE = {
  ryuoTechnique: actor => { if (twoSlashing(actor)) return true; notify("Ryuo techniques need two melee weapons that deal slashing damage.", "warn"); return false; },
  needsParamecia: actor => { const w = activeInfused(actor); if (w && infusionOf(w).categories.some(c => /paramecia/i.test(c))) return true; notify("You need to wield a Paramecia-infused weapon.", "warn"); return false; },
  needsZoan: actor => { const w = activeInfused(actor); if (w && infusionOf(w).categories.includes("zoan")) return true; notify("You need to wield a Zoan-infused weapon.", "warn"); return false; },
  spiritualWillpowerReady: (actor, item) => {
    const until = Number(item.getFlag(MODULE, "lockedUntil")) || 0;
    if (game.time.worldTime < until) { notify(`Spiritual Willpower worked recently: available again in ${Math.ceil((until - game.time.worldTime) / 86400)} day(s).`, "warn"); return false; }
    return true;
  },
  /** Special Reactions: two per combat round. */
  specialReaction: actor => {
    if (!game.combat) return true;
    const key = `${game.combat.id}:${game.combat.round}`;
    const used = actor.getFlag(MODULE, "specialReactions");
    if (used?.round === key && used.count >= 2) { notify("You've already used 2 Special Reactions this round.", "warn"); return false; }
    actor.setFlag(MODULE, "specialReactions", { round: key, count: used?.round === key ? used.count + 1 : 1 });
    return true;
  }
};

export const HANDLERS = {
  /* ---------- Warrior ---------- */
  actionSurge: actor => chat(actor, "Action Surge", `<p>${esc(actor.name)} takes one additional action this turn.</p>`),
  async dashToTemplateEnd(actor, item, activity, workflow) {
    const tpl = workflow?.template ?? canvas.templates.placeables.at(-1)?.document;
    const self = tokenOf(actor);
    if (!tpl || !self) return;
    const rad = Math.toRadians(tpl.direction ?? 0), px = ((tpl.distance ?? 20) / canvas.grid.distance) * canvas.grid.size;
    const end = { x: tpl.x + Math.cos(rad) * px, y: tpl.y + Math.sin(rad) * px };
    const tl = canvas.grid.getTopLeftPoint ? canvas.grid.getTopLeftPoint(end) : end;
    await gm("moveToken", self.document.uuid, tl.x - (self.document.width - 1) * canvas.grid.size / 2, tl.y - (self.document.height - 1) * canvas.grid.size / 2);
  },
  async peachMeadow(actor, item, activity, workflow) {
    const target = [...(workflow?.hitTargets ?? [])][0];
    const dice = featureOf(actor, "Ryuo - Dice");
    const n = dice?.system.uses.value ?? 0;
    if (!target || !n) return;
    const faces = actor.getRollData().scale?.["ryuo-samurai"]?.ryuo?.faces ?? 6;
    const r = await new Roll(`${n}d${faces}`).evaluate();
    await r.toMessage({ speaker: ChatMessage.getSpeaker({ actor }), flavor: `Peach Meadow Ten Fists: all ${n} Ryuo Dice (bypasses temporary hit points and Zoan forms)` });
    await dice.update({ "system.uses.spent": dice.system.uses.max });
    const t = target.actor, base = game.actors.get(t.flags?.dnd5e?.originalActor) ?? t;
    await gm("updateActor", base.uuid, { "system.attributes.hp.value": Math.max(0, base.system.attributes.hp.value - r.total) });
  },

  /* ---------- Martial Artist ---------- */
  async soulWeapon(actor) {
    const ok = actor.items.filter(i => i.type === "weapon" && ["simpleM", "simpleR", "martialM", "martialR"].includes(i.system.type?.value)
      && !i.system.properties.has("hvy") && !i.system.properties.has("spc") && i.system.proficient !== 0);
    if (!ok.length) return notify("No eligible weapon (simple or martial, proficient, not heavy or special).", "warn");
    const r = await formDialog("Soul Weapon", selectField("w", "Weapon", ok.map(w => ({ value: w.id, label: w.name })), ok.find(w => w.flags?.[MODULE]?.soulWeapon)?.id ?? ok[0].id), { ok: "Focus ki" });
    const w = ok.find(x => x.id === r?.w);
    if (!w) return;
    for (const o of actor.items.filter(i => i.flags?.[MODULE]?.soulWeapon && i !== w)) {
      const props = new Set(o.system.properties); if (o.flags[MODULE].addedFinesse) props.delete("fin");
      await o.update({ [`flags.${MODULE}.-=soulWeapon`]: null, [`flags.${MODULE}.-=addedFinesse`]: null, "system.properties": [...props] });
    }
    const had = w.system.properties.has("fin");
    await w.update({ [`flags.${MODULE}.soulWeapon`]: true, [`flags.${MODULE}.addedFinesse`]: !had, "system.properties": [...new Set([...w.system.properties, "fin"])] });
    chat(actor, "Soul Weapon", `<p>${esc(w.name)} now counts as a martial artist weapon.</p>`);
  },
  async deflectProjectile(actor) {
    const lvl = classLevel(actor, "martial-artist");
    const r = await new Roll(`1d10 + ${mod(actor, "dex")} + ${lvl}`).evaluate();
    await r.toMessage({ speaker: ChatMessage.getSpeaker({ actor }), flavor: "Deflect Projectile: damage reduced" });
    await gm("createEffects", actor.uuid, [reductionEffect("Deflect Projectile", r.total)]);
    const last = lastAttackOn(actor);
    const ki = featureOf(actor, "Ki");
    if (last?.damage !== undefined && last.damage <= r.total && (ki?.system.uses.value ?? 0) >= 1
      && await confirm("Deflect Projectile", "<p>You reduced the damage to 0. Spend 1 ki point to redirect the attack?</p>")) {
      const self = tokenOf(actor);
      const near = canvas.tokens.placeables.filter(t => t.actor && t !== self && self && distance(t, self) <= 60);
      const c = await formDialog("Redirect", selectField("t", "Creature within 60 ft", near.map(t => ({ value: t.id, label: t.name })), near[0]?.id), { ok: "Redirect" });
      const t = near.find(x => x.id === c?.t);
      if (!t) return;
      await ki.update({ "system.uses.spent": ki.system.uses.spent + 1 });
      const dc = kiDC(actor);
      const s = await gm("rollSave", t.actor.uuid, "dex", dc, `Deflect Projectile (DC ${dc})`);
      if (s && !s.success) {
        const faces = actor.getRollData().scale?.["martial-artist"]?.arts?.faces ?? 6;
        const d = await new Roll(`2d${faces}`).evaluate();
        await d.toMessage({ speaker: ChatMessage.getSpeaker({ actor }), flavor: `Redirected at ${t.name}` });
        await gm("applyDamage", t.actor.uuid, [{ value: d.total, type: last.type ?? "piercing" }]);
      }
    }
  },
  slowFall: actor => chat(actor, "Slow Fall", `<p>Falling damage reduced by <b>${5 * classLevel(actor, "martial-artist")}</b>.</p>`),
  stomachChakra: actor => actor.shortRest({ dialog: true, chat: true, newDay: false }),
  async rootChakra(actor, item) {
    const opts = statusChoices(actor, ["charmed", "frightened", "poisoned"]);
    if (!opts.length) { await refund(item); return notify("You aren't charmed, frightened or poisoned.", "warn"); }
    const r = await formDialog("Root Chakra", selectField("s", "Remove", opts, opts[0].value), { ok: "Remove" });
    if (r?.s) await actor.toggleStatusEffect(r.s, { active: false });
  },
  async stylishBoost(actor) {
    const temp = Math.ceil(classLevel(actor, "martial-artist") / 2);
    if ((actor.system.attributes.hp.temp ?? 0) < temp) await actor.update({ "system.attributes.hp.temp": temp });
    await actor.createEmbeddedDocuments("ActiveEffect", [eff({ name: "Stylish Boost", rounds: 1, special: ["turnEndSource"], img: "icons/skills/movement/feet-winged-boots-brown.webp",
      changes: [C("flags.midi-qol.advantage.attack.all", "custom", `/kick/i.test(item?.name ?? "")`)], flags: { stylish: { hits: {} } },
      desc: "Advantage on unarmed kick attacks; kicks deal +2 damage, +2 more for each later kick hit on the same creature." })]);
    chat(actor, "Stylish Boost", `<p>${esc(actor.name)} strikes a pose: ${temp} temporary hit points, advantage on kicks and growing kick damage until the end of their next turn.</p>`);
  },
  async hellsFury(actor) {
    const target = firstTarget();
    const kick = actor.items.find(i => i.type === "weapon" && /unarmed kick/i.test(i.name) && !/flaming/i.test(i.name)) ?? actor.items.find(i => i.type === "weapon" && /kick/i.test(i.name));
    if (!target || !kick) return notify("Target a creature and have an Unarmed Kick on your sheet.", "warn");
    const attack = kick.system.activities.find(a => a.type === "attack");
    for (let i = 0; i < 8; i++) {
      if ((target.actor?.system.attributes.hp.value ?? 0) <= 0) break;
      await attack.use({ midiOptions: { targetUuids: [target.document.uuid], fastForwardAttack: true, fastForwardDamage: true, autoRollAttack: true, autoRollDamage: "always" } }, { configure: false }, {});
      await new Promise(r => setTimeout(r, 400));
    }
    await pushAway(actor, target, 20);
    await gm("addStatus", target.actor.uuid, "prone");
  },

  /* ---------- Priest ---------- */
  choosePriestSpells: actor => choosePriestSpells(actor),
  chooseMarksmanTactics: actor => chooseMarksmanTactics(actor),
  ...MK.HANDLERS,
  async willOfDivine(actor, item, activity, workflow) {
    const lvl = classLevel(actor, "priest");
    const threshold = lvl >= 17 ? 4 : lvl >= 14 ? 3 : lvl >= 11 ? 2 : lvl >= 8 ? 1 : lvl >= 5 ? 0.5 : -1;
    const dc = actor.system.attributes.spell?.dc ?? 10;
    const out = [];
    for (const t of workflow?.failedSaves ?? []) {
      const a = t.actor;
      if (!a || a.system.details?.type?.value !== "humanoid" && a.type !== "character") { out.push(`${esc(t.name)} (not humanoid, unaffected)`); continue; }
      const cr = Number(a.system.details?.cr ?? a.system.details?.level ?? 99);
      if (a.type === "npc" && cr <= threshold) {
        await gm("addStatus", a.uuid, "unconscious");
        out.push(`${esc(t.name)} is knocked unconscious (Overwhelming Willpower)`);
        continue;
      }
      await gm("createEffects", a.uuid, [eff({ name: "Turned (Will of Divine)", seconds: 60, special: ["isDamaged"], img: "icons/magic/holy/prayer-hands-glowing-yellow.webp",
        origin: item.uuid, changes: [C("flags.midi-qol.OverTime", "override", `turn=end, saveAbility=wis, saveDC=${dc}, label=Will of Divine`)],
        desc: "Must spend its turns moving as far away as it can, can't willingly move within 30 ft of the priest, can't take reactions; its action can only be Dash or escaping an effect (Dodge if there is nowhere to move)." })]);
      out.push(`${esc(t.name)} is turned for 1 minute`);
    }
    if (out.length) chat(actor, "Will of Divine", `<p>${out.join("<br>")}</p>`);
  },
  async kamiCure(actor, item) {
    const t = firstTarget()?.actor ?? actor;
    const opts = statusChoices(t, ["poisoned", "diseased"]);
    if (!opts.length) { await item.update({ "system.uses.spent": Math.max(0, item.system.uses.spent - 5) }); return notify(`${t.name} isn't poisoned or diseased.`, "warn"); }
    const r = await formDialog("Kami's Will", selectField("s", "Cure", opts, opts[0].value), { ok: "Cure" });
    if (r?.s) await gm("removeStatus", t.uuid, r.s);
  },
  async spiritualWillpower(actor, item) {
    const lvl = classLevel(actor, "priest");
    let success = lvl >= 20;
    if (!success) {
      const r = await new Roll("1d100").evaluate();
      await r.toMessage({ speaker: ChatMessage.getSpeaker({ actor }), flavor: `Spiritual Willpower (succeeds on ${lvl} or lower)` });
      success = r.total <= lvl;
    }
    if (success) {
      await item.setFlag(MODULE, "lockedUntil", game.time.worldTime + 7 * 86400);
      await item.update({ "system.uses.spent": 0 });
    }
    chat(actor, "Spiritual Willpower", success ? "<p><b>The wish comes true.</b> The DM chooses its nature (any Priest spell or Priest domain spell effect would be appropriate). Available again in 7 days.</p>"
      : "<p>The wish goes unanswered. You can try again after a long rest.</p>");
  },
  async dispellingHand(actor, item) {
    const t = firstTarget()?.actor ?? actor;
    const opts = statusChoices(t, [...t.statuses]);
    if (!opts.length) { await refund(item); return notify(`${t.name} has no condition to end.`, "warn"); }
    const r = await formDialog("Dispelling Hand", selectField("s", `End a condition on ${t.name}`, opts, opts[0].value), { ok: "End" });
    if (r?.s) await gm("removeStatus", t.uuid, r.s);
  },
  async flamingAura(actor, item) {
    const dc = actor.system.attributes.spell?.dc ?? 10;
    await actor.createEmbeddedDocuments("ActiveEffect", [eff({ name: "Flaming Aura", seconds: 60, special: ["isIncapacitated"], origin: item.uuid,
      img: "icons/magic/fire/flame-burning-hand-orange.webp", changes: [C("ATL.light.dim", "upgrade", "30"), C("ATL.light.color", "override", "#ff6a00")],
      flags: { aura: { kind: "flamingAura", radius: 30, dc, formula: `${Math.max(0, mod(actor, "wis")) + Math.floor(classLevel(actor, "priest") / 2)}` } } })]);
  },

  /* ---------- Devilforged ---------- */
  infuseWeapon: actor => DF.infuseWeapon(actor),
  removeInfusion: actor => DF.removeInfusion(actor),
  bindInfusionSpells: actor => DF.bindInfusionSpells(actor),
  infusionFeatures: (actor, item) => DF.infusionFeatures(actor, item?.type === "weapon" ? item : null),
  infusionFeature: (actor, item, activity) => DF.useInfusionFeature(actor, item, activity),
  logiaSpells: (actor, item) => DF.chooseLogiaSpells(actor, item?.type === "weapon" ? item : null),
  protoWeapon: actor => DF.protoWeapon(actor),
  devilSwap: actor => DF.devilSwap(actor),
  fieldCalibration: actor => DF.fieldCalibration(actor),
  arsenalMods: actor => DF.arsenalMods(actor),
  zoanBeast: actor => chat(actor, "Green Blood: Zoan Beast", `<p>The weapon transforms into the infused Zoan's beast form (use the fruit's Beast Form stat block; it acts right after you and obeys your commands). It returns to weapon form at 0 hit points, beyond 60 feet, or when recalled as a bonus action.</p>`),
  async devilsBounty(actor) {
    const inf = featureOf(actor, "Infuse Devil Fruit");
    if (inf) await inf.update({ "system.uses.spent": 0 });
    chat(actor, "Devil's Bounty", "<p>All Devil Fruit Infusion Charges restored.</p>");
  },
  async volatileFusion(actor) {
    const r = await formDialog("Volatile Fusion", selectField("m", "Benefit", [
      { value: "expanded", label: "Expanded Fusion (+10 ft range or +5 ft to one area dimension)" },
      { value: "punishing", label: `Punishing Fusion (+${classLevel(actor, "devilforged")} damage to one creature)` },
      { value: "disruptive", label: `Disruptive Fusion (−${Math.floor(prof(actor) / 2)} to one creature's first save)` }], "punishing"), { ok: "Fuse" });
    if (r?.m === "punishing") {
      const t = firstTarget();
      if (t) await gm("applyDamage", t.actor.uuid, [{ value: classLevel(actor, "devilforged"), type: activeInfused(actor) ? infusionOf(activeInfused(actor)).damageType || "force" : "force" }]);
    }
    if (r) chat(actor, "Volatile Fusion", `<p>${esc({ expanded: "Expanded Fusion", punishing: "Punishing Fusion", disruptive: "Disruptive Fusion" }[r.m])}.</p>`);
  },

  /* ---------- Universal: Special Reactions, Healing Surge ---------- */
  async counterStrike(actor) {
    const last = lastAttackOn(actor);
    const attacker = last?.attackerTokenUuid ? (await fromUuid(last.attackerTokenUuid))?.object : null;
    const weapons = actor.items.filter(i => i.type === "weapon" && i.system.activities.some(a => a.type === "attack") && (i.system.equipped || i.system.type?.value === "natural"));
    if (!attacker || !weapons.length) return notify("No attacker or weapon to counter with.", "warn");
    const r = await formDialog("Counter Strike", selectField("w", `Attack ${attacker.name} with`, weapons.map(w => ({ value: w.id, label: w.name })), weapons[0].id), { ok: "Attack" });
    const w = weapons.find(x => x.id === r?.w);
    if (w) await w.system.activities.find(a => a.type === "attack").use({ midiOptions: { targetUuids: [attacker.document.uuid], workflowOptions: { notReaction: true } } }, {}, {});
  },
  async reduceByLevel(actor, item) {
    const r = await new Roll(`1d10 + ${actor.system.details.level || 1}`).evaluate();
    await r.toMessage({ speaker: ChatMessage.getSpeaker({ actor }), flavor: `${item.name}: damage reduced` });
    await gm("createEffects", actor.uuid, [reductionEffect(item.name, r.total)]);
  },
  async flashStep(actor) {
    const last = lastAttackOn(actor);
    const dc = last?.attackTotal ?? 10;
    const s = await actor.rollSavingThrow({ ability: "dex", target: dc }, { configure: false }, { data: { flavor: `Flash Step (against the attack roll, ${dc})` } });
    const ok = (s?.[0]?.total ?? 0) >= dc;
    if (ok) await actor.createEmbeddedDocuments("ActiveEffect", [reductionEffect("Flash Step", 999)]);
    const self = tokenOf(actor);
    const p = self && await pickPoint("Flash Step: click an unoccupied space within 10 feet");
    if (p && distance(self, p) <= 10) await gm("moveToken", self.document.uuid, p.x - self.w / 2, p.y - self.h / 2);
    chat(actor, "Flash Step", `<p>${ok ? "Dodged: no damage from the attack." : "Too slow: full damage."}</p>`);
  },
  async shieldBashProne(actor, item, activity, workflow) {
    for (const t of workflow?.hitTargets ?? []) await gm("addStatus", t.actor.uuid, "prone");
  },
  async healingSurge(actor, item) {
    const hd = actor.system.attributes.hd;
    const avail = hd?.value ?? 0;
    const max = Math.max(1, Math.floor((hd?.max ?? actor.system.details.level) / 2));
    if (avail < 1) { await refund(item); return notify("No Hit Dice left.", "warn"); }
    const n = Math.min(max, avail);
    const r = await formDialog("Healing Surge", `<p>Spend up to ${n} Hit Dice (half your total, minimum 1). ${avail} available.</p>
      <div class="form-group"><label>Hit Dice</label><input type="number" name="n" value="${n}" min="1" max="${n}"></div>`, { ok: "Surge" });
    const count = Math.max(1, Math.min(n, Number(r?.n) || 0));
    if (!r) return refund(item);
    for (let i = 0; i < count; i++) await actor.rollHitDie({ denomination: actor.system.attributes.hd.largestAvailable }, { configure: false });
  }
};
