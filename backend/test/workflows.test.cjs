const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const express = require("express");

process.env.DATABASE_URL = "postgres://localhost/test";
const db = require("../dist/db");
const app = express();
app.use(express.json());
for (const [path, moduleName] of [
  ["organizations", "organization"], ["invitations", "invitation"],
  ["meetings", "meeting"], ["friends", "friend"],
]) {
  app.use("/api/" + path, require("../dist/routes/" + moduleName + "Routes").default);
}

let server;
before(async () => {
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
});
after(() => new Promise(resolve => server.close(resolve)));

async function post(path, body) {
  const response = await fetch("http://127.0.0.1:" + server.address().port + "/api/" + path, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  return { status: response.status, data: await response.json() };
}

for (const [id, path, input, status, expected] of [
  ["ORG-01 empty organization name", "organizations", { name: " ", position: "Lead", userId: "owner" }, 400, /name/i],
  ["ORG-02 missing owner title", "organizations", { name: "QA", userId: "owner" }, 400, /position/i],
  ["INV-01 missing responder", "invitations/example/respond", { action: "ACCEPT" }, 401, /user/i],
  ["INV-02 unsupported decision", "invitations/example/respond", { userId: "member", action: "MAYBE" }, 400, /action/i],
  ["MEET-01 blank meeting code", "meetings/join", { meetingCode: " " }, 400, /code/i],
  ["MEET-02 non-text meeting code", "meetings/join", { meetingCode: 42 }, 400, /code/i],
  ["SOC-01 missing sender", "friends/request", { targetUserId: "friend" }, 401, /sender/i],
  ["SOC-02 self friendship", "friends/request", { targetUserId: "me", senderUserId: "me" }, 400, /yourself/i],
]) {
  test(id, async (t) => {
    const query = t.mock.fn();
    const release = t.mock.fn();
    const connect = t.mock.method(db.pool, "connect", async () => ({ query, release }));
    const direct = t.mock.method(db, "query", query);
    const result = await post(path, input);
    assert.equal(result.status, status);
    assert.match(result.data.error, expected);
    assert.equal(direct.mock.callCount(), 0);
    assert.equal(query.mock.callCount(), 0);
    assert.equal(release.mock.callCount(), connect.mock.callCount());
  });
}

for (const failChannel of [false, true]) {
  test(failChannel ? "ORG-04 failed channel creation rolls back" : "ORG-03 owner and default channels commit together", async (t) => {
    const statements = [];
    const channels = [];
    const release = t.mock.fn();
    const query = async (sql, params) => {
      statements.push(sql.trim());
      if (sql.includes("INSERT INTO conversations")) {
        channels.push(sql.includes("'general'") ? "general" : "random");
        if (failChannel && channels.length === 2) throw new Error("Simulated channel write failure");
      }
      if (sql.includes("INSERT INTO organization_employees")) {
        assert.match(sql, /'OWNER', 'ACTIVE'/);
        assert.deepEqual(params, ["fixture", "owner", "Lead"]);
      }
      return { rows: [{ id: "fixture", name: "QA", position: "Lead", owner_id: "owner", employee_count: 1 }] };
    };
    t.mock.method(db.pool, "connect", async () => ({ query, release }));
    const result = await post("organizations", { name: "QA", position: "Lead", userId: "owner" });
    assert.deepEqual(channels, ["general", "random"]);
    assert.ok(statements.includes("BEGIN;"));
    assert.equal(statements.at(-1), failChannel ? "ROLLBACK;" : "COMMIT;");
    assert.equal(result.status, failChannel ? 500 : 201);
    if (!failChannel) {
      assert.equal(result.data.membership.role, "OWNER");
      assert.equal(result.data.organization.ownerId, "owner");
    }
    assert.equal(release.mock.callCount(), 1);
  });
}
