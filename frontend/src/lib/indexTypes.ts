/** Shape of /api/logs: every log the app's contracts emitted, per chain, as JSON (bigints as decimal strings). */
export interface IndexedLog {
  address: string;
  blockNumber: string;
  logIndex: number;
  transactionHash: `0x${string}`;
  topics: `0x${string}`[];
  data: `0x${string}`;
  /** Block timestamp in seconds, when known. */
  ts?: string;
}

export interface IndexedChain {
  head: string;
  logs: IndexedLog[];
}

/** A campaign as JSON: every field of `Campaign` as a string (bigints in decimal). See campaign.ts. */
export type SerializedCampaign = { id: string } & Record<string, string>;

export interface IndexSnapshot {
  chains: Record<string, IndexedChain>;
  /** AuctionEscrow.campaigns(id) for every CampaignCreated, read in the same refresh as the logs. */
  campaigns?: SerializedCampaign[];
}
