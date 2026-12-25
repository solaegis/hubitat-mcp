/**
 * System / location tools: modes, HSM, rooms, device health, diagnostics.
 * Admin routes are firmware-sensitive; failures return actionable errors.
 */

import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { AdminRouteClient } from "../services/admin-client.js";
import { fetchHubInfo } from "../services/hub-info.js";
import { createErrorResponse, createToolResponse } from "../utils/response.js";
import { handleApiError } from "../utils/errors.js";
import type { ToolContext } from "./register.js";

function adminClient(ctx: ToolContext): AdminRouteClient {
  return ctx.admin ?? new AdminRouteClient(ctx.config);
}

export function registerSystemTools(server: McpServer, ctx: ToolContext): void {
  server.registerTool(
    "hubitat_get_modes",
    {
      title: "List location modes",
      description:
        "List Hubitat location modes via Maker API /modes (includes active flag).\n\n" +
        "Use when: discovering mode names/IDs before set_mode.\n" +
        "Do NOT use when: controlling devices.",
      inputSchema: {},
      outputSchema: {
        modes: z.array(
          z.object({
            id: z.string(),
            name: z.string(),
            active: z.boolean().optional(),
          })
        ),
        active: z.string().optional(),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async () => {
      try {
        const modes = await ctx.maker.listModes();
        const active = modes.find((m) => m.active)?.name;
        return createToolResponse(
          { modes, ...(active ? { active } : {}) },
          `${modes.length} mode(s): ${modes.map((m) => (m.active ? `${m.name}*` : m.name)).join(", ")}`
        );
      } catch (err) {
        return createErrorResponse(handleApiError(err));
      }
    }
  );

  server.registerTool(
    "hubitat_set_mode",
    {
      title: "Set location mode",
      description:
        "Change Hubitat location mode via Maker API. Requires confirm=true.\n\n" +
        "Use when: user explicitly asked to change mode (Day/Evening/Night/Away).\n" +
        "Do NOT use when: exploring available modes (use hubitat_get_modes).",
      inputSchema: {
        mode: z.string().min(1).describe("Mode name or ID"),
        confirm: z.boolean().describe("Must be true to apply"),
      },
      outputSchema: {
        mode: z.string(),
        id: z.string().optional(),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ mode, confirm }) => {
      if (!confirm) {
        return createErrorResponse(
          "Error: Mode not changed. Pass confirm=true to set the mode."
        );
      }
      try {
        const result = await ctx.maker.setMode(mode);
        return createToolResponse(
          { mode: result.mode, id: result.id },
          `Set mode to ${result.mode} (id ${result.id}).`
        );
      } catch (err) {
        return createErrorResponse(handleApiError(err));
      }
    }
  );

  server.registerTool(
    "hubitat_get_hsm",
    {
      title: "Get HSM status",
      description:
        "Get Hubitat Safety Monitor arm status via Maker API /hsm. " +
        "Returns hsm=null if HSM is not configured on the hub.\n\n" +
        "Use when: checking if the house is armed.\n" +
        "Do NOT use when: changing arm state (use hubitat_set_hsm).",
      inputSchema: {},
      outputSchema: {
        hsm: z.unknown(),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async () => {
      try {
        const hsm = await ctx.maker.getHsmStatus();
        return createToolResponse({ hsm }, "HSM status retrieved.");
      } catch (err) {
        return createErrorResponse(handleApiError(err));
      }
    }
  );

  server.registerTool(
    "hubitat_set_hsm",
    {
      title: "Set HSM arm state",
      description:
        "Change Hubitat Safety Monitor via Maker API /hsm/{command}. Requires confirm=true. " +
        "Commands: armAway, armHome, armNight, disarm (must be configured in HSM).\n\n" +
        "Use when: user explicitly asked to arm/disarm.\n" +
        "Do NOT use when: only reading status.",
      inputSchema: {
        arm_state: z
          .string()
          .min(1)
          .describe("Arm state, e.g. armAway, armHome, disarm, armNight"),
        confirm: z.boolean().describe("Must be true to apply"),
      },
      outputSchema: {
        arm_state: z.string(),
        result: z.unknown().optional(),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ arm_state, confirm }) => {
      if (!confirm) {
        return createErrorResponse(
          "Error: HSM not changed. Pass confirm=true to set arm state."
        );
      }
      try {
        const result = await ctx.maker.setHsm(arm_state);
        return createToolResponse(
          result,
          `Set HSM to ${arm_state}.`
        );
      } catch (err) {
        return createErrorResponse(handleApiError(err));
      }
    }
  );

  server.registerTool(
    "hubitat_list_rooms",
    {
      title: "List rooms",
      description:
        "List Hubitat rooms (read-only) via admin JSON routes.\n\n" +
        "Use when: organizing devices by room.\n" +
        "Do NOT use when: creating/renaming rooms (not supported yet).",
      inputSchema: {},
      outputSchema: {
        rooms: z.array(
          z.object({
            id: z.string(),
            name: z.string(),
            device_count: z.number().optional(),
          })
        ),
        total: z.number(),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async () => {
      try {
        const rooms = await adminClient(ctx).listRooms();
        return createToolResponse({ rooms, total: rooms.length }, `${rooms.length} room(s).`);
      } catch (err) {
        return createErrorResponse(handleApiError(err));
      }
    }
  );

  server.registerTool(
    "hubitat_device_health_check",
    {
      title: "Device health check",
      description:
        "Find Maker API devices that look offline or have stale attributes.\n\n" +
        "Use when: troubleshooting dead sensors or missing updates.\n" +
        "Do NOT use when: you need a single device's current state.",
      inputSchema: {
        stale_hours: z
          .number()
          .min(1)
          .max(168)
          .default(24)
          .describe("Attribute age threshold in hours"),
      },
      outputSchema: {
        checked: z.number(),
        stale: z.array(z.record(z.unknown())),
        offline: z.array(z.record(z.unknown())),
        healthy: z.number(),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ stale_hours }) => {
      try {
        const devices = await ctx.store.getAll();
        const staleMs = (stale_hours ?? 24) * 3_600_000;
        const now = Date.now();
        const stale: Array<Record<string, unknown>> = [];
        const offline: Array<Record<string, unknown>> = [];
        let healthy = 0;

        for (const summary of devices) {
          try {
            const detail = await ctx.store.get(summary.id);
            const attrs = detail.attributes ?? [];
            const offlineAttr = attrs.find(
              (a) =>
                a.name === "presence" &&
                String(a.currentValue).toLowerCase() === "not present"
            );
            if (offlineAttr) {
              offline.push({
                id: detail.id,
                label: detail.label,
                reason: "presence=not present",
              });
              continue;
            }
            let newest = 0;
            for (const a of attrs) {
              if (/last|activity|update|time/i.test(a.name) && a.currentValue != null) {
                const v = a.currentValue;
                if (typeof v === "number") newest = Math.max(newest, v < 1e12 ? v * 1000 : v);
                else if (typeof v === "string") {
                  const t = Date.parse(v);
                  if (!Number.isNaN(t)) newest = Math.max(newest, t);
                }
              }
            }
            if (newest > 0 && now - newest > staleMs) {
              stale.push({
                id: detail.id,
                label: detail.label,
                last_seen_ms: newest,
                age_hours: Number(((now - newest) / 3_600_000).toFixed(1)),
              });
            } else {
              healthy += 1;
            }
          } catch {
            offline.push({ id: summary.id, label: summary.label, reason: "fetch failed" });
          }
        }

        return createToolResponse(
          {
            checked: devices.length,
            stale,
            offline,
            healthy,
          },
          `Checked ${devices.length}: ${healthy} healthy, ${stale.length} stale, ${offline.length} offline/unreachable.`
        );
      } catch (err) {
        return createErrorResponse(handleApiError(err));
      }
    }
  );

  server.registerTool(
    "hubitat_generate_diagnostics",
    {
      title: "Generate diagnostics",
      description:
        "Bundle hub model/firmware, Maker API device count, store mode, and compatibility notes for bug reports.\n\n" +
        "Use when: troubleshooting or filing an issue.\n" +
        "Do NOT use when: controlling devices.",
      inputSchema: {},
      outputSchema: {
        diagnostics: z.record(z.unknown()),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async () => {
      const info = await fetchHubInfo(ctx.config);
      let device_count: number | undefined;
      try {
        device_count = (await ctx.store.getAll()).length;
      } catch {
        device_count = undefined;
      }
      const diagnostics = {
        package: "hubitat-mcp-server",
        hub_model: info.hub_model,
        firmware: info.firmware,
        hardware_name: info.hardware_name,
        device_count,
        device_store: ctx.config.deviceStore,
        enable_admin: ctx.config.enableAdmin,
        onhub_mcp_configured: Boolean(ctx.config.onHubMcpUrl),
        compatibility: info.compatibility,
        warnings: info.warnings,
        generated_at: new Date().toISOString(),
      };
      return createToolResponse({ diagnostics }, "Diagnostics report ready.");
    }
  );
}
