import assert from "node:assert/strict";
import { test } from "node:test";
import { createRateLimiter, MAX_PHOTO_BYTES, photoProblem } from "./upload";

test("photoProblem accepts common photo types within the size limit", () => {
  assert.equal(photoProblem({ type: "image/jpeg", size: 1000 }), undefined);
  assert.equal(photoProblem({ type: "image/png", size: MAX_PHOTO_BYTES }), undefined);
});

test("photoProblem refuses other types, empty files and oversized files", () => {
  assert.match(photoProblem({ type: "application/pdf", size: 10 })!, /JPG, PNG/);
  assert.match(photoProblem({ type: "image/svg+xml", size: 10 })!, /JPG, PNG/);
  assert.match(photoProblem({ type: "image/png", size: 0 })!, /empty/);
  assert.match(photoProblem({ type: "image/png", size: MAX_PHOTO_BYTES + 1 })!, /limit is 5 MB/);
});

test("rate limiter allows the limit per window, then resets", () => {
  const allow = createRateLimiter(2, 1000);
  assert.equal(allow("a", 0), true);
  assert.equal(allow("a", 10), true);
  assert.equal(allow("a", 20), false);
  assert.equal(allow("b", 20), true);
  assert.equal(allow("a", 1000), true);
});
