const { test } = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const { once } = require("node:events");
const { OAuth2Client } = require("google-auth-library");

process.env.GOOGLE_CLIENT_ID = "test-client";
process.env.DATABASE_URL = "postgres://localhost/test";
const db = require("../dist/db");
const routes = require("../dist/routes/userRoutes").default;

test("Google identity is verified before account access", async (t) => {
  const app = express();
  app.use(express.json(), routes);
  const server = app.listen(0, "127.0.0.1");
  t.after(() => server.close());
  await once(server, "listening");
  const query = t.mock.method(db, "query", async () => ({
    rows: [{ id: "1", google_id: "verified", email: "user@example.com", name: "Test" }],
  }));
  t.mock.method(OAuth2Client.prototype, "verifyIdToken", async ({ idToken, audience }) => {
    assert.equal(audience, "test-client");
    if (idToken === "invalid") throw new Error("Rejected");
    return { getPayload: () => ({
      sub: "verified", email: "user@example.com", email_verified: idToken === "valid",
    }) };
  });
  const post = (route, idToken) => fetch("http://127.0.0.1:" + server.address().port + route, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ idToken, googleId: "ignored", email: "ignored@example.com" }),
  });
  for (const route of ["/google-auth", "/onboard"]) {
    for (const token of [undefined, "invalid", "unverified"]) {
      assert.equal((await post(route, token)).status, 401);
    }
  }
  assert.equal(query.mock.callCount(), 0);
  assert.equal((await post("/google-auth", "valid")).status, 200);
  assert.deepEqual(query.mock.calls[0].arguments[1], ["verified", "user@example.com"]);
});
test("personal chat requires a session and scopes access to a participant", async (t) => {
  const app = express();
  app.use("/api/personal", express.json(), require("../dist/routes/personalChatRoutes").default);
  const server = app.listen(0, "127.0.0.1");
  t.after(() => server.close());
  await once(server, "listening");
  let membership = [];
  const dbQuery = t.mock.method(db, "query", async (sql, args) => {
    if (sql.includes("FROM auth_sessions")) return { rows: [{ user_id: "signed-in" }] };
    if (sql.includes("SELECT cp.role")) {
      assert.deepEqual(args, ["group", "signed-in", true]);
      return { rows: membership };
    }
    throw new Error("Unexpected database operation");
  });
  const url = "http://127.0.0.1:" + server.address().port + "/api/personal/groups/group/participants";
  const post = (headers) => fetch(url, { method: "POST", headers });
  assert.equal((await post({})).status, 401);
  assert.equal(dbQuery.mock.callCount(), 0);
  const headers = { Authorization: "Bearer " + "a".repeat(64) };
  assert.equal((await post(headers)).status, 404);
  membership = [{ role: "MEMBER", created_by: "creator" }];
  assert.equal((await post(headers)).status, 403);
});
