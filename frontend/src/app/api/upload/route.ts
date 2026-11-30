import { createRateLimiter, photoProblem } from "@/lib/upload";

// Uploads a merchant's product photo to public IPFS through Pinata and returns its ipfs:// link.
// PINATA_JWT is a server-only secret: it is never sent to the browser and must not get a NEXT_PUBLIC_ name.
export const dynamic = "force-dynamic";

const allow = createRateLimiter();

export async function POST(request: Request) {
  const jwt = process.env.PINATA_JWT;
  if (!jwt) return Response.json({ error: "Photo upload is not set up on this server. Paste a photo link instead." }, { status: 503 });

  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "local";
  if (!allow(ip)) return Response.json({ error: "Too many uploads. Try again in an hour." }, { status: 429 });

  let file: FormDataEntryValue | null;
  try {
    file = (await request.formData()).get("file");
  } catch {
    return Response.json({ error: "Send the photo as form data." }, { status: 400 });
  }
  if (!(file instanceof File)) return Response.json({ error: "No photo received." }, { status: 400 });
  const problem = photoProblem(file);
  if (problem) return Response.json({ error: problem }, { status: 400 });

  const body = new FormData();
  body.append("file", file, file.name || "photo");
  body.append("network", "public");
  body.append("name", `bidaflux-item-${Date.now()}`);

  try {
    const res = await fetch("https://uploads.pinata.cloud/v3/files", { method: "POST", headers: { Authorization: `Bearer ${jwt}` }, body });
    const json = (await res.json().catch(() => null)) as { data?: { cid?: string } } | null;
    const cid = json?.data?.cid;
    if (!res.ok || !cid) {
      console.error("Pinata upload failed", res.status);
      return Response.json({ error: "The photo could not be uploaded. Try again, or paste a photo link instead." }, { status: 502 });
    }
    return Response.json({ uri: `ipfs://${cid}` });
  } catch {
    return Response.json({ error: "The photo service could not be reached. Try again, or paste a photo link instead." }, { status: 502 });
  }
}
