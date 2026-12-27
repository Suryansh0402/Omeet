const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { pathToFileURL } = require("node:url");
const { once } = require("node:events");
const { createServer } = require("node:http");
const express = require("express");
const { chromium } = require("playwright-core");

async function run() {
  const {default: Postgres} = await import(pathToFileURL(require.resolve("embedded-postgres")));
  const pg = new Postgres({databaseDir:fs.mkdtempSync(path.join(os.tmpdir(),"omeet-call-")),port:55438,user:"postgres",password:"local-fixture",persistent:false});
  process.env.DATABASE_URL="postgres://postgres:local-fixture@127.0.0.1:55438/postgres?sslmode=disable";
  await pg.initialise();
  await pg.start();
  const {pool,query}=require("../dist/db");
  let io,browser;
  try {
    await require("../dist/db/init").initializeDatabase();
    const app=express(),server=createServer(app);
    const conference=require("../dist/conference");
    io=conference.attachConference(server);
    app.set("conference",io);
    app.use(express.json());
    app.use("/api/conference",conference.conferenceRoutes);
    app.use("/api/meetings",require("../dist/routes/meetingRoutes").default);
    const dist=path.resolve(__dirname,"../../frontend/dist");
    app.use(express.static(dist));
    app.get("*",(_req,res)=>res.sendFile(path.join(dist,"index.html")));
    server.listen(5000,"localhost");await once(server,"listening");
    async function actor(name) {
      const result=await query("INSERT INTO users (google_id,email,name,username,is_onboarded) VALUES ($1,$2,$1,$1,true) RETURNING id",[name,name+"@example.test"]);
      const id=result.rows[0].id;
      return {id,name,token:await require("../dist/session").issueSession(id)};
    }
    const host=await actor("host"),guest=await actor("guest");
    const base="http://localhost:5000";
    const create=await fetch(base+"/api/meetings/public",{method:"POST",headers:{Authorization:"Bearer "+host.token,"Content-Type":"application/json"},body:JSON.stringify({title:"Media QA"})});
    assert.equal(create.status,201);
    const {meeting}=await create.json();
    assert.equal((await fetch(base+"/api/conference/"+meeting.meetingCode)).status,401);
    browser=await chromium.launch({channel:process.env.QA_BROWSER || "msedge",args:["--use-fake-device-for-media-stream","--use-fake-ui-for-media-stream","--autoplay-policy=no-user-gesture-required"]});
    async function enter(account) {
      const context=await browser.newContext({permissions:["camera","microphone"]});
      await context.addInitScript(account=>{
        localStorage.setItem("omeet_auth_user",JSON.stringify({...account,token:undefined,isOnboarded:true}));
        localStorage.setItem("omeet_session_token",account.token);
        window.qaConnections=[];
        const Original=window.RTCPeerConnection;
        window.RTCPeerConnection=class extends Original {constructor(...args){super(...args);window.qaConnections.push(this)}};
      },account);
      const page=await context.newPage();
      await page.goto(base+"/meeting/"+meeting.meetingCode);
      for(const label of ["Camera","Microphone"]){
        const btn=page.getByRole("button",{name:label,exact:true});
        await btn.click();await page.waitForFunction(label=>Array.from(document.querySelectorAll("button")).some(b=>b.textContent===label && b.getAttribute("aria-pressed")==="true"),label);
      }
      await page.getByRole("button",{name:"Join meeting"}).click();
      await page.getByText("Connected",{exact:true}).waitFor();
      return page;
    }
    const forbiddenEnd=await fetch(base+"/api/meetings/"+meeting.meetingCode+"/end",{
      method:"POST",headers:{Authorization:"Bearer "+guest.token,"Content-Type":"application/json"},
      body:JSON.stringify({userId:host.id})
    });
    assert.equal(forbiddenEnd.status,403);
    const org=await query("INSERT INTO organizations(name,owner_id) VALUES ('QA org',$1) RETURNING id",[host.id]);
    await query("INSERT INTO organization_employees(organization_id,user_id,position,role,status) VALUES ($1,$2,'Lead','OWNER','ACTIVE')",[org.rows[0].id,host.id]);
    await query("INSERT INTO organization_meetings(title,organization_id,host_user_id,meeting_code,scheduled_at,scope) VALUES ('Private QA',$1,$2,'OM-QACUSTOM',NOW(),'CUSTOM')",[org.rows[0].id,host.id]);
    const lobby=(actor)=>fetch(base+"/api/conference/OM-QACUSTOM",{headers:{Authorization:"Bearer "+actor.token}});
    assert.equal((await lobby(host)).status,200);
    assert.equal((await lobby(guest)).status,404);
    console.log("PASS host-only ending and organization admission");
    const a=await enter(host),b=await enter(guest);
    for(const p of [a,b]) {
      await p.waitForFunction(async()=>{
        const pc=window.qaConnections[0];if(!pc)return false;
        const stats=Array.from((await pc.getStats()).values()).filter(r=>r.type==="inbound-rtp");
        return stats.some(r=>r.kind==="video" && r.framesDecoded>0) && stats.some(r=>r.kind==="audio" && r.bytesReceived>0);
      },undefined,{timeout:35000});
    }
    console.log("PASS two isolated browsers receive remote audio and decode remote video in both directions");
    await a.getByRole("button",{name:"Microphone",exact:true}).click();
    await a.waitForFunction(()=>window.qaConnections[0].getTransceivers().some(t=>t.receiver.track.kind==="audio" && !t.sender.track));
    console.log("PASS mute detaches outgoing audio");
    await a.getByRole("button",{name:/Chat/}).click();
    await b.getByRole("button",{name:/Chat/}).click();
    await a.getByLabel("Message",{exact:true}).fill("Call chat test");
    await a.getByRole("button",{name:"Send",exact:true}).click();
    await b.getByRole("log").getByText("Call chat test",{exact:false}).waitFor();
    await a.getByRole("button",{name:"End for everyone"}).click();
    await a.getByRole("button",{name:"Confirm end"}).click();
    await b.getByRole("heading",{name:"Session closed"}).waitFor();
    assert.equal((await fetch(base+"/api/conference/"+meeting.meetingCode,{headers:{Authorization:"Bearer "+guest.token}})).status,410);
    console.log("PASS cross-browser chat, host termination and closed-room admission");
  } finally {
    if(browser)await browser.close();
    if(io)await new Promise(resolve=>io.close(resolve));
    await pool.end();await pg.stop();
  }
}
run().catch(e=>{console.error(e);process.exitCode=1});
