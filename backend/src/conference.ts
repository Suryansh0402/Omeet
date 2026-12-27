import { createHmac } from "node:crypto";
import { Server } from "socket.io";
import type { Server as HttpServer } from "node:http";
import { Router } from "express";
import { query, pool } from "./db";
import { findSession, requireSession } from "./session";

export async function findAccessibleMeeting(code: string, userId: string) {
  const canonical = code.trim().toUpperCase().replace(/^(?:OM-)?/, "OM-");
  const result = await query(
    `SELECT m.id, m.title, m.meeting_code, m.host_user_id, m.status, u.name
     FROM organization_meetings m JOIN users u ON u.id = $2
     WHERE m.meeting_code IN ($1, $3) AND (m.organization_id IS NULL OR
       (EXISTS (SELECT 1 FROM organization_employees e WHERE e.organization_id=m.organization_id
         AND e.user_id=u.id AND e.status='ACTIVE') AND
       (m.scope='ORG_WIDE' OR m.host_user_id=u.id OR EXISTS
         (SELECT 1 FROM meeting_invitations i WHERE i.meeting_id=m.id AND i.invitee_user_id=u.id AND i.status <> 'DECLINED'))))`,
    [canonical, userId, code.trim().toUpperCase()]
  );
  return result.rows[0];
}

function iceConfiguration(userId: string) {
  const servers: Array<{urls: string; username?: string; credential?: string}> = [{urls:"stun:stun.l.google.com:19302"}];
  const { TURN_URL, TURN_SHARED_SECRET } = process.env;
  if (TURN_URL && TURN_SHARED_SECRET) {
    const username = Math.floor(Date.now()/1000 + 14400) + ":" + userId;
    const credential = createHmac("sha1", TURN_SHARED_SECRET).update(username).digest("base64");
    servers.push({urls:TURN_URL,username,credential});
  }
  return servers;
}

export const conferenceRoutes = Router();
conferenceRoutes.get("/:code", requireSession, async (req,res,next) => {
  try {
    const room = await findAccessibleMeeting(String(req.params.code),res.locals.userId);
    if (!room) return res.status(404).json({error:"Meeting unavailable for this account."});
    if (room.status === "ENDED") return res.status(410).json({error:"This meeting has ended."});
    res.set("Cache-Control","no-store").json({iceServers:iceConfiguration(res.locals.userId),title:room.title, code:room.meeting_code, host:room.host_user_id === res.locals.userId});
  } catch (error) { next(error); }
});

export function attachConference(server: HttpServer) {
  const io = new Server(server, {cors:{origin:"*"}, maxHttpBufferSize:65536});
  io.use(async (socket,next) => {
    try {
      const {token,code} = socket.handshake.auth;
      if (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token) || typeof code !== "string" || code.length>32) return next(new Error("Sign in again."));
      const session = await findSession(token);
      const room = session && await findAccessibleMeeting(code,session.userId);
      if (!room || room.status === "ENDED") return next(new Error("Meeting unavailable."));
      Object.assign(socket.data,{userId:session.userId,room:room.id,name:room.name});
      next();
    } catch { next(new Error("Could not connect to the meeting.")); }
  });
  io.on("connection", async socket => {
    const {room,userId,name} = socket.data;
    const peers = () => [...(io.sockets.adapter.rooms.get(room) ?? [])].filter(id=>id!==socket.id);
    if (peers().length >= 6) {socket.emit("closed","Meeting is full (6 connections).");socket.disconnect();return;}
    socket.join(room);
    let announced = false;
    socket.on("disconnect", () => {
      socket.to(room).emit("departed",socket.id);
      if (!peers().some(id=>io.sockets.sockets.get(id)?.data.userId===userId)) {
        void query("UPDATE meeting_participants SET left_at=NOW() WHERE meeting_id=$1 AND user_id=$2",[room,userId]).catch(console.error);
      }
    });
    const client = await pool.connect().catch(()=>null);
    if (!client) {socket.emit("closed","Unable to join.");socket.disconnect();return;}
    try {
      await client.query("BEGIN");
      const live=await client.query("UPDATE organization_meetings SET status='LIVE',started_at=COALESCE(started_at,NOW()) WHERE id=$1 AND status<>'ENDED' RETURNING id",[room]);
      if (!live.rowCount) throw Error();
      await client.query("INSERT INTO meeting_participants(meeting_id,user_id,role) VALUES($1,$2,'LISTENER') ON CONFLICT(meeting_id,user_id) DO UPDATE SET left_at=NULL,joined_at=NOW()",[room,userId]);
      await client.query("UPDATE meeting_invitations SET status='ACCEPTED',updated_at=NOW() WHERE meeting_id=$1 AND invitee_user_id=$2 AND status='PENDING'",[room,userId]);
      await client.query("COMMIT");
    } catch {await client.query("ROLLBACK");socket.emit("closed","Meeting unavailable.");socket.disconnect();return;}
    finally {client.release();}
    if (!socket.connected) return;
    socket.on("signal",(data) => {
      if (!announced || !data || typeof data.to!=="string" || !peers().includes(data.to)) return;
      socket.to(data.to).emit("signal",{from:socket.id,description:data.description,candidate:data.candidate});
    });
    socket.on("message", (body) => {
      if (announced && typeof body==="string" && body.trim() && body.length<=2000) io.to(room).emit("message",{name,text:body.trim()});
    });
    const members=peers().map(id=>io.sockets.sockets.get(id)).filter(peer=>peer?.data.ready).map(peer=>({id:peer!.id,name:peer!.data.name}));
    socket.data.ready = announced = true;
    socket.emit("roster",members);
    socket.to(room).emit("arrival",{id:socket.id,name});
  });
  return io;
}
