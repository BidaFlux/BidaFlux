import { promises as fs } from "node:fs";
import path from "node:path";
import { createPublicClient, http, parseEventLogs, type Address, type PublicClient } from "viem";
import { escrowAbi } from "@/abi";
import { readCampaign, serializeCampaign, type SerializedCampaign } from "../campaign";
import { baseSepolia, lasna, unichainSepolia } from "../chains";
import { deployment } from "../config";
import type { IndexedChain, IndexedLog, IndexSnapshot } from "../indexTypes";
import { publicClientFor, scanWindows } from "../logs";
import { CALLBACK_TOPIC, pad, SYSTEM_CONTRACT } from "../reactiveTxs";

/**
 * Server-side log index. Scans the app's contracts once (one query covers every contract on a chain), saves the result to
 * disk, then only reads new blocks. The browser gets everything in one request from /api/logs instead of scanning millions
 * of blocks on every visit.
 *
 * Blocks within CONFIRMATIONS of the head are re-read on every refresh and never stored, so a log that a lagging RPC node
 * missed, or a short reorg, can never leave a permanent gap.
 */

const CONFIRMATIONS = 64n;
/** How often the index follows the chains while someone is using the app. */
const REFRESH_MS = 2_000;
/**
 * Stop following the chains after this long without a request. Long enough to cover someone working through the Sell wizard
 * (which reads no logs) and then opening Auctions, so a new auction is already in the index.
 */
const ACTIVE_MS = 10 * 60_000;
/** A snapshot older than this gets a short wait for a fresh one before it is served. */
const STALE_MS = 15_000;
const STALE_WAIT_MS = 250;
const SAVE_EVERY_MS = 30_000;
const SCAN_CONCURRENCY = 6;
const TIME_CONCURRENCY = 8;
const CACHE_FILE = path.join(process.env.BIDAFLUX_CACHE_DIR || path.join(process.cwd(), ".cache"), "log-index-v1.json");

interface Source {
  chainId: number;
  address: Address[];
  topics?: (string | string[] | null)[];
  from: bigint;
}

interface ChainState {
  /** First block not yet stored. */
  next: bigint;
  logs: IndexedLog[];
}

interface State {
  loaded: boolean;
  fingerprint: string;
  chains: Map<number, ChainState>;
  times: Map<string, string>;
  snapshot?: IndexSnapshot;
  snapshotAt: number;
  refreshing?: Promise<void>;
  following: boolean;
  lastRequest: number;
  savedAt: number;
}

// Kept on globalThis so the startup hook and the route handler share one index, also across dev reloads.
const g = globalThis as typeof globalThis & { __bidafluxIndex?: State };
const state: State = (g.__bidafluxIndex ??= {
  loaded: false,
  fingerprint: "",
  chains: new Map(),
  times: new Map(),
  snapshotAt: 0,
  following: false,
  lastRequest: 0,
  savedAt: 0,
});

const present = (a: (Address | undefined)[]) => a.filter((x): x is Address => Boolean(x));

/** What to index on each chain: only the configured deployment, never arbitrary addresses. */
function sources(): Source[] {
  const out: Source[] = [];
  const add = (chainId: number, address: Address[], topics?: Source["topics"]) => {
    const from = deployment.fromBlock[chainId];
    if (address.length && from !== undefined) out.push({ chainId, address, topics, from });
  };
  add(baseSepolia.id, present([deployment.escrow, deployment.nft, deployment.itemTicket, deployment.vault[baseSepolia.id], deployment.token[baseSepolia.id]]));
  add(unichainSepolia.id, present([deployment.vault[unichainSepolia.id], deployment.token[unichainSepolia.id]]));
  const dests = present([deployment.escrow, ...Object.values(deployment.vault)]);
  if (dests.length) add(lasna.id, [SYSTEM_CONTRACT], [CALLBACK_TOPIC, null, dests.map(pad)]);
  return out;
}

const fingerprint = () => JSON.stringify(sources().map((s) => [s.chainId, s.address, s.topics ?? null, s.from.toString()]));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface RpcLog {
  address: string;
  blockNumber: `0x${string}`;
  logIndex: `0x${string}`;
  transactionHash: `0x${string}`;
  topics: `0x${string}`[];
  data: `0x${string}`;
}

/**
 * Full-history RPCs for chains whose main RPC load-balances over some pruned nodes. publicnode's Unichain Sepolia answers
 * "pruned history unavailable" for a few block windows (one of them holds real vault events); the official RPC has them but
 * only accepts 1,000-block ranges, so it is only used for the exact windows the main RPC cannot serve.
 */
const ARCHIVE: Record<number, { client: PublicClient; maxRange: bigint }> = {
  [unichainSepolia.id]: { client: createPublicClient({ chain: unichainSepolia, transport: http("https://sepolia.unichain.org") }) as PublicClient, maxRange: 1_000n },
};

const isPruned = (e: unknown) => {
  const err = e as { message?: string; details?: string; shortMessage?: string };
  return /pruned|history.*unavailable|missing trie node/i.test(`${err?.shortMessage ?? ""} ${err?.details ?? ""} ${err?.message ?? ""}`);
};

function fetcher(s: Source) {
  const query = (client: PublicClient, from: bigint, to: bigint) =>
    client.request({
      method: "eth_getLogs",
      params: [{ address: s.address, topics: s.topics as never, fromBlock: `0x${from.toString(16)}`, toBlock: `0x${to.toString(16)}` }],
    }) as Promise<RpcLog[]>;
  // On a pruned-history error, halve the window on the main RPC and send only the pieces it still cannot serve to the archive RPC.
  const resilient = async (from: bigint, to: bigint): Promise<RpcLog[]> => {
    try {
      return await query(publicClientFor(s.chainId), from, to);
    } catch (e) {
      const archive = ARCHIVE[s.chainId];
      if (!archive || !isPruned(e)) throw e;
      if (to - from + 1n <= archive.maxRange) return query(archive.client, from, to);
      const mid = from + (to - from) / 2n;
      return [...(await resilient(from, mid)), ...(await resilient(mid + 1n, to))];
    }
  };
  return async (from: bigint, to: bigint): Promise<IndexedLog[]> => {
    const logs = await resilient(from, to);
    return logs.map((l) => ({
      address: l.address.toLowerCase(),
      blockNumber: BigInt(l.blockNumber).toString(),
      logIndex: Number(l.logIndex),
      transactionHash: l.transactionHash,
      topics: l.topics,
      data: l.data,
    }));
  };
}

/** Runs `fn` over `items`, at most `limit` at a time. */
async function eachLimited<T>(items: T[], limit: number, fn: (item: T) => Promise<void>) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) await fn(items[i++]);
  }));
}

async function withTimes(chainId: number, logs: IndexedLog[]): Promise<IndexedLog[]> {
  const missing = [...new Set(logs.map((l) => l.blockNumber))].filter((b) => !state.times.has(`${chainId}:${b}`));
  await eachLimited(missing, TIME_CONCURRENCY, async (b) => {
    const block = await publicClientFor(chainId).getBlock({ blockNumber: BigInt(b) });
    state.times.set(`${chainId}:${b}`, block.timestamp.toString());
  });
  return logs.map((l) => ({ ...l, ts: state.times.get(`${chainId}:${l.blockNumber}`) }));
}

async function refreshChain(s: Source): Promise<IndexedChain> {
  const fetchWindow = fetcher(s);
  const head = await publicClientFor(s.chainId).getBlockNumber();
  const stored = state.chains.get(s.chainId) ?? { next: s.from, logs: [] };
  const safe = head > CONFIRMATIONS ? head - CONFIRMATIONS : 0n;
  if (stored.next <= safe) {
    const found = await scanWindows(s.chainId, stored.next, safe, fetchWindow, SCAN_CONCURRENCY);
    state.chains.set(s.chainId, { next: safe + 1n, logs: [...stored.logs, ...found] });
  }
  const confirmed = state.chains.get(s.chainId) ?? stored;
  const recent = confirmed.next <= head ? await scanWindows(s.chainId, confirmed.next, head, fetchWindow) : [];
  return { head: head.toString(), logs: await withTimes(s.chainId, [...confirmed.logs, ...recent]) };
}

interface CacheFile {
  fingerprint: string;
  chains: Record<string, { next: string; logs: IndexedLog[] }>;
  times: Record<string, string>;
  snapshot?: IndexSnapshot;
}

async function load() {
  if (state.loaded) return;
  state.loaded = true;
  state.fingerprint = fingerprint();
  try {
    const file = JSON.parse(await fs.readFile(CACHE_FILE, "utf8")) as CacheFile;
    if (file.fingerprint !== state.fingerprint) return; // different deployment: start over
    for (const [id, c] of Object.entries(file.chains)) state.chains.set(Number(id), { next: BigInt(c.next), logs: c.logs });
    for (const [k, v] of Object.entries(file.times)) state.times.set(k, v);
    if (file.snapshot) {
      state.snapshot = file.snapshot;
      state.snapshotAt = 0; // served right away, but always counts as stale
    }
  } catch {
    /* no cache yet */
  }
}

async function save(force = false) {
  if (!force && Date.now() - state.savedAt < SAVE_EVERY_MS) return;
  state.savedAt = Date.now();
  const file: CacheFile = {
    fingerprint: state.fingerprint,
    chains: Object.fromEntries([...state.chains].map(([id, c]) => [id, { next: c.next.toString(), logs: c.logs }])),
    times: Object.fromEntries(state.times),
    snapshot: state.snapshot,
  };
  try {
    await fs.mkdir(path.dirname(CACHE_FILE), { recursive: true });
    const tmp = `${CACHE_FILE}.${process.pid}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(file));
    await fs.rename(tmp, CACHE_FILE);
  } catch (e) {
    console.warn("[log-index] could not save cache:", (e as Error).message);
  }
}

/** AuctionEscrow.campaigns(id) for every CampaignCreated, in one multicall, so the browser needs no RPC call to list auctions. */
async function readCampaigns(base: IndexedChain | undefined): Promise<SerializedCampaign[] | undefined> {
  if (!base || !deployment.escrow) return undefined;
  const escrow = deployment.escrow.toLowerCase();
  const created = parseEventLogs({
    abi: escrowAbi,
    eventName: "CampaignCreated",
    logs: base.logs.filter((l) => l.address === escrow).map((l) => ({ ...l, blockNumber: BigInt(l.blockNumber) })) as never,
    strict: false,
  }) as unknown as { args: { campaignId: `0x${string}` } }[];
  const campaigns = await Promise.all(created.map((l) => readCampaign(l.args.campaignId)));
  return campaigns.map(serializeCampaign);
}

/** One pass over every chain. A chain that fails keeps its previous data; the others still update. */
function refresh(): Promise<void> {
  state.refreshing ??= (async () => {
    await load();
    const firstSave = state.chains.size === 0;
    const results = await Promise.allSettled(sources().map(async (s) => [s.chainId, await refreshChain(s)] as const));
    const chains = { ...(state.snapshot?.chains ?? {}) };
    let updated = false;
    for (const r of results) {
      if (r.status === "fulfilled") {
        chains[r.value[0]] = r.value[1];
        updated = true;
      } else console.warn("[log-index] refresh failed:", (r.reason as Error)?.message ?? r.reason);
    }
    if (updated) {
      state.snapshot = { chains, campaigns: await readCampaigns(chains[baseSepolia.id]).catch((e) => {
        console.warn("[log-index] campaign read failed:", (e as Error)?.message ?? e);
        return state.snapshot?.campaigns;
      }) };
      state.snapshotAt = Date.now();
      await save(firstSave);
    } else if (!state.snapshot) throw (results.find((r) => r.status === "rejected") as PromiseRejectedResult).reason;
  })().finally(() => {
    state.refreshing = undefined;
  });
  return state.refreshing;
}

/** Keeps the index following the chains while requests keep coming, then goes quiet. */
function follow() {
  state.lastRequest = Date.now();
  if (state.following) return;
  state.following = true;
  void (async () => {
    while (Date.now() - state.lastRequest < ACTIVE_MS) {
      await refresh().catch(() => undefined);
      await sleep(REFRESH_MS);
    }
  })().finally(() => {
    state.following = false;
  });
}

/** Starts the first scan in the background when the server boots, so the first visitor does not wait for it. */
export function warmUp() {
  refresh().catch((e) => console.warn("[log-index] warm-up failed:", (e as Error)?.message ?? e));
}

/**
 * For server-rendering pages: the latest snapshot without ever waiting for a full scan (a cold server renders the page
 * without data and the browser loads it from /api/logs instead). A stale snapshot gets the same short wait as the API.
 */
export async function pageSnapshot(): Promise<IndexSnapshot | null> {
  await load();
  follow();
  if (!state.snapshot) {
    void refresh().catch(() => undefined);
    return null;
  }
  if (Date.now() - state.snapshotAt > STALE_MS) await Promise.race([refresh().catch(() => undefined), sleep(STALE_WAIT_MS)]);
  return state.snapshot;
}

/** The latest snapshot, or null if the very first scan failed. Only the first ever scan is waited for in full. */
export async function getSnapshot(): Promise<IndexSnapshot | null> {
  await load(); // a saved snapshot is served at once, even before the first refresh after a restart
  follow();
  if (!state.snapshot) {
    await refresh().catch(() => undefined);
    return state.snapshot ?? null;
  }
  if (Date.now() - state.snapshotAt > STALE_MS) await Promise.race([refresh().catch(() => undefined), sleep(STALE_WAIT_MS)]);
  return state.snapshot;
}
