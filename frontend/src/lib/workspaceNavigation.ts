import { Bell, Building2, LayoutDashboard, MessagesSquare, Users, Video } from "lucide-react";

export const workspaceSections = [
  { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
  { id: "organizations", label: "Organizations", icon: Building2 },
  { id: "meetings", label: "Meetings", icon: Video },
  { id: "people", label: "People", icon: Users },
  { id: "groups", label: "Groups", icon: MessagesSquare },
  { id: "notifications", label: "Notifications", icon: Bell },
] as const;

export type WorkspaceSection = typeof workspaceSections[number]["id"];

export function resolveWorkspaceSection(value: string | null): WorkspaceSection {
  return workspaceSections.find(section => section.id === value)?.id ?? "dashboard";
}
