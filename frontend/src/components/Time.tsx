"use client";

import { fmtTime } from "@/lib/format";
import { useHydrated } from "@/lib/seed";

/**
 * A block timestamp in the viewer's locale and time zone. The server does not know those, so the server-rendered HTML (and
 * the hydration pass) shows UTC, then the browser switches to local time.
 */
export default function Time({ ts }: { ts: bigint | number }) {
  const hydrated = useHydrated();
  if (hydrated) return <>{fmtTime(ts)}</>;
  return <>{new Date(Number(ts) * 1000).toISOString().replace("T", " ").slice(0, 19)} UTC</>;
}
