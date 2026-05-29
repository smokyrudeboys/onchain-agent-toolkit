/**
 * Phase classifier — pure function, zero RPC.
 *
 * Categorizes a token into a lifecycle phase based on already-fetched state.
 * Useful as a routing gate: snipers run on `birth/early`, traders on `mid/late`,
 * dip-buyers on `graduated`.
 */

/**
 * @param {object} state
 * @param {boolean} state.complete — bonding curve graduated to DEX
 * @param {number}  state.bondingCurveProgressPct — 0-100
 * @param {number}  state.ageMinutes — minutes since pair creation
 * @param {number}  state.volumeH1Usd — last-hour volume in USD (post-grad only)
 * @returns {'birth'|'early'|'mid_curve'|'late_curve'|'graduated'|'dead'}
 */
export function classifyPhase(state) {
  const { complete, bondingCurveProgressPct: pct, ageMinutes, volumeH1Usd } = state;

  if (complete) {
    if (volumeH1Usd != null && volumeH1Usd < 100 && ageMinutes > 30) return 'dead';
    return 'graduated';
  }

  if (pct == null) return 'birth';

  if (pct < 5) {
    if (ageMinutes != null && ageMinutes > 30) return 'dead';
    return 'birth';
  }
  if (pct < 25) return 'early';
  if (pct < 70) return 'mid_curve';
  return 'late_curve';
}
