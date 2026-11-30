"use client";

import type { ReactNode } from "react";
import type { Address } from "viem";
import { useItemMeta } from "@/lib/itemMeta";
import { gradientFor } from "@/lib/nftArt";

/**
 * The NFT's own image when tokenURI gives one; otherwise a gradient from the token id, labelled "NFT #id" unless
 * `showId` is false (the auctions list hides it: one NFT can be auctioned several times, so the number confused people).
 */
export default function NftArt({
  nft,
  tokenId,
  children,
  className = "",
  showId = true,
}: {
  nft: Address;
  tokenId: bigint;
  children?: ReactNode;
  className?: string;
  showId?: boolean;
}) {
  const meta = useItemMeta(nft, tokenId);
  const image = meta?.image;
  return (
    <div
      className={`art ${className}`}
      style={image ? { backgroundImage: `url(${JSON.stringify(image)})`, backgroundSize: "cover", backgroundPosition: "center" } : { background: gradientFor(tokenId) }}
      role="img"
      aria-label={meta?.name || `Item #${tokenId}`}
    >
      {!image && showId && <span className="art-label">Item #{tokenId.toString()}</span>}
      {children}
    </div>
  );
}
