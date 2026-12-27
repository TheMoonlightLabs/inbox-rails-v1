import assert from "node:assert/strict";
import { extractVerificationArtifacts, guerrilla, maildrop } from "./email_rails.mjs";

// 1. Unit test OTP & verification URL extraction
const sample = `
  Subject: Verify your account
  Your verification code is 482910.
  Or click https://example.com/auth/verify?token=abc123 to activate.
  Docs: https://example.com/docs
`;
const extracted = extractVerificationArtifacts(sample);
assert.deepEqual(extracted.otps, ["482910"], "should extract 6-digit OTP");
assert.equal(extracted.verifyUrls.length, 1, "should extract 1 verification URL");
assert.ok(extracted.verifyUrls[0].includes("verify?token=abc123"));

// 2. Live smoke test: Guerrilla Mail
const g = guerrilla.createInbox("cyra_unit_test");
assert.ok(g.email.includes("@"), "guerrilla email should contain @");
assert.ok(g.sid_token && g.sid_token.length > 5, "guerrilla sid_token should be present");
const gMsgs = guerrilla.listMessages(g.sid_token);
assert.ok(Array.isArray(gMsgs), "guerrilla listMessages should return array");

// 3. Live smoke test: Maildrop.cc
const m = maildrop.createInbox("cyra_unit_test");
assert.equal(m.email, "cyra_unit_test@maildrop.cc");
const mMsgs = maildrop.listMessages(m.mailbox);
assert.ok(Array.isArray(mMsgs), "maildrop listMessages should return array");

console.log("ALL TESTS PASSED:", {
  otp_extracted: extracted.otps[0],
  guerrilla_email: g.email,
  guerrilla_msgs: gMsgs.length,
  maildrop_email: m.email,
  maildrop_msgs: mMsgs.length,
});
