import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { CalendarDays, MapPin, Trophy } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Progress } from "@/components/ui/progress";
import { ResultBadge, StatusBadge, VerifiedBadge } from "@/components/shared/Badges";
import { EmptyState, Page, Stat } from "@/components/shared/Bits";
import { OrganizerBanner } from "@/components/shared/OrganizerBanner";
import { ActivityIcon, StatusIcon } from "@/components/shared/KheloIcon";
import { formatDate, formatDateRange, formatDateTime, formatINR } from "@/lib/format";
import { useKhelo } from "@/lib/services/store";
import { isSupabaseConfigured } from "@/integrations/supabase/client";
import { getAthleteRegistration, getTournamentById } from "@/lib/services/tournament-backend";
import type { Registration, Tournament } from "@/types";
import {
  effectiveTournamentStatus,
  isAthletePubliclyDiscoverable,
  matchesOfTournament,
  registrationsOfTournament,
  teamById,
} from "@/lib/services/selectors";

export const Route = createFileRoute("/tournaments/$id")({
  head: () => ({
    meta: [
      { title: "Tournament details | KheloLocal" },
      {
        name: "description",
        content: "Fixtures, teams, verified results and registration for local tournaments.",
      },
      { property: "og:title", content: "Tournament details | KheloLocal" },
      {
        property: "og:description",
        content: "Fixtures, teams and verified results for grassroots tournaments.",
      },
    ],
  }),
  component: TournamentDetails,
});

function TournamentDetails() {
  const { id } = Route.useParams();
  const { db, register, currentUser } = useKhelo();
  const [tab, setTab] = useState("overview");
  const [registering, setRegistering] = useState(false);
  const [loadedTournament, setLoadedTournament] = useState<Tournament | null>(null);
  const [loadedTournamentId, setLoadedTournamentId] = useState("");
  const [detailLoading, setDetailLoading] = useState(isSupabaseConfigured());
  const [detailError, setDetailError] = useState("");
  const [remoteRegistration, setRemoteRegistration] = useState<Registration | null>(null);
  const [remoteRegistrationTournamentId, setRemoteRegistrationTournamentId] = useState("");

  const localTournament = isSupabaseConfigured()
    ? undefined
    : db.tournaments.find((t) => t.id === id);
  useEffect(() => {
    if (localTournament || !isSupabaseConfigured()) {
      setDetailLoading(false);
      return;
    }

    let active = true;
    setDetailLoading(true);
    setDetailError("");
    void getTournamentById(id)
      .then((result) => {
        if (!active) return;
        if (result) {
          setLoadedTournament(result);
          setLoadedTournamentId(id);
        }
      })
      .catch((error: unknown) => {
        if (active)
          setDetailError(error instanceof Error ? error.message : "Could not load event.");
      })
      .finally(() => {
        if (active) setDetailLoading(false);
      });

    return () => {
      active = false;
    };
  }, [id, localTournament]);

  useEffect(() => {
    if (!isSupabaseConfigured() || currentUser?.role !== "ATHLETE") return;

    let active = true;
    void getAthleteRegistration(id, currentUser.id)
      .then((registration) => {
        if (active) {
          setRemoteRegistration(registration);
          setRemoteRegistrationTournamentId(id);
        }
      })
      .catch((error: unknown) => {
        if (active) {
          toast.error(
            error instanceof Error ? error.message : "Could not load registration status.",
          );
        }
      });

    return () => {
      active = false;
    };
  }, [id, currentUser]);

  const tournament = localTournament ?? (loadedTournamentId === id ? loadedTournament : null);
  if (!tournament && detailLoading) {
    return (
      <Page>
        <p className="py-12 text-center text-sm text-muted-foreground" role="status">
          Loading tournament…
        </p>
      </Page>
    );
  }
  if (!tournament && detailError) {
    return (
      <Page>
        <EmptyState
          title="Tournament could not be loaded."
          description={detailError}
          action={
            <Button asChild>
              <Link to="/tournaments">Back to tournaments</Link>
            </Button>
          }
        />
      </Page>
    );
  }
  if (!tournament) throw notFound();

  const organizer = db.organizers.find((o) => o.id === tournament.organizerId);
  const status = effectiveTournamentStatus(tournament);
  const regs = registrationsOfTournament(db, tournament.id);
  const matches = matchesOfTournament(db, tournament.id);
  const verifiedMatches = matches.filter((match) => match.resultStatus === "VERIFIED");
  const verificationAudit = db.verifications
    .filter(
      (verification) =>
        verification.tournamentId === tournament.id && verification.status === "VERIFIED",
    )
    .sort((a, b) => b.verifiedAt.localeCompare(a.verifiedAt));
  const myReg =
    (currentUser
      ? regs.find(
          (registration) =>
            registration.athleteId === currentUser.id &&
            (registration.status === "PENDING" || registration.status === "APPROVED"),
        )
      : undefined) ??
    (remoteRegistrationTournamentId === id &&
    remoteRegistration &&
    (remoteRegistration.status === "PENDING" || remoteRegistration.status === "APPROVED")
      ? remoteRegistration
      : null);
  const teams = Array.from(new Set(regs.filter((r) => r.teamId).map((r) => r.teamId as string)));
  const registrationClosed =
    status !== "REGISTRATION_OPEN" || tournament.currentParticipants >= tournament.maxParticipants;
  const registrationLabel =
    tournament.currentParticipants >= tournament.maxParticipants
      ? "Tournament full"
      : status === "LIVE"
        ? "Registration closed"
        : status === "COMPLETED"
          ? "Tournament completed"
          : "Registration closed";
  const isFull = tournament.currentParticipants >= tournament.maxParticipants;

  const handleRegister = async () => {
    if (currentUser?.role !== "ATHLETE") {
      toast.error("Log in as an athlete to register.");
      return;
    }
    setRegistering(true);
    try {
      await register(tournament.id);
      toast.success("You're registered for this tournament.", {
        description: "The organizer will review your registration.",
      });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to register right now.");
    } finally {
      setRegistering(false);
    }
  };

  return (
    <div>
      <section className="surface-panel">
        <div className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6 sm:py-14">
          <div className="flex flex-wrap items-center gap-3">
            <StatusBadge status={status} />
            <span className="text-xs font-bold uppercase tracking-[0.2em] text-surface-foreground/60">
              {tournament.sportName} · {tournament.ageCategory} · {tournament.format}
            </span>
          </div>
          <h1 className="mt-4 font-display text-3xl font-black uppercase sm:text-5xl">
            {tournament.name}
          </h1>
          <div className="mt-3 flex flex-wrap items-center gap-4 text-sm text-surface-foreground/75">
            <span className="flex items-center gap-1.5">
              <MapPin className="size-4" /> {tournament.venue}, {tournament.cityName}
            </span>
            <span className="flex items-center gap-1.5">
              <CalendarDays className="size-4" />{" "}
              {formatDateRange(tournament.startDate, tournament.endDate)}
            </span>
            <span className="flex items-center gap-1.5">
              <Trophy className="size-4" /> {formatINR(tournament.prizePool)}
            </span>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-3 text-sm">
            <span className="text-surface-foreground/60">Organized by</span>
            <span className="font-semibold">{organizer?.organizationName}</span>
            {organizer?.verificationStatus === "VERIFIED" ? (
              <VerifiedBadge label="Verified organizer" />
            ) : null}
          </div>

          <div className="mt-8 flex flex-wrap items-center gap-3">
            {myReg ? (
              <span className="rounded-md border border-lime/40 bg-lime/15 px-4 py-2 text-sm font-semibold text-lime">
                Registered · {myReg.status.toLowerCase()}
              </span>
            ) : registrationClosed ? (
              <span className="inline-flex items-center gap-2 rounded-md border border-surface-foreground/20 bg-surface-foreground/10 px-4 py-2 text-sm font-semibold text-surface-foreground/65">
                <StatusIcon status={isFull ? "full" : "pending"} className="size-4" />
                {registrationLabel}
              </span>
            ) : (
              <Button size="lg" onClick={handleRegister} disabled={registering}>
                <ActivityIcon activity="registration" className="size-4" />
                {registering ? "Submitting…" : "Register now"}
              </Button>
            )}
            {!currentUser ? (
              <Button
                asChild
                size="lg"
                variant="ghost"
                className="text-surface-foreground hover:bg-surface-foreground/10"
              >
                <Link to="/login">Log in to register</Link>
              </Button>
            ) : null}
          </div>
        </div>
      </section>

      <Page>
        <Tabs value={tab} onValueChange={setTab}>
          <TabsList>
            <TabsTrigger value="overview">Overview</TabsTrigger>
            <TabsTrigger value="teams">
              <ActivityIcon activity="roster" className="mr-1.5 size-4" />
              Teams
            </TabsTrigger>
            <TabsTrigger value="fixtures">
              <ActivityIcon activity="fixture" className="mr-1.5 size-4" />
              Fixtures
            </TabsTrigger>
            <TabsTrigger value="results">
              <ActivityIcon activity="result" className="mr-1.5 size-4" />
              Results
            </TabsTrigger>
            <TabsTrigger value="verification">
              <ActivityIcon activity="verification" className="mr-1.5 size-4" />
              Verification
            </TabsTrigger>
          </TabsList>

          <TabsContent value="overview" className="mt-6 grid gap-6 lg:grid-cols-[2fr_1fr]">
            <div className="rounded-xl border border-border bg-card p-6">
              <h2 className="font-display text-2xl font-bold">About this tournament</h2>
              <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                {tournament.description}
              </p>
              <dl className="mt-6 grid gap-4 sm:grid-cols-2">
                {[
                  [
                    "Date and venue",
                    `${formatDateRange(tournament.startDate, tournament.endDate)} · ${tournament.venue}, ${tournament.address}`,
                  ],
                  ["Registration deadline", formatDate(tournament.registrationDeadline)],
                  ["Eligibility", `${tournament.ageCategory} · ${tournament.genderCategory}`],
                  ["Format", tournament.format],
                  [
                    "Entry fee",
                    tournament.registrationFee
                      ? formatINR(tournament.registrationFee)
                      : "Free entry",
                  ],
                ].map(([k, v]) => (
                  <div key={k} className="rounded-md border border-border bg-background p-3">
                    <dt className="text-xs font-bold uppercase tracking-widest text-muted-foreground">
                      {k}
                    </dt>
                    <dd className="mt-1 text-sm font-semibold">{v}</dd>
                  </div>
                ))}
              </dl>
            </div>
            <div className="space-y-6">
              <div className="rounded-xl border border-border bg-card p-6">
                <h2 className="font-display text-2xl font-bold">Participation</h2>
                <div className="mt-4 flex items-end justify-between">
                  <Stat
                    value={`${tournament.currentParticipants}/${tournament.maxParticipants}`}
                    label="Participants"
                  />
                  <ActivityIcon activity="roster" className="size-6 text-muted-foreground" />
                </div>
                <Progress
                  className="mt-4"
                  value={(tournament.currentParticipants / tournament.maxParticipants) * 100}
                />
              </div>
              <div className="rounded-xl border border-border bg-card p-6">
                <h2 className="font-display text-2xl font-bold">Prize pool</h2>
                <p className="stat-num mt-3 text-4xl text-lime">
                  {formatINR(tournament.prizePool)}
                </p>
              </div>
              {organizer ? (
                <OrganizerBanner
                  organizer={organizer}
                  sport={tournament.sportId}
                  eventName={tournament.name}
                />
              ) : null}
            </div>
          </TabsContent>

          <TabsContent value="teams" className="mt-6">
            {teams.length === 0 ? (
              <EmptyState title="No teams registered yet." />
            ) : (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {teams.map((teamId) => {
                  const team = teamById(db, teamId);
                  if (!team) return null;
                  return (
                    <div key={teamId} className="rounded-lg border border-border bg-card p-5">
                      <h3 className="font-display text-lg font-bold">{team.name}</h3>
                      <p className="text-sm text-muted-foreground">
                        {team.sportName} · {team.cityName}
                      </p>
                      <ul className="mt-3 space-y-1 text-sm">
                        {team.players.map((pid) => {
                          const a = db.athletes.find((x) => x.id === pid);
                          if (!a || !isAthletePubliclyDiscoverable(db, a)) return null;
                          return (
                            <li key={pid}>
                              <Link
                                to="/athletes/$id"
                                params={{ id: a.id }}
                                className="hover:underline"
                              >
                                {a.name}
                              </Link>
                              <span className="text-muted-foreground"> · {a.position}</span>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  );
                })}
              </div>
            )}
          </TabsContent>

          <TabsContent value="fixtures" className="mt-6">
            {matches.length === 0 ? (
              <EmptyState title="Fixtures haven't been published yet." />
            ) : (
              <div className="space-y-3">
                {matches.map((m) => (
                  <div
                    key={m.id}
                    className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-border bg-card p-5"
                  >
                    <div>
                      <p className="text-xs font-bold uppercase tracking-[0.2em] text-muted-foreground">
                        <ActivityIcon
                          activity="match"
                          className="mr-1.5 inline size-4 align-text-bottom"
                        />
                        {m.round} · Match {m.matchNumber}
                      </p>
                      <p className="mt-1 font-display text-lg font-bold">
                        {teamById(db, m.teamAId)?.name}{" "}
                        <span className="text-muted-foreground">vs</span>{" "}
                        {teamById(db, m.teamBId)?.name}
                      </p>
                      <p className="text-sm text-muted-foreground">
                        {formatDateTime(m.scheduledAt)} · {m.venue}
                      </p>
                    </div>
                    <div className="text-right">
                      {m.status === "COMPLETED" ? (
                        <p className="stat-num text-2xl">
                          {m.teamAScore} – {m.teamBScore}
                        </p>
                      ) : (
                        <p className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
                          {m.status}
                        </p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </TabsContent>

          <TabsContent value="results" className="mt-6">
            {matches.filter((m) => m.resultStatus === "VERIFIED").length === 0 ? (
              <EmptyState title="No verified results yet." />
            ) : (
              <div className="space-y-3">
                {matches
                  .filter((m) => m.resultStatus === "VERIFIED")
                  .map((m) => {
                    const perfs = db.playerPerformances.filter((performance) => {
                      const athlete = db.athletes.find((item) => item.id === performance.athleteId);
                      return (
                        performance.matchId === m.id &&
                        athlete !== undefined &&
                        isAthletePubliclyDiscoverable(db, athlete)
                      );
                    });
                    return (
                      <div key={m.id} className="rounded-lg border border-border bg-card p-5">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <p className="font-display text-lg font-bold">
                            {teamById(db, m.teamAId)?.name} {m.teamAScore} – {m.teamBScore}{" "}
                            {teamById(db, m.teamBId)?.name}
                          </p>
                          <ResultBadge status={m.resultStatus} />
                        </div>
                        {perfs.length ? (
                          <ul className="mt-3 space-y-1 text-sm text-muted-foreground">
                            {perfs.map((p) => {
                              const a = db.athletes.find((x) => x.id === p.athleteId);
                              return (
                                <li key={p.id}>
                                  <span className="font-semibold text-foreground">{a?.name}</span>{" "}
                                  {p.goals ? `· ${p.goals} goals ` : ""}
                                  {p.assists ? `· ${p.assists} assists ` : ""}
                                  {p.playerOfMatch ? "· Player of the Match" : ""}
                                </li>
                              );
                            })}
                          </ul>
                        ) : null}
                      </div>
                    );
                  })}
              </div>
            )}
          </TabsContent>

          <TabsContent value="verification" className="mt-6">
            <div className="rounded-xl border border-border bg-card p-6 sm:p-8">
              <h2 className="font-display text-2xl font-bold">Verified results</h2>
              <p className="mt-3 max-w-2xl text-sm leading-6 text-muted-foreground">
                This tournament’s results are confirmed by the organizer before they become part of
                an athlete’s KheloLocal sporting record.
              </p>
              {verifiedMatches.length === 0 && verificationAudit.length === 0 ? (
                status === "COMPLETED" ? (
                  <p className="mt-6 rounded-lg border border-border bg-secondary/50 p-4 text-sm text-muted-foreground">
                    This tournament is complete, but no verified results have been published yet.
                  </p>
                ) : (
                  <p className="mt-6 rounded-lg border border-border bg-secondary/50 p-4 text-sm text-muted-foreground">
                    Verified results will appear here once tournament matches are completed and
                    confirmed.
                  </p>
                )
              ) : (
                <p className="mt-6 text-sm text-muted-foreground">
                  Organizer confirmation is shown below. Source, reviewer and timestamp details are
                  provided when the audit record is available.
                </p>
              )}
              {verifiedMatches.length > 0 || verificationAudit.length > 0 ? (
                <ol className="mt-6 space-y-3">
                  {verifiedMatches
                    .filter(
                      (match) =>
                        !verificationAudit.some(
                          (verification) => verification.matchId === match.id,
                        ),
                    )
                    .map((match) => (
                      <li
                        key={match.id}
                        className="rounded-md border border-warning/30 bg-warning/5 p-4"
                      >
                        <p className="font-semibold">
                          {teamById(db, match.teamAId)?.name ?? "Team A"} {match.teamAScore}–
                          {match.teamBScore} {teamById(db, match.teamBId)?.name ?? "Team B"}
                        </p>
                        <p className="mt-2 text-sm text-muted-foreground">
                          This result is marked verified in the prototype data, but its source,
                          reviewer and verification timestamp are not recorded.
                        </p>
                      </li>
                    ))}
                  {verificationAudit.map((verification) => {
                    const match = matches.find((item) => item.id === verification.matchId);
                    const verifier = db.organizers.find(
                      (item) => item.id === verification.organizerId,
                    );
                    return (
                      <li
                        key={verification.id}
                        className="rounded-md border border-border bg-background p-4"
                      >
                        <p className="font-semibold">
                          {match
                            ? `${teamById(db, match.teamAId)?.name ?? "Team A"} ${match.teamAScore}–${match.teamBScore} ${teamById(db, match.teamBId)?.name ?? "Team B"}`
                            : "Match result"}
                        </p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          Verified by {verifier?.organizationName ?? "Tournament organizer"} ·{" "}
                          {formatDateTime(verification.verifiedAt)}
                        </p>
                        <p className="mt-2 text-sm text-muted-foreground">
                          {verification.verificationNote
                            ? `Organizer note: ${verification.verificationNote}`
                            : "No source note was supplied by the organizer."}
                        </p>
                        <p className="mt-2 text-xs text-muted-foreground">
                          Organizer confirmation; no independent platform review is recorded here.
                        </p>
                      </li>
                    );
                  })}
                </ol>
              ) : null}
              <p className="mt-6 text-sm text-muted-foreground">
                See an error in a result?{" "}
                <a
                  className="font-semibold text-foreground underline underline-offset-4"
                  href={`mailto:khelolocal@gmail.com?subject=${encodeURIComponent(`Result correction: ${tournament.name}`)}`}
                >
                  Request a correction
                </a>
              </p>
            </div>
          </TabsContent>
        </Tabs>
      </Page>
    </div>
  );
}
