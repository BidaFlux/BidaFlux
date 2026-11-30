"use client";

import { useQuery } from "@tanstack/react-query";
import { zeroAddress } from "viem";
import { escrowAbi, nftAbi, tokenAbi, vaultAbi } from "@/abi";
import { deserializeCampaign, readCampaign, type Campaign } from "./campaign";
import { CANONICAL_CHAIN } from "./chains";
import { deployment } from "./config";
import { groupByCampaign, groupIntents, type Intent } from "./intents";
import type { IndexSnapshot } from "./indexTypes";
import { getEventLogs, serverIndex, snapshotEventLogs, type DecodedLog, type LogQuery } from "./logs";
import { useSeed } from "./seed";

/** An auction or vault event that is not part of an intent's lifecycle. Shown on Activity so every transaction has a place. */
export interface FeedEvent {
  kind: "created" | "reclaimed" | "deposited" | "withdrawn" | "minted" | "nftApproved" | "faucet" | "tokenApproved";
  chainId: number;
  txHash: `0x${string}`;
  blockNumber: bigint;
  campaignId?: `0x${string}`;
  tokenId?: bigint;
  account?: `0x${string}`;
  amount?: bigint;
  /** Approvals: who was approved. */
  spender?: `0x${string}`;
  /** Only CampaignCreated carries its own timestamp (start); other events need their block's. */
  ts?: bigint;
}

export interface AuctionData {
  /** Everything the app's own contracts emitted that is not an intent: mints, approvals, faucet, deposits, creations, reclaims. */
  feed: FeedEvent[];
  /** Newest first. */
  campaigns: Campaign[];
  /** Chains each campaign accepts bids from, from its ChainEnabled events. */
  enabledChains: Map<string, number[]>;
  intents: Intent[];
  intentsByCampaign: Map<string, Intent[]>;
}

type Logs = Record<string, DecodedLog[]>;

/** Every event the app reads, keyed by name (vault and token events per chain as `name:chainId`). */
function auctionQueries(): Record<string, LogQuery> {
  const canon = { chainId: CANONICAL_CHAIN.id, address: deployment.escrow!, abi: escrowAbi };
  const q: Record<string, LogQuery> = {
    created: { ...canon, eventName: "CampaignCreated" },
    enabled: { ...canon, eventName: "ChainEnabled" },
    settled: { ...canon, eventName: "Settled" },
    rejected: { ...canon, eventName: "IntentRejected" },
    reclaimed: { ...canon, eventName: "Reclaimed" },
  };
  const nft = deployment.nft;
  if (nft) {
    q.nftMints = { chainId: CANONICAL_CHAIN.id, address: nft, abi: nftAbi, eventName: "Transfer", args: { from: zeroAddress } };
    q.nftApprovals = { chainId: CANONICAL_CHAIN.id, address: nft, abi: nftAbi, eventName: "Approval" };
  }
  const item = deployment.itemTicket;
  if (item) {
    // ItemTicket emits the same ERC-721 Transfer and Approval events, so nftAbi decodes them.
    q.itemMints = { chainId: CANONICAL_CHAIN.id, address: item, abi: nftAbi, eventName: "Transfer", args: { from: zeroAddress } };
    q.itemApprovals = { chainId: CANONICAL_CHAIN.id, address: item, abi: nftAbi, eventName: "Approval" };
  }
  for (const chainId of vaultChains()) {
    const v = { chainId, address: deployment.vault[chainId]!, abi: vaultAbi };
    for (const eventName of ["IntentSubmitted", "SellerPaid", "IntentUnlocked", "Deposited", "Withdrawn"]) q[`${eventName}:${chainId}`] = { ...v, eventName };
    const t = { chainId, address: deployment.token[chainId]!, abi: tokenAbi };
    q[`faucet:${chainId}`] = { ...t, eventName: "Transfer", args: { from: zeroAddress } };
    q[`approvals:${chainId}`] = { ...t, eventName: "Approval" };
  }
  return q;
}

const vaultChains = () => Object.keys(deployment.vault).map(Number).filter((id) => deployment.vault[id]);

/** Builds the shared data from decoded logs and the campaigns they created (in CampaignCreated order). */
function assemble(logs: Logs, readCampaigns: Campaign[]): AuctionData {
  const get = (k: string) => logs[k] ?? [];
  const perChain = vaultChains().map((chainId) => ({
    submitted: get(`IntentSubmitted:${chainId}`),
    paid: get(`SellerPaid:${chainId}`),
    unlocked: get(`IntentUnlocked:${chainId}`),
    deposited: get(`Deposited:${chainId}`),
    withdrawn: get(`Withdrawn:${chainId}`),
    faucet: get(`faucet:${chainId}`),
    approvals: get(`approvals:${chainId}`),
  }));

  const enabledChains = new Map<string, number[]>();
  for (const l of get("enabled")) {
    const id = l.args.campaignId as string;
    enabledChains.set(id, [...(enabledChains.get(id) ?? []), Number(l.args.chainId)]);
  }
  const intents = groupIntents({
    submitted: perChain.flatMap((c) => c.submitted),
    settled: get("settled"),
    rejected: get("rejected"),
    paid: perChain.flatMap((c) => c.paid),
    unlocked: perChain.flatMap((c) => c.unlocked),
  });
  const base = (l: { chainId: number; txHash: `0x${string}`; blockNumber: bigint }) => ({ chainId: l.chainId, txHash: l.txHash, blockNumber: l.blockNumber });
  const feed: FeedEvent[] = [
    ...get("created").map((l): FeedEvent => ({ ...base(l), kind: "created", campaignId: l.args.campaignId, tokenId: l.args.tokenId, account: l.args.seller, ts: l.args.start })),
    ...get("reclaimed").map((l): FeedEvent => ({ ...base(l), kind: "reclaimed", campaignId: l.args.campaignId })),
    ...[...get("nftMints"), ...get("itemMints")].map((l): FeedEvent => ({ ...base(l), kind: "minted", tokenId: l.args.tokenId, account: l.args.to })),
    ...[...get("nftApprovals"), ...get("itemApprovals")].map((l): FeedEvent => ({ ...base(l), kind: "nftApproved", tokenId: l.args.tokenId, account: l.args.owner, spender: l.args.approved })),
    ...perChain.flatMap((c) => [
      ...c.faucet.map((l): FeedEvent => ({ ...base(l), kind: "faucet", account: l.args.to, amount: l.args.value })),
      ...c.approvals.map((l): FeedEvent => ({ ...base(l), kind: "tokenApproved", account: l.args.owner, spender: l.args.spender, amount: l.args.value })),
      ...c.deposited.map((l): FeedEvent => ({ ...base(l), kind: "deposited", account: l.args.buyer, amount: l.args.amount })),
      ...c.withdrawn.map((l): FeedEvent => ({ ...base(l), kind: "withdrawn", account: l.args.buyer, amount: l.args.amount })),
    ]),
  ].sort((a, b) => (a.ts !== undefined && b.ts !== undefined ? Number(b.ts - a.ts) : Number(b.blockNumber - a.blockNumber)));
  return { feed, campaigns: [...readCampaigns].reverse(), enabledChains, intents, intentsByCampaign: groupByCampaign(intents) };
}

const createdIds = (logs: Logs) => (logs.created ?? []).map((l) => l.args.campaignId as `0x${string}`);

function indexedCampaigns(s: IndexSnapshot | null | undefined) {
  return new Map((s?.campaigns ?? []).map((c) => [c.id.toLowerCase(), deserializeCampaign(c)]));
}

/**
 * One load for every page: campaigns plus every intent event, grouped by campaign and intent.
 * Event logs and campaigns come from the server index when it is available; otherwise logs come from the incremental
 * cache in logs.ts (repeated loads only scan new blocks) and campaigns are read from the escrow.
 */
export async function loadAuctionData(): Promise<AuctionData> {
  const entries = await Promise.all(Object.entries(auctionQueries()).map(async ([k, q]) => [k, await getEventLogs(q)] as const));
  const logs: Logs = Object.fromEntries(entries);
  // The server index reads every campaign in the same refresh as its logs; only a campaign it does not have yet is read here.
  const indexed = indexedCampaigns(await serverIndex());
  const campaigns = await Promise.all(createdIds(logs).map((id) => indexed.get(id.toLowerCase()) ?? readCampaign(id)));
  return assemble(logs, campaigns);
}

/** The same data built from a server snapshot without any network call; undefined unless the snapshot has everything needed. */
export function auctionDataFromSnapshot(s: IndexSnapshot | null | undefined): AuctionData | undefined {
  if (!s || !deployment.escrow) return undefined;
  const logs: Logs = {};
  for (const [k, q] of Object.entries(auctionQueries())) {
    const decoded = snapshotEventLogs(s, q);
    if (!decoded) return undefined;
    logs[k] = decoded;
  }
  const indexed = indexedCampaigns(s);
  const campaigns = createdIds(logs).map((id) => indexed.get(id.toLowerCase()));
  if (campaigns.some((c) => !c)) return undefined;
  return assemble(logs, campaigns as Campaign[]);
}

/** Shared by Auctions, Campaign and Activity so they all read the same cache entry. */
export function useAuctionData() {
  const seed = useSeed();
  return useQuery({
    queryKey: ["auction-data", deployment.escrow],
    enabled: Boolean(deployment.escrow),
    refetchInterval: 10_000,
    queryFn: loadAuctionData,
    // Server-rendered pages start from the server's snapshot, so the HTML already shows real data.
    initialData: () => auctionDataFromSnapshot(seed?.snapshot),
    initialDataUpdatedAt: seed ? seed.now * 1000 : undefined,
  });
}
