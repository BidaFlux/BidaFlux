"use client";

import { createContext, useContext, useEffect, useSyncExternalStore, type ReactNode } from "react";
import type { IndexSnapshot } from "./indexTypes";

/**
 * Server-rendered data. The root layout passes the server log index's latest snapshot and the server's clock, so pages can
 * render real auctions and activity into the HTML instead of a spinner. It is only used while the page hydrates: afterwards
 * every component reads the live, polling query cache, exactly as before.
 */
interface Seed {
  snapshot: IndexSnapshot | null;
  /** Server time in seconds when the page was rendered. */
  now: number;
}

const SeedContext = createContext<Seed | null>(null);
let hydrated = false;

export function SeedProvider({ snapshot, now, children }: Seed & { children: ReactNode }) {
  useEffect(() => {
    hydrated = true;
  }, []);
  return <SeedContext.Provider value={{ snapshot, now }}>{children}</SeedContext.Provider>;
}

/** The seed while the first render (server and hydration) is in progress; null afterwards. */
export function useSeed(): Seed | null {
  const seed = useContext(SeedContext);
  return hydrated ? null : seed;
}

const noSubscribe = () => () => {};

/** False on the server and during hydration, true after: for output that must match the server first (locale, time zone). */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    noSubscribe,
    () => true,
    () => false,
  );
}
