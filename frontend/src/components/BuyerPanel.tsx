"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { parseUnits, zeroAddress } from "viem";
import { useAccount, useReadContract } from "wagmi";
import { escrowAbi, tokenAbi, vaultAbi } from "@/abi";
import { buyerChains, CANONICAL_CHAIN } from "@/lib/chains";
import type { Campaign } from "@/lib/campaign";
import { deployment, TOKEN_DECIMALS } from "@/lib/config";
import { fmtToken } from "@/lib/format";
import { publicClientFor } from "@/lib/logs";
import { bidSteps, preflight } from "@/lib/bidSteps";
import BidProgress from "./BidProgress";
import MyIntents from "./MyIntents";
import TxButton from "./TxButton";
import VaultCard from "./VaultCard";

/** `processing` is how many other intents are awaiting the escrow decision; it only adds a warning, never disables a button. */
export default function BuyerPanel({ campaign, now, processing = 0 }: { campaign: Campaign; now: bigint; processing?: number }) {
  const { address } = useAccount();
  const qc = useQueryClient();
  const [chainId, setChainId] = useState<number>(CANONICAL_CHAIN.id);
  const vault = deployment.vault[chainId]!;
  const token = deployment.token[chainId]!;
  const refresh = () => qc.invalidateQueries();
  const live = { chainId, query: { enabled: Boolean(address), refetchInterval: 4_000 } };

  const walletBal = useReadContract({ address: token, abi: tokenAbi, functionName: "balanceOf", args: [address ?? zeroAddress], ...live });
  const vaultBal = useReadContract({ address: vault, abi: vaultAbi, functionName: "balance", args: [address ?? zeroAddress], ...live });
  const allowance = useReadContract({ address: token, abi: tokenAbi, functionName: "allowance", args: [address ?? zeroAddress, vault], ...live });
  const payout = useReadContract({
    address: deployment.escrow!,
    abi: escrowAbi,
    functionName: "payouts",
    args: [campaign.id, BigInt(chainId)],
    chainId: CANONICAL_CHAIN.id,
  });

  // The price the escrow itself would charge right now; it only falls, so it is also what a new intent would lock.
  const price = useReadContract({
    address: deployment.escrow!,
    abi: escrowAbi,
    functionName: "currentPrice",
    args: [campaign.id],
    chainId: CANONICAL_CHAIN.id,
    query: { enabled: campaign.state === "Active", refetchInterval: 4_000 },
  });

  const priceNow = price.data ?? 0n;
  const vaultNow = vaultBal.data ?? 0n;
  const walletNow = walletBal.data ?? 0n;
  // Exactly what the vault still needs to cover the current price. Nothing more is moved, so no change is left behind.
  const need = priceNow > vaultNow ? priceNow - vaultNow : 0n;
  const faucetAmount = need > walletNow ? need - walletNow : 0n;
  const FAUCET_CAP = parseUnits("10000", TOKEN_DECIMALS);
  const enabledHere = Boolean(payout.data && payout.data[0] !== zeroAddress);
  const active = campaign.state === "Active";
  const needsApproval = (allowance.data ?? 0n) < need;
  const steps = bidSteps({
    amount: need,
    price: priceNow,
    walletBal: walletNow,
    vaultBal: vaultNow,
    allowance: allowance.data ?? 0n,
  });
  const check = preflight(
    {
      amount: need,
      price: priceNow,
      walletBal: walletNow,
      vaultBal: vaultNow,
      allowance: allowance.data ?? 0n,
      active,
      secondsLeft: Number(campaign.expiry - now),
    },
    fmtToken,
  );

  const blocked = payout.isSuccess && !enabledHere;
  const actionButton = (key: "faucet" | "approve" | "deposit", label: string) => {
    switch (key) {
      case "faucet":
        return (
          <TxButton
            chainId={chainId}
            label={label}
            disabled={blocked || faucetAmount === 0n || faucetAmount > FAUCET_CAP}
            request={() => ({ address: token, abi: tokenAbi, functionName: "faucet", args: [faucetAmount], chainId })}
            onDone={refresh}
          />
        );
      case "approve":
        return (
          <TxButton
            chainId={chainId}
            label={label}
            disabled={blocked || need === 0n || !needsApproval}
            request={() => ({ address: token, abi: tokenAbi, functionName: "approve", args: [vault, need], chainId })}
            onDone={refresh}
          />
        );
      case "deposit":
        return (
          <TxButton
            chainId={chainId}
            label={label}
            disabled={blocked || need === 0n || needsApproval || Boolean(check.deposit)}
            request={async () => {
              // Re-read at click time: the price may have stepped down since the page last refreshed, and depositing the
              // old, higher figure would leave change in the vault.
              const [p, v] = await Promise.all([
                publicClientFor(CANONICAL_CHAIN.id).readContract({ address: deployment.escrow!, abi: escrowAbi, functionName: "currentPrice", args: [campaign.id] }),
                publicClientFor(chainId).readContract({ address: vault, abi: vaultAbi, functionName: "balance", args: [address!] }),
              ]);
              if (p <= v) throw new Error("Your vault already covers the current price. Submit your intent.");
              return { address: vault, abi: vaultAbi, functionName: "deposit", args: [p - v], chainId };
            }}
            onDone={refresh}
          />
        );
    }
  };
  const STEP_LABEL = {
    faucet: `Get ${fmtToken(faucetAmount)} test bUSD`,
    approve: `Approve ${fmtToken(need)} bUSD`,
    deposit: `Deposit ${fmtToken(need)} bUSD`,
  } as const;
  const current = steps.find((st) => st.status === "current")?.key;
  const primary = current === "faucet" || current === "approve" || current === "deposit" ? current : null;

  return (
    <>
      <div className="card">
        <h2>Bid from</h2>
        {address && active && <BidProgress steps={steps} />}
        <select aria-label="Bid from chain" value={chainId} onChange={(e) => setChainId(Number(e.target.value))}>
          {buyerChains.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        {!enabledHere && payout.isSuccess && <p className="err small">The seller did not enable this chain for this campaign.</p>}
        {address && (
          <p className="small">
            Wallet: {fmtToken(walletBal.data ?? 0n)} bUSD · Vault balance: {fmtToken(vaultBal.data ?? 0n)} bUSD
          </p>
        )}
        <p className="small">
          An intent is a request to compete for the NFT, not a completed purchase. Your funds are held in the vault on the chain
          you bid from; the seller is paid on that chain only if you win.
        </p>

        {active && (
          <p className="small">
            Your intent locks exactly the current price{priceNow > 0n ? `: ${fmtToken(priceNow)} bUSD` : ""}. Each step below moves
            only what is still missing.
          </p>
        )}

        {address && active && (
          <div style={{ margin: "12px 0" }}>
            {primary ? (
              <>
                <p className="small">Next step</p>
                {actionButton(primary, STEP_LABEL[primary])}
              </>
            ) : (
              <p className="ok small">Your vault is funded. Submit your intent below.</p>
            )}
          </div>
        )}

        {check.deposit && <p className="small err">{check.deposit}</p>}
      </div>

      <div className="card">
        <h2>Submit intent</h2>
        <p className="small">
          Locks the escrow's current price at the moment you click. You pay exactly that price if you win; if another bidder wins
          first, the bUSD is refunded to your vault and can be withdrawn below.
        </p>
        {processing > 0 && (
          <div className="warnbox">
            Another intent is pending. If it settles first, your locked bUSD is unlocked. If it is rejected, this auction stays open.
          </div>
        )}
        <TxButton
          chainId={chainId}
          label="4. Submit purchase intent"
          disabled={!active || !enabledHere || (vaultBal.data ?? 0n) === 0n || Boolean(check.submit)}
          request={async () => {
            // Read the price the escrow itself would compute now; it only falls afterwards, so locking it covers the intent.
            const price = await publicClientFor(CANONICAL_CHAIN.id).readContract({
              address: deployment.escrow!,
              abi: escrowAbi,
              functionName: "currentPrice",
              args: [campaign.id],
            });
            return { address: vault, abi: vaultAbi, functionName: "submitIntent", args: [campaign.id, price], chainId };
          }}
          onDone={refresh}
        />
        {!active && <p className="small">This campaign is no longer active.</p>}
        {active && check.submit && <p className="small err">{check.submit}</p>}
        {active && check.warning && <p className="small warn-text">{check.warning}</p>}
      </div>

      <MyIntents campaignId={campaign.id} />
      <VaultCard />
    </>
  );
}
