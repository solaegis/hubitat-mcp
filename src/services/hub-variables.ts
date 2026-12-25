/**
 * Hub variables via local admin routes (undocumented; firmware-sensitive).
 * Used as Rule Machine levers when admin plane is enabled or for dedicated tools.
 */

import type { HubitatConfig } from "../config.js";
import type { HubVariable } from "../types.js";
import { AdminRouteClient } from "./admin-client.js";
import { HubitatApiError } from "../utils/errors.js";

/**
 * Hubitat exposes hub variables through several evolving endpoints.
 * We try known JSON routes; Phase 0 recon documents which work on your firmware.
 */
const LIST_CANDIDATES = [
  "/hub2/hubVariables",
  "/hub/hubVariables",
  "/hubVariable/listJson",
] as const;

export class HubVariableService {
  private readonly admin: AdminRouteClient;

  constructor(config: HubitatConfig) {
    this.admin = new AdminRouteClient(config);
  }

  async list(): Promise<HubVariable[]> {
    for (const path of LIST_CANDIDATES) {
      try {
        const data = await this.admin.getJson<unknown>(path);
        const parsed = normalizeVariableList(data);
        if (parsed) return parsed;
      } catch {
        continue;
      }
    }
    throw new HubitatApiError(
      "Could not list hub variables on any known admin route. " +
        "On many hubs (including C-5 2.5.x) there is no HTTP JSON API for hub variables. " +
        "Workaround: create a Hub Variable Connector device, authorize it in Maker API, " +
        "and read/write it with hubitat_get_device / hubitat_send_command. Run task recon to confirm.",
      404
    );
  }

  async get(name: string): Promise<HubVariable> {
    const all = await this.list();
    const found = all.find((v) => v.name === name);
    if (!found) {
      throw new HubitatApiError(`Hub variable "${name}" not found`, 404);
    }
    return found;
  }

  async set(name: string, value: string): Promise<HubVariable> {
    // Common pattern: POST or GET with query — try hub2 JSON update first.
    const encoded = encodeURIComponent(name);
    const candidates: Array<{ path: string; method: "GET" | "POST" }> = [
      { path: `/hub2/hubVariable/${encoded}?value=${encodeURIComponent(value)}`, method: "POST" },
      { path: `/hub/hubVariable/${encoded}?value=${encodeURIComponent(value)}`, method: "POST" },
      { path: `/hubVariable/set/${encoded}/${encodeURIComponent(value)}`, method: "GET" },
    ];
    for (const c of candidates) {
      try {
        const res = await this.admin.request(c.path, c.method);
        if (res.status >= 200 && res.status < 400) {
          return { name, value };
        }
      } catch {
        continue;
      }
    }
    throw new HubitatApiError(
      `Could not set hub variable "${name}" on known admin routes. Confirm routes via task recon.`,
      404
    );
  }
}

function normalizeVariableList(data: unknown): HubVariable[] | null {
  if (Array.isArray(data)) {
    const out: HubVariable[] = [];
    for (const item of data) {
      if (typeof item !== "object" || item === null) continue;
      const o = item as Record<string, unknown>;
      const name = String(o.name ?? o.variableName ?? "");
      if (!name) continue;
      const entry: HubVariable = {
        name,
        value: String(o.value ?? o.currentValue ?? ""),
      };
      if (o.type !== undefined) entry.type = String(o.type);
      out.push(entry);
    }
    return out;
  }
  if (typeof data === "object" && data !== null) {
    const o = data as Record<string, unknown>;
    if (Array.isArray(o.variables)) {
      return normalizeVariableList(o.variables);
    }
    return Object.entries(o).map(([name, value]) => ({
      name,
      value:
        typeof value === "object" && value !== null && "value" in value
          ? String((value as { value: unknown }).value)
          : String(value),
    }));
  }
  return null;
}
