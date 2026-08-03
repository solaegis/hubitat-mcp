import { describe, expect, it } from "vitest";
import { buildSetColorPayload } from "../../src/utils/response.js";
import { CAPABILITY_INDEX, isLikelyVirtualDevice } from "../../src/services/capability-index.js";
import { handleApiError, HubitatApiError } from "../../src/utils/errors.js";
import { createToolResponse } from "../../src/utils/response.js";

describe("buildSetColorPayload", () => {
  it("encodes hex into Maker API JSON map", () => {
    const payload = buildSetColorPayload("#FF00AA");
    const decoded = decodeURIComponent(payload);
    const map = JSON.parse(decoded) as { hex: string; hue: number; saturation: number; level: number };
    expect(map.hex).toBe("FF00AA");
    expect(map.level).toBe(100);
    expect(map.saturation).toBeGreaterThan(0);
  });

  it("rejects invalid hex", () => {
    expect(() => buildSetColorPayload("GG0000")).toThrow(/Invalid hex/);
  });
});

describe("capability index", () => {
  it("includes Switch and ColorControl", () => {
    const names = CAPABILITY_INDEX.map((c) => c.capability);
    expect(names).toContain("Switch");
    expect(names).toContain("ColorControl");
  });

  it("detects virtual devices", () => {
    expect(isLikelyVirtualDevice({ type: "Virtual Switch", name: "RM trigger" })).toBe(true);
    expect(isLikelyVirtualDevice({ type: "Zigbee Switch", name: "Kitchen" })).toBe(false);
  });
});

describe("errors and responses", () => {
  it("maps 404 HubitatApiError", () => {
    expect(handleApiError(new HubitatApiError("missing", 404, "/x"))).toMatch(/not found/i);
  });

  it("truncates long tool text", () => {
    const big = { data: "x".repeat(30_000) };
    const res = createToolResponse(big, "x".repeat(30_000));
    expect(res.content[0].text.length).toBeLessThan(30_000);
    expect(res.content[0].text).toMatch(/truncated/i);
  });
});
