import { describe, expect, it } from "vitest";
import { adminBaseUrl, makerApiBaseUrl, type HubitatConfig } from "../../src/config.js";

const config = (host: string): HubitatConfig => ({
  host,
  appId: "36",
  accessToken: "test",
  enableAdmin: false,
  pollCacheTtlMs: 0,
  deviceStore: "polling",
});

describe("hub origin", () => {
  it("uses http for a bare host", () => {
    expect(adminBaseUrl(config("192.0.2.1"))).toBe("http://192.0.2.1");
    expect(makerApiBaseUrl(config("192.0.2.1"))).toBe("http://192.0.2.1/apps/api/36");
  });

  it("keeps an explicit https origin", () => {
    expect(adminBaseUrl(config("https://hub.example.com"))).toBe("https://hub.example.com");
    expect(makerApiBaseUrl(config("https://hub.example.com"))).toBe("https://hub.example.com/apps/api/36");
  });
});
