"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useAccount, useReadContract } from "wagmi";
import { tokenAbi } from "@/abi";
import { useAuctionData } from "@/lib/auctionData";
import { buyerChains } from "@/lib/chains";
import { deployment } from "@/lib/config";
import { claimWindow, FAUCET_AMOUNT, FAUCET_COOLDOWN_SEC, fmtWait } from "@/lib/faucet";
import { fmtToken } from "@/lib/format";
import { publicClientFor } from "@/lib/logs";
import { useNow } from "@/lib/useNow";
import TxButton from "./TxButton";

const Clock = () => (
  <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
    <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="2" />
    <path d="M12 7v5l3 2" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
  </svg>
);

/** Network marks: Base's logo (blue disc with a bar cut in from the left) and a four-point spark for Unichain. */
function ChainMark({ chainId }: { chainId: number }) {
  if (chainId === 1301)
    return (
      <span className="chain-mark uni" aria-hidden="true">
        <svg viewBox="0 0 24 24">
          <path d="M12 3c.8 4.6 4.4 8.2 9 9-4.6.8-8.2 4.4-9 9-.8-4.6-4.4-8.2-9-9 4.6-.8 8.2-4.4 9-9z" fill="#fff" />
        </svg>
      </span>
    );
  return (
    <span className="chain-mark base" aria-hidden="true">
      <svg viewBox="0 0 111 111">
        <circle cx="55" cy="55" r="55" fill="#fff" />
        <path
          d="M54.921 110.034C85.359 110.034 110.034 85.402 110.034 55.017C110.034 24.6319 85.359 0 54.921 0C26.0432 0 2.35281 22.1714 0 50.3923H72.8467V59.6416H3.9565e-07C2.35281 87.8625 26.0432 110.034 54.921 110.034Z"
          fill="#0052FF"
        />
      </svg>
    </span>
  );
}

const dateTime = (sec: number) => {
  const d = new Date(sec * 1000);
  return { date: d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }), time: d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }) };
};

/** One chain's faucet card: balance, last claim (from the wallet's latest on-chain mint), cooldown and the claim button. */
function FaucetCard({ chainId, name, address }: { chainId: number; name: string; address?: `0x${string}` }) {
  const qc = useQueryClient();
  const now = Number(useNow());
  const token = deployment.token[chainId]!;
  const { data, isLoading } = useAuctionData();
  // Set right after a claim confirms, so the card locks before the log index catches up.
  const [claimedAt, setClaimedAt] = useState<number | null>(null);

  const balance = useReadContract({
    address: token,
    abi: tokenAbi,
    functionName: "balanceOf",
    args: address ? [address] : undefined,
    chainId,
    query: { enabled: Boolean(address), refetchInterval: 4_000 },
  });

  // Any mint to this wallet on this chain counts, including one made outside BidaFlux.
  const lastMint = address
    ? data?.feed
        .filter((e) => e.kind === "faucet" && e.chainId === chainId && e.account?.toLowerCase() === address.toLowerCase())
        .reduce<bigint | null>((max, e) => (max === null || e.blockNumber > max ? e.blockNumber : max), null)
    : null;
  const lastTs = useQuery({
    queryKey: ["faucet-last", chainId, address, lastMint?.toString() ?? "none"],
    enabled: Boolean(address) && !isLoading,
    staleTime: Infinity,
    queryFn: async () => (lastMint == null ? null : Number((await publicClientFor(chainId).getBlock({ blockNumber: lastMint })).timestamp)),
  });

  const last = Math.max(lastTs.data ?? 0, claimedAt ?? 0) || null;
  const known = Boolean(address) && !isLoading && lastTs.isSuccess;
  const w = claimWindow(last, now);
  const cooling = known && !w.canClaim;
  const elapsed = last ? Math.min(1, Math.max(0, (now - last) / FAUCET_COOLDOWN_SEC)) : 0;
  const tone = chainId === 1301 ? "uni" : "base";

  return (
    <section className={`faucet-card ${tone}`} aria-labelledby={`faucet-${chainId}`}>
      <header className="faucet-head">
        <ChainMark chainId={chainId} />
        <h2 id={`faucet-${chainId}`}>{name}</h2>
        {!address ? (
          <span className="fstatus idle">Wallet not connected</span>
        ) : !known ? (
          <span className="fstatus idle">Checking…</span>
        ) : cooling ? (
          <span className="fstatus cool">
            <Clock /> Cooldown active
          </span>
        ) : (
          <span className="fstatus ready">
            <span className="dot" /> Ready
          </span>
        )}
      </header>

      <div className="faucet-label">Balance</div>
      <div className="faucet-amount">
        {!address ? "—" : balance.isLoading ? "Pending" : balance.isError ? "Unavailable" : `${Number(fmtToken(balance.data ?? 0n)).toLocaleString()} bUSD`}
      </div>
      <p className="faucet-meta">
        <Clock /> Last claim:{" "}
        {!address ? (
          "—"
        ) : !known ? (
          "Pending"
        ) : last ? (
          <>
            <strong>{dateTime(last).date}</strong> · {dateTime(last).time}
          </>
        ) : (
          "Never"
        )}
      </p>

      {cooling && (
        <div className="cooldown-bar" role="progressbar" aria-label="Cooldown" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(elapsed * 100)}>
          <span style={{ width: `${elapsed * 100}%` }} />
        </div>
      )}

      <TxButton
        chainId={chainId}
        className={`btn faucet-btn ${cooling ? "waiting" : ""}`}
        label={
          cooling ? (
            <>
              <Clock /> Available in {fmtWait(w.secondsLeft)}
            </>
          ) : (
            <>Claim {Number(fmtToken(FAUCET_AMOUNT)).toLocaleString()} bUSD</>
          )
        }
        hint={`Mints ${fmtToken(FAUCET_AMOUNT)} test bUSD to your wallet on ${name}. Once every 24 hours.`}
        notConnectedText="No wallet connected. Connect your wallet to claim test bUSD."
        disabled={!known || !w.canClaim}
        request={() => ({ address: token, abi: tokenAbi, functionName: "faucet", args: [FAUCET_AMOUNT], chainId })}
        onDone={() => {
          setClaimedAt(Math.floor(Date.now() / 1000));
          qc.invalidateQueries();
        }}
      />
      {cooling && w.nextAt && (
        <p className="faucet-next">
          Next claim: {dateTime(w.nextAt).date} · {dateTime(w.nextAt).time}
        </p>
      )}
    </section>
  );
}

export default function FaucetPanel() {
  const { address } = useAccount();
  return (
    <>
      <div className="faucet-grid">
        {buyerChains
          .filter((c) => deployment.token[c.id])
          .map((c) => (
            <FaucetCard key={c.id} chainId={c.id} name={c.name} address={address} />
          ))}
      </div>

      <ol className="how-it-works" aria-label="How it works">
        <li className="how-title">How it works</li>
        <li><span className="num">1</span> Choose a network</li>
        <li><span className="num">2</span> Claim test bUSD</li>
        <li><span className="num">3</span> Use it to submit auction intents</li>
      </ol>

      <p className="faucet-note">
        <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="2" />
          <path d="M12 11v6M12 7.5v.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
        One claim per wallet, per chain, every {FAUCET_COOLDOWN_SEC / 3600} hours. Each chain has its own bUSD: claim on the chain you
        will bid from. Test tokens have no monetary value.
      </p>
    </>
  );
}
