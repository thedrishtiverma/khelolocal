import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

const client = supabase as unknown as SupabaseClient;

export type NetworkPerson = {
  id: string;
  name: string;
  role: string;
  subtitle: string;
  city: string;
  sport: string;
  bio: string;
  photo: string;
  verification: string;
};

export type NetworkRequest = {
  id: string;
  requester_profile_id: string;
  recipient_profile_id: string;
  status: string;
  introduction_note: string;
  created_at: string;
};

export type NetworkSnapshot = {
  people: NetworkPerson[];
  requests: NetworkRequest[];
  follows: { follower_profile_id: string; followed_profile_id: string; created_at: string }[];
  blocks: { blocker_profile_id: string; blocked_profile_id: string; created_at: string }[];
  saved: { profile_id: string; target_profile_id: string; created_at: string }[];
  notifications: { id: string; actor_profile_id: string | null; kind: string; message: string; read_at: string | null; created_at: string }[];
};

function person(
  row: Record<string, unknown>,
  role: string,
  subtitle: string,
): NetworkPerson {
  return {
    id: String(row.id ?? ""),
    name: String(row.name ?? "KheloLocal member"),
    role,
    subtitle,
    city: String(row.city ?? row.city_id ?? ""),
    sport: String(row.primary_sport ?? ""),
    bio: String(row.bio ?? row.description ?? ""),
    photo: String(row.profile_photo_url ?? ""),
    verification: String(row.verification_status ?? "pending"),
  };
}

export async function searchNetworkPeople(search = ""): Promise<NetworkPerson[]> {
  const term = search.trim();
  const pattern = term ? `%${term.replace(/[\\%_,.()*]/g, " ")}%` : "%";
  const [athleteNames, athleteSports, athleteCities, profiles, organizerNames, organizerCities, institutionNames, institutionCities] = await Promise.all([
    client.from("athlete_directory").select("*").ilike("name", pattern).limit(30),
    term ? client.from("athlete_directory").select("*").ilike("primary_sport", pattern).limit(30) : Promise.resolve({ data: [], error: null }),
    term ? client.from("athlete_directory").select("*").ilike("city", pattern).limit(30) : Promise.resolve({ data: [], error: null }),
    client.from("profile_directory").select("*").ilike("name", pattern).limit(30),
    client.from("organizer_directory").select("*").or(`name.ilike.${pattern},organization_name.ilike.${pattern}`).limit(20),
    term ? client.from("organizer_directory").select("*").ilike("city", pattern).limit(20) : Promise.resolve({ data: [], error: null }),
    client.from("institution_directory").select("*").or(`name.ilike.${pattern},institution_name.ilike.${pattern}`).limit(20),
    term ? client.from("institution_directory").select("*").ilike("city", pattern).limit(20) : Promise.resolve({ data: [], error: null }),
  ]);
  const results = [athleteNames, athleteSports, athleteCities, profiles, organizerNames, organizerCities, institutionNames, institutionCities];
  const errors = results.map((result) => result.error).filter(Boolean);
  if (errors.length) throw errors[0];
  const athleteRows = new Map(
    [...(athleteNames.data ?? []), ...(athleteSports.data ?? []), ...(athleteCities.data ?? [])]
      .map((row) => [row.id, row] as const),
  );
  const organizerRows = new Map(
    [...(organizerNames.data ?? []), ...(organizerCities.data ?? [])]
      .map((row) => [row.id, row] as const),
  );
  const institutionRows = new Map(
    [...(institutionNames.data ?? []), ...(institutionCities.data ?? [])]
      .map((row) => [row.id, row] as const),
  );
  const rows: NetworkPerson[] = [
    ...Array.from(athleteRows.values(), (row) =>
      person(row, "ATHLETE", [row.primary_sport, row.position].filter(Boolean).join(" · ")),
    ),
    ...(profiles.data ?? []).map((row) =>
      person(row, String(row.role ?? "MEMBER").toUpperCase(), "KheloLocal member"),
    ),
    ...Array.from(organizerRows.values(), (row) =>
      person(row, "ORGANIZER", String(row.organization_name ?? row.organizer_type ?? "Sports organizer")),
    ),
    ...Array.from(institutionRows.values(), (row) =>
      person(row, "INSTITUTION", String(row.institution_name ?? row.institution_type ?? "Institution")),
    ),
  ];
  const unique = new Map<string, NetworkPerson>();
  for (const row of rows) if (row.id) unique.set(row.id, row);
  return [...unique.values()].filter((row) => row.role !== "ATHLETE" || row.verification !== "hidden");
}

export async function loadNetworkSnapshot(): Promise<NetworkSnapshot> {
  const [people, requests, follows, blocks, saved, notifications] = await Promise.all([
    searchNetworkPeople(),
    client.from("profile_connection_requests").select("*").order("created_at", { ascending: false }).limit(200),
    client.from("profile_follows").select("*").limit(500),
    client.from("profile_blocks").select("*").limit(200),
    client.from("saved_profiles").select("*").limit(300),
    client.from("profile_notifications").select("*").order("created_at", { ascending: false }).limit(100),
  ]);
  for (const result of [requests, follows, blocks, saved, notifications]) {
    if (result.error) throw result.error;
  }
  return {
    people,
    requests: requests.data ?? [],
    follows: follows.data ?? [],
    blocks: blocks.data ?? [],
    saved: saved.data ?? [],
    notifications: notifications.data ?? [],
  };
}

async function runRpc(name: string, args: Record<string, unknown>) {
  const { error } = await client.rpc(name, args);
  if (error) throw error;
}

export const networkActions = {
  request: (targetId: string, note = "") =>
    runRpc("request_profile_connection", { p_target_profile_id: targetId, p_introduction_note: note }),
  respond: (requestId: string, decision: "ACCEPTED" | "DECLINED") =>
    runRpc("respond_profile_connection", { p_request_id: requestId, p_decision: decision }),
  cancel: (requestId: string) =>
    runRpc("cancel_profile_connection", { p_request_id: requestId }),
  remove: (otherId: string) =>
    runRpc("remove_profile_connection", { p_other_profile_id: otherId }),
  follow: (targetId: string, follow: boolean) =>
    runRpc("set_profile_follow", { p_target_profile_id: targetId, p_follow: follow }),
  save: (targetId: string, saved: boolean) =>
    runRpc("set_saved_profile", { p_target_profile_id: targetId, p_saved: saved }),
  block: (targetId: string, blocked: boolean) =>
    runRpc("set_profile_block", { p_target_profile_id: targetId, p_blocked: blocked }),
  markAllRead: () => runRpc("mark_all_profile_notifications_read", {}),
};
