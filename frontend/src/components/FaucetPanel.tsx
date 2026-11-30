"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { zeroAddress } from "viem";
import { useAccount, useReadContract } from "wagmi";
import { tokenAbi } from "@/abi";
import { useAuctionData } from "@/lib/auctionData";
import { buyerChains } from "@/lib/chains";
import { deployment } from "@/lib/config";
import { claimWindow, FAUCET_AMOUNT, FAUCET_COOLDOWN_SEC, fmtWait } from "@/lib/faucet";
import { fmtTime, fmtToken } from "@/lib/format";
import { publicClientFor } from "@/lib/logs";
import { useNow } from "@/lib/useNow";
import TxButton from "./TxButton";

/** One chain's faucet: balance, when the wallet last claimed (from its on-chain mint), and the claim button. */
function FaucetRow({ chainId, name, address }: { chainId: number; name: string; address: `0x${string}` }) {
  const qc = useQueryClient();
  const now = Number(useNow());
  const token = deployment.token[chainId]!;
  const { data, isLoading } = useAuctionData();
  // Set right after a claim confirms, so the button locks before the log index catches up.
  const [claimedAt, setClaimedAt] = useState<number | null>(null);

  const balance = useReadContract({ address: token, abi: tokenAbi, functionName: "balanceOf", args: [address], chainId, query: { refetchInterval: 4_000 } });

  // The wallet's latest faucet mint on this chain; any mint counts, including one made outside BidaFlux.
  const lastMint = data?.feed
    .filter((e) => e.kind === "faucet" && e.chainId === chainId && e.account?.toLowerCase() === address.toLowerCase())
    .reduce<bigint | null>((max, e) => (max === null || e.blockNumber > max ? e.blockNumber : max), null);
  const lastTs = useQuery({
    queryKey: ["faucet-last", chainId, address, lastMint?.toString() ?? "none"],
    enabled: !isLoading,
    staleTime: Infinity,
    queryFn: async () => (lastMint == null ? null : Number((await publicClientFor(chainId).getBlock({ blockNumber: lastMint })).timestamp)),
  });

  const last = Math.max(lastTs.data ?? 0, claimedAt ?? 0) || null;
  const known = !isLoading && lastTs.isSuccess;
  const w = claimWindow(last, now);

  return (
    <div className="card">
      <h2>{name}</h2>
      <p className="small">
        Wallet balance: {balance.isLoading ? "Pending" : balance.isError ? "Unavailable" : `${fmtToken(balance.data ?? 0n)} bUSD`}
      </p>
      <p className="small">Last claim: {!known ? "Pending" : last ? fmtTime(last) : "Never"}</p>
      <TxButton
        chainId={chainId}
        label={known && !w.canClaim ? `Next claim in ${fmtWait(w.secondsLeft)}` : `Claim ${fmtToken(FAUCET_AMOUNT)} bUSD`}
        hint={`Mints ${fmtToken(FAUCET_AMOUNT)} test bUSD to your wallet on ${name}. Once every 24 hours.`}
        disabled={!known || !w.canClaim}
        request={() => ({ address: token, abi: tokenAbi, functionName: "faucet", args: [FAUCET_AMOUNT], chainId })}
        onDone={() => {
          setClaimedAt(Math.floor(Date.now() / 1000));
          qc.invalidateQueries();
        }}
      />
      {known && !w.canClaim && w.nextAt && <p className="small">Available again at {fmtTime(w.nextAt)}.</p>}
    </div>
  );
}

export default function FaucetPanel() {
  const { address } = useAccount();
  if (!address || address === zeroAddress) return <p className="small">Connect your wallet to claim test bUSD.</p>;
  return (
    <div className="cards">
      {buyerChains
        .filter((c) => deployment.token[c.id])
        .map((c) => (
          <FaucetRow key={c.id} chainId={c.id} name={c.name} address={address} />
        ))}
      <p className="small" style={{ gridColumn: "1 / -1" }}>
        Each chain has its own bUSD: claim on the chain you will bid from. One claim per wallet per chain every{" "}
        {FAUCET_COOLDOWN_SEC / 3600} hours.
      </p>
    </div>
  );
}
