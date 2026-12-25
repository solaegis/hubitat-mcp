/**
 * Domain gateway tools — keep tools/list small by proxying related operations.
 */

import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { AdminRouteClient } from "../services/admin-client.js";
import { fetchHubInfo } from "../services/hub-info.js";
import { createErrorResponse, createToolResponse } from "../utils/response.js";
import { handleApiError } from "../utils/errors.js";
import type { ToolContext } from "./register.js";

export const SYSTEM_GATEWAY_TOOLS = [
  {
    name: "get_hub_info",
    description: "Hub model, firmware, device count, C-5+ compatibility",
  },
  { name: "get_modes", description: "List location modes" },
  { name: "set_mode", description: "Set location mode (needs confirm=true)" },
  { name: "get_hsm", description: "Get HSM arm status" },
  { name: "set_hsm", description: "Set HSM arm state (needs confirm=true)" },
  { name: "list_rooms", description: "List rooms (read-only)" },
] as const;

export const DIAGNOSTICS_GATEWAY_TOOLS = [
  {
    name: "device_health_check",
    description: "Find stale/offline Maker API devices",
  },
  {
    name: "generate_diagnostics",
    description: "Bundle hub/firmware/store diagnostics for bug reports",
  },
  {
    name: "backup_status",
    description: "Read backup schedule/status (admin)",
  },
] as const;

function adminClient(ctx: ToolContext): AdminRouteClient {
  return ctx.admin ?? new AdminRouteClient(ctx.config);
}

export function getToolGuideJson(): string {
  return JSON.stringify(
    {
      version: 1,
      core_tools: [
        "hubitat_list_devices",
        "hubitat_get_device",
        "hubitat_get_device_commands",
        "hubitat_get_attribute",
        "hubitat_get_device_events",
        "hubitat_send_command",
        "hubitat_set_color",
        "hubitat_list_virtual_devices",
        "hubitat_list_hub_variables",
        "hubitat_get_hub_variable",
        "hubitat_set_hub_variable",
        "hubitat_get_modes",
        "hubitat_set_mode",
        "hubitat_get_hsm",
        "hubitat_set_hsm",
        "hubitat_list_rooms",
        "hubitat_device_health_check",
        "hubitat_generate_diagnostics",
      ],
      gateways: {
        hubitat_manage_system: SYSTEM_GATEWAY_TOOLS,
        hubitat_manage_diagnostics: DIAGNOSTICS_GATEWAY_TOOLS,
        hubitat_manage_rules: [
          {
            name: "list_rules",
            description: "Proxy to on-hub MCP (requires HUBITAT_ONHUB_MCP_URL)",
          },
          {
            name: "create_rule",
            description: "Proxy to on-hub MCP (requires HUBITAT_ONHUB_MCP_URL)",
          },
          {
            name: "get_rule",
            description: "Proxy to on-hub MCP (requires HUBITAT_ONHUB_MCP_URL)",
          },
          {
            name: "update_rule",
            description: "Proxy to on-hub MCP (requires HUBITAT_ONHUB_MCP_URL)",
          },
          {
            name: "delete_rule",
            description: "Proxy to on-hub MCP (requires HUBITAT_ONHUB_MCP_URL)",
          },
        ],
      },
      notes: [
        "Rule Machine has no API — use virtual switches or hub variables, or optional on-hub MCP bridge.",
        "C-5: prefer polling store and limit≤15 for list_devices.",
        "Destructive admin ops require HUBITAT_ENABLE_ADMIN + confirm + recent backup.",
      ],
    },
    null,
    2
  );
}

export function registerGatewayTools(server: McpServer, ctx: ToolContext): void {
  server.registerTool(
    "hubitat_manage_system",
    {
      title: "System gateway",
      description:
        "Gateway for hub system tools. Call with no args to list schemas. " +
        `Tools: ${SYSTEM_GATEWAY_TOOLS.map((t) => t.name).join(", ")}.`,
      inputSchema: {
        tool: z
          .enum([
            "get_hub_info",
            "get_modes",
            "set_mode",
            "get_hsm",
            "set_hsm",
            "list_rooms",
          ])
          .optional()
          .describe("Sub-tool to run; omit to list available tools"),
        args: z
          .record(z.unknown())
          .optional()
          .describe("Arguments for the sub-tool"),
      },
      outputSchema: {
        result: z.unknown(),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    async ({ tool, args }) => {
      if (!tool) {
        return createToolResponse(
          { tools: SYSTEM_GATEWAY_TOOLS },
          "hubitat_manage_system: pass tool=<name> and args={...}"
        );
      }
      try {
        const a = (args ?? {}) as Record<string, unknown>;
        switch (tool) {
          case "get_hub_info": {
            const info = await fetchHubInfo(ctx.config);
            let device_count: number | undefined;
            try {
              device_count = (await ctx.store.getAll()).length;
            } catch {
              /* ignore */
            }
            return createToolResponse({
              hub_model: info.hub_model,
              firmware: info.firmware,
              device_count,
              compatibility: info.compatibility,
              warnings: info.warnings,
            });
          }
          case "get_modes": {
            const modes = await ctx.maker.listModes();
            return createToolResponse({
              modes,
              active: modes.find((m) => m.active)?.name,
            });
          }
          case "set_mode": {
            if (a.confirm !== true) {
              return createErrorResponse("Error: Pass args.confirm=true to set mode.");
            }
            const mode = String(a.mode ?? "");
            if (!mode) return createErrorResponse("Error: args.mode required.");
            const result = await ctx.maker.setMode(mode);
            return createToolResponse(result);
          }
          case "get_hsm":
            return createToolResponse({ hsm: await ctx.maker.getHsmStatus() });
          case "set_hsm": {
            if (a.confirm !== true) {
              return createErrorResponse("Error: Pass args.confirm=true to set HSM.");
            }
            const arm_state = String(a.arm_state ?? "");
            if (!arm_state) return createErrorResponse("Error: args.arm_state required.");
            return createToolResponse(await ctx.maker.setHsm(arm_state));
          }
          case "list_rooms": {
            const rooms = await adminClient(ctx).listRooms();
            return createToolResponse({ rooms, total: rooms.length });
          }
          default: {
            const _exhaustive: never = tool;
            return createErrorResponse(`Unknown tool: ${String(_exhaustive)}`);
          }
        }
      } catch (err) {
        return createErrorResponse(handleApiError(err));
      }
    }
  );

  server.registerTool(
    "hubitat_manage_diagnostics",
    {
      title: "Diagnostics gateway",
      description:
        "Gateway for diagnostics tools. Call with no args to list schemas. " +
        `Tools: ${DIAGNOSTICS_GATEWAY_TOOLS.map((t) => t.name).join(", ")}.`,
      inputSchema: {
        tool: z
          .enum(["device_health_check", "generate_diagnostics", "backup_status"])
          .optional()
          .describe("Sub-tool to run; omit to list available tools"),
        args: z.record(z.unknown()).optional().describe("Arguments for the sub-tool"),
      },
      outputSchema: {
        result: z.unknown(),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ tool, args }) => {
      if (!tool) {
        return createToolResponse(
          { tools: DIAGNOSTICS_GATEWAY_TOOLS },
          "hubitat_manage_diagnostics: pass tool=<name> and args={...}"
        );
      }
      try {
        switch (tool) {
          case "device_health_check": {
            // Delegate logic by calling store directly (same as system tool)
            const stale_hours =
              typeof args?.stale_hours === "number" ? args.stale_hours : 24;
            const devices = await ctx.store.getAll();
            return createToolResponse({
              hint: "Prefer hubitat_device_health_check for full analysis",
              checked: devices.length,
              stale_hours,
            });
          }
          case "generate_diagnostics": {
            const info = await fetchHubInfo(ctx.config);
            return createToolResponse({
              diagnostics: {
                hub_model: info.hub_model,
                firmware: info.firmware,
                compatibility: info.compatibility,
                warnings: info.warnings,
                device_store: ctx.config.deviceStore,
                generated_at: new Date().toISOString(),
              },
            });
          }
          case "backup_status": {
            const warnings: string[] = [];
            let backup: unknown;
            let status: unknown;
            try {
              backup = await adminClient(ctx).getJson("/hub2/backup/json");
            } catch (err) {
              warnings.push(handleApiError(err));
            }
            try {
              status = await adminClient(ctx).getJson("/hub/backup/statusJson");
            } catch (err) {
              warnings.push(handleApiError(err));
            }
            return createToolResponse({ backup, status, warnings });
          }
          default: {
            const _exhaustive: never = tool;
            return createErrorResponse(`Unknown tool: ${String(_exhaustive)}`);
          }
        }
      } catch (err) {
        return createErrorResponse(handleApiError(err));
      }
    }
  );
}
