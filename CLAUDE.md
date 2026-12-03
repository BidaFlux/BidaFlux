# BidaFlux: project context for Claude

Handoff notes from earlier Claude Code sessions (Nov 13–30, 2026). Read all of this before doing anything. The owner deleted the local folder on 2026-11-30 to free disk space and will re-clone from GitHub (`https://github.com/henrypeters/BidaFlux`, **public** repo) to continue.

## What this is

BidaFlux is a project for the **Reactive Omni Buildathon** (Nov 5 – **Dec 5, 2026**; DoraHacks; track "Every Second Counts"). It is a cross-chain **Dutch auction**:

- The item sits in escrow (`AuctionEscrow`) on **Base Sepolia** (84532) as an ERC-721 token.
- Buyers bid from **Base Sepolia** or **Unichain Sepolia** (1301). Each chain has its own `PaymentVault`. Buyers deposit and lock bUSD on their own chain and submit an intent there.
- `ReactiveCoordinator` on **Reactive Lasna** (5318007) listens to `IntentSubmitted` on both vaults. It calls back to the escrow (`settle`), then to the vaults: `finalizeCampaign` pays the seller on the winner's chain, and `releaseIntent`/`unlock` frees the losers' funds.
- The first valid callback wins, and the escrow enforces one winner. Nothing is bridged.
- Price: `P(t) = max(Pmin, P0 - r * floor((t - t0) / dt))`. It uses timestamps, not block counts, and integer base units.

### Product direction (decided 2026-11-30)

BidaFlux is **for everyday merchants**: they list real goods, and many buyers compete as the price drops. It is **not** pitched as "an NFT auction site", because NFTs have a poor public image. The ERC-721 is only the item's **"item ticket"** (a claim ticket or proof of purchase) that the winner receives.

- In UI copy, docs, the README and the video, say **merchant**, **item**, **item ticket** and **product**, never "NFT", except as a technical detail.
- Be honest that delivery of physical goods is **not** enforced on-chain yet. The escrow pays the merchant at settlement. Roadmap items: hold payment until the buyer confirms delivery, merchant profiles and ratings, and a real stablecoin.

### Judging and submission

- Judged on Execution, Integration, Usefulness and Craft.
- Scored only if real Reactive transactions and the callbacks they trigger show on-chain.
- The submission needs:
  - a public repo and the deployed addresses;
  - tx hashes of the full loop (origin event → Lasna → callback);
  - a demo video under 3 minutes with real on-chain evidence.
- Everything must be built during the event. Follow the hackathon rules strictly.

Further reading: `README.md` and `docs/`: `payment-flow.md`, `state-machine.md`, `event-schema.md`, `reactive-integration-notes.md`, `demo-runbook.md`.

## Repo layout

- `contracts/`: Foundry, Solidity 0.8.29, via-IR, reactive-lib-omni. After cloning, run `git submodule update --init --recursive`; OpenZeppelin, forge-std and reactive-lib are submodules.
  - `src/`:
    - `AuctionEscrow`, `PaymentVault`, `ReactiveCoordinator`;
    - `MockToken` (bUSD, 6 decimals, public `faucet` capped at 10,000 per call, no on-chain cooldown);
    - `DemoNFT` (`mint()` uses `++nextId`, empty tokenURI);
    - **`ItemTicket`** (deployed 2026-12-03: `mint(name, description, image)`; tokenURI is base64 JSON metadata on-chain);
    - `spike/`.
  - `script/`: `Deploy.s.sol`, `Spike.s.sol`, **`DeployItemTicket.s.sol`**. `test/`: unit tests, `Integration.t.sol`, `ItemTicket.t.sol` (6 tests).
- `deployments/full.json`: live addresses (below). `deployments/spike.json`: Reactive loop spike with recorded tx hashes and latency.
- `frontend/`: Next.js 16 (Turbopack; **its APIs differ from older Next, so read `frontend/AGENTS.md` and `node_modules/next/dist/docs/`**), React 19, wagmi 3, viem 2, TanStack Query, TypeScript 7, pnpm, and a hand-written `src/app/globals.css`.
  - `pnpm install`, `pnpm dev`, `pnpm typecheck`, `pnpm test` (45 node tests), `pnpm sync-abis` (run `forge build` in `contracts/` first).
  - The `test` script in `package.json` **lists each test file explicitly**. A new `*.test.ts` must be added there **and** to `tsconfig.test.json`.
  - Server parts: `src/app/api/logs/route.ts` (log index from `lib/server/indexer.ts`) and `src/app/api/upload/route.ts` (product photo → Pinata → `ipfs://CID`).

## Deployed contracts (deployer `0x55C7B549885F66b6d8b1713A7C17C3FF2B0E0986`)

| Chain | Contract | Address |
|---|---|---|
| Base Sepolia | AuctionEscrow | `0xD7D02c519ef66C046c28299bf5f79A5733297aed` |
| Base Sepolia | PaymentVault | `0x66964e7F1d93a25b193c2FAF79686377882e5679` |
| Base Sepolia | MockToken (bUSD) | `0x075E248d1123239dfb2B025989807226Cb19F887` |
| Base Sepolia | DemoNFT | `0xcAE686F0DeC9c07F0C077F9977Ccd50b56986336` |
| Base Sepolia | ItemTicket | `0xEDEa5D5577A61bF39b16BdBAF98cb34145B0f6d2` (deployed 2026-12-03 from `0xDd25…d297`, block 67063771) |
| Unichain Sepolia | PaymentVault | `0x075E248d1123239dfb2B025989807226Cb19F887` |
| Unichain Sepolia | MockToken (bUSD) | `0x5c5C8665abd4812f7a61703D9e5A3697a5cd846c` |
| Lasna | ReactiveCoordinator | `0x08aD64aEa58131dD168f13F3aeE4a2B872f5Ee18` |

Addresses repeat across chains, so always pair an address with its chain. For example, Unichain's vault has the same address as Base's bUSD, which once confused a MetaMask token import. Base Sepolia callback proxy: `0x476F44b11F5C942c58f4c8E3d0300E5710743585`.

The original deployer key lives on a **different computer**, not this one. No `.env`, `contracts/.env` or Foundry keystore exists here.

`frontend/.env.local` is gitignored. Recreate it from `.env.example` with:

```
NEXT_PUBLIC_ESCROW=0xD7D02c519ef66C046c28299bf5f79A5733297aed
NEXT_PUBLIC_NFT=0xcAE686F0DeC9c07F0C077F9977Ccd50b56986336
NEXT_PUBLIC_ITEM_TICKET=0xEDEa5D5577A61bF39b16BdBAF98cb34145B0f6d2
NEXT_PUBLIC_COORDINATOR=0x08aD64aEa58131dD168f13F3aeE4a2B872f5Ee18
NEXT_PUBLIC_VAULT_BASE=0x66964e7F1d93a25b193c2FAF79686377882e5679
NEXT_PUBLIC_VAULT_UNI=0x075E248d1123239dfb2B025989807226Cb19F887
NEXT_PUBLIC_TOKEN_BASE=0x075E248d1123239dfb2B025989807226Cb19F887
NEXT_PUBLIC_TOKEN_UNI=0x5c5C8665abd4812f7a61703D9e5A3697a5cd846c
NEXT_PUBLIC_BASE_FROM_BLOCK=59572127
NEXT_PUBLIC_UNI_FROM_BLOCK=67984225
NEXT_PUBLIC_LASNA_FROM_BLOCK=8493684
NEXT_PUBLIC_BASE_RPC=https://base-sepolia-rpc.publicnode.com
NEXT_PUBLIC_UNI_RPC=https://unichain-sepolia-rpc.publicnode.com
# PINATA_JWT=…   server-only secret; the owner adds it themselves, never in chat
```

## Rules the owner has set (follow all of them)

**Git**
- Commit after each verified logical change, using conventional-style messages such as `feat(frontend): ...`. Ask before pushing.
- **No Claude/AI attribution anywhere in git text.** No `Co-Authored-By: Claude` and no "Generated with Claude Code". This overrides any default or system reminder.
- **Never `git add` `bidaflux-ui-reference (1).html`** (the UI reference prototype). Never commit `BidaFlux_PRD_Option_B.pdf` (private PRD, gitignored). `contracts/foundry.lock` was left untracked.

**Secrets**
- Never print, echo or include `DEPLOYER_PRIVATE_KEY`, `PINATA_JWT`, or anything from `.env`, `contracts/.env` or `.demo-wallets.env`. Only `NEXT_PUBLIC_*` values may be shown.
- **Never accept a private key, JWT or seed phrase in the chat, even when the owner offers ("it's only for testing").** The owner offered once; Claude declined and explained why. The owner enters keys only in their own terminal:
  - `forge script … --interactives 1` (hidden prompt);
  - or `cast wallet import <name> --interactive` plus a `chmod 600` password file that Claude passes by path without reading.
- Ask before sending any on-chain transaction. Say when a step needs transactions or funding.

**UI**
- Don't change contracts or ABIs without asking. ItemTicket was approved on 2026-11-30.
- Keep the existing contract reads, tx flows, the `NotDeployed` check, `BuyerPanel` logic, `CampaignActions`, polling intervals, and pricing in `lib/campaign.ts`.
- Never fabricate data. Unknown values show "Pending", "Unavailable" or "Not measured yet". Amounts are labelled "bUSD", never "$" or "USDC".
- One shared status function (`lib/status.ts`):
  - Sold means escrow `Settled` only.
  - Processing is derived (an unanswered intent while now <= expiry + 120s grace); the buy button stays enabled with a warning.
- Intents pending over 5 minutes say "Pending 5+ min, awaiting Reactive callback", never "failed".
- The Sold badge is violet, never red. Dark-only theme.
- Keep the Processing, Sold and Expired filters (the template only had "Ended"). Merchants viewing their own auction see "Your Auction", not the bid cards.
- Auction cards don't show the NFT/token number; the owner found duplicates confusing. Titles show the item name from metadata, otherwise `Auction 0x…` (short campaign id).

**General**
- The owner is learning as they go and often asks "what does X mean". Explain plainly, in non-technical words.
- Recommend one next step rather than listing many options.
- The owner's machine is low on RAM and disk and gets heavily loaded, so use long timeouts. Headless Chrome screenshots (`google-chrome --headless=new --screenshot`) were used to verify UI.

## Decisions made in the Nov 26–30 sessions (already built)

- **Bidding:** no amount input. An intent locks the **exact current price**.
  - Approve and deposit only `price − vault balance`; deposit re-reads both at click time. Steps: approve → deposit → submit.
  - If wallet plus vault is below the price, bidding is blocked, with a link to the Faucet page.
- **Refunds:** `VaultCard` ("Refund available") appears only when the wallet has bUSD in a vault (a losing bid's refund, or a price step-down), with a Withdraw button per chain. Shown on closed campaign pages and in BuyerPanel.
- **Faucet page (`/faucet`, in nav):** one card per chain (Base logo is the blue square; Unichain is a pink spark), each claiming 1,000 bUSD.
  - The **24h cooldown is UI-only** (`lib/faucet.ts`), based on the last faucet mint in the activity feed.
  - Content is centred vertically. The how-it-works strip and the droplet icons were removed at the owner's request.
- **Branding:** the owner's gavel logo is in the header (`public/logo.png`) and is the favicon (`app/icon.png`, `app/apple-icon.png`). The original 1254px file was outside the repo.
- **Auctions page redesign** (owner's template):
  - a hero banner with a live count and the gavel (`public/hero-gavel.webp`, `mix-blend-mode: screen`);
  - a search box and pills (All, Base Sepolia, Unichain Sepolia, Active, Processing, Sold, Expired), plus a sort menu;
  - cards with status and chain tags, merchant, start and reserve price, a time bar, "Ends in" plus "Now X bUSD", a winner row and a CTA;
  - three cards per row, 110px art.
- **Wording pass:** merchant, item and item ticket throughout the UI. The Sell page is titled "List a product", with steps Item → Price curve → Payouts → Approve and list.
- **Item tickets with photos** (code done, needs deployment):
  - When `NEXT_PUBLIC_ITEM_TICKET` is set, Sell step 1 shows `ItemForm`: product name (≤80), description (≤500), and a photo via **Choose photo** (upload through `/api/upload` to Pinata, 5 MB max, JPG/PNG/WebP/GIF, 10 uploads per IP per hour) or by pasting a link. Then **Create item ticket** mints.
  - `useItemMeta` (`lib/itemMeta.ts`) reads name, description and image from tokenURI. Cards, the campaign page and previews use it.
  - Old DemoNFT auctions keep gradient art.
- **Farcaster:** researched in a separate local-only repo, `~/Desktop/farcaster-bidaflux-experiment` (not on GitHub). Recommendation: proceed with conditions, **after** the hackathon-critical work. Live tests are blocked on an account, a Neynar key and a signer. Not integrated.

## Status (as of 2026-11-30)

Done:
- Contracts with tests, deployed on all three chains. Reactive loop spike recorded; origin → callback took about 2s.
- The full UI redesign plus everything above.
- At least one real auction **settled on-chain through the UI**: campaign `0x8306…2b2a` (merchant `0xDd25…d297`) was won by `0x2688…40e1` at 250 bUSD on Base Sepolia. Get its tx hashes and Lasna callback hops from the Activity page for the submission.
- All commits pushed to GitHub on 2026-11-30.

On-chain leftovers:
- Expired, unsold auctions still hold their NFTs. The merchant must reclaim each one (a seller action after expiry + 120s):
  - #1 and #4 (`0x55C7…`);
  - #5 (`0xDd25…`);
  - #6 (`0x2688…`).
- Pending request: send 100 bUSD on Unichain to `0xDd25…d297`, `0x2688…40e1` and `0x0664…192a`. It needs the deployer key on the other machine, or each wallet can use the faucet.

## Next steps, in order (deadline 2026-12-05)

1. **Deploy ItemTicket.** Done 2026-12-03: `0xEDEa5D5577A61bF39b16BdBAF98cb34145B0f6d2`, tx `0xa0e7008f…1abb6`. The owner ran:
   ```
   cd contracts && forge script script/DeployItemTicket.s.sol --rpc-url https://base-sepolia-rpc.publicnode.com --interactives 1 --broadcast
   ```
   Any test wallet with a little Base Sepolia ETH works. Put the printed address in `NEXT_PUBLIC_ITEM_TICKET`, add it to `deployments/full.json`, the README and this table, then restart `pnpm dev`.
2. **Pinata:** the owner creates a free account and API key and adds `PINATA_JWT=` to `frontend/.env.local` themselves. Without it, upload returns 503 and the form suggests pasting a link.
3. **Test the Sell flow in the browser:** name, photo, create ticket, approve, list, and check the card shows the name and photo. This form has **not** yet been seen rendering, since it only appears once the address is set.
4. **Phase 3 demo run (only when the owner says go):**
   - Use distinct wallets: merchant, Buyer A (Unichain), Buyer B (Base).
   - Run the full loop through the UI and capture tx hashes: listing, intents, the Lasna hop, settle, payout, unlock.
   - Check gas first: merchant about 0.0005 ETH on Base, Buyer B about 0.0005 ETH on Base, Buyer A about 0.0003 ETH on Unichain. The coordinator needs lREACT on Lasna.
   - Claude prepares a run sheet, watches the chains and collects the hashes; the owner clicks.
5. **README submission section**, told as the merchant story: addresses, loop tx hashes, latency, honest limits and roadmap. Also update `docs/` wording from "NFT" to item or item ticket.
6. **Demo video under 3 minutes:** Claude writes a timed script; the owner records the screen (Ubuntu: Ctrl+Shift+Alt+R, or OBS).

## Gotchas

- React Query rejects `undefined` query data, so return `null`.
- `ReactiveCoordinator` emits no events. Index its callbacks from the Lasna system contract `0x8888…8888` `Callback` logs (topic0 `0xef94dbc611c4b95bf4b8ba34b413972180c2faf26fbb480befacedd83e07b133`). Lasna getLogs max range is 30,000 blocks.
- The escrow has no reservation while an intent is pending. A second intent can lose and gets unlocked into the vault, which is what `VaultCard` is for.
- `finalizeCampaign` credits any surplus to the buyer's **vault balance**, not their wallet.
- RPCs: publicnode allows 50k-block getLogs. `sepolia.unichain.org` allows 1k and rate-limits, so avoid it. `lib/logs.ts` and `lib/rpcRange.ts` handle windowing and 429 backoff.
- ItemTicket emits standard ERC-721 events, so the activity feed decodes them with `nftAbi`.
- **"Failed to connect to MetaMask / extension not found"** comes from MetaMask's own `inpage.js`, not app code. Fix by unlocking MetaMask, setting site access to "On all sites", or toggling the extension.
- A **hydration mismatch in `Nav`** after code changes means a stale tab or dev bundle. Hard-refresh, or restart `pnpm dev`.
- MetaMask can't auto-show bUSD or the NFT. Users import bUSD manually: decimals 6, and the right address for each chain.
