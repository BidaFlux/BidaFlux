/** Test bUSD faucet rules, enforced by the UI: a fixed amount, at most once every 24 hours per wallet and chain. */

export const FAUCET_AMOUNT = 1_000n * 10n ** 6n; // 1,000 bUSD (6 decimals)
export const FAUCET_COOLDOWN_SEC = 24 * 60 * 60;

export interface ClaimWindow {
  canClaim: boolean;
  /** Unix seconds when the next claim opens; null when the wallet has never claimed. */
  nextAt: number | null;
  secondsLeft: number;
}

/** `lastClaimAt` is the timestamp of the wallet's latest faucet mint on that chain (null if none). */
export function claimWindow(lastClaimAt: number | null, nowSec: number): ClaimWindow {
  if (lastClaimAt === null) return { canClaim: true, nextAt: null, secondsLeft: 0 };
  const nextAt = lastClaimAt + FAUCET_COOLDOWN_SEC;
  const secondsLeft = Math.max(0, nextAt - nowSec);
  return { canClaim: secondsLeft === 0, nextAt, secondsLeft };
}

/** "5h 12m", "12m 3s", "40s". */
export function fmtWait(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}
