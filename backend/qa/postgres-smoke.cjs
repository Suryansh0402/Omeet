const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { once } = require("node:events");
const express = require("express");

async function run() {
  const { default: Postgres } = await import(pathToFileURL(require.resolve("embedded-postgres")));
  const port = 55439;
  const pg = new Postgres({
    databaseDir: fs.mkdtempSync(path.join(os.tmpdir(), "omeet-qa-")),
    port, user: "postgres", password: "local-fixture", persistent: false,
  });
  process.env.DATABASE_URL = "postgres://postgres:local-fixture@127.0.0.1:" + port + "/postgres?sslmode=disable";
  await pg.initialise();
  await pg.start();
  const { pool, query } = require("../dist/db");
  let server;
  try {
    await require("../dist/db/init").initializeDatabase();
    const app = express();
    app.use(express.json());
    for (const [prefix, file] of [["organizations","organization"],["personal","personalChat"],["users","user"]]) {
      app.use("/" + prefix, require("../dist/routes/" + file + "Routes").default);
    }
    server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    async function call(route, status, token, body) {
      const response = await fetch("http://127.0.0.1:" + server.address().port + route, {
        method: body ? "POST" : "GET",
        headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: body && JSON.stringify(body),
      });
      const data = await response.text();
      assert.equal(response.status, status, route + " " + data);
      return data && JSON.parse(data);
    }
    async function actor(name) {
      const result = await query("INSERT INTO users (google_id,email,name,username,is_onboarded) VALUES ($1,$2,$1,$1,true) RETURNING id",
        [name, name + "@example.test"]);
      const id = result.rows[0].id;
      return { id, token: await require("../dist/session").issueSession(id) };
    }
    const a = await actor("alice"), b = await actor("bob");
    const org = await call("/organizations", 201, a.token, {name:"QA team",position:"Lead",userId:a.id});
    assert.equal(org.membership.role,"OWNER");
    assert.deepEqual((await query("SELECT name FROM conversations WHERE organization_id=$1 ORDER BY name",[org.organization.id])).rows.map(r=>r.name), ["general","random"]);
    console.log("PASS organization creation and default channels");
    const group = await call("/personal/groups",201,a.token,{name:"QA group",memberUserIds:[b.id]});
    const route = "/personal/conversations/" + group.group.id + "/messages";
    for(let i=1;i<=25;i++) await call(route,201,a.token,{content:"message " + i});
    const recent = await call(route+"?limit=20",200,b.token);
    assert.equal(recent.messages.length,20);
    const earlier = await call(route+"?limit=20&before_seq="+recent.oldestSeq,200,b.token);
    const texts = [...earlier.messages,...recent.messages].map(m=>m.content).filter(m=>m.startsWith("message "));
    assert.deepEqual(texts,Array.from({length:25},(_,i)=>"message "+(i+1)));
    console.log("PASS two-user group messages and reverse pagination");
    await call("/users/logout",204,b.token,{});
    await call(route,401,b.token);
    console.log("PASS logout revokes access");
  } finally {
    if (server) await new Promise(resolve=>server.close(resolve));
    await pool.end();
    await pg.stop();
  }
}
run().catch(error=>{console.error(error);process.exitCode=1});
