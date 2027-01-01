import { describe, expect, it } from "vitest";
import { parseDiscoveryIntent } from "@/lib/services/network-backend";

// Keep intent extraction deterministic and limited to explicit sport and location signals.
describe("parseDiscoveryIntent", () => {
  it("extracts a sport and city from a teammate search", () => {
    expect(parseDiscoveryIntent("Find badminton players in Indore")).toEqual({
      sport: "badminton",
      city: "indore",
    });
  });

  it("recognizes the city when the query includes a locality", () => {
    expect(
      parseDiscoveryIntent("Find badminton players near Vijay Nagar, Indore for Saturday"),
    ).toEqual({
      sport: "badminton",
      city: "indore",
    });
  });

  it("extracts a sport and nearby city from conversational phrasing", () => {
    expect(parseDiscoveryIntent("Need cricket players near Bhopal for Saturday")).toEqual({
      sport: "cricket",
      city: "bhopal",
    });
  });

  it("leaves unsupported filters unset instead of guessing", () => {
    expect(parseDiscoveryIntent("Find people to play this weekend")).toEqual({
      sport: null,
      city: null,
    });
  });
});
