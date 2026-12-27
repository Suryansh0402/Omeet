import { io } from "socket.io-client";
import { API_BASE_URL } from "../../lib/api";
import { SESSION_KEY } from "../../lib/chatSession";

export interface Member { id: string; name: string; stream?: MediaStream; status?: string }
type Kind = "audio" | "video";
interface Events {
  roster: (members: Member[]) => void;
  status: (message: string) => void;
  closed: (reason: string) => void;
  message: (entry: {name: string; text: string}) => void;
}

export function connectRoom(code: string, local: MediaStream, iceServers: RTCIceServer[], events: Events) {
  const socket = io(API_BASE_URL, {auth:{code,token:localStorage.getItem(SESSION_KEY)}, reconnection:false});
  const peers = new Map<string, RTCPeerConnection>();
  const members = new Map<string,Member>();
  const pending = new Map<string,Promise<void>>();
  const refresh = () => events.roster([...members.values()]);
  function peer(id: string) {
    const existing = peers.get(id);
    if (existing) return existing;
    const pc = new RTCPeerConnection({iceServers});
    peers.set(id,pc);
    const remote = new MediaStream();
    pc.ontrack = ({track}) => {
      remote.addTrack(track);
      const member = members.get(id);
      if (member) {member.stream = remote; refresh();}
    };
    pc.onconnectionstatechange = () => {
      const member = members.get(id);
      if (member) {member.status = pc.connectionState; refresh();}
    };
    pc.onicecandidate = ({candidate}) => {
      if (candidate) socket.emit("signal",{to:id,candidate:candidate.toJSON()});
    };
    return pc;
  }
  async function offer(member: Member) {
    const pc = peer(member.id);
    for (const kind of ["audio","video"] as Kind[]) {
      const track = local.getTracks().find(t=>t.kind===kind);
      pc.addTransceiver(track ?? kind,{direction:"sendrecv",streams:[local]});
    }
    const description = await pc.createOffer();
    // Send SDP first so ordered socket messages carry candidates after the description.
    await pc.setLocalDescription(description);
    socket.emit("signal",{to:member.id,description});
  }
  socket.on("roster",(list: Member[])=>{
    for(const member of list) members.set(member.id,member);
    refresh(); events.status("Connected");
    for(const member of list) void offer(member).catch(()=>events.status("Media connection failed. Leave and rejoin to retry."));
  });
  socket.on("arrival",(member: Member)=>{members.set(member.id,member);refresh()});
  socket.on("departed",(id:string)=>{peers.get(id)?.close();peers.delete(id);pending.delete(id);members.delete(id);refresh()});
  const candidates = new Map<string,RTCIceCandidateInit[]>();
  socket.on("signal",({from,description,candidate})=>{
    if (!members.has(from)) return;
    const work = (pending.get(from) ?? Promise.resolve()).then(async ()=>{
      const pc = peer(from);
      if (description) {
        await pc.setRemoteDescription(description);
        if (description.type==="offer") {
          for(const tr of pc.getTransceivers()) {
            tr.direction="sendrecv";
            await tr.sender.replaceTrack(local.getTracks().find(t=>t.kind===tr.receiver.track.kind) ?? null);
          }
          const answer=await pc.createAnswer();
          await pc.setLocalDescription(answer);
          socket.emit("signal",{to:from,description:answer});
        }
        for(const item of candidates.get(from) ?? []) await pc.addIceCandidate(item);
        candidates.delete(from);
      } else if (candidate) {
        if (pc.remoteDescription) await pc.addIceCandidate(candidate);
        else candidates.set(from,[...(candidates.get(from) ?? []),candidate]);
      }
    }).catch(()=>events.status("Could not establish media with a participant."));
    pending.set(from,work);
  });
  socket.on("message",events.message);
  socket.on("closed",events.closed);
  socket.on("connect_error",err=>events.closed(err.message));
  socket.on("disconnect",reason=>{if(reason==="transport close" || reason==="ping timeout") events.closed("Connection lost. Rejoin to reconnect.")});
  return {
    send:(text:string)=>socket.emit("message",text),
    replace:async(kind:Kind,track:MediaStreamTrack|null)=>{
      await Promise.all([...peers.values()].map(pc=>pc.getTransceivers().find(t=>t.receiver.track.kind===kind)?.sender.replaceTrack(track)));
    },
    close:()=>{socket.removeAllListeners();socket.disconnect();for(const pc of peers.values())pc.close();peers.clear()},
  };
}
