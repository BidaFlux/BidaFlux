import { decodeAbiParameters, decodeFunctionData, parseAbi, type Address } from "viem";
import { lasna } from "./chains";
import { deployment } from "./config";
import type { IndexSnapshot } from "./indexTypes";
import { getRawLogs, snapshotRawLogs, type DecodedLog } from "./logs";

/**
 * Lasna's system contract. For every callback a reactive contract requests it emits
 * `CallbackRequest(uint256 indexed chainId, address indexed sender, address indexed recipient, uint8 version, bytes config)`,
 * where `config` is the ABI-encoded `CallbackConfiguration_V_1_0 { chainId, recipient, gasLimit, payload }` (version 0).
 * Checked against real Lasna logs on 2026-12-03.
 */
export const SYSTEM_CONTRACT: Address = "0x8888888888888888888888888888888888888888";
/** keccak256("CallbackRequest(uint256,address,address,uint8,bytes)") */
export const CALLBACK_TOPIC = "0xef94dbc611c4b95bf4b8ba34b413972180c2faf26fbb480befacedd83e07b133";
const CALLBACK_VERSION_V1 = 0;
const callbackConfigV1 = [
  {
    type: "tuple",
    components: [
      { name: "chainId", type: "uint256" },
      { name: "recipient", type: "address" },
      { name: "gasLimit", type: "uint64" },
      { name: "payload", type: "bytes" },
    ],
  },
] as const;

const callbackAbi = parseAbi([
  "function settle(address rvm_, bytes32 campaignId, bytes32 intentId, address buyer, uint256 srcChainId, uint256 lockAmount, uint256 intentTs)",
  "function finalizeCampaign(address rvm_, bytes32 campaignId, bytes32 winnerIntentId, uint256 winnerChainId, uint256 price, address payout)",
  "function releaseIntent(address rvm_, bytes32 intentId)",
]);

/** One callback the coordinator asked Lasna to deliver, with the Lasna transaction that requested it. */
export interface ReactiveTx {
  txHash: `0x${string}`;
  blockNumber: bigint;
  /** Chain the callback was delivered to. */
  destChainId: number;
  kind: "settle" | "finalize" | "release";
  /** settle and release: the intent. finalize: the winning intent (zero when there is no winner). */
  intentId: `0x${string}`;
  campaignId?: `0x${string}`;
}

/** Decodes a CallbackRequest log: topic1 is the destination chain, data is `(uint8 version, bytes config)`. Undefined for any other call. */
export function decodeCallbackLog(l: { txHash: `0x${string}`; blockNumber: bigint; args: Record<string, any> }): ReactiveTx | undefined { // eslint-disable-line @typescript-eslint/no-explicit-any
  try {
    const [version, config] = decodeAbiParameters([{ type: "uint8" }, { type: "bytes" }], l.args.data);
    if (version !== CALLBACK_VERSION_V1) return undefined;
    const [{ payload }] = decodeAbiParameters(callbackConfigV1, config);
    const call = decodeFunctionData({ abi: callbackAbi, data: payload });
    const base = { txHash: l.txHash, blockNumber: l.blockNumber, destChainId: Number(BigInt(l.args.topics[1])) };
    if (call.functionName === "settle") return { ...base, kind: "settle", campaignId: call.args[1], intentId: call.args[2] };
    if (call.functionName === "finalizeCampaign") return { ...base, kind: "finalize", campaignId: call.args[1], intentId: call.args[2] };
    if (call.functionName === "releaseIntent") return { ...base, kind: "release", intentId: call.args[1] };
  } catch {
    /* not one of ours */
  }
  return undefined;
}

/** An address as a 32-byte log topic. */
export const pad = (a: string) => `0x${a.slice(2).toLowerCase().padStart(64, "0")}`;

/**
 * Topic filter for CallbackRequest logs from our coordinator (topic2, the sender) to our escrow and vaults (topic3, the recipient).
 * Undefined when no destination is configured. Shared by the browser query and the server index so the two cannot drift.
 */
export function callbackTopics(): (string | string[] | null)[] | undefined {
  const dests = [deployment.escrow, ...Object.values(deployment.vault)].filter((a): a is Address => Boolean(a));
  if (!dests.length) return undefined;
  return [CALLBACK_TOPIC, null, deployment.coordinator ? pad(deployment.coordinator) : null, dests.map(pad)];
}

function callbackQuery() {
  const from = deployment.fromBlock[lasna.id];
  const topics = callbackTopics();
  if (from === undefined || !topics) return undefined;
  return { chainId: lasna.id, address: SYSTEM_CONTRACT, topics };
}

const decodeAll = (logs: DecodedLog[]) =>
  logs.flatMap((l) => {
    const tx = decodeCallbackLog(l);
    return tx ? [tx] : [];
  });

/**
 * Every callback Lasna was asked to deliver to this deployment's contracts, found from the system contract's CallbackRequest logs.
 * Only calls from our coordinator to our escrow and vaults are read, so this is the coordinator's work and nothing else.
 */
export async function loadReactiveTxs(): Promise<ReactiveTx[]> {
  const q = callbackQuery();
  return q ? decodeAll(await getRawLogs(q)) : [];
}

/** The same from a server snapshot, without any network call; undefined when the snapshot does not cover Lasna. */
export function reactiveTxsFromSnapshot(s: IndexSnapshot | null | undefined): ReactiveTx[] | undefined {
  const q = callbackQuery();
  if (!q) return [];
  const logs = snapshotRawLogs(s, q);
  return logs && decodeAll(logs);
}
