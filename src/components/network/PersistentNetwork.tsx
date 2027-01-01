import { useEffect, useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Bell, Bookmark, Clock3, LoaderCircle, Search, ShieldBan, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState, Initials, Page, Stat } from "@/components/shared/Bits";
import { useKhelo } from "@/lib/services/store";
import {
  loadNetworkSnapshot,
  networkActions,
  searchNetworkPeople,
  type NetworkPerson,
  type NetworkSnapshot,
} from "@/lib/services/network-backend";

type Tab =
  | "discover"
  | "requests"
  | "connections"
  | "following"
  | "followers"
  | "saved"
  | "blocked"
  | "notifications";

const tabs: { id: Tab; label: string }[] = [
  { id: "discover", label: "Discover" },
  { id: "requests", label: "Requests" },
  { id: "connections", label: "Connections" },
  { id: "following", label: "Following" },
  { id: "followers", label: "Followers" },
  { id: "saved", label: "Saved" },
  { id: "blocked", label: "Blocked" },
  { id: "notifications", label: "Activity" },
];

const emptySnapshot: NetworkSnapshot = {
  people: [],
  requests: [],
  follows: [],
  blocks: [],
  saved: [],
  notifications: [],
};

export function PersistentNetwork() {
  const { currentUser } = useKhelo();
  const [snapshot, setSnapshot] = useState<NetworkSnapshot>(emptySnapshot);
  const [people, setPeople] = useState<NetworkPerson[]>([]);
  const [tab, setTab] = useState<Tab>("discover");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);

  const refresh = async () => {
    const next = await loadNetworkSnapshot();
    setSnapshot(next);
    setPeople(next.people);
  };

  useEffect(() => {
    let active = true;
    loadNetworkSnapshot()
      .then((next) => {
        if (!active) return;
        setSnapshot(next);
        setPeople(next.people);
      })
      .catch((error: unknown) => {
        if (active) {
          toast.error(error instanceof Error ? error.message : "Could not load your network.");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!search.trim()) {
      setPeople(snapshot.people);
      return;
    }

    let active = true;
    const timer = window.setTimeout(() => {
      searchNetworkPeople(search)
        .then((rows) => {
          if (active) setPeople(rows);
        })
        .catch((error: unknown) => {
          if (active) {
            toast.error(error instanceof Error ? error.message : "Search failed.");
          }
        });
    }, 250);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [search, snapshot.people]);

  const actorId = currentUser?.id ?? "";
  const incoming = snapshot.requests.filter(
    (request) => request.recipient_profile_id === actorId && request.status === "PENDING",
  );
  const sent = snapshot.requests.filter(
    (request) => request.requester_profile_id === actorId && request.status === "PENDING",
  );
  const accepted = snapshot.requests.filter(
    (request) =>
      request.status === "ACCEPTED" &&
      (request.requester_profile_id === actorId || request.recipient_profile_id === actorId),
  );
  const connections = accepted.map((request) =>
    request.requester_profile_id === actorId
      ? request.recipient_profile_id
      : request.requester_profile_id,
  );
  const following = snapshot.follows
    .filter((follow) => follow.follower_profile_id === actorId)
    .map((follow) => follow.followed_profile_id);
  const followers = snapshot.follows
    .filter((follow) => follow.followed_profile_id === actorId)
    .map((follow) => follow.follower_profile_id);
  const saved = snapshot.saved
    .filter((item) => item.profile_id === actorId)
    .map((item) => item.target_profile_id);
  const blocked = snapshot.blocks
    .filter((item) => item.blocker_profile_id === actorId)
    .map((item) => item.blocked_profile_id);

  const personById = useMemo(
    () => new Map(snapshot.people.map((person) => [person.id, person])),
    [snapshot.people],
  );

  const counts: Record<Tab, number> = {
    discover: people.length,
    requests: incoming.length,
    connections: connections.length,
    following: following.length,
    followers: followers.length,
    saved: saved.length,
    blocked: blocked.length,
    notifications: snapshot.notifications.length,
  };

  const perform = async (key: string, action: () => Promise<void>, success: string) => {
    setBusy(key);
    try {
      await action();
      await refresh();
      toast.success(success);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "The action could not be completed.");
    } finally {
      setBusy(null);
    }
  };

  if (!currentUser) {
    return (
      <Page className="py-12">
        <EmptyState
          title="Sign in to build your sports network"
          description="Connect with athletes, coaches, organizers and institutions. Your network travels with your KheloLocal profile."
          action={
            <Button asChild>
              <a href="/login">Sign in</a>
            </Button>
          }
        />
      </Page>
    );
  }

  const personCard = (profileId: string, actions?: ReactNode) => {
    const profile = personById.get(profileId) ?? {
      id: profileId,
      name: "KheloLocal member",
      role: "MEMBER",
      subtitle: "Profile details unavailable",
      city: "",
      sport: "",
      bio: "",
      photo: "",
      verification: "pending",
    };

    return (
      <li
        key={profileId}
        className="flex flex-wrap items-center gap-3 border-b border-border p-4 last:border-0"
      >
        <Initials name={profile.name} className="size-11" />
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">{profile.name}</p>
          <p className="text-xs text-muted-foreground">
            {profile.role}
            {profile.subtitle ? " · " + profile.subtitle : ""}
            {profile.city ? " · " + profile.city : ""}
          </p>
          {profile.bio ? (
            <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{profile.bio}</p>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-2">{actions}</div>
      </li>
    );
  };

  const list = (ids: string[], actions?: (id: string) => ReactNode) => {
    const unique = [...new Set(ids)].filter((id) => id !== actorId);
    if (!unique.length) {
      return (
        <EmptyState
          title="Nothing here yet"
          description="Your next sports connection could be one search away."
        />
      );
    }

    return (
      <ul className="overflow-hidden rounded-xl border border-border bg-card">
        {unique.map((id) => personCard(id, actions?.(id)))}
      </ul>
    );
  };

  const actionButton = (
    key: string,
    label: string,
    onClick: () => Promise<void>,
    variant: "default" | "outline" = "outline",
  ) => (
    <Button
      key={key}
      size="sm"
      variant={variant}
      disabled={busy !== null}
      onClick={() => void perform(key, onClick, label)}
    >
      {busy === key ? <LoaderCircle className="mr-1 size-4 animate-spin" /> : null}
      {label}
    </Button>
  );

  const requestFor = (id: string) => sent.find((request) => request.recipient_profile_id === id);
  const connectionFor = (id: string) =>
    accepted.find(
      (request) =>
        request.requester_profile_id === id || request.recipient_profile_id === id,
    );

  return (
    <Page className="py-8 sm:py-12">
      <section className="surface-panel rounded-2xl p-6 sm:p-8">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-surface-foreground/60">
          The people behind the game
        </p>
        <h1 className="mt-2 font-display text-4xl font-black uppercase sm:text-5xl">
          Your sports <span className="text-lime">network.</span>
        </h1>
        <p className="mt-3 max-w-2xl text-sm leading-6 text-surface-foreground/70">
          Find the people, teams and institutions that move your sport forward. Build real
          connections, not just a contact list.
        </p>
      </section>

      <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat
          value={connections.length}
          label="Connections"
          className="rounded-xl border border-border bg-card px-4 py-4"
        />
        <Stat
          value={followers.length}
          label="Followers"
          className="rounded-xl border border-border bg-card px-4 py-4"
        />
        <Stat
          value={following.length}
          label="Following"
          className="rounded-xl border border-border bg-card px-4 py-4"
        />
        <Stat
          value={incoming.length}
          label="Requests"
          className="rounded-xl border border-border bg-card px-4 py-4"
        />
      </div>

      <div
        className="mt-7 flex flex-wrap gap-2 overflow-x-auto pb-2"
        role="tablist"
        aria-label="Network sections"
      >
        {tabs.map((item) => (
          <button
            key={item.id}
            role="tab"
            aria-selected={tab === item.id}
            onClick={() => setTab(item.id)}
            className={
              "shrink-0 rounded-lg border px-3 py-2 text-sm font-semibold transition-colors " +
              (tab === item.id
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-card text-muted-foreground hover:text-foreground")
            }
          >
            {item.label}
            {counts[item.id] > 0 ? (
              <span className="ml-2 text-xs opacity-70">{counts[item.id]}</span>
            ) : null}
          </button>
        ))}
      </div>

      {tab === "discover" ? (
        <>
          <div className="mt-5 flex items-center gap-2 rounded-xl border border-border bg-card px-3">
            <Search className="size-4 text-muted-foreground" />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Try: badminton players in Indore"
              className="h-12 min-w-0 flex-1 bg-transparent text-sm outline-none"
              aria-label="Search people and organizations"
            />
            {search ? (
              <button onClick={() => setSearch("")} aria-label="Clear search">
                <X className="size-4" />
              </button>
            ) : null}
          </div>
          <p className="mt-4 text-xs text-muted-foreground">
            Search understands common sport and city phrases. Only public profiles are shown;
            private profiles and minors stay out of discovery.
          </p>
          {loading ? (
            <div className="flex justify-center py-12">
              <LoaderCircle className="size-6 animate-spin" />
            </div>
          ) : (
            <ul className="mt-3 overflow-hidden rounded-xl border border-border bg-card">
              {people
                .filter((person) => person.id !== actorId && !blocked.includes(person.id))
                .map((person) => {
                  const connected = connectionFor(person.id);
                  const pending = requestFor(person.id);
                  const isFollowing = following.includes(person.id);
                  const isSaved = saved.includes(person.id);

                  return personCard(
                    person.id,
                    <>
                      {connected ? (
                        <span className="self-center text-xs font-semibold text-muted-foreground">
                          Connected
                        </span>
                      ) : pending ? (
                        <Button size="sm" variant="outline" disabled>
                          <Clock3 className="mr-1 size-3" />
                          Pending
                        </Button>
                      ) : (
                        actionButton(
                          "connect-" + person.id,
                          "Connect",
                          () => networkActions.request(person.id),
                          "default",
                        )
                      )}
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy !== null}
                        onClick={() =>
                          void perform(
                            "follow-" + person.id,
                            () => networkActions.follow(person.id, !isFollowing),
                            isFollowing ? "Unfollowed" : "Following",
                          )
                        }
                      >
                        {isFollowing ? "Following" : "Follow"}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={busy !== null}
                        aria-label={isSaved ? "Remove saved profile" : "Save profile"}
                        onClick={() =>
                          void perform(
                            "save-" + person.id,
                            () => networkActions.save(person.id, !isSaved),
                            isSaved ? "Removed from saved" : "Profile saved",
                          )
                        }
                      >
                        <Bookmark
                          className={"size-4 " + (isSaved ? "fill-current" : "")}
                        />
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={busy !== null}
                        aria-label="Block profile"
                        onClick={() =>
                          void perform(
                            "block-" + person.id,
                            () => networkActions.block(person.id, true),
                            "Profile blocked",
                          )
                        }
                      >
                        <ShieldBan className="size-4" />
                      </Button>
                    </>,
                  );
                })}
            </ul>
          )}
          {!loading && people.length === 0 ? (
            <EmptyState
              title="No matching public profiles"
              description="Try a different name, sport or organization."
            />
          ) : null}
        </>
      ) : null}

      {tab === "requests" ? (
        <section className="mt-5 space-y-6">
          <div>
            <h2 className="mb-3 font-display text-xl font-bold">Received</h2>
            {incoming.length ? (
              <ul className="overflow-hidden rounded-xl border border-border bg-card">
                {incoming.map((request) =>
                  personCard(
                    request.requester_profile_id,
                    <>
                      {actionButton(
                        "accept-" + request.id,
                        "Accept",
                        () => networkActions.respond(request.id, "ACCEPTED"),
                        "default",
                      )}
                      {actionButton(
                        "decline-" + request.id,
                        "Decline",
                        () => networkActions.respond(request.id, "DECLINED"),
                      )}
                    </>,
                  ),
                )}
              </ul>
            ) : (
              <EmptyState title="No new requests" />
            )}
          </div>
          <div>
            <h2 className="mb-3 font-display text-xl font-bold">Sent</h2>
            {list(sent.map((request) => request.recipient_profile_id), (id) => {
              const request = requestFor(id);
              return request
                ? actionButton(
                    "cancel-" + request.id,
                    "Cancel request",
                    () => networkActions.cancel(request.id),
                  )
                : null;
            })}
          </div>
        </section>
      ) : null}

      {tab === "connections" ? (
        <section className="mt-5">
          {list(connections, (id) =>
            actionButton("remove-" + id, "Remove", () => networkActions.remove(id)),
          )}
        </section>
      ) : null}

      {tab === "following" ? (
        <section className="mt-5">
          {list(following, (id) =>
            actionButton("unfollow-" + id, "Unfollow", () => networkActions.follow(id, false)),
          )}
        </section>
      ) : null}

      {tab === "followers" ? (
        <section className="mt-5">
          {list(followers, (id) =>
            connections.includes(id) ? (
              <span className="self-center text-xs text-muted-foreground">Connected</span>
            ) : null,
          )}
        </section>
      ) : null}

      {tab === "saved" ? (
        <section className="mt-5">
          {list(saved, (id) =>
            actionButton("unsave-" + id, "Remove saved", () => networkActions.save(id, false)),
          )}
        </section>
      ) : null}

      {tab === "blocked" ? (
        <section className="mt-5">
          {list(blocked, (id) =>
            actionButton("unblock-" + id, "Unblock", () => networkActions.block(id, false)),
          )}
        </section>
      ) : null}

      {tab === "notifications" ? (
        <section className="mt-5">
          {snapshot.notifications.length ? (
            <>
              <div className="mb-3 flex items-center justify-between">
                <h2 className="font-display text-xl font-bold">Recent activity</h2>
                {snapshot.notifications.some((notification) => !notification.read_at) ? (
                  actionButton("mark-all-read", "Mark all read", () =>
                    networkActions.markAllRead(),
                  )
                ) : (
                  <span className="text-xs text-muted-foreground">All caught up</span>
                )}
              </div>
              <ul className="overflow-hidden rounded-xl border border-border bg-card">
                {snapshot.notifications.map((notification) => (
                  <li
                    key={notification.id}
                    className="flex items-start gap-3 border-b border-border p-4 last:border-0"
                  >
                    <Bell className="mt-1 size-4 text-muted-foreground" />
                    <div>
                      <p className="text-sm">{notification.message}</p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {new Date(notification.created_at).toLocaleString()}
                      </p>
                    </div>
                    {!notification.read_at ? (
                      <span
                        className="ml-auto mt-2 size-2 rounded-full bg-primary"
                        aria-label="Unread"
                      />
                    ) : null}
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <EmptyState
              title="You're all caught up"
              description="Connection requests and new followers will appear here."
            />
          )}
        </section>
      ) : null}
    </Page>
  );
}
