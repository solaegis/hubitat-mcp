/**
 * Optional bridge to an on-hub Streamable HTTP MCP server
 * (e.g. kingpanther Hubitat-local-MCP-server) for rule CRUD.
 */

import { HTTP_TIMEOUT_MS } from "../constants.js";
import { HubitatApiError } from "../utils/errors.js";

export interface OnHubMcpToolCallResult {
  content?: Array<{ type?: string; text?: string }>;
  structuredContent?: unknown;
  isError?: boolean;
  [key: string]: unknown;
}

/**
 * Minimal JSON-RPC client for Streamable HTTP MCP endpoints.
 * Compatible with Hubitat cloud/local MCP app URLs that speak MCP over HTTP.
 */
export class OnHubMcpClient {
  constructor(private readonly url: string) {}

  async healthCheck(): Promise<{ ok: boolean; detail: string }> {
    try {
      const res = await this.rpc("initialize", {
        protocolVersion: "2024-11-05",
        capabilities: {},
        clientInfo: { name: "solaegis-hubitat-mcp-bridge", version: "0.1.0" },
      });
      return { ok: true, detail: JSON.stringify(res).slice(0, 200) };
    } catch (err) {
      return {
        ok: false,
        detail: err instanceof Error ? err.message : String(err),
      };
    }
  }

  async listTools(): Promise<unknown> {
    return this.rpc("tools/list", {});
  }

  async callTool(name: string, args: Record<string, unknown> = {}): Promise<OnHubMcpToolCallResult> {
    const result = await this.rpc("tools/call", { name, arguments: args });
    return result as OnHubMcpToolCallResult;
  }

  private async rpc(method: string, params: Record<string, unknown>): Promise<unknown> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), HTTP_TIMEOUT_MS);
    try {
      const res = await fetch(this.url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: Date.now(),
          method,
          params,
        }),
        signal: controller.signal,
      });
      const text = await res.text();
      if (!res.ok) {
        throw new HubitatApiError(
          `On-hub MCP HTTP ${res.status}: ${text.slice(0, 300)}`,
          res.status,
          this.url
        );
      }
      // Some servers return SSE; try JSON first
      try {
        const json = JSON.parse(text) as {
          result?: unknown;
          error?: { message?: string; code?: number };
        };
        if (json.error) {
          throw new HubitatApiError(
            json.error.message ?? JSON.stringify(json.error),
            json.error.code,
            this.url
          );
        }
        return json.result ?? json;
      } catch (err) {
        if (err instanceof HubitatApiError) throw err;
        // SSE fallback: take last data: line
        const dataLines = text
          .split("\n")
          .filter((l) => l.startsWith("data:"))
          .map((l) => l.slice(5).trim());
        if (dataLines.length) {
          const last = JSON.parse(dataLines[dataLines.length - 1]!) as {
            result?: unknown;
            error?: { message?: string };
          };
          if (last.error) {
            throw new HubitatApiError(last.error.message ?? "on-hub MCP error", undefined, this.url);
          }
          return last.result ?? last;
        }
        throw new HubitatApiError(
          `On-hub MCP returned non-JSON response: ${text.slice(0, 200)}`,
          res.status,
          this.url
        );
      }
    } catch (err) {
      if (err instanceof HubitatApiError) throw err;
      if (err instanceof Error && err.name === "AbortError") {
        throw new HubitatApiError("On-hub MCP request timed out", undefined, this.url);
      }
      throw new HubitatApiError(
        err instanceof Error ? err.message : String(err),
        undefined,
        this.url
      );
    } finally {
      clearTimeout(timer);
    }
  }
}
