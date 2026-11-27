"use client";

import { useQueryClient } from "@tanstack/react-query";
import { zeroAddress } from "viem";
import { useAccount, useReadContract } from "wagmi";
import { vaultAbi } from "@/abi";
import { buyerChains } from "@/lib/chains";
import { deployment } from "@/lib/config";
import { fmtToken } from "@/lib/format";
import TxButton from "./TxButton";

/** One chain's vault balance for the connected wallet, with a button that withdraws all of it. */
function VaultRow({ chainId, name, address }: { chainId: number; name: string; address: `0x${string}` }) {
  const qc = useQueryClient();
  const vault = deployment.vault[chainId];
  const bal = useReadContract({
    address: vault,
    abi: vaultAbi,
    functionName: "balance",
    args: [address],
    chainId,
    query: { enabled: Boolean(vault), refetchInterval: 4_000 },
  });
  if (!vault) return null;
  const amount = bal.data ?? 0n;
  return (
    <div className="row" style={{ justifyContent: "space-between" }}>
      <span>
        {name}: {bal.isLoading ? "Pending" : bal.isError ? "Unavailable" : `${fmtToken(amount)} bUSD`}
      </span>
      <TxButton
        chainId={chainId}
        label="Withdraw all"
        hint={`Moves your whole ${name} vault balance back to your wallet.`}
        disabled={amount === 0n}
        request={() => ({ address: vault, abi: vaultAbi, functionName: "withdraw", args: [amount], chainId })}
        onDone={() => qc.invalidateQueries()}
      />
    </div>
  );
}

/**
 * Shown on closed auctions: the vault is shared by every auction on a chain, so leftover bUSD (unlocked intents, the change
 * after a win, unused deposits) can be claimed here without finding another open auction.
 */
export default function VaultCard() {
  const { address } = useAccount();
  if (!address || address === zeroAddress) return null;
  return (
    <div className="card">
      <h2>Your vault</h2>
      <p className="small">
        bUSD left in the BidaFlux vaults: change after a win, unlocked intents, or unused deposits. Withdrawing sends it to your
        connected wallet.
      </p>
      {buyerChains.map((c) => (
        <VaultRow key={c.id} chainId={c.id} name={c.name} address={address} />
      ))}
    </div>
  );
}
