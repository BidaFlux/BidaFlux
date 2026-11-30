"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useAuctionData } from "@/lib/auctionData";
import type { Campaign } from "@/lib/campaign";
import { buyerChains, chainById } from "@/lib/chains";
import { fmtDuration, fmtToken, shortAddr } from "@/lib/format";
import { oldestPendingAge, pendingOf } from "@/lib/intents";
import { priceAt } from "@/lib/price";
import { auctionStatus, FILTERS, matchesFilter, pendingLabel, type AuctionStatus, type Filter } from "@/lib/status";
import { useNow } from "@/lib/useNow";
import AuctionsHero from "./AuctionsHero";
import { ItemName } from "./ItemName";
import ChainMark from "./ChainMark";
import NftArt from "./NftArt";
import { Empty, ErrorState, Loading } from "./States";
import StatusBadge from "./StatusBadge";

interface Row {
  c: Campaign;
  status: AuctionStatus;
  chains: number[];
  pending: number;
  pendingAge?: number;
}

const STATUS_FILTERS = FILTERS.filter((f) => f !== "All");

export default function AuctionList() {
  const { data, isLoading, error, refetch } = useAuctionData();
  const now = useNow();
  const [filter, setFilter] = useState<Filter>("All");
  const [query, setQuery] = useState("");
  const [network, setNetwork] = useState<number | "all">("all");
  const [sort, setSort] = useState<"new" | "expiry">("new");

  const rows = useMemo<Row[]>(() => {
    if (!data) return [];
    return data.campaigns.flatMap((c) => {
      const mine = data.intentsByCampaign.get(c.id);
      const pending = pendingOf(mine).length;
      const status = auctionStatus({ state: c.state, expiry: c.expiry, now, pendingIntents: pending });
      if (!status) return [];
      return [{ c, status, chains: data.enabledChains.get(c.id) ?? [], pending, pendingAge: oldestPendingAge(mine, now) }];
    });
  }, [data, now]);

  const live = data ? rows.filter((r) => r.status === "active" || r.status === "processing").length : undefined;

  if (isLoading)
    return (
      <>
        <AuctionsHero />
        <Loading label="Loading auctions from Base Sepolia…" />
      </>
    );
  if (error)
    return (
      <>
        <AuctionsHero />
        <ErrorState title="Could not load auctions" message={(error as Error).message} onRetry={() => refetch()} />
      </>
    );
  if (!data) return <AuctionsHero />;

  const q = query.trim().toLowerCase();
  const shown = rows
    .filter((r) => matchesFilter(r.status, filter))
    .filter((r) => network === "all" || r.chains.includes(network))
    .filter((r) => !q || [r.c.id, r.c.seller].some((s) => s.toLowerCase().includes(q)))
    .sort(sort === "new" ? () => 0 : (a, b) => Number(a.c.expiry - b.c.expiry));

  return (
    <>
      <AuctionsHero live={live} />

      <div className="auction-filters">
        <label className="search-box">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" strokeWidth="2" />
            <path d="M20 20l-4-4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
          <input type="search" placeholder="Search by auction ID or merchant" aria-label="Search auctions" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        <div className="seg" role="group" aria-label="Filter auctions">
          <button
            className="seg-pill"
            aria-pressed={filter === "All" && network === "all"}
            onClick={() => {
              setFilter("All");
              setNetwork("all");
            }}
          >
            All
          </button>
          {buyerChains.map((c) => (
            <button key={c.id} className="seg-pill" aria-pressed={network === c.id} onClick={() => setNetwork(network === c.id ? "all" : c.id)}>
              {c.name}
            </button>
          ))}
          {STATUS_FILTERS.map((f) => (
            <button key={f} className="seg-pill" aria-pressed={filter === f} onClick={() => setFilter(filter === f ? "All" : f)}>
              {f}
            </button>
          ))}
        </div>
        <select className="sort-select" aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value as "new" | "expiry")}>
          <option value="new">Newest first</option>
          <option value="expiry">Ending soonest</option>
        </select>
      </div>

      {!rows.length ? (
        <Empty title="No auctions yet">
          <p className="small">
            Nothing has been created on this escrow. <Link href="/sell">Create one on the Sell page.</Link>
          </p>
        </Empty>
      ) : !shown.length ? (
        <Empty title="No auctions match these filters" />
      ) : (
        <div className="auction-grid">{shown.map((r) => <AuctionCard key={r.c.id} row={r} now={now} />)}</div>
      )}
    </>
  );
}

const Clock = () => (
  <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
    <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="2" />
    <path d="M12 7v5l3 2" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
  </svg>
);

const Trophy = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M7 4h10v4a5 5 0 0 1-10 0V4z" fill="currentColor" />
    <path d="M7 6H4v1a3 3 0 0 0 3 3M17 6h3v1a3 3 0 0 1-3 3" fill="none" stroke="currentColor" strokeWidth="1.8" />
    <path d="M12 13v4M8 20h8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
  </svg>
);

const fmtDate = (ts: bigint) => new Date(Number(ts) * 1000).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });

function AuctionCard({ row: { c, status, chains, pending, pendingAge }, now }: { row: Row; now: bigint }) {
  const open = status === "active" || status === "processing";
  const span = Number(c.expiry - c.start);
  const elapsed = open && span > 0 ? Math.min(1, Math.max(0, Number(now - c.start) / span)) : 1;
  const winnerChain = chainById(Number(c.winnerChainId))?.name ?? `chain ${c.winnerChainId}`;

  return (
    <article className={`auction-card s-${status}`}>
      <NftArt nft={c.nft} tokenId={c.tokenId} showId={false} className="auction-art">
        <div className="art-tags">
          <StatusBadge status={status} />
          <span className="art-chains">
            {chains.map((id) => (
              <span key={id} className="chain-tag">
                <ChainMark chainId={id} small />
                {chainById(id)?.name ?? `Chain ${id}`}
              </span>
            ))}
          </span>
        </div>
      </NftArt>

      <div className="auction-body">
        <h3><ItemName nft={c.nft} tokenId={c.tokenId} fallback={`Auction ${shortAddr(c.id)}`} /></h3>
        <p className="seller">Merchant <span className="mono">{shortAddr(c.seller)}</span></p>

        <div className="price-pair">
          <div>
            <b>{fmtToken(c.startPrice)} bUSD</b>
            <span>Starting price</span>
          </div>
          <div>
            <b>{fmtToken(c.reservePrice)} bUSD</b>
            <span>Reserve price</span>
          </div>
        </div>

        <div className="time-bar" aria-hidden="true">
          <i style={{ width: `${elapsed * 100}%` }} />
        </div>
        <p className="time-line">
          <Clock />
          {open ? (
            <>
              Ends in <b>{fmtDuration(Math.max(0, Number(c.expiry - now)))}</b>
              <span className="now-price">· Now {fmtToken(priceAt(c, now))} bUSD</span>
            </>
          ) : status === "sold" ? (
            <>Sold</>
          ) : (
            <>Ended on {fmtDate(c.expiry)}</>
          )}
        </p>

        <div className={`winner-row${status === "sold" ? " won" : ""}`}>
          <span className="winner-ico">
            <Trophy />
          </span>
          <div>
            {status === "sold" ? (
              <>
                <b>Winner: <span className="mono">{shortAddr(c.winner)}</span></b>
                <span>Won at {fmtToken(c.price)} bUSD on {winnerChain}</span>
              </>
            ) : status === "processing" ? (
              <>
                <b>{pending} intent{pending > 1 ? "s" : ""} processing</b>
                <span>{pendingLabel(pendingAge ?? 0)}</span>
              </>
            ) : status === "active" ? (
              <>
                <b>No winner yet</b>
                <span>Auction in progress…</span>
              </>
            ) : (
              <>
                <b>No winner</b>
                <span>{c.state === "Reclaimed" ? "Item reclaimed by merchant" : "Ended unsold"}</span>
              </>
            )}
          </div>
        </div>

        <Link className={`card-cta${open ? "" : " muted"}`} href={`/campaign/${c.id}`}>
          {open ? "View auction" : "View details"} →
        </Link>
      </div>
    </article>
  );
}
