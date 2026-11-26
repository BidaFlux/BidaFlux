import { getSnapshot } from "@/lib/server/indexer";

// Always run at request time: the index follows the chains.
export const dynamic = "force-dynamic";

/** Every log the app's contracts emitted, with block times, from the server-side index. */
export async function GET() {
  const snapshot = await getSnapshot();
  if (!snapshot) return Response.json({ error: "Log index is not ready yet" }, { status: 503 });
  return Response.json(snapshot, { headers: { "Cache-Control": "no-store" } });
}
