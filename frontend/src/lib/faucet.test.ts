import assert from "node:assert/strict";
import { test } from "node:test";
import { claimWindow, fmtWait, FAUCET_COOLDOWN_SEC } from "./faucet.js";

const T = 1_800_000_000;

test("a wallet that never claimed can claim", () => {
  assert.deepEqual(claimWindow(null, T), { canClaim: true, nextAt: null, secondsLeft: 0 });
});

test("a claim locks the faucet for exactly 24 hours", () => {
  assert.equal(claimWindow(T, T + 60).canClaim, false);
  assert.equal(claimWindow(T, T + FAUCET_COOLDOWN_SEC - 1).secondsLeft, 1);
  assert.equal(claimWindow(T, T + FAUCET_COOLDOWN_SEC).canClaim, true);
  assert.equal(claimWindow(T, T + 60).nextAt, T + FAUCET_COOLDOWN_SEC);
});

test("waits read plainly", () => {
  assert.equal(fmtWait(5 * 3600 + 12 * 60 + 9), "5h 12m");
  assert.equal(fmtWait(12 * 60 + 3), "12m 3s");
  assert.equal(fmtWait(40), "40s");
});
