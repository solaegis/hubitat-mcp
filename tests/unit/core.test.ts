import { describe, expect, it } from "vitest";
import { buildSetColorPayload } from "../../src/utils/response.js";
import { CAPABILITY_INDEX, isLikelyVirtualDevice } from "../../src/services/capability-index.js";
import { handleApiError, HubitatApiError } from "../../src/utils/errors.js";
import { createToolResponse } from "../../src/utils/response.js";
import {
  detectHubModel,
  isConstrainedHub,
  recommendedDefaults,
} from "../../src/services/hub-info.js";
import { C5_PAGE_SIZE, DEFAULT_PAGE_SIZE } from "../../src/constants.js";
import { getToolGuideJson } from "../../src/tools/gateways.js";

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

describe("hub model detection", () => {
  it("detects C-5 through C-8 Pro", () => {
    expect(detectHubModel([{ hardwareVersion: "C-5" }])).toBe("C-5");
    expect(detectHubModel([{ model: "Hubitat Elevation C-7" }])).toBe("C-7");
    expect(detectHubModel([{ hubModel: "C-8" }])).toBe("C-8");
    expect(detectHubModel([{ name: "C-8 Pro" }])).toBe("C-8 Pro");
    expect(detectHubModel([{}])).toBe("unknown");
  });

  it("recommends polling and smaller pages on C-5", () => {
    const c5 = recommendedDefaults("C-5");
    expect(c5.recommended_device_store).toBe("polling");
    expect(c5.recommended_page_size).toBe(C5_PAGE_SIZE);
    expect(c5.onhub_mcp_recommended).toBe(false);
    expect(isConstrainedHub("C-5")).toBe(true);

    const c8 = recommendedDefaults("C-8");
    expect(c8.recommended_device_store).toBe("cached");
    expect(c8.recommended_page_size).toBe(DEFAULT_PAGE_SIZE);
    expect(c8.onhub_mcp_recommended).toBe(true);
  });
});

describe("hub2 roomsList normalization", () => {
  it("parses roomNodes tree from C-5 hub2 UI", async () => {
    const { normalizeRooms } = await import("../../src/services/admin-client.js");
    const rooms = normalizeRooms({
      roomNodes: [
        {
          data: { id: 3, name: "Dining Room" },
          children: [{ key: "DEV-3" }, { key: "DEV-4" }],
        },
        { data: { id: 2, name: "Kitchen" }, children: [] },
      ],
    });
    expect(rooms).toEqual([
      { id: "3", name: "Dining Room", device_count: 2 },
      { id: "2", name: "Kitchen", device_count: 0 },
    ]);
  });
});

describe("tool guide resource", () => {
  it("lists core tools and gateways", () => {
    const guide = JSON.parse(getToolGuideJson()) as {
      core_tools: string[];
      gateways: Record<string, unknown>;
    };
    expect(guide.core_tools).toContain("hubitat_get_attribute");
    expect(guide.gateways).toHaveProperty("hubitat_manage_system");
  });
});
