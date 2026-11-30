/** Rules for product photo uploads, shared by the Sell page (early feedback) and the /api/upload route (enforcement). */
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
export const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"] as const;
/** Uploads allowed per client per window, so the route cannot be used as free bulk storage on the project's Pinata account. */
export const UPLOADS_PER_WINDOW = 10;
export const UPLOAD_WINDOW_MS = 60 * 60 * 1000;

/** Why a photo is refused, in plain words, or undefined when it is fine. */
export function photoProblem(file: { type: string; size: number }): string | undefined {
  if (!(PHOTO_TYPES as readonly string[]).includes(file.type)) return "Use a JPG, PNG, WebP or GIF photo.";
  if (file.size === 0) return "That file is empty.";
  if (file.size > MAX_PHOTO_BYTES) return `That photo is ${(file.size / 1024 / 1024).toFixed(1)} MB; the limit is 5 MB.`;
  return undefined;
}

/** Fixed-window counter per key (the client IP). Returns false once the key has used its allowance for the window. */
export function createRateLimiter(limit = UPLOADS_PER_WINDOW, windowMs = UPLOAD_WINDOW_MS) {
  const hits = new Map<string, { start: number; count: number }>();
  return (key: string, now = Date.now()): boolean => {
    const h = hits.get(key);
    if (!h || now - h.start >= windowMs) {
      hits.set(key, { start: now, count: 1 });
      return true;
    }
    if (h.count >= limit) return false;
    h.count++;
    return true;
  };
}
