# BidaFlux

**Sell one item to buyers on several chains at once. The price drops until someone buys it.**

BidaFlux is a cross-chain Dutch auction for everyday merchants. A merchant lists a real product once. Buyers on **Base Sepolia** and **Unichain Sepolia** compete for it from their own chain, with no bridging, while the price falls step by step. The first valid buyer wins, the merchant is paid on the winner's chain, and everyone else gets their money back. [Reactive Network](https://reactive.network) is what connects the chains: it watches for buyers on each chain and calls back to the escrow and the vaults that settle the sale.

> **One item. One auction. Two chains. One winner. No bridge.**

Built for the **Reactive Omni Buildathon** (Nov 5 to Dec 5, 2026), track **"Every Second Counts"**.

---

## Table of contents

- [For the judges: proof on-chain](#for-the-judges-proof-on-chain)
- [The merchant story](#the-merchant-story)
- [How it works](#how-it-works)
- [The price curve](#the-price-curve)
- [Architecture](#architecture)
- [Deployed contracts](#deployed-contracts)
- [What the app does](#what-the-app-does)
- [Honest limits](#honest-limits)
- [Roadmap](#roadmap)
- [Security](#security)
- [Project structure](#project-structure)
- [Getting started](#getting-started)
- [Status](#status)
- [License](#license)

---

## For the judges: proof on-chain

Every hash below is a real transaction on a public testnet. Reactive's part of the loop is on Lasna, and each callback it triggered is on Base Sepolia or Unichain Sepolia.

### A real auction, settled through the app (Nov 27, 2026)

Campaign `0x830605da0c9018cc3bf334fdbe470da45005673aa14dd9f8583f53bfa3742b2a`: merchant `0xDd250a6dEb6d9367dE05Bdb5e33D0Bc8919Cd297`, price curve 700 → 120 bUSD, falling 50 bUSD every 30 s. Buyer `0x2688D4700dfE96cea1D816478E8446Ca3C1440e1` bid from Base Sepolia 280 s after the start, when the price was **250 bUSD**.

| # | Step | Chain | Transaction | Block time (UTC) |
|---|---|---|---|---|
| 0 | Merchant lists the item (`CampaignCreated`) | Base Sepolia | [`0x743b6c59…2185fa`](https://sepolia.basescan.org/tx/0x743b6c59867c33e0d241c702d8b136104c2ad3ac08d69c145c7189ddfc2185fa) | 14:12:22 |
| 1 | Buyer locks 250 bUSD and submits an intent (`IntentSubmitted`) | Base Sepolia | [`0x5f90b5ea…b230e0`](https://sepolia.basescan.org/tx/0x5f90b5ea70d657906a0a29cd81407d5488f29f1c492e6e0c119351a6f1b230e0) | 14:17:02 |
| 2 | Reactive coordinator reacts, requests `settle` on the escrow | Lasna | [`0xb3d13032…8ea4a`](https://lasna.reactscan.net/tx/0xb3d130325b445345752a69f5964675cfc302119ced1611f9f89f9c9ffff8ea4a) | 14:17:00 * |
| 3 | Callback: escrow accepts the winner, item ticket moves to the buyer (`Settled`) | Base Sepolia | [`0x82b7e981…e7a881`](https://sepolia.basescan.org/tx/0x82b7e98196b9bb3f5a9a8f348053a3050c4363d50f75130d302269b133e7a881) | 14:17:02 |
| 4 | Reactive coordinator reacts to `Settled`, requests `finalizeCampaign` on both vaults | Lasna | [`0x4d62523a…efca8f`](https://lasna.reactscan.net/tx/0x4d62523aff4a92dc64bedb04e20e0e91c69173b4eb14d3b56303b85038efca8f) | 14:17:02 |
| 5 | Callback: Base vault pays the merchant 250 bUSD (`SellerPaid`, `CampaignFinalized`) | Base Sepolia | [`0x9334ca6a…c27fe3`](https://sepolia.basescan.org/tx/0x9334ca6acda62446e83515f7c839ef84841fe1cdf2f8fc317c0e0e2eeec27fe3) | 14:17:03 |
| 6 | Callback: Unichain vault closes the campaign (`CampaignFinalized`) | Unichain Sepolia | [`0x8dc19992…1171e`](https://sepolia.uniscan.xyz/tx/0x8dc199928b605bf343ed41b06c83db573744f082f05fb26cefb76b6b7ef1171e) | 14:17:05 |

\* Lasna's block clock reads about 2 s behind Base's, so its timestamp appears earlier than the intent it reacted to.

**Measured latency** (from block timestamps, which have 1-second resolution):

- Buyer's intent → winner decided on Base: **same second** (both blocks are stamped 14:17:02).
- Buyer's intent → merchant paid: **1 s**.
- Buyer's intent → every chain told the auction is over: **3 s**.

Clocks on different chains are not synchronised to the second, so these figures are good to about ±2 s. They are not estimates: each comes from a block on the explorer.

This auction had one bidder, so no losing bid had to be refunded. The refund path (`IntentRejected` → `releaseIntent`) is covered by the tests and will be shown in the demo video.

### First loop test (Nov 16, 2026)

A minimal Ping → Reactive → Pong loop proved the callback path before the auction contracts were written: Unichain Sepolia [`0x445c827d…75d18d6`](https://sepolia.uniscan.xyz/tx/0x445c827d7bf62813744f87370a64e3de1a1d76547ceb3d284567cf3f775d18d6) → Lasna [`0x60cf9ead…7df74`](https://lasna.reactscan.net/tx/0x60cf9ead656ed224f0ff8e8c6343b9c570983e1129ae085f59a02c1080efdf74) → Base Sepolia [`0xdce8cc5e…7368e`](https://sepolia.basescan.org/tx/0xdce8cc5e0f4c81f65dc94ddbe09948e3181c03102aed7395d9edd06be267368e), about 2 s end to end. Details in [deployments/spike.json](deployments/spike.json).

---

## The merchant story

Ada runs a small shop selling handmade leather bags. She has one special bag and wants the best price she can get quickly, from as many buyers as possible.

**Today**, if she lists it on-chain she has to pick one chain. Buyers holding funds on another chain have to bridge first, which is slow, costs fees, and most don't bother. Fewer buyers means a lower price.

**With BidaFlux:**

1. **Ada lists the bag once.** She gives it a name, description and photo, which creates an **item ticket**, the claim ticket the winning buyer receives. She sets a starting price of 700 bUSD, a lowest price of 120 bUSD, and a drop of 50 bUSD every 30 seconds. She chooses where she wants to be paid on each chain. The ticket goes into escrow on Base Sepolia.
2. **Buyers on both chains watch the same auction.** The price falls in front of everyone at the same time.
3. **A buyer bids at the current price.** Their funds are locked on *their own* chain, in that chain's vault. Nothing is bridged.
4. **Reactive Network notices within seconds** and tells the escrow on Base. The escrow accepts the first valid buyer and rejects the rest, so there can only be one winner.
5. **Ada is paid on the winner's chain,** and the winner receives the item ticket as proof of purchase.
6. **Everyone else gets their money back** to withdraw from their own chain's vault.

Ada reaches buyers on two chains with one listing, and the buyers never leave the chain they're on.

---

## How it works

| Piece | Chain | Job |
|---|---|---|
| `AuctionEscrow` | Base Sepolia | Holds the item ticket, the price curve and the merchant's payout settings. The **only** judge of who wins. |
| `PaymentVault` | Base Sepolia and Unichain Sepolia (one each) | Holds buyer deposits. Locks the exact current price when a buyer bids. Pays the merchant or frees buyers' funds, but only when told to by Reactive. |
| `ReactiveCoordinator` | Reactive Lasna | Listens to both vaults and the escrow. Relays bids to the escrow and results back to the vaults. Holds no money and decides nothing. |
| `ItemTicket` | Base Sepolia | The merchant's item ticket (ERC-721): name, description and photo link stored on-chain. |
| `MockToken` (bUSD) | Both | Test stablecoin with 6 decimals and a public faucet. |

**The loop, step by step:**

1. The merchant creates the item ticket, approves the escrow, and calls `createCampaign` with the price curve and a payout address and token for each enabled chain.
2. A buyer deposits bUSD into the vault on their chain and calls `submitIntent`. The vault locks the amount and emits `IntentSubmitted` with the block time.
3. The coordinator on Lasna sees the event and sends callback **hop 1**, `AuctionEscrow.settle(...)`, to Base.
4. The escrow checks the bid. The campaign must be active, the bid must not have been seen before, it must be inside the auction window and no more than 120 s old, its chain must be enabled, and the locked amount must cover the price at the moment of bidding. If everything passes, the escrow records the winner, sends the item ticket to the buyer and emits `Settled`. Otherwise it emits `IntentRejected` with a reason. It never reverts, so rejections stay visible.
5. The coordinator sees `Settled` (or `IntentRejected`, or `Reclaimed`) and sends callback **hop 2** to the vaults. The winner's vault pays the merchant and returns any surplus to the winner's vault balance, every vault closes the campaign, and losing bids are unlocked.
6. Losers withdraw their bUSD from their vault whenever they like.

"First" means first processed by Reactive, not the earliest click in real-world time. Two bids on different chains in the same second can be processed in either order, and the escrow accepts exactly one of them. More detail: [docs/payment-flow.md](docs/payment-flow.md), [docs/state-machine.md](docs/state-machine.md), [docs/event-schema.md](docs/event-schema.md).

---

## The price curve

```text
P(t) = max(Pmin, P0 - r * floor((t - t0) / Δt))
```

| Symbol | Meaning |
|---|---|
| `P0` | Starting price |
| `Pmin` | Lowest price (reserve) |
| `r` | Drop per step |
| `Δt` | Step length in seconds |
| `t0` | Auction start time |
| `t` | Time of the buyer's intent (the source chain's block time) |

The price uses timestamps, not block counts, and integer base units (bUSD has 6 decimals). No transaction is needed to lower the price: it is worked out whenever it's needed.

**The real auction above:** `P0` = 700 bUSD, `r` = 50 bUSD, `Δt` = 30 s, `Pmin` = 120 bUSD. The buyer bid 280 s in: `floor(280 / 30) = 9` steps, so `700 − 9 × 50 = 250 bUSD`, which is what the escrow charged.

---

## Architecture

```text
   UNICHAIN SEPOLIA                         BASE SEPOLIA
   Buyer A                                  Buyer B
     │ deposit + submitIntent                 │ deposit + submitIntent
     ▼                                        ▼
   PaymentVault ── IntentSubmitted ──┐  ┌── PaymentVault
                                     ▼  ▼
                          REACTIVE LASNA: ReactiveCoordinator
                                     │
                     hop 1: settle() │
                                     ▼
                          BASE SEPOLIA: AuctionEscrow
                          first valid intent wins
                          item ticket → winner, emits Settled
                          (others emit IntentRejected)
                                     │
                                     ▼
                          REACTIVE LASNA: ReactiveCoordinator
                                     │
            hop 2: finalizeCampaign() / releaseIntent()
                      ┌──────────────┴──────────────┐
                      ▼                             ▼
          winner's vault: pay merchant      other vault: close campaign,
          on the winner's chain             unlock losing bids
```

Each step is its own transaction, so the process is not atomic. Safety comes from the escrow's one-winner rule and from vault funds that only Reactive callbacks can move (plus the buyer's own timeouts, see below).

---

## Deployed contracts

Deployer `0x55C7B549885F66b6d8b1713A7C17C3FF2B0E0986` (ItemTicket was deployed later from `0xDd250a6dEb6d9367dE05Bdb5e33D0Bc8919Cd297`; it needs no links to the other contracts). Some addresses repeat on different chains, so always read an address together with its chain.

| Chain | Contract | Address |
|---|---|---|
| Base Sepolia (84532) | AuctionEscrow | [`0xD7D02c519ef66C046c28299bf5f79A5733297aed`](https://sepolia.basescan.org/address/0xD7D02c519ef66C046c28299bf5f79A5733297aed) |
| Base Sepolia | PaymentVault | [`0x66964e7F1d93a25b193c2FAF79686377882e5679`](https://sepolia.basescan.org/address/0x66964e7F1d93a25b193c2FAF79686377882e5679) |
| Base Sepolia | MockToken (bUSD) | [`0x075E248d1123239dfb2B025989807226Cb19F887`](https://sepolia.basescan.org/address/0x075E248d1123239dfb2B025989807226Cb19F887) |
| Base Sepolia | DemoNFT (first item tickets, no metadata) | [`0xcAE686F0DeC9c07F0C077F9977Ccd50b56986336`](https://sepolia.basescan.org/address/0xcAE686F0DeC9c07F0C077F9977Ccd50b56986336) |
| Base Sepolia | ItemTicket (name, description, photo) | [`0xEDEa5D5577A61bF39b16BdBAF98cb34145B0f6d2`](https://sepolia.basescan.org/address/0xEDEa5D5577A61bF39b16BdBAF98cb34145B0f6d2) |
| Unichain Sepolia (1301) | PaymentVault | [`0x075E248d1123239dfb2B025989807226Cb19F887`](https://sepolia.uniscan.xyz/address/0x075E248d1123239dfb2B025989807226Cb19F887) |
| Unichain Sepolia | MockToken (bUSD) | [`0x5c5C8665abd4812f7a61703D9e5A3697a5cd846c`](https://sepolia.uniscan.xyz/address/0x5c5C8665abd4812f7a61703D9e5A3697a5cd846c) |
| Reactive Lasna (5318007) | ReactiveCoordinator | [`0x08aD64aEa58131dD168f13F3aeE4a2B872f5Ee18`](https://lasna.reactscan.net/address/0x08aD64aEa58131dD168f13F3aeE4a2B872f5Ee18) |

Callback proxies: Base Sepolia `0x476F44b11F5C942c58f4c8E3d0300E5710743585`, Unichain Sepolia `0x775c9B990ADe401060B78D0e98684eEf8d2466C1`. Deployment transactions and reserve deposits are in [deployments/full.json](deployments/full.json).

---

## What the app does

The frontend (Next.js, wagmi, viem) reads everything from the chains. It never shows sample data: values it can't read yet show as "Pending" or "Unavailable".

- **Auctions:** live list with search, chain and status filters (Active, Processing, Sold, Expired), sorting, a time bar and the current price for each item.
- **Item page:** price curve, countdown, and a three-step bid (approve → deposit → submit purchase intent) that locks the exact current price. Approve and deposit cover only what's missing from the buyer's vault balance. If wallet plus vault can't cover the price, bidding is blocked with a link to the Faucet.
- **List a product:** Item → Price curve → Payouts → Approve and list. Merchants describe the item and add a photo, uploaded to IPFS through Pinata or pasted as a link, which creates the item ticket.
- **Processing state:** while a bid is waiting for Reactive's decision the item shows "Processing", and a bid waiting longer than 5 minutes shows "Pending 5+ min, awaiting Reactive callback". It never shows "failed".
- **Refunds:** a "Refund available" card appears whenever the wallet has bUSD in a vault, with one Withdraw button per chain.
- **Faucet:** 1,000 test bUSD per chain, one claim a day per wallet (the limit is enforced in the app only).
- **Activity:** a feed of every contract event, with explorer links.

---

## Honest limits

- **Delivery isn't enforced on-chain.** The escrow pays the merchant as soon as the winner is decided. The item ticket proves who bought the item, but nothing on-chain makes the merchant ship a physical product.
- **Testnet only, with a test stablecoin.** bUSD is a mock token with a public faucet.
- **"First" means first processed by Reactive,** not the earliest click across chains.
- **No reservation while a bid is in flight.** A second buyer can still bid while the first bid is on its way. The losing bid is unlocked into the buyer's vault balance and shown as a refund.
- **Surplus goes to the vault.** If a buyer locked more than the final price, the difference returns to their vault balance, not straight to their wallet.
- **Lost callbacks.** Reactive doesn't retry a failed callback. If hop 2 is lost, anyone can call `AuctionEscrow.replaySettlement` to send it again, and a buyer can free a stuck lock after 7 days (`unlockAfterTimeout`). One known gap: if hop 2 never reaches a *winning* buyer's vault, that buyer could unlock after 7 days and keep the item ticket. `replaySettlement` prevents this if someone calls it within that time.
- **Two chains.** Buyers can bid from Base Sepolia and Unichain Sepolia only.
- **Not audited.** This is a hackathon project.

## Roadmap

1. **Hold payment until the buyer confirms delivery,** with a timeout and a dispute path, so merchants of physical goods are paid only for goods received.
2. **Merchant profiles and ratings** built from settled sales.
3. **A real stablecoin** in place of bUSD, then mainnet.
4. **More chains** for buyers: each new chain is one more vault and one more subscription.

---

## Security

- **Callback authentication:** every callback target checks both that the caller is the chain's callback proxy and that the reactive contract inside the payload is the authorised coordinator.
- **One winner:** the escrow moves the item ticket at most once, and repeated bids or callbacks are no-ops.
- **Rejections without reverts:** invalid bids emit `IntentRejected` instead of failing, so nothing is silently lost and no failed callback is billed.
- **The coordinator never relays a "duplicate" rejection to the vaults,** so a re-delivered winning bid can't unlock the winner's funds.
- **Funds:** buyers can always withdraw unlocked deposits. Locked funds move only on a Reactive callback or after the buyer's 7-day timeout. Reentrancy guards and checks-effects-interactions are used throughout.
- **Merchant recovery:** an unsold item ticket can be reclaimed by the merchant 120 s after the auction ends, and Reactive then closes the campaign on every vault.

---

## Project structure

```text
BidaFlux/
├── contracts/                    Foundry, Solidity 0.8.29, via-IR
│   ├── src/
│   │   ├── AuctionEscrow.sol     Base: item escrow, price curve, one-winner settlement
│   │   ├── PaymentVault.sol      per chain: deposits, locks, payouts, refunds
│   │   ├── ReactiveCoordinator.sol  Lasna: relays intents and results
│   │   ├── ItemTicket.sol        merchant item ticket with on-chain metadata
│   │   ├── MockToken.sol, DemoNFT.sol  testnet only
│   │   └── spike/                minimal loop used to prove callbacks first
│   ├── test/                     unit tests and an end-to-end test (57 tests)
│   └── script/                   deploy scripts
├── frontend/                     Next.js 16 app (45 unit tests)
├── deployments/                  live addresses and recorded tx hashes
└── docs/                         payment flow, state machine, events, Reactive notes, runbook
```

---

## Getting started

### Prerequisites

- Git, [Foundry](https://book.getfoundry.sh/getting-started/installation), Node 22 and pnpm 9.
- To send transactions: a throwaway testnet wallet with a little Base Sepolia and Unichain Sepolia ETH.

### Contracts

```bash
git clone --recurse-submodules https://github.com/BidaFlux/BidaFlux.git
cd BidaFlux/contracts
forge build
forge test
```

If you cloned without `--recurse-submodules`, run `git submodule update --init --recursive` first. The end-to-end test runs real event logs through the coordinator and delivers its callbacks to the real escrow and vaults on a local chain, with a mock of Reactive's system contract.

To deploy, prefer a signer that never sits in a file, for example `forge script … --interactives 1` (a hidden prompt) or a Foundry keystore (`cast wallet import`). See [docs/demo-runbook.md](docs/demo-runbook.md).

### Frontend

```bash
cd frontend
pnpm install
cp .env.example .env.local   # fill in the addresses from "Deployed contracts"
pnpm dev                     # http://localhost:3000
pnpm typecheck && pnpm test
```

Optional photo uploads need a Pinata JWT in `PINATA_JWT` (server-side only). Without it, merchants can paste a photo link instead. Never commit private keys, seed phrases or JWTs.

---

## Status

| Area | Status |
|---|---|
| Escrow, vaults, coordinator | Deployed on Base Sepolia, Unichain Sepolia and Lasna. 57 contract tests pass. |
| Live Reactive loop | Verified on-chain: a real auction settled through the app on Nov 27, 2026 ([proof above](#for-the-judges-proof-on-chain)). |
| Frontend | Buyer, merchant, refund, faucet and activity flows used against the live contracts. 45 unit tests pass. |
| Item tickets with name, description and photo | Deployed on Base Sepolia on Dec 3, 2026. Sell-page flow to be exercised in the demo run. |
| Two-chain demo with a losing bid refunded | Planned for the demo video. |

---

## License

MIT. See [LICENSE](LICENSE).
