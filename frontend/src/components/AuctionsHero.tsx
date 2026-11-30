/** Banner at the top of the Auctions page. `live` is the number of auctions still open (Active or Processing); omitted while loading. */
export default function AuctionsHero({ live }: { live?: number }) {
  return (
    <section className="auctions-hero">
      <div className="auctions-hero-text">
        <h1>Auctions</h1>
        <p>Discover and join cross-chain Dutch auctions. Bid from Base Sepolia or Unichain Sepolia; the escrow accepts exactly one winner.</p>
        <span className="live-pill">
          <i className="live-dot" aria-hidden="true" />
          Live auctions <b>{live ?? "…"}</b>
        </span>
      </div>
      <div className="auctions-hero-art" aria-hidden="true">
        <span className="hero-ring" />
        <img src="/hero-gavel.webp" alt="" width={220} height={220} />
      </div>
    </section>
  );
}
