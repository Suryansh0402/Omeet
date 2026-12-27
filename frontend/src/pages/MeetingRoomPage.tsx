import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { Camera, Mic, MonitorUp, PhoneOff, Link2, MessageSquare } from "lucide-react";
import { API_BASE_URL } from "../lib/api";
import { chatFetch } from "../lib/chatSession";
import { connectRoom, type Member } from "../components/conference/connectRoom";
import "./meeting.css";

function Tile({name,stream,muted=false,status}:{name:string;stream?:MediaStream;muted?:boolean;status?:string}) {
  const ref=useRef<HTMLVideoElement>(null);
  useEffect(()=>{if(ref.current)ref.current.srcObject=stream ?? null},[stream]);
  return <article className="call-tile"><span className="call-avatar">{name.slice(0,1).toUpperCase()}</span>
    <video ref={ref} autoPlay playsInline muted={muted} />
    <span className="call-caption">{name}{status==="failed" ? " · Media unavailable" : ""}</span></article>;
}

export default function MeetingRoomPage() {
  const {meetingCode=""}=useParams();
  return <Room key={meetingCode} code={meetingCode}/>;
}
function Room({code}:{code:string}) {
  const location=useLocation();
  const [room,setRoom]=useState<{title:string;code:string;host:boolean;iceServers:RTCIceServer[]}>();
  const [phase,setPhase]=useState<"lobby"|"call"|"closed">("lobby");
  const [status,setStatus]=useState("Checking meeting…");
  const [warning,setWarning]=useState("");
  const [local]=useState(()=>new MediaStream());
  const [preview,setPreview]=useState<MediaStream>();
  const [busy,setBusy]=useState(false);
  const [members,setMembers]=useState<Member[]>([]);
  const [messages,setMessages]=useState<{name:string;text:string}[]>([]);
  const [chat,setChat]=useState(false);
  const [draft,setDraft]=useState("");
  const [sharing,setSharing]=useState(false);
  const [confirmEnd,setConfirmEnd]=useState(false);
  const active=useRef(true);
  const connection=useRef<ReturnType<typeof connectRoom>|null>(null);
  const returnUrl=location.state?.fromOrgId ? "/organization/"+encodeURIComponent(location.state.fromOrgId)+"?tab=Meetings" : "/?tab=meetings";
  function stop() {
    connection.current?.close();connection.current=null;
    local.getTracks().forEach(t=>{t.stop();local.removeTrack(t)});
  }
  function close(reason:string) {active.current=false;stop();setPhase("closed");setStatus(reason)}
  useEffect(()=>{
    active.current=true;
    const controller=new AbortController();
    chatFetch(API_BASE_URL+"/api/conference/"+encodeURIComponent(code),{signal:controller.signal})
      .then(async r=>{const data=await r.json();if(!r.ok)throw Error(data.error);if(active.current){setRoom(data);setStatus("Ready to join")}})
      .catch(e=>{if(!controller.signal.aborted)close(e.message || "Meeting unavailable.")});
    return ()=>{controller.abort();active.current=false;stop()};
  },[code]);
  async function device(kind:"audio"|"video",screen=false) {
    setBusy(true);setWarning("");
    try {
      const old=local.getTracks().find(t=>t.kind===kind);
      const enable=screen ? !sharing : (!old || (kind==="video" && sharing));
      let next:MediaStreamTrack|null=null;
      if(enable){
        const capture=screen ? await navigator.mediaDevices.getDisplayMedia({video:true}) :
          await navigator.mediaDevices.getUserMedia(kind==="audio"?{audio:true}:{video:true});
        next=capture.getTracks()[0];
        if(!active.current){capture.getTracks().forEach(t=>t.stop());return}
      }
      try {await connection.current?.replace(kind,next)} catch(err){next?.stop();throw err}
      if(old){old.stop();local.removeTrack(old)}
      if(next){local.addTrack(next);next.onended=()=>{
        local.removeTrack(next);if(kind==="video")setSharing(false);setPreview(new MediaStream(local.getTracks()));
        void connection.current?.replace(kind,null).catch(()=>setWarning("Reconnect to restore media."));
      }}
      if(kind==="video")setSharing(screen && enable);
      setPreview(new MediaStream(local.getTracks()));
    }catch{setWarning("Device unavailable. Check browser permissions or join without it.")}finally{setBusy(false)}
  }
  function join(){
    setStatus("Connecting…");setPhase("call");
    connection.current=connectRoom(code,local,room!.iceServers,{roster:setMembers,status:setStatus,closed:close,
      message:entry=>setMessages(history=>[...history.slice(-199),entry])});
  }
  async function end(){
    try {const r=await chatFetch(API_BASE_URL+"/api/meetings/"+encodeURIComponent(code)+"/end",{method:"POST",headers:{"Content-Type":"application/json"},body:"{}"});
      if(!r.ok)throw Error();close("Meeting ended.")}catch{setWarning("Could not end this meeting. Please retry.")}
  }
  const controls=<div className="call-controls">
    <button disabled={busy} aria-pressed={!!local.getAudioTracks().length} onClick={()=>device("audio")}><Mic size={17}/>Microphone</button>
    <button disabled={busy} aria-pressed={!!local.getVideoTracks().length&&!sharing} onClick={()=>device("video")}><Camera size={17}/>Camera</button>
    {phase==="call" && <><button disabled={busy} aria-pressed={sharing} onClick={()=>device("video",true)}><MonitorUp size={17}/>Share screen</button>
    <button aria-pressed={chat} onClick={()=>setChat(!chat)}><MessageSquare size={17}/>Chat ({messages.length})</button></>}
  </div>;
  return <main className="call-page"><header className="call-header"><Link to={returnUrl}>OMeet</Link><span>{room?.code ?? code}</span></header>
    <section className="call-body"><div className="call-heading"><div><p role="status">{status}</p><h1>{phase==="closed"?"Session closed":room?.title ?? "Meeting"}</h1></div>
    {room && phase!=="closed" && <button onClick={()=>navigator.clipboard.writeText(window.location.origin+"/meeting/"+room.code).then(()=>setWarning("Meeting link copied."),()=>setWarning("Copy the meeting URL from your address bar."))}><Link2 size={16}/>Copy link</button>}</div>
    {phase==="closed" ? <Link className="call-action" to={returnUrl}>Back to meetings</Link> : room && <>
      <div className="call-grid"><Tile name="You" stream={preview} muted/>{members.map(m=><Tile key={m.id} name={m.name} stream={m.stream} status={m.status}/>)}</div>
      {controls}
      {phase==="lobby" ? <div className="call-footer"><p>Choose your devices before joining.</p><button className="call-action" disabled={busy} onClick={join}>Join meeting</button></div> :
      <div className="call-footer"><span>{1+members.length} in room</span><div className="call-controls"><button onClick={()=>close("You left the meeting.")}><PhoneOff size={16}/>Leave</button>
      {room.host && <button onClick={()=>setConfirmEnd(!confirmEnd)}>End for everyone</button>}</div></div>}
      {confirmEnd && phase==="call" && <div className="call-footer">End the call for all participants?<button onClick={end}>Confirm end</button><button onClick={()=>setConfirmEnd(false)}>Cancel</button></div>}
      {chat && phase==="call" && <section className="call-chat"><h2>Room chat</h2><div role="log">{messages.map((m,i)=><p key={i}><strong>{m.name}</strong> {m.text}</p>)}</div>
      <form onSubmit={e=>{e.preventDefault();if(draft.trim()){connection.current?.send(draft.trim());setDraft("")}}}><input aria-label="Message" placeholder="Message everyone" maxLength={2000} value={draft} onChange={e=>setDraft(e.target.value)}/><button disabled={!draft.trim()}>Send</button></form></section>}
    </>}{warning && <p role="status">{warning}</p>}</section></main>;
}
