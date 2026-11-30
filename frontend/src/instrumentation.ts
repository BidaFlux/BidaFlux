/** Runs once when the Next.js server starts: begin building the log index so the first visitor does not wait for it. */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { warmUp } = await import("./lib/server/indexer");
    warmUp();
  }
}
