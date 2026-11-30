"use client";

import { useRef, useState, type Dispatch, type SetStateAction } from "react";
import { parseEventLogs } from "viem";
import { itemTicketAbi } from "@/abi";
import { baseSepolia } from "@/lib/chains";
import { deployment } from "@/lib/config";
import { resolveUri } from "@/lib/nftArt";
import { photoProblem } from "@/lib/upload";
import TxButton from "./TxButton";

export interface ItemDraft {
  name: string;
  description: string;
  /** What goes on-chain: ipfs://… after an upload, or a pasted https:// or ipfs:// link. */
  image: string;
  /** Local object URL of the chosen file, for the preview only. */
  preview?: string;
}

export const emptyDraft: ItemDraft = { name: "", description: "", image: "" };

// Matches ItemTicket's on-chain limits (bytes; these checks count characters, and the contract has the final say).
const MAX_NAME = 80;
const MAX_DESCRIPTION = 500;
const MAX_IMAGE = 256;

const bytes = (s: string) => new TextEncoder().encode(s).length;

/** Step 1 of the Sell page when ItemTicket is deployed: describe the product, add a photo, create its item ticket. */
export default function ItemForm({ draft, setDraft, onCreated }: {
  draft: ItemDraft;
  setDraft: Dispatch<SetStateAction<ItemDraft>>;
  onCreated: (tokenId: string) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [photoErr, setPhotoErr] = useState("");
  const [pasteMode, setPasteMode] = useState(false);

  const upload = async (file: File) => {
    setPhotoErr("");
    const problem = photoProblem(file);
    if (problem) return setPhotoErr(problem);
    const preview = URL.createObjectURL(file);
    setDraft((d) => ({ ...d, image: "", preview }));
    setUploading(true);
    try {
      const body = new FormData();
      body.append("file", file);
      const res = await fetch("/api/upload", { method: "POST", body });
      const json = (await res.json().catch(() => ({}))) as { uri?: string; error?: string };
      if (!res.ok || !json.uri) throw new Error(json.error || "The photo could not be uploaded.");
      const uri = json.uri;
      setDraft((d) => ({ ...d, image: uri, preview }));
    } catch (e) {
      setPhotoErr((e as Error).message);
      setDraft((d) => ({ ...d, image: "", preview: undefined }));
    } finally {
      setUploading(false);
    }
  };

  const linkBad = draft.image !== "" && (!resolveUri(draft.image) || draft.image.startsWith("data:") || bytes(draft.image) > MAX_IMAGE);
  const nameBad = bytes(draft.name.trim()) > MAX_NAME;
  const descBad = bytes(draft.description) > MAX_DESCRIPTION;
  const canMint = draft.name.trim() !== "" && !nameBad && !descBad && !linkBad && !uploading;

  return (
    <div className="item-form">
      <label htmlFor="item-name">Product name</label>
      <input id="item-name" value={draft.name} maxLength={MAX_NAME} placeholder="e.g. Nike Air Max, size 42" onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
      {nameBad && <p className="small err">The name is too long.</p>}

      <label htmlFor="item-desc">Description (optional)</label>
      <textarea
        id="item-desc"
        rows={3}
        maxLength={MAX_DESCRIPTION}
        value={draft.description}
        placeholder="Condition, size, colour, what's included, how the buyer collects it…"
        onChange={(e) => setDraft({ ...draft, description: e.target.value })}
      />
      <p className="small counter">{draft.description.length}/{MAX_DESCRIPTION}</p>

      <span className="field-label">Photo (optional)</span>
      {!pasteMode ? (
        <div className="photo-pick">
          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void upload(f);
              e.target.value = "";
            }}
          />
          <button type="button" className="btn ghost" disabled={uploading} onClick={() => fileRef.current?.click()}>
            {uploading ? "Uploading…" : draft.image ? "Change photo" : "Choose photo"}
          </button>
          <span className="small">
            {uploading ? "Uploading to IPFS…" : draft.image ? "Photo uploaded ✓" : "JPG, PNG, WebP or GIF, up to 5 MB"}
          </span>
          <button type="button" className="linkish small" onClick={() => setPasteMode(true)}>
            or paste a photo link
          </button>
        </div>
      ) : (
        <div>
          <input
            aria-label="Photo link"
            value={draft.image}
            placeholder="https://… or ipfs://…"
            onChange={(e) => setDraft({ ...draft, image: e.target.value.trim(), preview: undefined })}
          />
          {linkBad && <p className="small err">Use a public https:// or ipfs:// link to an image (up to 256 characters).</p>}
          <button type="button" className="linkish small" onClick={() => setPasteMode(false)}>
            or choose a photo from your device
          </button>
        </div>
      )}
      {photoErr && <p className="small err">{photoErr}</p>}

      <div className="mint-action">
        <TxButton
          chainId={baseSepolia.id}
          label="Create item ticket"
          disabled={!canMint}
          hint="One transaction on Base Sepolia. It records the name, description and photo link on-chain and gives you the item ticket that goes into the auction."
          notConnectedText="No wallet connected. Connect your wallet to create the item ticket."
          request={() => ({
            address: deployment.itemTicket!,
            abi: itemTicketAbi,
            functionName: "mint",
            args: [draft.name.trim(), draft.description.trim(), draft.image],
            chainId: baseSepolia.id,
          })}
          onDone={(r) => {
            const t = parseEventLogs({ abi: itemTicketAbi, logs: r.logs, eventName: "Transfer" })[0];
            if (t) onCreated(t.args.tokenId.toString());
          }}
        />
      </div>
    </div>
  );
}
