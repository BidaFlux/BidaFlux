"use client";

import { useQuery } from "@tanstack/react-query";
import type { Address } from "viem";
import { nftAbi } from "@/abi";
import { CANONICAL_CHAIN } from "./chains";
import { publicClientFor } from "./logs";
import { parseDataJson, resolveUri } from "./nftArt";

/** What a token's metadata says about the item. Any field can be missing (the demo NFT has no metadata at all). */
export interface ItemMeta {
  name?: string;
  description?: string;
  image?: string;
}

const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);

/** Resolves to null (not undefined: React Query rejects undefined) when the token has no usable metadata. */
async function fetchMeta(nft: Address, tokenId: bigint): Promise<ItemMeta | null> {
  const raw = await publicClientFor(CANONICAL_CHAIN.id).readContract({ address: nft, abi: nftAbi, functionName: "tokenURI", args: [tokenId] });
  const uri = resolveUri(raw);
  if (!uri) return null;
  let meta: Record<string, unknown> | undefined;
  if (uri.startsWith("data:")) meta = parseDataJson(uri);
  else {
    const res = await fetch(uri);
    if (!res.ok) return null;
    if ((res.headers.get("content-type") ?? "").startsWith("image/")) return { image: uri };
    meta = await res.json();
  }
  if (!meta) return null;
  const image = text(meta.image);
  return { name: text(meta.name), description: text(meta.description), image: image ? resolveUri(image) : undefined };
}

/** Item name, description and photo from the token's tokenURI, cached for the session. Null while loading or when absent. */
export function useItemMeta(nft: Address, tokenId: bigint): ItemMeta | null {
  const { data } = useQuery({
    queryKey: ["item-meta", nft, tokenId.toString()],
    queryFn: () => fetchMeta(nft, tokenId).catch(() => null),
    staleTime: Infinity,
    retry: false,
  });
  return data ?? null;
}
