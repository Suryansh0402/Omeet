import { resolveWorkspaceSection } from "../lib/workspaceNavigation";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import ActivityFeed from "../components/ActivityFeed";
import AppLayout from "../components/AppLayout";
import MeetSection from "../components/MeetSection";
import OrganizationCarousel from "../components/OrganizationCarousel";
import SidebarNav from "../components/SidebarNav";
import { fetchUserOrganizations, fetchUserActivity } from "../lib/api";
import type { Organization, ActivityItem } from "../types/organization";
import { useAuth } from "../context/AuthContext";

// Home page views
import HomeOrganizationsView from "../components/home/HomeOrganizationsView";
import HomeMeetingsView from "../components/home/HomeMeetingsView";
import HomePeopleView from "../components/home/HomePeopleView";
import HomeGroupsView from "../components/home/HomeGroupsView";
import HomeNotificationsView from "../components/home/HomeNotificationsView";

/**
 * Dashboard is the primary home page experience supporting 6 dedicated workspaces:
 * - Dashboard: Overview carousel, quick meeting launch, activity feed
 * - Organizations: Detailed cards with "More Info" (public page) and "Go to Dashboard"
 * - Meetings: Meetings Hub with Instant & Scheduled meeting creation, upcoming, and recent feeds
 * - People: Personal friends space with 1-on-1 direct chat, "+ Add Friend", and "Invite to Meet"
 * - Groups: Personal/global groups with group chat, member roster, and group video call initiation
 * - Notifications: Unified notifications feed with Org invites, Meeting invites, and Friend requests
 */
function Dashboard() {
  const { user } = useAuth();
  const [searchParams] = useSearchParams();
  const activeTab = resolveWorkspaceSection(searchParams.get("tab"));
  const [userOrganizations, setUserOrganizations] = useState<Organization[]>([]);
  const [isLoadingOrgs, setIsLoadingOrgs] = useState(true);
  const [activities, setActivities] = useState<ActivityItem[]>([]);
  const [isLoadingActivities, setIsLoadingActivities] = useState(true);


  useEffect(() => {
    async function loadOrganizations() {
      if (!user?.id) return;
      setIsLoadingOrgs(true);
      try {
        const orgs = await fetchUserOrganizations(user.id);
        setUserOrganizations(orgs);
      } catch (err) {
        console.error("Failed to load user organizations from database:", err);
      } finally {
        setIsLoadingOrgs(false);
      }
    }

    async function loadActivity() {
      if (!user?.id) return;
      setIsLoadingActivities(true);
      try {
        const acts = await fetchUserActivity(user.id);
        setActivities(acts);
      } catch (err) {
        console.error("Failed to load user activity:", err);
      } finally {
        setIsLoadingActivities(false);
      }
    }

    loadOrganizations();
    loadActivity();

    window.addEventListener("organization-updated", loadOrganizations);
    return () => {
      window.removeEventListener("organization-updated", loadOrganizations);
    };
  }, [user?.id]);


  return (
    <AppLayout
      leftRail={
        <div className="space-y-4">
          <div>
            <p className="px-2 text-[10px] font-semibold uppercase tracking-wider text-[#717684]">
              Workspace
            </p>
            <div className="mt-2">
              <SidebarNav active={activeTab} />
            </div>
          </div>
        </div>
      }
    >
      <div key={activeTab} className="workspace-view">
      {activeTab === "dashboard" && (
        <div className="space-y-6">
          <OrganizationCarousel
            organizations={userOrganizations}
            isLoading={isLoadingOrgs}
          />
          <MeetSection />
          <ActivityFeed activities={activities} isLoading={isLoadingActivities} />
        </div>
      )}

      {activeTab === "organizations" && (
        <HomeOrganizationsView
          organizations={userOrganizations}
          isLoading={isLoadingOrgs}
        />
      )}

      {activeTab === "meetings" && <HomeMeetingsView />}

      {activeTab === "people" && <HomePeopleView />}

      {activeTab === "groups" && <HomeGroupsView />}

      {activeTab === "notifications" && <HomeNotificationsView />}
      </div>
    </AppLayout>
  );
}

export default Dashboard;
