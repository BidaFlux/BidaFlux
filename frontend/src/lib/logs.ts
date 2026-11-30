import { createPublicClient, getAbiItem, http, parseEventLogs, type Abi, type Address, type PublicClient } from "viem";
import { chainById, lasna } from "./chains";
import { deployment } from "./config";
import type { IndexedLog, IndexSnapshot } from "./indexTypes";
import { isRateLimited, nextChunk } from "./rpcRange";

const clients = new Map<number, PublicClient>();

/** Read-only client for a chain, using the configured RPC. Cached per chain. Contract reads are batched into one multicall where the chain has one. */
export function publicClientFor(chainId: number): PublicClient {
  let c = clients.get(chainId);
  if (!c) {
    const chain = chainById(chainId);
    if (!chain) throw new Error(`Unsupported chain ${chainId}`);
    c = createPublicClient({
      chain,
      transport: http(deployment.rpc[chainId] ?? chain.rpcUrls.default.http[0]),
      batch: chain.contracts?.multicall3 ? { multicall: true } : undefined,
    }) as PublicClient;
    clients.set(chainId, c);
  }
  return c;
}

export interface DecodedLog {
  chainId: number;
  txHash: `0x${string}`;
  blockNumber: bigint;
  logIndex: number;
  args: Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
}

const START_CHUNK = 50_000n;
/** Ranges some RPCs are known to cap at, so the first request already fits. */
const KNOWN_CHUNK: Record<number, bigint> = { [lasna.id]: 30_000n };
const MAX_RETRIES = 6;
const CONCURRENCY = 3;
const MAX_WINDOWS = 5_000;

/** Largest range each RPC has accepted so far, learned from its own error messages. */
const learnedChunk = new Map<number, bigint>();

interface Scan<T> {
  next: bigint;
  items: T[];
}
const scans = new Map<string, Scan<unknown>>();
const queues = new Map<string, Promise<unknown>>();

export interface LogQuery {
  chainId: number;
  address: Address;
  abi: Abi;
  eventName: string;
  args?: Record<string, unknown>;
}

/** Runs scans that share a key one after another, so they never fetch the same blocks twice. */
function queued<T>(key: string, job: () => Promise<T>): Promise<T> {
  const run = (queues.get(key) ?? Promise.resolve()).then(job);
  queues.set(key, run.catch(() => undefined));
  return run;
}

type RawLog = Awaited<ReturnType<PublicClient["getLogs"]>>[number];

// ---- Server index (/api/logs) -------------------------------------------------------------------------------------------
// The Next.js server keeps every log the app's contracts emitted, with block times, and serves them in one request. The browser
// reads that instead of scanning millions of blocks itself, and only falls back to scanning when the index is unavailable.

const SNAPSHOT_REUSE_MS = 3_000;
let snapshot: { at: number; promise: Promise<IndexSnapshot | null> } | undefined;

/** The server index's latest snapshot, or null when it is unavailable (the caller then reads the chains directly). */
export function serverIndex(): Promise<IndexSnapshot | null> {
  if (typeof window === "undefined") return Promise.resolve(null);
  if (snapshot && Date.now() - snapshot.at < SNAPSHOT_REUSE_MS) return snapshot.promise;
  const promise = fetch("/api/logs", { cache: "no-store" })
    .then((r) => (r.ok ? (r.json() as Promise<IndexSnapshot>) : null))
    .catch(() => null)
    .then((s) => {
      if (s) seedBlockTimes(s);
      return s;
    });
  snapshot = { at: Date.now(), promise };
  return promise;
}

function seedBlockTimes(s: IndexSnapshot) {
  for (const [id, chain] of Object.entries(s.chains))
    for (const l of chain.logs) if (l.ts !== undefined) blockTimes.set(`${id}:${l.blockNumber}`, BigInt(l.ts));
}

/** Block time from a snapshot (no RPC), or undefined when the snapshot does not have it. */
export function snapshotTime(s: IndexSnapshot, chainId: number, blockNumber: bigint): bigint | undefined {
  const key = blockNumber.toString();
  const ts = s.chains[chainId]?.logs.find((l) => l.blockNumber === key)?.ts;
  return ts === undefined ? undefined : BigInt(ts);
}

const sameAddress = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** A snapshot's logs for one chain and address, or undefined when the snapshot does not cover that chain. */
function logsFrom(s: IndexSnapshot | null | undefined, chainId: number, address: Address): IndexedLog[] | undefined {
  return s?.chains[chainId]?.logs.filter((l) => sameAddress(l.address, address));
}

async function indexedLogs(chainId: number, address: Address): Promise<IndexedLog[] | undefined> {
  return logsFrom(await serverIndex(), chainId, address);
}

const toRawLogs = (logs: IndexedLog[]) =>
  logs.map((l) => ({ ...l, address: l.address as Address, blockNumber: BigInt(l.blockNumber) })) as unknown as RawLog[];

const toDecodedRaw = (chainId: number, logs: IndexedLog[]): DecodedLog[] =>
  logs.map((l) => ({ chainId, txHash: l.transactionHash, blockNumber: BigInt(l.blockNumber), logIndex: l.logIndex, args: { topics: l.topics, data: l.data } }));

function topicsMatch(logTopics: string[], filter: (string | string[] | null)[]): boolean {
  return filter.every((f, i) => {
    if (f === null) return true;
    const t = logTopics[i]?.toLowerCase();
    return Array.isArray(f) ? f.some((x) => x.toLowerCase() === t) : f.toLowerCase() === t;
  });
}

// ---- Reading logs ---------------------------------------------------------------------------------------------------------

/** Every log a contract has emitted since its deployment block. One scan per contract, however many events are read from it. */
async function contractLogs(chainId: number, address: Address): Promise<RawLog[]> {
  const indexed = await indexedLogs(chainId, address);
  if (indexed) return toRawLogs(indexed);
  const key = `contract:${chainId}:${address}`;
  return queued(key, () =>
    windowedScan<RawLog>(key, chainId, (from, to) => publicClientFor(chainId).getLogs({ address, fromBlock: from, toBlock: to }) as Promise<RawLog[]>),
  );
}

/**
 * One event's logs for a contract, from its deployment block to the chain head. Comes from the server index when it is
 * available; otherwise the contract is scanned once, in windows sized to what the RPC accepts, and cached, so reading more
 * events from it costs nothing and later calls only scan new blocks.
 * Without a configured deployment block it only looks at the most recent window rather than guessing.
 */
export async function getEventLogs(opts: LogQuery): Promise<DecodedLog[]> {
  return decodeEvents(opts, await contractLogs(opts.chainId, opts.address));
}

/** Same as getEventLogs, but from a snapshot and without any network call. Undefined when the snapshot lacks that chain. */
export function snapshotEventLogs(s: IndexSnapshot | null | undefined, opts: LogQuery): DecodedLog[] | undefined {
  const logs = logsFrom(s, opts.chainId, opts.address);
  return logs && decodeEvents(opts, toRawLogs(logs));
}

function decodeEvents(opts: LogQuery, raw: RawLog[]): DecodedLog[] {
  const event = getAbiItem({ abi: opts.abi, name: opts.eventName });
  if (!event || event.type !== "event") throw new Error(`No event ${opts.eventName}`);
  const parsed = parseEventLogs({ abi: opts.abi, eventName: opts.eventName as never, args: opts.args as never, logs: raw as never, strict: false });
  return (parsed as unknown as { transactionHash: `0x${string}`; blockNumber: bigint; logIndex: number; args: Record<string, unknown> }[]).map((l) => ({
    chainId: opts.chainId,
    txHash: l.transactionHash,
    blockNumber: l.blockNumber,
    logIndex: l.logIndex,
    args: l.args,
  }));
}

/** Same as getRawLogs, from a snapshot and without any network call. Undefined when the snapshot lacks that chain. */
export function snapshotRawLogs(s: IndexSnapshot | null | undefined, opts: { chainId: number; address: Address; topics: (string | string[] | null)[] }): DecodedLog[] | undefined {
  const logs = logsFrom(s, opts.chainId, opts.address);
  return logs && toDecodedRaw(opts.chainId, logs.filter((l) => topicsMatch(l.topics, opts.topics)));
}

/** Raw topic query (for events that are not in any ABI we ship). `args` holds `topics` and `data` as hex. */
export async function getRawLogs(opts: { chainId: number; address: Address; topics: (string | string[] | null)[] }): Promise<DecodedLog[]> {
  const indexed = await indexedLogs(opts.chainId, opts.address);
  if (indexed) return toDecodedRaw(opts.chainId, indexed.filter((l) => topicsMatch(l.topics, opts.topics)));
  const key = ["raw", opts.chainId, opts.address, JSON.stringify(opts.topics)].join(":");
  return queued(key, () =>
    windowedScan<DecodedLog>(key, opts.chainId, async (from, to) => {
      const logs = (await publicClientFor(opts.chainId).request({
        method: "eth_getLogs",
        params: [{ address: opts.address, topics: opts.topics as never, fromBlock: `0x${from.toString(16)}`, toBlock: `0x${to.toString(16)}` }],
      })) as { transactionHash: `0x${string}`; blockNumber: `0x${string}`; logIndex: `0x${string}`; topics: string[]; data: string }[];
      return logs.map((l) => ({
        chainId: opts.chainId,
        txHash: l.transactionHash,
        blockNumber: BigInt(l.blockNumber),
        logIndex: Number(l.logIndex),
        args: { topics: l.topics, data: l.data },
      }));
    }),
  );
}

/**
 * Fetches `from..to` in windows sized to what the chain's RPC accepts, a few windows at a time, backing off on rate limits and
 * shrinking the window when the RPC says the range is too large. Throws if a window keeps failing, so callers never store a gap.
 */
export async function scanWindows<T>(
  chainId: number,
  from: bigint,
  to: bigint,
  fetchWindow: (from: bigint, to: bigint) => Promise<T[]>,
  concurrency = CONCURRENCY,
): Promise<T[]> {
  let chunk = learnedChunk.get(chainId) ?? KNOWN_CHUNK[chainId] ?? START_CHUNK;
  const found: T[] = [];
  let retries = 0;
  // Windows are independent, so a few are fetched at once; the results are only kept when the whole batch succeeds.
  for (let i = 0; from <= to; i += concurrency) {
    if (i >= MAX_WINDOWS) throw new Error("Too many log windows; set a higher-limit RPC for this chain.");
    const windows: [bigint, bigint][] = [];
    for (let f = from; f <= to && windows.length < concurrency; f += chunk) windows.push([f, f + chunk - 1n > to ? to : f + chunk - 1n]);
    try {
      const batch = await Promise.all(windows.map(([a, b]) => fetchWindow(a, b)));
      for (const items of batch) found.push(...items);
      from = windows[windows.length - 1][1] + 1n;
      retries = 0;
    } catch (e) {
      const err = e as { message?: string; details?: string; shortMessage?: string };
      const text = `${err.shortMessage ?? ""} ${err.details ?? ""} ${err.message ?? ""}`;
      if (isRateLimited(text) && retries < MAX_RETRIES) {
        // Back off and retry the same windows: 0.5s, 1s, 2s, ...
        await new Promise((r) => setTimeout(r, 500 * 2 ** retries++));
        continue;
      }
      const smaller = nextChunk(text, chunk);
      if (smaller === undefined) throw e;
      chunk = smaller;
      learnedChunk.set(chainId, chunk);
    }
  }
  return found;
}

async function windowedScan<T>(key: string, chainId: number, fetchWindow: (from: bigint, to: bigint) => Promise<T[]>): Promise<T[]> {
  const head = await publicClientFor(chainId).getBlockNumber();
  const prior = scans.get(key) as Scan<T> | undefined;
  const chunk = learnedChunk.get(chainId) ?? KNOWN_CHUNK[chainId] ?? START_CHUNK;
  const from = prior?.next ?? deployment.fromBlock[chainId] ?? (head > chunk ? head - chunk : 0n);
  const found = await scanWindows(chainId, from, head, fetchWindow);
  const all = [...(prior?.items ?? []), ...found];
  scans.set(key, { next: head + 1n, items: all });
  return [...all];
}

const blockTimes = new Map<string, bigint>();

/** Block timestamp in seconds, cached. Usually already known from the server index. */
export async function blockTimestamp(chainId: number, blockNumber: bigint): Promise<bigint> {
  const key = `${chainId}:${blockNumber}`;
  const hit = blockTimes.get(key);
  if (hit !== undefined) return hit;
  const block = await publicClientFor(chainId).getBlock({ blockNumber });
  blockTimes.set(key, block.timestamp);
  return block.timestamp;
}
