// Deterministic economy rules. Every value here is exercised by the Buy Menu
// and the round-end flow; this module has no DOM or Three.js dependencies.

export const ECON = Object.freeze({
  START: 800,
  WIN: 3000,
  LOSS_STREAK: [1900, 2400, 2900],
  KILL: 200,
  PLANT: 300,
  CAP: 9000,
  OVERTIME: 5000,
  SURVIVE_NO_OBJECTIVE: 1000,
  LOSS_STEP: 500,
  SHIELD_PRICES: { light: 400, regen: 650, heavy: 1000 },
  SHIELD_ARMOR: { light: 25, regen: 25, heavy: 50 },
  SHIELD_ABSORB: { light: 0.5, regen: 0.5, heavy: 0.66 }
});

export function lossBonusForStreak(priorLossStreak) {
  const s = Math.max(0, Math.floor(priorLossStreak || 0));
  return 1900 + Math.min(2, s) * 500; // 1900 -> 2400 -> 2900 (stays 2900)
}

export function nextLossStreak(priorLossStreak, won) {
  return won ? 0 : Math.max(0, Math.floor(priorLossStreak || 0)) + 1;
}

/**
 * Income for one player after a round.
 * @param {object} p
 * @param {boolean} p.won                  did the player's team win the round
 * @param {number}  p.lossStreak           consecutive losses BEFORE this round (0,1,2,...)
 * @param {number}  p.kills                kills this round
 * @param {boolean} p.plant                did this player plant the Spike (300 to every attacker is handled by caller passing teamPlant)
 * @param {boolean} p.survivedWithoutObjective  attacker survived to time expiry without plant, or defender survived after detonation
 * @param {number}  [p.multiplier=1]       custom economy multiplier
 */
export function calculateRoundIncome({ won, lossStreak = 0, kills = 0, plant = false, survivedWithoutObjective = false, multiplier = 1 }) {
  let base;
  if (won) base = ECON.WIN;
  else if (survivedWithoutObjective) base = ECON.SURVIVE_NO_OBJECTIVE;
  else base = lossBonusForStreak(lossStreak);
  const total = base + Math.max(0, kills) * ECON.KILL + (plant ? ECON.PLANT : 0);
  return Math.round(total * (multiplier || 1));
}

export function capCredits(credits, cap = ECON.CAP) {
  return Math.max(0, Math.min(cap, Math.floor(credits)));
}

/**
 * Apply shield absorption to a single damage instance.
 * Heavy shield absorbs 66 % of the hit until its 50 armor pool is empty.
 * Returns { healthDamage, armorDamage, remainingArmor, remainingHealth, killed }.
 */
export function applyArmor(rawDamage, armor, shieldType, currentHealth = 100) {
  const rate = ECON.SHIELD_ABSORB[shieldType] || 0;
  const pool = Math.max(0, armor || 0);
  const absorbed = Math.min(pool, rawDamage * rate);
  const healthDamage = rawDamage - absorbed;
  const remainingArmor = Math.max(0, pool - absorbed);
  const health = Math.max(0, currentHealth - healthDamage);
  return { healthDamage, armorDamage: absorbed, remainingArmor, remainingHealth: health, killed: health <= 0 };
}

export function weaponFalloff(weapon, distance) {
  if (!weapon.falloff) return null;
  const { ranges, dmg } = weapon.falloff;
  for (let i = 0; i < ranges.length; i++) if (distance <= ranges[i]) return dmg[i];
  return dmg[dmg.length - 1];
}

/** Exact per-zone damage for one bullet at a given distance. */
export function weaponDamageAt(weapon, distance, zone = 'body') {
  const band = weaponFalloff(weapon, distance);
  const table = band || weapon.damages;
  return table[zone] ?? table.body;
}

export function shieldCost(type) { return ECON.SHIELD_PRICES[type] || 0; }
export function shieldArmor(type) { return ECON.SHIELD_ARMOR[type] || 0; }
