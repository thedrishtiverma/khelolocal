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
  follows: {
    follower_profile_id: string;
    followed_profile_id: string;
    created_at: string;
  }[];
  blocks: {
    blocker_profile_id: string;
    blocked_profile_id: string;
    created_at: string;
  }[];
  saved: {
    profile_id: string;
    target_profile_id: string;
    created_at: string;
  }[];
  notifications: {
    id: string;
    actor_profile_id: string | null;
    kind: string;
    message: string;
    read_at: string | null;
    created_at: string;
  }[];
};

function person(row: Record<string, unknown>, role: string, subtitle: string): NetworkPerson {
  return {
    id: String(row["id"] ?? ""),
    name: String(row["name"] ?? "KheloLocal member"),
    role,
    subtitle,
    city: String(row["city"] ?? row["city_id"] ?? ""),
    sport: String(row["primary_sport"] ?? ""),
    bio: String(row["bio"] ?? row["description"] ?? ""),
    photo: String(row["profile_photo_url"] ?? ""),
    verification: String(row["verification_status"] ?? "pending"),
  };
}

const SPORTS = [
  "table tennis",
  "badminton",
  "basketball",
  "volleyball",
  "football",
  "cricket",
  "kabaddi",
  "hockey",
  "tennis",
  "athletics",
  "wrestling",
  "boxing",
  "swimming",
  "chess",
  "running",
  "cycling",
];

export type DiscoveryIntent = {
  sport: string | null;
  city: string | null;
};

const KNOWN_CITIES = [
  "new delhi",
  "indore",
  "bhopal",
  "pithampur",
  "ujjain",
  "dewas",
  "mumbai",
  "pune",
  "bangalore",
  "bengaluru",
  "hyderabad",
  "jaipur",
  "lucknow",
  "nagpur",
  "ahmedabad",
  "chennai",
  "kolkata",
];

export function parseDiscoveryIntent(query: string): DiscoveryIntent {
  const normalized = query
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const sport = SPORTS.find((candidate) => normalized.includes(candidate)) ?? null;
  const locationMatch = normalized.match(/\b(?:in|near|around)\s+([a-z][a-z\s-]{1,35})/);
  const locationText =
    locationMatch?.[1]?.split(/\s+(?:for|on|this|next|at|who|with|to)\b/)[0]?.trim() ?? "";
  const city = KNOWN_CITIES.find((candidate) => locationText.includes(candidate)) ?? locationText;

  return {
    sport,
    city: city || null,
  };
}

export async function searchNetworkPeople(search = ""): Promise<NetworkPerson[]> {
  const term = search.trim();
  const intent = parseDiscoveryIntent(term);
  const genericPattern = term ? "%" + term.replace(/[\\%_,.()*]/g, " ") + "%" : "%";
  const sportPattern = intent.sport ? "%" + intent.sport + "%" : genericPattern;
  const cityPattern = intent.city ? "%" + intent.city + "%" : genericPattern;

  const [
    athleteNames,
    athleteSports,
    athleteCities,
    coachesByName,
    coachesBySport,
    coachesByCity,
    profiles,
    organizerNames,
    organizerCities,
    institutionNames,
    institutionCities,
  ] = await Promise.all([
    client.from("athlete_directory").select("*").ilike("name", genericPattern).limit(30),
    client.from("athlete_directory").select("*").ilike("primary_sport", sportPattern).limit(40),
    client.from("athlete_directory").select("*").ilike("city", cityPattern).limit(40),
    client.from("coach_directory").select("*").ilike("name", genericPattern).limit(20),
    client.from("coach_directory").select("*").ilike("primary_sport", sportPattern).limit(20),
    client.from("coach_directory").select("*").ilike("city", cityPattern).limit(20),
    client.from("profile_directory").select("*").ilike("name", genericPattern).limit(30),
    client
      .from("organizer_directory")
      .select("*")
      .or("name.ilike." + genericPattern + ",organization_name.ilike." + genericPattern)
      .limit(20),
    client.from("organizer_directory").select("*").ilike("city", cityPattern).limit(20),
    client
      .from("institution_directory")
      .select("*")
      .or("name.ilike." + genericPattern + ",institution_name.ilike." + genericPattern)
      .limit(20),
    client.from("institution_directory").select("*").ilike("city", cityPattern).limit(20),
  ]);

  const results = [
    athleteNames,
    athleteSports,
    athleteCities,
    coachesByName,
    coachesBySport,
    coachesByCity,
    profiles,
    organizerNames,
    organizerCities,
    institutionNames,
    institutionCities,
  ];
  const errors = results.map((result) => result.error).filter(Boolean);
  if (errors[0]) throw errors[0];

  const athleteRows = new Map(
    [
      ...(athleteNames.data ?? []),
      ...(athleteSports.data ?? []),
      ...(athleteCities.data ?? []),
    ].map((row) => [row.id, row] as const),
  );
  const coachRows = new Map(
    [
      ...(coachesByName.data ?? []),
      ...(coachesBySport.data ?? []),
      ...(coachesByCity.data ?? []),
    ].map((row) => [row.id, row] as const),
  );
  const organizerRows = new Map(
    [...(organizerNames.data ?? []), ...(organizerCities.data ?? [])].map(
      (row) => [row.id, row] as const,
    ),
  );
  const institutionRows = new Map(
    [...(institutionNames.data ?? []), ...(institutionCities.data ?? [])].map(
      (row) => [row.id, row] as const,
    ),
  );

  const athletePeople = Array.from(athleteRows.values(), (row) =>
    person(row, "ATHLETE", [row.primary_sport, row.position].filter(Boolean).join(" · ")),
  ).filter(
    (row) =>
      (!intent.sport || row.sport.toLowerCase().includes(intent.sport)) &&
      (!intent.city || row.city.toLowerCase().includes(intent.city)),
  );
  const coachPeople = Array.from(coachRows.values(), (row) =>
    person(row, "COACH", [row.primary_sport, row.coaching_role].filter(Boolean).join(" · ")),
  ).filter(
    (row) =>
      (!intent.sport || row.sport.toLowerCase().includes(intent.sport)) &&
      (!intent.city || row.city.toLowerCase().includes(intent.city)),
  );

  const rows: NetworkPerson[] = [
    ...athletePeople,
    ...coachPeople,
    ...(profiles.data ?? []).map((row) =>
      person(row, String(row.role ?? "MEMBER").toUpperCase(), "KheloLocal member"),
    ),
    ...Array.from(organizerRows.values(), (row) =>
      person(
        row,
        "ORGANIZER",
        String(row.organization_name ?? row.organizer_type ?? "Sports organizer"),
      ),
    ),
    ...Array.from(institutionRows.values(), (row) =>
      person(
        row,
        "INSTITUTION",
        String(row.institution_name ?? row.institution_type ?? "Institution"),
      ),
    ),
  ];

  const unique = new Map<string, NetworkPerson>();
  for (const row of rows) {
    if (row.id) unique.set(row.id, row);
  }

  return [...unique.values()].filter(
    (row) => row.role !== "ATHLETE" || row.verification !== "hidden",
  );
}

export async function loadNetworkSnapshot(): Promise<NetworkSnapshot> {
  const [people, requests, follows, blocks, saved, notifications] = await Promise.all([
    searchNetworkPeople(),
    client
      .from("profile_connection_requests")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(200),
    client.from("profile_follows").select("*").limit(500),
    client.from("profile_blocks").select("*").limit(200),
    client.from("saved_profiles").select("*").limit(300),
    client
      .from("profile_notifications")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(100),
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
    runRpc("request_profile_connection", {
      p_target_profile_id: targetId,
      p_introduction_note: note,
    }),
  respond: (requestId: string, decision: "ACCEPTED" | "DECLINED") =>
    runRpc("respond_profile_connection", {
      p_request_id: requestId,
      p_decision: decision,
    }),
  cancel: (requestId: string) =>
    runRpc("cancel_profile_connection", {
      p_request_id: requestId,
    }),
  remove: (otherId: string) =>
    runRpc("remove_profile_connection", {
      p_other_profile_id: otherId,
    }),
  follow: (targetId: string, follow: boolean) =>
    runRpc("set_profile_follow", {
      p_target_profile_id: targetId,
      p_follow: follow,
    }),
  save: (targetId: string, saved: boolean) =>
    runRpc("set_saved_profile", {
      p_target_profile_id: targetId,
      p_saved: saved,
    }),
  block: (targetId: string, blocked: boolean) =>
    runRpc("set_profile_block", {
      p_target_profile_id: targetId,
      p_blocked: blocked,
    }),
  markAllRead: () => runRpc("mark_all_profile_notifications_read", {}),
};
