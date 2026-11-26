import type { AuctionData } from "./auctionData";
import { reactiveFor, type Intent, type ReactiveLink } from "./intents";
import { blockTimestamp } from "./logs";
import type { ReactiveTx } from "./reactiveTxs";

export const REJECT_REASONS: Record<number, string> = {
  1: "campaign not active",
  2: "duplicate intent",
  3: "outside auction window",
  4: "stale (callback too late)",
  5: "chain not enabled",
  6: "lock below price",
};

export interface Step {
  chainId: number;
  txHash: `0x${string}`;
  ts: bigint;
}

export interface ActivityRow {
  intent: Intent;
  /** 1. Buyer's intent on the source chain. Its time is the event's own intentTs. */
  source: Step;
  /** 2. Escrow decision on Base. */
  decision?: Step;
  /** 3. Vault outcome on the buyer's chain. */
  vault?: Step;
  /** Lasna transactions that carried each callback, when found. */
  reactive: { hop1?: ReactiveLink; hop2?: ReactiveLink };
  /** Whole seconds between block timestamps; undefined until both ends exist. */
  hop1?: number;
  hop2?: number;
}

const diff = (a?: bigint, b?: bigint) => (a !== undefined && b !== undefined ? Number(b - a) : undefined);

type TimeOf = (chainId: number, blockNumber: bigint) => bigint | undefined;
type Located = { chainId: number; txHash: `0x${string}`; blockNumber: bigint };

/** Builds the rows when every needed block time is known; undefined otherwise. Never fills in a step that has no log. */
export function activityRows(data: AuctionData, reactive: ReactiveTx[], timeOf: TimeOf): ActivityRow[] | undefined {
  let complete = true;
  const step = (r?: Located): Step | undefined => {
    if (!r) return undefined;
    const ts = timeOf(r.chainId, r.blockNumber);
    if (ts === undefined) complete = false;
    return { chainId: r.chainId, txHash: r.txHash, ts: ts ?? 0n };
  };
  const rows = data.intents.map((intent): ActivityRow => {
    const decision = step(intent.decision);
    const vault = step(intent.vault);
    const source: Step = { chainId: intent.source.chainId, txHash: intent.source.txHash, ts: intent.intentTs };
    return {
      intent,
      source,
      decision,
      vault,
      reactive: reactiveFor(intent, reactive),
      hop1: diff(source.ts, decision?.ts),
      hop2: diff(decision?.ts, vault?.ts),
    };
  });
  return complete ? rows.sort((a, b) => Number(b.source.ts - a.source.ts)) : undefined;
}

/** Adds block timestamps (cached per block, usually already known from the server index) to the shared intent data. */
export async function buildActivity(data: AuctionData, reactive: ReactiveTx[]): Promise<ActivityRow[]> {
  const times = new Map<string, bigint>();
  const needed = data.intents.flatMap((i) => [i.decision, i.vault]).filter((r): r is NonNullable<typeof r> => Boolean(r));
  await Promise.all(needed.map(async (r) => times.set(`${r.chainId}:${r.blockNumber}`, await blockTimestamp(r.chainId, r.blockNumber))));
  return activityRows(data, reactive, (chainId, blockNumber) => times.get(`${chainId}:${blockNumber}`))!;
}
