"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { isAddress, parseEventLogs, parseUnits, type Address } from "viem";
import { useAccount, useReadContract } from "wagmi";
import { escrowAbi, nftAbi } from "@/abi";
import { ChainChips } from "@/components/ChainChip";
import ItemForm, { emptyDraft, type ItemDraft } from "@/components/ItemForm";
import { ItemName } from "@/components/ItemName";
import NftArt from "@/components/NftArt";
import Field from "@/components/Field";
import NotDeployed from "@/components/NotDeployed";
import Price from "@/components/Price";
import PriceCurve from "@/components/PriceCurve";
import TxButton from "@/components/TxButton";
import TxLink from "@/components/TxLink";
import { baseSepolia, buyerChains, CANONICAL_CHAIN } from "@/lib/chains";
import { deployment, isDeployed, TOKEN_DECIMALS } from "@/lib/config";
import { fmtDuration, fmtToken, shortAddr } from "@/lib/format";
import { gradientFor, resolveUri } from "@/lib/nftArt";

const STEPS = ["Item", "Price curve", "Payouts", "Approve and list"] as const;

const toUnits = (v: string) => {
  try {
    return parseUnits(v || "0", TOKEN_DECIMALS);
  } catch {
    return 0n;
  }
};

export default function Sell() {
  const { address } = useAccount();
  const [step, setStep] = useState(0);
  const [nft, setNft] = useState<string>(deployment.itemTicket ?? deployment.nft ?? "");
  const [draft, setDraft] = useState<ItemDraft>(emptyDraft);
  const [tokenId, setTokenId] = useState("");
  const [manualId, setManualId] = useState(false);
  const [duration, setDuration] = useState("300");
  const [startPrice, setStartPrice] = useState("1000");
  const [reservePrice, setReservePrice] = useState("500");
  const [decrement, setDecrement] = useState("50");
  const [interval, setInterval] = useState("10");
  const [payouts, setPayouts] = useState<Record<number, string>>({});
  const [created, setCreated] = useState<{
    id: `0x${string}`;
    tx: `0x${string}`;
    tokenId: string;
    start: bigint;
    reserve: bigint;
    decrement: bigint;
    interval: string;
    duration: string;
    chains: string[];
  }>();

  // ownerOf reverts for a token that does not exist, which the query reports as an error: treat that as "not owned".
  const idReady = isAddress(nft) && tokenId !== "";
  const owner = useReadContract({
    address: isAddress(nft) ? nft : undefined,
    abi: nftAbi,
    functionName: "ownerOf",
    args: [idReady ? BigInt(tokenId) : 0n],
    chainId: baseSepolia.id,
    // A revert (token does not exist) gives the same answer on every try, so only network errors are retried.
    query: { enabled: idReady, refetchInterval: 4000, retry: (failures, e) => !/revert/i.test(e.message) && failures < 3 },
  });
  const ownsToken = !!address && owner.data?.toLowerCase() === address.toLowerCase();

  const summaryRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (created) summaryRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [created]);

  if (!isDeployed) return <NotDeployed />;

  const payoutFor = (chainId: number) => payouts[chainId] ?? address ?? "";
  const start = toUnits(startPrice);
  const reserve = toUnits(reservePrice);
  const dec = toUnits(decrement);
  const valid =
    isAddress(nft) &&
    tokenId !== "" &&
    Number(duration) > 0 &&
    Number(interval) > 0 &&
    reserve > 0n &&
    start >= reserve &&
    dec > 0n &&
    buyerChains.every((c) => isAddress(payoutFor(c.id)));
  const ready = valid && ownsToken;
  const priceOk = Number(duration) > 0 && Number(interval) > 0 && reserve > 0n && start >= reserve && dec > 0n;
  const payoutsOk = buyerChains.every((c) => isAddress(payoutFor(c.id)));
  const stepOk = [isAddress(nft) && tokenId !== "" && ownsToken, priceOk, payoutsOk, true][step];
  const previewCurve = priceOk ? { start: 0n, startPrice: start, reservePrice: reserve, decrement: dec, interval: BigInt(interval) } : undefined;
  // The mint button (and its "no wallet" notice) is for the demo NFT only, and hidden once the seller says they own an NFT.
  const mintShown = !manualId && Boolean(deployment.nft && nft.toLowerCase() === deployment.nft.toLowerCase());
  // With ItemTicket deployed, the merchant describes the product and creates its ticket here instead of typing a token ID.
  const itemMode = !manualId && Boolean(deployment.itemTicket && nft.toLowerCase() === deployment.itemTicket.toLowerCase());
  const draftPhoto = draft.preview ?? (draft.image ? resolveUri(draft.image) : undefined);
  // Creating an auction moves the NFT into the escrow, so the escrow owning it means it is up for auction, not that something failed.
  const inEscrow = Boolean(deployment.escrow) && owner.data?.toLowerCase() === deployment.escrow!.toLowerCase();
  const justCreated = Boolean(created && created.tokenId === tokenId);
  // A re-check clears the previous error while it runs; keep showing the last answer instead of flickering back to "Checking".
  const ownerMissing = Boolean(owner.error) || (owner.isFetching && owner.errorUpdatedAt > owner.dataUpdatedAt);
  // No hint until there is a token ID to check; without a wallet the mint button says why it is disabled.
  const ownershipHint = !idReady
    ? ""
    : ownerMissing
      ? "This item ticket does not exist yet. Create one first."
      : owner.isLoading
        ? "Checking who owns this item ticket…"
        : inEscrow
          ? justCreated
            ? ""
            : "This item is already up for auction: the escrow holds it until it sells or its merchant reclaims it."
          : !address
            ? mintShown
              ? ""
              : "Connect your wallet to check that you own this item ticket."
            : !ownsToken
              ? "The connected wallet does not own this item ticket."
              : "";

  const ctaHint = !ready && ownershipHint ? ownershipHint : "";
  const shownSteps = [0, 1, 2, 3];

  return (
    <>
      <h1>List a product</h1>
      <p className="small">
        Put your item up for a Dutch auction: the price starts high and drops until a buyer takes it. On-chain, each item is
        represented by an <b>item ticket</b> that the winning buyer receives as proof of purchase. The ticket is held in the{" "}
        {CANONICAL_CHAIN.name} escrow until the item sells or you reclaim it after expiry.
      </p>

      <nav className="wizard" aria-label="Steps">
        {shownSteps.map((n) => (
          <button
            key={n}
            aria-current={n === step ? "step" : undefined}
            className={`wstep ${n === step ? "on" : ""} ${n < step ? "done" : ""}`}
            onClick={() => (n <= step || [isAddress(nft) && ownsToken, priceOk, payoutsOk].slice(0, n).every(Boolean)) && setStep(n)}
          >
            {n + 1}. {STEPS[n]}
          </button>
        ))}
      </nav>

      <div className="detail stretch">
        <div className="card wizard-card" style={{ margin: 0 }}>
          {step === 0 && (
            <div>
              <h2>Item details</h2>
              {itemMode && (tokenId === "" ? (
                <ItemForm draft={draft} setDraft={setDraft} onCreated={setTokenId} />
              ) : (
                <div className="strip strip-active">
                  <b>Item ticket #{tokenId} created</b>
                  <br />
                  <span className="small">
                    {draft.name ? `“${draft.name}” is ready to list. ` : ""}Continue to set the price.
                  </span>
                </div>
              ))}
              {!itemMode && (
              <>
              <Field label="Item ticket contract">
                {(id) => <input id={id} value={nft} onChange={(e) => setNft(e.target.value)} placeholder="0x…" />}
              </Field>
              <Field label="Item ticket ID">
                {(id) => <input id={id}
                value={tokenId}
                onChange={(e) => setTokenId(e.target.value.replace(/\D/g, ""))}
                inputMode="numeric"
                readOnly={!manualId}
                placeholder={manualId ? "ID of an item ticket you own" : "Filled in automatically when you create one"}
              />}
              </Field>
              <label className="small">
                <input type="checkbox" checked={manualId} onChange={(e) => setManualId(e.target.checked)} /> I already have an item ticket (ERC-721),
                let me enter its ID
              </label>
              </>
              )}
              {itemMode && (
                <label className="small">
                  <input type="checkbox" checked={manualId} onChange={(e) => setManualId(e.target.checked)} /> I already have an item
                  ticket (ERC-721), let me enter its ID
                </label>
              )}
              {mintShown && (
                <div className="mint-action">
                  <TxButton
                    chainId={baseSepolia.id}
                    label="Create a demo item ticket"
                    hint="Creates a free test item ticket in your connected wallet on Base Sepolia, so you have something to list. Its ID is filled in for you."
                    notConnectedText="No wallet connected. Connect your wallet to create a demo item ticket."
                    request={() => ({ address: deployment.nft!, abi: nftAbi, functionName: "mint", chainId: baseSepolia.id })}
                    onDone={(r) => {
                      const t = parseEventLogs({ abi: nftAbi, logs: r.logs, eventName: "Transfer" })[0];
                      if (t) setTokenId(t.args.tokenId.toString());
                    }}
                  />
                </div>
              )}
              {!stepOk && ownershipHint && <p className="small err">{ownershipHint}</p>}
            </div>
          )}

          {step === 1 && (
            <div>
              <h2>Price curve (bUSD)</h2>
              <div className="grid">
                <div>
                  <Field label="Start price">
                    {(id) => <input id={id} value={startPrice} onChange={(e) => setStartPrice(e.target.value)} inputMode="decimal" />}
                  </Field>
                </div>
                <div>
                  <Field label="Reserve price">
                    {(id) => <input id={id} value={reservePrice} onChange={(e) => setReservePrice(e.target.value)} inputMode="decimal" />}
                  </Field>
                </div>
                <div>
                  <Field label="Drops by">
                    {(id) => <input id={id} value={decrement} onChange={(e) => setDecrement(e.target.value)} inputMode="decimal" />}
                  </Field>
                </div>
                <div>
                  <Field label="Every (seconds)">
                    {(id) => <input id={id} value={interval} onChange={(e) => setInterval(e.target.value.replace(/\D/g, ""))} inputMode="numeric" />}
                  </Field>
                </div>
                <div>
                  <Field label="Duration (seconds)">
                    {(id) => <input id={id} value={duration} onChange={(e) => setDuration(e.target.value.replace(/\D/g, ""))} inputMode="numeric" />}
                  </Field>
                </div>
              </div>
              {start < reserve && <p className="err small">Start price must be at least the reserve price.</p>}
              {start >= reserve && !priceOk && <p className="err small">Duration, interval, drop and reserve must all be above zero.</p>}
            </div>
          )}

          {step === 2 && (
            <div>
              <h2>Where you get paid</h2>
              <p className="small">
                You are paid on the chain the winner bid from, in that chain&apos;s bUSD. Use an address you control on each chain. Plain
                wallet addresses work everywhere; smart-contract wallets often have a different address per chain, so avoid them here.
              </p>
              {buyerChains.map((c) => (
                <div key={c.id}>
                  <Field label={<>Payout address on {c.name}</>}>
                    {(id) => <input id={id} value={payoutFor(c.id)} onChange={(e) => setPayouts({ ...payouts, [c.id]: e.target.value })} placeholder="0x…" />}
                  </Field>
                  {payoutFor(c.id) && !isAddress(payoutFor(c.id)) && <p className="small err">Not a valid address.</p>}
                </div>
              ))}
            </div>
          )}

          {step === 3 && (
            <div>
              <h2>Approve and list</h2>
              <p className="small">
                Two transactions, in this order. <b>Approve escrow</b> gives the escrow contract permission to take this one item ticket from you;
                nothing moves yet. <b>List item</b> then moves the ticket into escrow and starts the auction with the settings above.
              </p>
              <div className="row" style={{ alignItems: "flex-start" }}>
                <TxButton
                  chainId={CANONICAL_CHAIN.id}
                  label="1. Approve escrow"
                  disabled={!ready}
                  request={() => ({
                    address: nft as Address,
                    abi: nftAbi,
                    functionName: "approve",
                    args: [deployment.escrow!, BigInt(tokenId)],
                    chainId: CANONICAL_CHAIN.id,
                  })}
                />
                <TxButton
                  chainId={CANONICAL_CHAIN.id}
                  label="2. List item"
                  disabled={!ready}
                  request={() => ({
                    address: deployment.escrow!,
                    abi: escrowAbi,
                    functionName: "createCampaign",
                    args: [
                      {
                        nft: nft as Address,
                        tokenId: BigInt(tokenId),
                        duration: BigInt(duration),
                        startPrice: start,
                        reservePrice: reserve,
                        decrement: dec,
                        interval: BigInt(interval),
                      },
                      buyerChains.map((c) => BigInt(c.id)),
                      buyerChains.map((c) => payoutFor(c.id) as Address),
                      buyerChains.map((c) => deployment.token[c.id]!),
                    ],
                    chainId: CANONICAL_CHAIN.id,
                  })}
                  onDone={(r) => {
                    const ev = parseEventLogs({ abi: escrowAbi, logs: r.logs, eventName: "CampaignCreated" })[0];
                    if (ev)
                      setCreated({
                        id: ev.args.campaignId,
                        tx: r.transactionHash,
                        tokenId,
                        start,
                        reserve,
                        decrement: dec,
                        interval,
                        duration,
                        chains: buyerChains.map((c) => c.name),
                      });
                  }}
                />
              </div>
              {ctaHint && <p className="small err">{ctaHint}</p>}
              {created && (
                <div ref={summaryRef} className="card" style={{ marginTop: 16, marginBottom: 0 }}>
                  <h2 className="ok">Auction created</h2>
                  <table>
                    <tbody>
                      <tr><th>Item</th><td>{draft.name ? `${draft.name} (ticket #${created.tokenId})` : `Ticket #${created.tokenId}`}</td></tr>
                      <tr><th>Starts at</th><td>{fmtToken(created.start)} bUSD</td></tr>
                      <tr><th>Lowest price</th><td>{fmtToken(created.reserve)} bUSD (drops {fmtToken(created.decrement)} every {created.interval}s)</td></tr>
                      <tr><th>Runs for</th><td>{fmtDuration(Number(created.duration))}</td></tr>
                      <tr><th>Buyers from</th><td>{created.chains.join(", ")}</td></tr>
                      <tr><th>Transaction</th><td><TxLink chainId={CANONICAL_CHAIN.id} hash={created.tx} /></td></tr>
                    </tbody>
                  </table>
                  <p style={{ marginTop: 12 }}>
                    <Link href={`/campaign/${created.id}`}>View your auction →</Link>
                  </p>
                </div>
              )}
            </div>
          )}

          <div className="row wizard-nav">
            <button className="btn ghost" disabled={step === 0} onClick={() => setStep(step - 1)}>
              Back
            </button>
            {step < 3 && (
              <button className="btn" disabled={!stepOk} onClick={() => setStep(step + 1)}>
                Continue
              </button>
            )}
          </div>
        </div>

        <aside className="card" aria-label="Auction preview" style={{ margin: 0 }}>
          <h2>Auction preview</h2>
          {isAddress(nft) && tokenId !== "" ? (
            <>
              <NftArt nft={nft} tokenId={BigInt(tokenId)} />
              <p className="preview-name">
                <ItemName nft={nft} tokenId={BigInt(tokenId)} fallback={draft.name || `Item #${tokenId}`} />
              </p>
            </>
          ) : (
            <>
              <div
                className="art"
                role="img"
                aria-label={draft.name || "Item photo"}
                style={draftPhoto ? { backgroundImage: `url(${JSON.stringify(draftPhoto)})`, backgroundSize: "cover", backgroundPosition: "center" } : { background: gradientFor(0n) }}
              >
                {!draftPhoto && <span className="art-label">{itemMode ? "Your photo" : "Item #?"}</span>}
              </div>
              <p className="preview-name">{draft.name || "Product name"}</p>
            </>
          )}
          <div style={{ marginTop: 10 }}>
            <Price value={start} />
          </div>
          <p className="small">
            Reserve {fmtToken(reserve)} bUSD · {fmtDuration(Number(duration) || 0)} duration
          </p>
          {previewCurve ? (
            <PriceCurve curve={previewCurve} duration={Number(duration)} now={0n} showNow={false} />
          ) : (
            <p className="small">Enter a valid price curve to see the curve.</p>
          )}
          <div className="strip strip-active">
            <b>Custody and settlement</b>
            <br />
            <span className="small">Item ticket held in escrow on {CANONICAL_CHAIN.name}. The merchant is paid on the winner&apos;s chain.</span>
          </div>
          <ChainChips chainIds={buyerChains.map((c) => c.id)} />
          {payoutsOk && step >= 2 && (
            <p className="small" style={{ marginTop: 8 }}>
              Payouts: {buyerChains.map((c) => `${c.name} ${shortAddr(payoutFor(c.id))}`).join(" · ")}
            </p>
          )}
        </aside>
      </div>
    </>
  );
}
