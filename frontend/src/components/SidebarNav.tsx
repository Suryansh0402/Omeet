import { Link } from "react-router-dom";
import { workspaceSections, type WorkspaceSection } from "../lib/workspaceNavigation";

export default function SidebarNav({ active }: { active?: WorkspaceSection }) {
  return (
    <nav className="space-y-1" aria-label="Primary navigation">
      {workspaceSections.map(({ id, label, icon: Icon }) => (
        <Link
          key={id}
          to={id === "dashboard" ? "/" : "/?tab=" + id}
          aria-current={active === id ? "page" : undefined}
          className={`flex items-center gap-2.5 rounded-md border px-3 py-2 text-xs font-medium transition-colors ${
            active === id
              ? "border-[#cbded5] bg-[#e8f2ec] text-[#164e40]"
              : "border-transparent text-[#64748B] hover:bg-white/70 hover:text-[#1E293B]"
          }`}
        >
          <Icon size={17} aria-hidden="true" />
          {label}
        </Link>
      ))}
    </nav>
  );
}
