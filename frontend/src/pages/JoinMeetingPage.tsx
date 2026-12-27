import { useNavigate } from "react-router-dom";
import JoinMeetingModal from "../components/organization/JoinMeetingModal";

export default function JoinMeetingPage() {
  const navigate = useNavigate();
  return <main className="min-h-screen bg-[#102820]"><JoinMeetingModal isOpen onClose={()=>navigate("/?tab=meetings")}/></main>;
}
