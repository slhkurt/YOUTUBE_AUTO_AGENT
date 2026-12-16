import test from "node:test";
import assert from "node:assert/strict";
import { isGoogleReauthRequired } from "../lib/youtube-auth.js";

test("recognizes Google invalid_grant response", () => {
  assert.equal(isGoogleReauthRequired({ response: { data: { error: "invalid_grant" } } }), true);
});

test("recognizes revoked refresh token description", () => {
  assert.equal(isGoogleReauthRequired({ response: { data: { error_description: "Token has been expired or revoked." } } }), true);
});

test("does not classify ordinary API errors as reauthorization", () => {
  assert.equal(isGoogleReauthRequired(new Error("quota exceeded")), false);
  assert.equal(isGoogleReauthRequired({ response: { data: { error: "backendError" } } }), false);
});
