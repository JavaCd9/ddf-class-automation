/* Remembers the latest attack against each actor, for reactions that need the attacker, attack roll or damage. */
const LAST = new Map();

export function lastAttackOn(actor) {
  const v = LAST.get(actor?.uuid) ?? LAST.get(actor?.token?.actor?.uuid);
  return v && Date.now() - v.time < 60000 ? v : null;
}

export function registerTracking() {
  Hooks.on("midi-qol.AttackRollComplete", (workflow) => {
    for (const t of workflow.targets ?? []) {
      if (!t.actor) continue;
      LAST.set(t.actor.uuid, { time: Date.now(), attackTotal: workflow.attackTotal ?? workflow.attackRoll?.total, attackerTokenUuid: workflow.token?.document?.uuid,
        attackerUuid: workflow.actor?.uuid, workflowId: workflow.id });
    }
  });
  Hooks.on("midi-qol.DamageRollComplete", (workflow) => {
    const total = (workflow.damageRolls ?? []).reduce((n, r) => n + (r.total ?? 0), 0) + (workflow.bonusDamageRolls ?? []).reduce((n, r) => n + (r.total ?? 0), 0);
    const type = workflow.damageRolls?.[0]?.options?.type;
    for (const t of workflow.hitTargets?.size ? workflow.hitTargets : workflow.targets ?? []) {
      if (!t.actor) continue;
      const prev = LAST.get(t.actor.uuid);
      LAST.set(t.actor.uuid, { ...(prev?.workflowId === workflow.id ? prev : { attackerTokenUuid: workflow.token?.document?.uuid, attackerUuid: workflow.actor?.uuid }),
        time: Date.now(), damage: total, type, workflowId: workflow.id });
    }
  });
}
