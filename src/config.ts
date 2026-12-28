/**
 * Environment configuration for Hubitat MCP.
 */

export interface HubitatConfig {
  host: string;
  appId: string;
  accessToken: string;
  enableAdmin: boolean;
  pollCacheTtlMs: number;
  deviceStore: "polling" | "cached";
  /** Optional on-hub MCP Streamable HTTP URL (e.g. kingpanther). */
  onHubMcpUrl?: string;
}

function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(
      `Missing required environment variable ${name}. Copy .env.example to .env and fill in Maker API credentials.`
    );
  }
  return value;
}

function parseBool(value: string | undefined, defaultValue: boolean): boolean {
  if (value === undefined || value === "") return defaultValue;
  return ["1", "true", "yes", "on"].includes(value.toLowerCase());
}

function parseNonNegativeInt(value: string | undefined, defaultValue: number): number {
  if (value === undefined || value === "") return defaultValue;
  const n = Number.parseInt(value, 10);
  if (!Number.isFinite(n) || n < 0) {
    throw new Error(`Invalid non-negative integer: ${value}`);
  }
  return n;
}

/**
 * Load and validate config from process.env.
 * Call after dotenv / Taskfile dotenv has populated the environment.
 */
export function loadConfig(): HubitatConfig {
  const deviceStoreRaw = (process.env.HUBITAT_DEVICE_STORE ?? "polling").toLowerCase();
  if (deviceStoreRaw !== "polling" && deviceStoreRaw !== "cached") {
    throw new Error(`HUBITAT_DEVICE_STORE must be "polling" or "cached", got: ${deviceStoreRaw}`);
  }

  const onHubMcpUrl = process.env.HUBITAT_ONHUB_MCP_URL?.trim() || undefined;

  return {
    host: requireEnv("HUBITAT_HOST").replace(/\/$/, ""),
    appId: requireEnv("HUBITAT_APP_ID"),
    accessToken: requireEnv("HUBITAT_ACCESS_TOKEN"),
    enableAdmin: parseBool(process.env.HUBITAT_ENABLE_ADMIN, false),
    pollCacheTtlMs: parseNonNegativeInt(process.env.HUBITAT_POLL_CACHE_TTL_MS, 0),
    deviceStore: deviceStoreRaw,
    onHubMcpUrl,
  };
}

/** Hub origin. HUBITAT_HOST may carry a scheme (https://hub.example.com); a bare host means http. */
function hubOrigin(host: string): string {
  return /^https?:\/\//i.test(host) ? host : `http://${host}`;
}

/** Base Maker API URL for a config. */
export function makerApiBaseUrl(config: HubitatConfig): string {
  return `${hubOrigin(config.host)}/apps/api/${config.appId}`;
}

/** Admin (local UI) base URL. */
export function adminBaseUrl(config: HubitatConfig): string {
  return hubOrigin(config.host);
}
