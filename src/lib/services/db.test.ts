import { beforeEach, describe, expect, it } from "vitest";
import { createSeedDatabase } from "@/data/seed";
import { loadDatabase, saveDatabase, STORAGE_KEY } from "./db";

const LEGACY_SHARED_STORAGE_KEY = "khelolocal.db.v3";

describe("demo database storage", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("does not load the legacy key shared with hosted operational data", () => {
    const legacyDatabase = createSeedDatabase();
    const legacyUser = legacyDatabase.users[0];
    if (!legacyUser) throw new Error("Seed data must include a user");
    legacyUser.name = "Hosted account data";
    window.localStorage.setItem(LEGACY_SHARED_STORAGE_KEY, JSON.stringify(legacyDatabase));

    expect(loadDatabase().users[0]?.name).not.toBe("Hosted account data");
    expect(STORAGE_KEY).toBe("khelolocal.demo.db.v1");
  });

  it("writes demo state only to the demo-specific key", () => {
    const database = createSeedDatabase();
    saveDatabase(database);

    expect(window.localStorage.getItem(STORAGE_KEY)).toBe(JSON.stringify(database));
    expect(window.localStorage.getItem(LEGACY_SHARED_STORAGE_KEY)).toBeNull();
  });
});
