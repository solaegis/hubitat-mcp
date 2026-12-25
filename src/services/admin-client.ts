/**
 * Undocumented local admin routes — firmware-sensitive.
 * Only used when HUBITAT_ENABLE_ADMIN=true (or for hub-info / variables probes).
 */

import { adminBaseUrl, type HubitatConfig } from "../config.js";
import { BACKUP_MAX_AGE_MS, HTTP_TIMEOUT_MS } from "../constants.js";
import { HubitatApiError } from "../utils/errors.js";

export interface AdminProbeResult {
  path: string;
  status: number;
  contentType: string;
  kind: "json" | "html" | "text" | "error" | "empty";
  snippet?: string;
  json?: unknown;
}

export interface LocationMode {
  id: string;
  name: string;
  active?: boolean;
}

export interface RoomSummary {
  id: string;
  name: string;
  device_count?: number;
}

export class AdminRouteClient {
  private readonly base: string;

  constructor(private readonly config: HubitatConfig) {
    this.base = adminBaseUrl(config);
  }

  async request(
    path: string,
    method: "GET" | "POST" = "GET",
    body?: string
  ): Promise<{ status: number; contentType: string; body: string }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), HTTP_TIMEOUT_MS);
    try {
      const headers: Record<string, string> = {
        Accept: "application/json, text/html, */*",
      };
      if (body !== undefined) {
        headers["Content-Type"] = "application/json";
      }
      const res = await fetch(`${this.base}${path}`, {
        method,
        headers,
        body,
        signal: controller.signal,
        redirect: "manual",
      });
      const contentType = res.headers.get("content-type") ?? "";
      const text = await res.text();
      return { status: res.status, contentType, body: text };
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        throw new HubitatApiError(`Admin route timeout for ${path}`, undefined, path);
      }
      throw new HubitatApiError(
        err instanceof Error ? err.message : String(err),
        undefined,
        path
      );
    } finally {
      clearTimeout(timer);
    }
  }

  async getJson<T = unknown>(path: string): Promise<T> {
    const { status, contentType, body } = await this.request(path, "GET");
    if (status >= 400) {
      throw new HubitatApiError(
        `Admin GET ${path} failed on firmware for this hub`,
        status,
        path
      );
    }
    if (!contentType.includes("json") && !body.trim().startsWith("{") && !body.trim().startsWith("[")) {
      throw new HubitatApiError(
        `Admin route ${path} returned non-JSON (${contentType || "unknown"}). Endpoint may have changed on this firmware.`,
        status,
        path
      );
    }
    try {
      return JSON.parse(body) as T;
    } catch {
      throw new HubitatApiError(`Admin route ${path} returned invalid JSON`, status, path);
    }
  }

  async probe(path: string): Promise<AdminProbeResult> {
    try {
      const { status, contentType, body } = await this.request(path, "GET");
      const trimmed = body.trim();
      let kind: AdminProbeResult["kind"] = "text";
      let json: unknown;
      if (!trimmed) kind = "empty";
      else if (contentType.includes("json") || trimmed.startsWith("{") || trimmed.startsWith("[")) {
        kind = "json";
        try {
          json = JSON.parse(trimmed);
        } catch {
          kind = "text";
        }
      } else if (contentType.includes("html") || trimmed.startsWith("<")) {
        kind = "html";
      }
      return {
        path,
        status,
        contentType,
        kind,
        snippet: trimmed.slice(0, 200),
        json,
      };
    } catch (err) {
      return {
        path,
        status: 0,
        contentType: "",
        kind: "error",
        snippet: err instanceof Error ? err.message : String(err),
      };
    }
  }

  async reboot(): Promise<{ status: number; body: string }> {
    return this.request("/hub/reboot", "GET");
  }

  /**
   * List location modes. Tries several firmware-dependent JSON routes.
   */
  async listModes(): Promise<LocationMode[]> {
    const candidates = ["/hub2/modes", "/modes/list", "/hub/modes"];
    for (const path of candidates) {
      try {
        const data = await this.getJson<unknown>(path);
        const modes = normalizeModes(data);
        if (modes.length) return modes;
      } catch {
        continue;
      }
    }
    throw new HubitatApiError(
      "Could not list modes on known admin routes. Enable hub admin access or run task recon.",
      404
    );
  }

  async setMode(modeIdOrName: string): Promise<{ mode: string; status: number }> {
    const encoded = encodeURIComponent(modeIdOrName);
    const candidates = [
      `/hub/mode/${encoded}`,
      `/hub2/mode/${encoded}`,
      `/mode/set/${encoded}`,
    ];
    for (const path of candidates) {
      try {
        const res = await this.request(path, "GET");
        if (res.status >= 200 && res.status < 400) {
          return { mode: modeIdOrName, status: res.status };
        }
      } catch {
        continue;
      }
    }
    throw new HubitatApiError(
      `Could not set mode "${modeIdOrName}" on known admin routes.`,
      404
    );
  }

  async getHsmStatus(): Promise<unknown> {
    const candidates = ["/hsm/getArmedStatus", "/hub2/hsmStatus", "/hsmStatus"];
    for (const path of candidates) {
      try {
        return await this.getJson(path);
      } catch {
        continue;
      }
    }
    throw new HubitatApiError("Could not read HSM status on known admin routes.", 404);
  }

  async setHsm(armState: string): Promise<{ arm_state: string; status: number }> {
    const encoded = encodeURIComponent(armState);
    const candidates = [
      `/hsm/${encoded}`,
      `/hsm/arm/${encoded}`,
      `/hub2/hsm/${encoded}`,
    ];
    for (const path of candidates) {
      try {
        const res = await this.request(path, "GET");
        if (res.status >= 200 && res.status < 400) {
          return { arm_state: armState, status: res.status };
        }
      } catch {
        continue;
      }
    }
    throw new HubitatApiError(`Could not set HSM state "${armState}".`, 404);
  }

  async listRooms(): Promise<RoomSummary[]> {
    // /hub2/roomsList works on C-5 (2.5.x); older /room/listJson often 404s
    const candidates = ["/hub2/roomsList", "/room/listJson", "/hub2/rooms", "/rooms/list"];
    for (const path of candidates) {
      try {
        const data = await this.getJson<unknown>(path);
        const rooms = normalizeRooms(data);
        if (rooms.length) return rooms;
      } catch {
        continue;
      }
    }
    throw new HubitatApiError(
      "Could not list rooms on known admin routes. Run task recon for your firmware.",
      404
    );
  }

  /**
   * Returns age of newest local backup in ms, or null if unknown/unavailable.
   */
  async getNewestBackupAgeMs(): Promise<{ ageMs: number | null; detail: unknown; warnings: string[] }> {
    const warnings: string[] = [];
    let detail: unknown;

    for (const path of ["/hub2/localBackups", "/hub2/backup/json", "/hub/backup/statusJson"]) {
      try {
        detail = await this.getJson(path);
        const ageMs = extractNewestBackupAgeMs(detail);
        if (ageMs !== null) {
          return { ageMs, detail, warnings };
        }
      } catch (err) {
        warnings.push(err instanceof Error ? err.message : String(err));
      }
    }
    return { ageMs: null, detail, warnings };
  }

  /**
   * Enforce three-layer safety for destructive writes: recent backup required.
   */
  async assertRecentBackup(): Promise<{ ageMs: number; maxAgeMs: number }> {
    const { ageMs, warnings } = await this.getNewestBackupAgeMs();
    if (ageMs === null) {
      throw new HubitatApiError(
        `Cannot verify a recent hub backup (${warnings.join("; ") || "no backup metadata"}). Create a full hub backup within 24h before destructive admin operations.`,
        428
      );
    }
    if (ageMs > BACKUP_MAX_AGE_MS) {
      throw new HubitatApiError(
        `Newest hub backup is ${(ageMs / 3_600_000).toFixed(1)}h old (limit 24h). Create a full hub backup before destructive admin operations.`,
        428
      );
    }
    return { ageMs, maxAgeMs: BACKUP_MAX_AGE_MS };
  }
}

function normalizeModes(data: unknown): LocationMode[] {
  if (Array.isArray(data)) {
    return data
      .map((item) => {
        if (typeof item === "string") return { id: item, name: item };
        if (typeof item !== "object" || item === null) return null;
        const o = item as Record<string, unknown>;
        const name = String(o.name ?? o.label ?? o.mode ?? "");
        const id = String(o.id ?? o.modeId ?? name);
        if (!name && !id) return null;
        return { id, name: name || id };
      })
      .filter((m): m is LocationMode => m !== null);
  }
  if (typeof data === "object" && data !== null) {
    const o = data as Record<string, unknown>;
    if (Array.isArray(o.modes)) return normalizeModes(o.modes);
  }
  return [];
}

export function normalizeRooms(data: unknown): RoomSummary[] {
  if (Array.isArray(data)) {
    return data
      .map((item) => {
        if (typeof item !== "object" || item === null) return null;
        const o = item as Record<string, unknown>;
        const name = String(o.name ?? o.roomName ?? o.label ?? "");
        const id = String(o.id ?? o.roomId ?? name);
        if (!id && !name) return null;
        const room: RoomSummary = { id, name: name || id };
        if (Array.isArray(o.devices)) room.device_count = o.devices.length;
        else if (Array.isArray(o.children)) room.device_count = o.children.length;
        else if (typeof o.deviceCount === "number") room.device_count = o.deviceCount;
        return room;
      })
      .filter((r): r is RoomSummary => r !== null);
  }
  if (typeof data === "object" && data !== null) {
    const o = data as Record<string, unknown>;
    // C-5 / hub2 UI tree: { roomNodes: [ { data: {id,name}, children: [...] } ] }
    if (Array.isArray(o.roomNodes)) {
      return o.roomNodes
        .map((node) => {
          if (typeof node !== "object" || node === null) return null;
          const n = node as Record<string, unknown>;
          const dataObj =
            typeof n.data === "object" && n.data !== null
              ? (n.data as Record<string, unknown>)
              : n;
          const name = String(dataObj.name ?? "");
          const id = String(dataObj.id ?? name);
          if (!id && !name) return null;
          const room: RoomSummary = { id, name: name || id };
          if (Array.isArray(n.children)) room.device_count = n.children.length;
          return room;
        })
        .filter((r): r is RoomSummary => r !== null);
    }
    if (Array.isArray(o.rooms)) return normalizeRooms(o.rooms);
  }
  return [];
}

function extractNewestBackupAgeMs(data: unknown): number | null {
  const now = Date.now();
  const dates: number[] = [];

  const visit = (node: unknown): void => {
    if (Array.isArray(node)) {
      for (const item of node) visit(item);
      return;
    }
    if (typeof node !== "object" || node === null) return;
    const o = node as Record<string, unknown>;
    for (const key of ["date", "timestamp", "created", "createdAt", "time", "lastBackup"]) {
      const v = o[key];
      if (typeof v === "number" && Number.isFinite(v)) {
        // Hubitat sometimes uses seconds
        dates.push(v < 1e12 ? v * 1000 : v);
      } else if (typeof v === "string") {
        const parsed = Date.parse(v);
        if (!Number.isNaN(parsed)) dates.push(parsed);
      }
    }
    for (const v of Object.values(o)) {
      if (typeof v === "object" && v !== null) visit(v);
    }
  };

  visit(data);
  if (!dates.length) return null;
  const newest = Math.max(...dates);
  return Math.max(0, now - newest);
}
