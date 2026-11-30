"use client";

import type { Address } from "viem";
import { useItemMeta } from "@/lib/itemMeta";

/** The item's name from its ticket metadata, or `fallback` when the token has none (e.g. the demo NFT). */
export function ItemName({ nft, tokenId, fallback }: { nft: Address; tokenId: bigint; fallback: string }) {
  return <>{useItemMeta(nft, tokenId)?.name ?? fallback}</>;
}

/** The item's description, or nothing. */
export function ItemDescription({ nft, tokenId, className }: { nft: Address; tokenId: bigint; className?: string }) {
  const d = useItemMeta(nft, tokenId)?.description;
  return d ? <p className={className}>{d}</p> : null;
}
