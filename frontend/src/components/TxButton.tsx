"use client";

import { useState } from "react";
import { useAccount, usePublicClient, useSwitchChain, useWriteContract } from "wagmi";
import type { TransactionReceipt } from "viem";
import { errMessage } from "@/lib/format";
import TxLink from "./TxLink";

type WriteArgs = Parameters<ReturnType<typeof useWriteContract>["writeContractAsync"]>[0];

interface Props {
  chainId: number;
  label: string;
  /** Builds the contract call at click time, so it can use fresh values. */
  request: () => WriteArgs | Promise<WriteArgs>;
  disabled?: boolean;
  onDone?: (receipt: TransactionReceipt) => void;
  /** Shown on hover while the button can be used: what it does. */
  hint?: string;
  /** While no wallet is connected: shown on hover instead of `hint`, and in red under the button, so the disabled button explains itself. */
  notConnectedText?: string;
}

/** Switches to `chainId` if needed, sends one transaction, and waits for its receipt. */
export default function TxButton({ chainId, label, request, disabled, onDone, hint, notConnectedText }: Props) {
  const { isConnected, chainId: current } = useAccount();
  const { switchChainAsync } = useSwitchChain();
  const { writeContractAsync } = useWriteContract();
  const client = usePublicClient({ chainId });
  const [status, setStatus] = useState<"idle" | "wallet" | "pending" | "done" | "error">("idle");
  const [hash, setHash] = useState<string>();
  const [error, setError] = useState<string>();

  async function run() {
    setError(undefined);
    try {
      if (current !== chainId) await switchChainAsync({ chainId });
      setStatus("wallet");
      const h = await writeContractAsync(await request());
      setHash(h);
      setStatus("pending");
      const receipt = await client!.waitForTransactionReceipt({ hash: h });
      if (receipt.status !== "success") throw new Error("Transaction reverted");
      setStatus("done");
      onDone?.(receipt);
    } catch (e) {
      setError(errMessage(e));
      setStatus("error");
    }
  }

  const busy = status === "wallet" || status === "pending";
  const tooltip = !isConnected && notConnectedText ? notConnectedText : hint;
  return (
    <div className="tx">
      {/* The tooltip sits on a wrapper because some browsers show no tooltip for a disabled button. */}
      <span className="tx-btn" title={tooltip}>
        <button className="btn" disabled={disabled || !isConnected || busy} onClick={run} aria-description={tooltip}>
          {status === "wallet" ? "Confirm in wallet…" : status === "pending" ? "Waiting for block…" : label}
        </button>
      </span>
      {!isConnected && notConnectedText && <span className="small err">{notConnectedText}</span>}
      {hash && (
        <span className="small">
          {status === "done" ? "Confirmed " : "Sent "}
          <TxLink chainId={chainId} hash={hash} />
        </span>
      )}
      {error && <span className="small err">{error}</span>}
    </div>
  );
}
