"use client";

import { useEffect, useState } from "react";
import { useSeed } from "./seed";

const wallClock = () => BigInt(Math.floor(Date.now() / 1000));

/**
 * Wall-clock seconds, refreshed every second. Auction times are timestamps, never block counts.
 * The first render uses the server's clock when the page was server-rendered, so prices and countdowns in the HTML match.
 */
export function useNow(intervalMs = 1000): bigint {
  const seed = useSeed();
  const [now, setNow] = useState(() => (seed ? BigInt(seed.now) : wallClock()));
  useEffect(() => {
    setNow(wallClock());
    const id = setInterval(() => setNow(wallClock()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}
