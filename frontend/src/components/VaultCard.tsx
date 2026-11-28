"use client";

import { useQueryClient } from "@tanstack/react-query";
import { zeroAddress } from "viem";
import { useAccount, useReadContracts } from "wagmi";
import { vaultAbi } from "@/abi";
import { buyerChains } from "@/lib/chains";
import { deployment } from "@/lib/config";
import { fmtToken } from "@/lib/format";
import TxButton from "./TxButton";

/**
 * Appears only when the connected wallet has bUSD sitting in a vault. Normally nothing is left there: intents lock the exact
 * price. bUSD lands in the vault when another bidder wins (the losing intent is refunded there), or when the price stepped
 * down between a deposit and the intent being confirmed. The vault is shared by every auction on a chain.
 */
export default function VaultCard() {
  const { address } = useAccount();
  const qc = useQueryClient();
  const chains = buyerChains.filter((c) => deployment.vault[c.id]);
  const balances = useReadContracts({
    contracts: chains.map((c) => ({
      address: deployment.vault[c.id]!,
      abi: vaultAbi,
      functionName: "balance" as const,
      args: [address ?? zeroAddress] as const,
      chainId: c.id,
    })),
    query: { enabled: Boolean(address), refetchInterval: 4_000 },
  });
  const rows = chains
    .map((c, i) => {
      const r = balances.data?.[i];
      return { chain: c, amount: r?.status === "success" ? (r.result as bigint) : 0n };
    })
    .filter((r) => r.amount > 0n);
  if (!address || rows.length === 0) return null;

  return (
    <div className="card">
      <h2>Refund available</h2>
      <p className="small">
        This bUSD is yours and is sitting in the BidaFlux vault, usually because another bidder won. Withdraw it to your wallet.
      </p>
      {rows.map(({ chain, amount }) => (
        <div key={chain.id} className="row" style={{ justifyContent: "space-between" }}>
          <span>
            {chain.name}: {fmtToken(amount)} bUSD
          </span>
          <TxButton
            chainId={chain.id}
            label="Withdraw"
            hint={`Sends ${fmtToken(amount)} bUSD from the ${chain.name} vault to your wallet.`}
            request={() => ({ address: deployment.vault[chain.id]!, abi: vaultAbi, functionName: "withdraw", args: [amount], chainId: chain.id })}
            onDone={() => qc.invalidateQueries()}
          />
        </div>
      ))}
    </div>
  );
}
