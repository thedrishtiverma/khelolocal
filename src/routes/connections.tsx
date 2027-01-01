import { createFileRoute, Link } from "@tanstack/react-router";
import {
  Ban,
  Bookmark,
  Send,
  UserRound,
  UserRoundCheck,
  UserRoundPlus,
  UsersRound,
  type LucideIcon,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { EmptyState, Initials, Page, Stat } from "@/components/shared/Bits";
import { formatDate } from "@/lib/format";
import { isSupabaseConfigured } from "@/integrations/supabase/client";
import { useKhelo } from "@/lib/services/store";
import { areProfilesConnected, canViewProfile } from "@/lib/services/relationships";

type NetworkTab =
  | "requests"
  | "sent"
  | "connections"
  | "following"
  | "followers"
  | "saved"
  | "blocked";

const TABS: { id: NetworkTab; label: string; icon: LucideIcon }[] = [
  { id: "requests", label: "Requests", icon: UserRoundPlus },
  { id: "sent", label: "Sent", icon: Send },
  { id: "connections", label: "Connections", icon: UsersRound },
  { id: "following", label: "Following", icon: UserRoundCheck },
  { id: "followers", label: "Followers", icon: UserRound },
  { id: "saved", label: "Saved", icon: Bookmark },
  { id: "blocked", label: "Blocked", icon: Ban },
];

function NetworkHeader({ subtitle }: { subtitle: string }) {
  return (
    <section className="surface-panel rounded-xl p-6 sm:p-8">
      <p className="text-xs font-bold uppercase tracking-[0.2em] text-surface-foreground/60">
        Your sports network
      </p>
      <h1 className="mt-2 font-display text-4xl font-black uppercase leading-none sm:text-5xl">
        My network<span className="text-lime">.</span>
      </h1>
      <p className="mt-3 max-w-2xl text-sm leading-6 text-surface-foreground/70">{subtitle}</p>
    </section>
  );
}

export const Route = createFileRoute("/connections")({
  head: () => ({
    meta: [
      { title: "My network | KheloLocal" },
      {
        name: "description",
        content: "Manage your connection requests, relationships and saved profiles.",
      },
    ],
  }),
  component: ConnectionsPage,
});

function ConnectionsPage() {
  const {
    db,
    currentUser,
    respondToProfileConnection,
    cancelProfileConnection,
    removeProfileConnection,
    toggleProfileFollow,
    toggleSavedProfile,
    unblockProfile,
  } = useKhelo();
  const [tab, setTab] = useState<NetworkTab>("requests");
  const requests = db.profileConnectionRequests ?? [];
  const follows = db.profileFollows ?? [];
  const connections = db.profileConnections ?? [];
  const saved = db.savedProfiles ?? [];
  const blocks = db.profileBlocks ?? [];

  if (!currentUser) {
    return (
      <Page>
        <NetworkHeader subtitle="Keep up with athletes, coaches and teams across your local sports community." />
        <EmptyState
          title="Sign in to manage your network"
          description="Use a demo account to try following profiles, connection requests and saved athletes."
          action={
            <Button asChild>
              <Link to="/login">Sign in</Link>
            </Button>
          }
        />
      </Page>
    );
  }

  const actorId = currentUser.id;
  const incoming = requests.filter(
    (request) => request.recipientProfileId === actorId && request.status === "PENDING",
  );
  const sent = requests.filter(
    (request) => request.requesterProfileId === actorId && request.status === "PENDING",
  );
  const myConnections = connections
    .filter((connection) => connection.profileAId === actorId || connection.profileBId === actorId)
    .map((connection) =>
      connection.profileAId === actorId ? connection.profileBId : connection.profileAId,
    );
  const following = follows
    .filter((follow) => follow.followerProfileId === actorId)
    .map((follow) => follow.followedProfileId);
  const followers = follows
    .filter((follow) => follow.followedProfileId === actorId)
    .map((follow) => follow.followerProfileId);
  const savedProfiles = saved
    .filter((item) => item.profileId === actorId)
    .map((item) => item.targetProfileId);
  const blocked = blocks
    .filter((item) => item.blockerProfileId === actorId)
    .map((item) => item.blockedProfileId);

  const tabCounts: Record<NetworkTab, number> = {
    requests: incoming.length,
    sent: sent.length,
    connections: myConnections.length,
    following: following.length,
    followers: followers.length,
    saved: savedProfiles.length,
    blocked: blocked.length,
  };

  const notifyAction = (action: () => void, message: string) => {
    try {
      action();
      toast.success(message);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "The action could not be completed.");
    }
  };

  const profileName = (profileId: string) =>
    canViewProfile(db, actorId, profileId)
      ? (db.users.find((user) => user.id === profileId)?.name ?? "Unavailable profile")
      : "Private profile";
  const profileRole = (profileId: string) =>
    canViewProfile(db, actorId, profileId)
      ? (db.users.find((user) => user.id === profileId)?.role ?? "PROFILE")
      : "PROFILE";
  const profileLink = (profileId: string) => {
    const athlete = db.athletes.find((item) => item.userId === profileId);
    return athlete && canViewProfile(db, actorId, profileId) ? (
      <Button asChild variant="outline" size="sm">
        <Link to="/athletes/$id" params={{ id: athlete.id }}>
          View profile
        </Link>
      </Button>
    ) : null;
  };

  const renderProfiles = (
    profileIds: string[],
    action?: (profileId: string) => React.ReactNode,
  ) => {
    if (!profileIds.length) return <EmptyState title="Nothing here yet." />;
    return (
      <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
        {profileIds.map((profileId) => (
          <li key={profileId} className="flex flex-wrap items-center gap-3 p-4 sm:flex-nowrap">
            <Initials name={profileName(profileId)} className="size-11" />
            <div className="min-w-0 flex-1">
              <p className="truncate font-semibold">{profileName(profileId)}</p>
              <p className="text-xs text-muted-foreground">{profileRole(profileId)}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              {profileLink(profileId)}
              {action?.(profileId)}
            </div>
          </li>
        ))}
      </ul>
    );
  };

  const renderRequests = (items: typeof requests, incomingRequests: boolean) => {
    if (!items.length) return <EmptyState title="No pending requests." />;
    return (
      <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
        {items.map((request) => {
          const profileId = incomingRequests
            ? request.requesterProfileId
            : request.recipientProfileId;
          return (
            <li key={request.id} className="flex flex-wrap items-center gap-3 p-4">
              <Initials name={profileName(profileId)} className="size-11" />
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">{profileName(profileId)}</p>
                <p className="text-xs text-muted-foreground">
                  {profileRole(profileId)} · {formatDate(request.createdAt)}
                </p>
                {request.introductionNote ? (
                  <p className="mt-2 text-sm text-muted-foreground">{request.introductionNote}</p>
                ) : null}
              </div>
              <div className="flex flex-wrap gap-2">
                {profileLink(profileId)}
                {incomingRequests ? (
                  <>
                    <Button
                      size="sm"
                      onClick={() =>
                        notifyAction(
                          () => respondToProfileConnection(request.id, "ACCEPTED"),
                          "Connection accepted",
                        )
                      }
                    >
                      Accept
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        notifyAction(
                          () => respondToProfileConnection(request.id, "DECLINED"),
                          "Request declined",
                        )
                      }
                    >
                      Decline
                    </Button>
                  </>
                ) : (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      notifyAction(() => cancelProfileConnection(request.id), "Request cancelled")
                    }
                  >
                    Cancel request
                  </Button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    );
  };

  if (isSupabaseConfigured()) {
    return (
      <Page>
        <NetworkHeader subtitle="Your profile relationships are managed here." />
        <EmptyState
          title="Network actions are temporarily paused"
          description="The hosted relationship schema must be confirmed before these actions can safely persist. Your account data has not been replaced by demo data."
        />
      </Page>
    );
  }

  return (
    <Page className="py-10 sm:py-14">
      <NetworkHeader subtitle="Manage your profile relationships. Demo changes are stored locally in this browser." />
      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat
          value={myConnections.length}
          label="Connections"
          className="rounded-lg border border-border bg-card px-4 py-4"
        />
        <Stat
          value={followers.length}
          label="Followers"
          className="rounded-lg border border-border bg-card px-4 py-4"
        />
        <Stat
          value={following.length}
          label="Following"
          className="rounded-lg border border-border bg-card px-4 py-4"
        />
        <Stat
          value={incoming.length + sent.length}
          label="Pending requests"
          className="rounded-lg border border-border bg-card px-4 py-4"
        />
      </div>

      <div className="mt-8">
        <nav
          className="flex gap-1 overflow-x-auto rounded-lg border border-border bg-card p-1"
          aria-label="Network sections"
        >
          {TABS.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={tab === item.id ? "page" : undefined}
                onClick={() => setTab(item.id)}
                className={`flex shrink-0 items-center gap-2 rounded-md px-3 py-2.5 text-sm font-semibold transition-colors ${
                  tab === item.id
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:bg-secondary hover:text-foreground"
                }`}
              >
                <Icon className="size-4" aria-hidden="true" />
                <span>{item.label}</span>
                {tabCounts[item.id] > 0 ? (
                  <span
                    className={`min-w-5 rounded-full px-1.5 text-center text-xs leading-5 ${
                      tab === item.id
                        ? "bg-primary-foreground/15 text-primary-foreground"
                        : "bg-secondary text-foreground"
                    }`}
                  >
                    {tabCounts[item.id]}
                  </span>
                ) : null}
              </button>
            );
          })}
        </nav>
      </div>

      <section className="mt-6">
        {tab === "requests" ? renderRequests(incoming, true) : null}
        {tab === "sent" ? renderRequests(sent, false) : null}
        {tab === "connections"
          ? renderProfiles(myConnections, (profileId) => (
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  notifyAction(() => removeProfileConnection(profileId), "Connection removed")
                }
              >
                Remove
              </Button>
            ))
          : null}
        {tab === "following"
          ? renderProfiles(following, (profileId) => (
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  notifyAction(() => toggleProfileFollow(profileId), "Profile unfollowed")
                }
              >
                Unfollow
              </Button>
            ))
          : null}
        {tab === "followers"
          ? renderProfiles(followers, (profileId) =>
              areProfilesConnected(db, actorId, profileId) ? (
                <span className="self-center text-xs font-semibold text-muted-foreground">
                  Connected
                </span>
              ) : null,
            )
          : null}
        {tab === "saved"
          ? renderProfiles(savedProfiles, (profileId) => (
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  notifyAction(() => toggleSavedProfile(profileId), "Profile removed from saved")
                }
              >
                Remove saved
              </Button>
            ))
          : null}
        {tab === "blocked"
          ? renderProfiles(blocked, (profileId) => (
              <Button
                size="sm"
                variant="outline"
                onClick={() => notifyAction(() => unblockProfile(profileId), "Profile unblocked")}
              >
                Unblock
              </Button>
            ))
          : null}
      </section>
    </Page>
  );
}
