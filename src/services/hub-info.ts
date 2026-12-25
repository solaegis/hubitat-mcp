/**
 * Hub model / firmware detection and C-5+ adaptive defaults.
 */

import { AdminRouteClient } from "./admin-client.js";
import type { HubitatConfig } from "../config.js";
import { C5_PAGE_SIZE, C5_POLL_CACHE_TTL_MS, DEFAULT_PAGE_SIZE } from "../constants.js";

export type HubModel = "C-5" | "C-7" | "C-8" | "C-8 Pro" | "unknown";

export interface HubInfoSnapshot {
  firmware?: string;
  hub_model: HubModel;
  hardware_name?: string;
  raw_version?: unknown;
  raw_hub_data?: unknown;
  warnings: string[];
  compatibility: {
    supports_c5_plus: boolean;
    recommended_device_store: "polling" | "cached";
    recommended_page_size: number;
    recommended_poll_cache_ttl_ms: number;
    onhub_mcp_recommended: boolean;
  };
}

const MODEL_PATTERNS: Array<{ re: RegExp; model: HubModel }> = [
  { re: /c-?8\s*pro/i, model: "C-8 Pro" },
  { re: /c-?8/i, model: "C-8" },
  { re: /c-?7/i, model: "C-7" },
  { re: /c-?5/i, model: "C-5" },
];

export function detectHubModel(sources: unknown[]): HubModel {
  const blob = sources
    .map((s) => (typeof s === "string" ? s : JSON.stringify(s ?? "")))
    .join(" ");
  for (const { re, model } of MODEL_PATTERNS) {
    if (re.test(blob)) return model;
  }
  return "unknown";
}

export function isConstrainedHub(model: HubModel): boolean {
  return model === "C-5" || model === "unknown";
}

export function recommendedDefaults(model: HubModel): HubInfoSnapshot["compatibility"] {
  const constrained = isConstrainedHub(model);
  return {
    supports_c5_plus: true,
    recommended_device_store: constrained ? "polling" : "cached",
    recommended_page_size: constrained ? C5_PAGE_SIZE : DEFAULT_PAGE_SIZE,
    recommended_poll_cache_ttl_ms: constrained ? C5_POLL_CACHE_TTL_MS : 0,
    onhub_mcp_recommended: model === "C-8" || model === "C-8 Pro" || model === "C-7",
  };
}

function extractFirmware(version: unknown): string | undefined {
  if (!version || typeof version !== "object") return undefined;
  const v = version as Record<string, unknown>;
  const raw = v.version ?? v.firmwareVersion ?? v.hubVersion ?? v.firmware;
  return raw !== undefined ? String(raw) : undefined;
}

function extractHardwareName(sources: unknown[]): string | undefined {
  for (const src of sources) {
    if (!src || typeof src !== "object") continue;
    const o = src as Record<string, unknown>;
    for (const key of ["hardwareVersion", "model", "hubModel", "name", "hardware"]) {
      if (o[key] !== undefined && o[key] !== null) return String(o[key]);
    }
  }
  return undefined;
}

/**
 * Probe admin routes for hub model + firmware.
 * Safe when admin is unavailable — returns unknown with warnings.
 */
export async function fetchHubInfo(config: HubitatConfig): Promise<HubInfoSnapshot> {
  const admin = new AdminRouteClient(config);
  const warnings: string[] = [];
  let raw_version: unknown;
  let raw_hub_data: unknown;

  try {
    raw_version = await admin.getJson("/hub/version");
  } catch (err) {
    warnings.push(
      err instanceof Error ? err.message : `Failed /hub/version: ${String(err)}`
    );
    // C-5 often 404s /hub/version — rebootingJson still carries version
    try {
      raw_version = await admin.getJson("/hub/rebootingJson");
    } catch {
      /* ignore */
    }
  }

  for (const path of ["/hub2/hubData", "/hub/data", "/hub2/hubInfo"]) {
    try {
      raw_hub_data = await admin.getJson(path);
      break;
    } catch {
      continue;
    }
  }
  if (!raw_hub_data) {
    warnings.push("Could not read hub model from /hub2/hubData (or alternatives).");
  }

  // Prefer explicit model from hubData when present
  let hub_model: HubModel = "unknown";
  if (
    raw_hub_data &&
    typeof raw_hub_data === "object" &&
    typeof (raw_hub_data as { model?: unknown }).model === "string"
  ) {
    hub_model = detectHubModel([(raw_hub_data as { model: string }).model]);
  }
  if (hub_model === "unknown") {
    hub_model = detectHubModel([raw_version, raw_hub_data]);
  }

  let firmware = extractFirmware(raw_version);
  if (!firmware && raw_hub_data && typeof raw_hub_data === "object") {
    const hd = raw_hub_data as Record<string, unknown>;
    if (hd.version != null) firmware = String(hd.version);
    else if (
      typeof hd.baseModel === "object" &&
      hd.baseModel !== null &&
      "buildVersion" in hd.baseModel
    ) {
      firmware = String((hd.baseModel as { buildVersion: unknown }).buildVersion);
    }
  }
  const hardware_name = extractHardwareName([raw_version, raw_hub_data]);

  if (hub_model === "C-5") {
    warnings.push(
      "C-5 detected: prefer HUBITAT_DEVICE_STORE=polling and smaller list_devices pages. On-hub MCP rule engines are not recommended."
    );
  }

  return {
    firmware,
    hub_model,
    hardware_name,
    raw_version,
    raw_hub_data,
    warnings,
    compatibility: recommendedDefaults(hub_model),
  };
}
