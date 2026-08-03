/**
 * Undocumented local admin routes — firmware-sensitive.
 * Only used when HUBITAT_ENABLE_ADMIN=true.
 */

import { adminBaseUrl, type HubitatConfig } from "../config.js";
import { HTTP_TIMEOUT_MS } from "../constants.js";
import { HubitatApiError } from "../utils/errors.js";

export interface AdminProbeResult {
  path: string;
  status: number;
  contentType: string;
  kind: "json" | "html" | "text" | "error" | "empty";
  snippet?: string;
  json?: unknown;
}

export class AdminRouteClient {
  private readonly base: string;

  constructor(private readonly config: HubitatConfig) {
    this.base = adminBaseUrl(config);
  }

  async request(
    path: string,
    method: "GET" | "POST" = "GET"
  ): Promise<{ status: number; contentType: string; body: string }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), HTTP_TIMEOUT_MS);
    try {
      const res = await fetch(`${this.base}${path}`, {
        method,
        headers: { Accept: "application/json, text/html, */*" },
        signal: controller.signal,
        redirect: "manual",
      });
      const contentType = res.headers.get("content-type") ?? "";
      const body = await res.text();
      return { status: res.status, contentType, body };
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
}
