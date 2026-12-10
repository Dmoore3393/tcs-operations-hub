import assert from "node:assert/strict";
import test from "node:test";
import { checkStaffSignIn } from "./check-staff-sign-in.mjs";

const config = { email: "test@example.invalid", password: "synthetic-password", publicKey: "publishable",
  userId: "synthetic-user", organizationId: "synthetic-organization" };
const token = { access_token: "synthetic-token", user: { id: config.userId } };
const profile = { user_id: config.userId, organization_id: config.organizationId,
  is_active: true, role: "Employee", accepted_at: "today" };

function fixture(...responses) {
  const calls = [], messages = [];
  return {
    calls, messages,
    run: () => checkStaffSignIn(config, async (url, options) => {
      calls.push({ url, options });
      return responses.shift();
    }, message => messages.push(message)),
  };
}

test("reports both stages and closes only the synthetic session", async () => {
  const f = fixture(Response.json(token), Response.json({ profile }), new Response(null, { status: 204 }));
  await f.run();
  assert.deepEqual(f.messages, ["Password sign-in: OK", "Staff verification: OK"]);
  assert.match(f.calls[0].url, /grant_type=password$/);
  assert.equal(f.calls[0].options.headers.apikey, config.publicKey);
  assert.equal(f.calls[1].options.headers.Authorization, "Bearer synthetic-token");
  assert.equal(f.calls[1].options.redirect, "error");
  assert.match(f.calls[2].url, /logout\?scope=local$/);
});

test("reports when password auth works but staff verification is down without printing private responses", async () => {
  const f = fixture(Response.json(token), new Response("private details", { status: 503 }),
    new Response(null, { status: 204 }));
  await assert.rejects(f.run(), { message: "Staff verification: HTTP 503" });
  assert.deepEqual(f.messages, ["Password sign-in: OK"]);
  assert.equal(f.calls.length, 3);
});

test("never verifies staff after failed password authentication", async () => {
  const f = fixture(new Response("unavailable", { status: 504 }));
  await assert.rejects(f.run(), { message: "Password sign-in: HTTP 504" });
  assert.equal(f.calls.length, 1);
});

test("rejects a matching account outside the expected synthetic organization", async () => {
  const f = fixture(Response.json(token), Response.json({ profile: { ...profile, organization_id: "wrong" } }),
    new Response(null, { status: 204 }));
  await assert.rejects(f.run(), { message: "Staff verification: unexpected test profile" });
});
