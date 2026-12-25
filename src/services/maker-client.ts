/**
 * Hubitat Maker API HTTP client.
 */

import { makerApiBaseUrl, type HubitatConfig } from "../config.js";
import { HTTP_TIMEOUT_MS } from "../constants.js";
import type { DeviceCommand, DeviceDetail, DeviceSummary } from "../types.js";
import { HubitatApiError } from "../utils/errors.js";

interface RawDevice {
  id?: string | number;
  name?: string;
  label?: string;
  type?: string;
  room?: string;
  roomName?: string;
  capabilities?: Array<string | { name?: string }>;
  attributes?: Array<{
    name?: string;
    currentValue?: unknown;
    dataType?: string;
  }>;
  commands?: Array<{ command?: string; type?: string[] | string }>;
  [key: string]: unknown;
}

function normalizeCapabilities(
  caps: RawDevice["capabilities"]
): string[] | undefined {
  if (!caps) return undefined;
  return caps.map((c) => (typeof c === "string" ? c : c.name ?? String(c)));
}

function toSummary(raw: RawDevice): DeviceSummary {
  return {
    id: String(raw.id ?? ""),
    name: raw.name ?? "",
    label: raw.label ?? raw.name ?? "",
    type: raw.type,
    room: raw.room ?? raw.roomName,
    capabilities: normalizeCapabilities(raw.capabilities),
  };
}

function toDetail(raw: RawDevice): DeviceDetail {
  const summary = toSummary(raw);
  return {
    ...summary,
    attributes: (raw.attributes ?? []).map((a) => ({
      name: a.name ?? "",
      currentValue: a.currentValue,
      dataType: a.dataType,
    })),
    commands: raw.commands
      ?.filter((c): c is { command: string; type?: string[] | string } => !!c.command)
      .map((c) => ({ command: c.command, type: c.type })),
    raw,
  };
}

export class MakerApiClient {
  private readonly baseUrl: string;
  private readonly accessToken: string;

  constructor(private readonly config: HubitatConfig) {
    this.baseUrl = makerApiBaseUrl(config);
    this.accessToken = config.accessToken;
  }

  private url(path: string): string {
    const sep = path.includes("?") ? "&" : "?";
    return `${this.baseUrl}${path}${sep}access_token=${encodeURIComponent(this.accessToken)}`;
  }

  async getJson<T>(path: string): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), HTTP_TIMEOUT_MS);
    try {
      const res = await fetch(this.url(path), {
        method: "GET",
        headers: { Accept: "application/json" },
        signal: controller.signal,
      });
      if (!res.ok) {
        throw new HubitatApiError(
          `Maker API GET ${path} failed`,
          res.status,
          path
        );
      }
      return (await res.json()) as T;
    } catch (err) {
      if (err instanceof HubitatApiError) throw err;
      if (err instanceof Error && err.name === "AbortError") {
        throw new HubitatApiError(`Maker API timeout for ${path}`, undefined, path);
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

  async listDevices(): Promise<DeviceSummary[]> {
    const data = await this.getJson<RawDevice[] | RawDevice>("/devices/all");
    const list = Array.isArray(data) ? data : [data];
    return list.map(toSummary).filter((d) => d.id);
  }

  async getDevice(id: string): Promise<DeviceDetail> {
    const data = await this.getJson<RawDevice>(`/devices/${encodeURIComponent(id)}`);
    return toDetail(data);
  }

  async getDeviceCommands(id: string): Promise<DeviceCommand[]> {
    const data = await this.getJson<Array<{ command?: string; type?: string[] | string }>>(
      `/devices/${encodeURIComponent(id)}/commands`
    );
    return (data ?? [])
      .filter((c): c is { command: string; type?: string[] | string } => !!c.command)
      .map((c) => ({ command: c.command, type: c.type }));
  }

  /**
   * Get a single attribute value (firmware 2.3.8+).
   * Maker API: /devices/{id}/attribute/{name}
   */
  async getAttribute(deviceId: string, attribute: string): Promise<unknown> {
    return this.getJson(
      `/devices/${encodeURIComponent(deviceId)}/attribute/${encodeURIComponent(attribute)}`
    );
  }

  /**
   * Recent events for a device.
   * Maker API: /devices/{id}/events
   */
  async getDeviceEvents(deviceId: string): Promise<unknown> {
    return this.getJson(`/devices/${encodeURIComponent(deviceId)}/events`);
  }

  /**
   * List location modes (Maker API — works when admin /hub/modes 404s).
   * GET /modes → [{ id, name, active }]
   */
  async listModes(): Promise<Array<{ id: string; name: string; active?: boolean }>> {
    const data = await this.getJson<unknown>("/modes");
    if (!Array.isArray(data)) {
      throw new HubitatApiError("Maker API /modes returned unexpected payload", undefined, "/modes");
    }
    return data
      .map((item) => {
        if (typeof item !== "object" || item === null) return null;
        const o = item as Record<string, unknown>;
        const id = String(o.id ?? "");
        const name = String(o.name ?? "");
        if (!id && !name) return null;
        const mode: { id: string; name: string; active?: boolean } = {
          id: id || name,
          name: name || id,
        };
        if (typeof o.active === "boolean") mode.active = o.active;
        return mode;
      })
      .filter((m): m is { id: string; name: string; active?: boolean } => m !== null);
  }

  /**
   * Set location mode by ID (or resolve name → id first).
   * GET /modes/{id}
   */
  async setMode(modeIdOrName: string): Promise<{ mode: string; id: string; modes: unknown }> {
    const modes = await this.listModes();
    const match =
      modes.find((m) => m.id === modeIdOrName) ??
      modes.find((m) => m.name.toLowerCase() === modeIdOrName.toLowerCase());
    if (!match) {
      throw new HubitatApiError(
        `Mode "${modeIdOrName}" not found. Available: ${modes.map((m) => `${m.name}(${m.id})`).join(", ")}`,
        404,
        "/modes"
      );
    }
    const result = await this.getJson<unknown>(`/modes/${encodeURIComponent(match.id)}`);
    return { mode: match.name, id: match.id, modes: result };
  }

  /**
   * Get HSM status. Maker API: GET /hsm
   * Returns { hsm: "disarmed"|"armedAway"|... } or { hsm: null } if HSM unused.
   */
  async getHsmStatus(): Promise<unknown> {
    return this.getJson("/hsm");
  }

  /**
   * Set HSM arm state. Maker API: GET /hsm/{command}
   * e.g. armAway, armHome, armNight, disarm
   */
  async setHsm(armState: string): Promise<{ arm_state: string; result: unknown }> {
    const result = await this.getJson<unknown>(`/hsm/${encodeURIComponent(armState)}`);
    return { arm_state: armState, result };
  }

  /**
   * Send a device command. Optional secondary value is path-encoded.
   * Maker API: /devices/{id}/{command}[/{secondary}]
   */
  async sendCommand(
    deviceId: string,
    command: string,
    value?: string
  ): Promise<DeviceDetail> {
    const cmd = encodeURIComponent(command);
    const path =
      value === undefined || value === ""
        ? `/devices/${encodeURIComponent(deviceId)}/${cmd}`
        : `/devices/${encodeURIComponent(deviceId)}/${cmd}/${value}`;
    const data = await this.getJson<RawDevice>(path);
    return toDetail(data);
  }
}
