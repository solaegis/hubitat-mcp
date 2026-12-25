import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { MakerApiClient } from "../services/maker-client.js";
import type { DeviceStore } from "../services/device-store.js";
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from "../constants.js";
import { createErrorResponse, createToolResponse } from "../utils/response.js";
import { handleApiError } from "../utils/errors.js";
import { buildSetColorPayload } from "../utils/response.js";
import { isLikelyVirtualDevice } from "../services/capability-index.js";
import type { HubVariableService } from "../services/hub-variables.js";
import type { AdminRouteClient } from "../services/admin-client.js";
import { fetchHubInfo } from "../services/hub-info.js";
import type { HubitatConfig } from "../config.js";

export interface ToolContext {
  store: DeviceStore;
  maker: MakerApiClient;
  hubVariables?: HubVariableService;
  admin?: AdminRouteClient;
  enableAdmin: boolean;
  config: HubitatConfig;
}

export function registerCoreTools(server: McpServer, ctx: ToolContext): void {
  server.registerTool(
    "hubitat_list_devices",
    {
      title: "List Hubitat devices",
      description:
        "List devices authorized in Maker API. Returns id, name, label, room, and capabilities summary.\n\n" +
        "Use when: discovering devices or finding an ID before send_command.\n" +
        "Do NOT use when: you already know the device ID (use hubitat_get_device).\n" +
        "Pagination: Hubitat Cloud has a ~128KB response limit — use limit/offset for large hubs. " +
        "On C-5 prefer limit≤15. Set detailed=true for attributes (slower on 50+ devices).\n" +
        "Note: Rule Machine rules cannot be listed — only devices Maker API can see.",
      inputSchema: {
        query: z
          .string()
          .max(200)
          .optional()
          .describe("Optional case-insensitive filter on name, label, type, or room"),
        limit: z
          .number()
          .int()
          .min(1)
          .max(MAX_PAGE_SIZE)
          .default(DEFAULT_PAGE_SIZE)
          .describe("Max results to return (prefer ≤15 on C-5)"),
        offset: z.number().int().min(0).default(0).describe("Results to skip"),
        detailed: z
          .boolean()
          .default(false)
          .describe("If true, include current attributes per device (heavier)"),
      },
      outputSchema: {
        total: z.number(),
        devices: z.array(z.record(z.unknown())),
        has_more: z.boolean(),
        next_offset: z.number().optional(),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ query, limit, offset, detailed }) => {
      try {
        let devices = await ctx.store.getAll();
        if (query) {
          const q = query.toLowerCase();
          devices = devices.filter((d) =>
            [d.name, d.label, d.type, d.room, ...(d.capabilities ?? [])]
              .filter(Boolean)
              .some((s) => String(s).toLowerCase().includes(q))
          );
        }
        const total = devices.length;
        const page = devices.slice(offset, offset + limit);
        let detailedPage: Array<Record<string, unknown>> = page as unknown as Array<
          Record<string, unknown>
        >;
        if (detailed) {
          detailedPage = await Promise.all(
            page.map(async (d) => {
              try {
                const full = await ctx.store.get(d.id);
                const { raw: _r, commands: _c, ...rest } = full;
                return rest as unknown as Record<string, unknown>;
              } catch {
                return d as unknown as Record<string, unknown>;
              }
            })
          );
        }
        const has_more = offset + page.length < total;
        const output = {
          total,
          devices: detailedPage,
          has_more,
          ...(has_more ? { next_offset: offset + page.length } : {}),
        };
        return createToolResponse(
          output,
          `Found ${total} device(s)${query ? ` matching "${query}"` : ""}; showing ${page.length} (offset ${offset})${detailed ? " with details" : ""}.`
        );
      } catch (err) {
        return createErrorResponse(handleApiError(err));
      }
    }
  );

  server.registerTool(
    "hubitat_get_device",
    {
      title: "Get Hubitat device",
      description:
        "Get a single device's details and current attributes from Maker API.\n\n" +
        "Use when: you need current state (switch, level, battery, etc.).\n" +
        "Do NOT use when: you only need the list of IDs (use hubitat_list_devices).",
      inputSchema: {
        device_id: z.string().min(1).describe("Maker API device ID"),
      },
      outputSchema: {
        id: z.string(),
        name: z.string(),
        label: z.string(),
        type: z.string().optional(),
        room: z.string().optional(),
        capabilities: z.array(z.string()).optional(),
        attributes: z.array(
          z.object({
            name: z.string(),
            currentValue: z.unknown(),
            dataType: z.string().optional(),
          })
        ),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ device_id }) => {
      try {
        const device = await ctx.store.get(device_id);
        const { raw: _raw, commands: _cmds, ...rest } = device;
        return createToolResponse(rest, `${rest.label || rest.name} (${rest.id})`);
      } catch (err) {
        return createErrorResponse(handleApiError(err));
      }
    }
  );

  server.registerTool(
    "hubitat_get_device_commands",
    {
      title: "Get device commands",
      description:
        "List commands available for a device via Maker API. Prefer this over guessing command names.\n\n" +
        "Use when: before hubitat_send_command to confirm the command exists.\n" +
        "Do NOT use when: sending a known simple Switch on/off.",
      inputSchema: {
        device_id: z.string().min(1).describe("Maker API device ID"),
      },
      outputSchema: {
        device_id: z.string(),
        commands: z.array(
          z.object({
            command: z.string(),
            type: z.union([z.array(z.string()), z.string()]).optional(),
          })
        ),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ device_id }) => {
      try {
        const commands = await ctx.maker.getDeviceCommands(device_id);
        return createToolResponse(
          { device_id, commands },
          `Device ${device_id} supports ${commands.length} command(s): ${commands.map((c) => c.command).join(", ") || "(none)"}`
        );
      } catch (err) {
        return createErrorResponse(handleApiError(err));
      }
    }
  );

  server.registerTool(
    "hubitat_send_command",
    {
      title: "Send device command",
      description:
        "Send a generic Maker API command to a device: /devices/{id}/{command}[/{value}].\n\n" +
        "Use when: turning devices on/off, setLevel, lock, etc.\n" +
        "Do NOT use when: setting color from hex — use hubitat_set_color instead.\n" +
        "Validates the command exists via /commands before sending.",
      inputSchema: {
        device_id: z.string().min(1).describe("Maker API device ID"),
        command: z.string().min(1).describe("Command name, e.g. on, off, setLevel"),
        value: z
          .string()
          .optional()
          .describe("Optional secondary value (already path-safe or simple number/string)"),
      },
      outputSchema: {
        device_id: z.string(),
        command: z.string(),
        value: z.string().optional(),
        device: z.record(z.unknown()).optional(),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    async ({ device_id, command, value }) => {
      try {
        const commands = await ctx.maker.getDeviceCommands(device_id);
        const allowed = new Set(commands.map((c) => c.command));
        if (allowed.size > 0 && !allowed.has(command)) {
          return createErrorResponse(
            `Error: Command "${command}" is not listed for device ${device_id}. Available: ${[...allowed].join(", ") || "(none)"}`
          );
        }
        const encodedValue =
          value === undefined ? undefined : encodeURIComponent(value);
        const device = await ctx.maker.sendCommand(device_id, command, encodedValue);
        ctx.store.invalidate(device_id);
        const { raw: _r, ...rest } = device;
        return createToolResponse(
          {
            device_id,
            command,
            ...(value !== undefined ? { value } : {}),
            device: rest as unknown as Record<string, unknown>,
          },
          `Sent ${command}${value !== undefined ? `/${value}` : ""} to ${rest.label || rest.name} (${device_id}).`
        );
      } catch (err) {
        return createErrorResponse(handleApiError(err));
      }
    }
  );

  server.registerTool(
    "hubitat_get_attribute",
    {
      title: "Get device attribute",
      description:
        "Get a single attribute value via Maker API /devices/{id}/attribute/{name} (firmware 2.3.8+).\n\n" +
        "Use when: you only need one attribute (temperature, switch, battery).\n" +
        "Do NOT use when: you need the full device snapshot (use hubitat_get_device).",
      inputSchema: {
        device_id: z.string().min(1).describe("Maker API device ID"),
        attribute: z.string().min(1).describe("Attribute name, e.g. temperature, switch"),
      },
      outputSchema: {
        device_id: z.string(),
        attribute: z.string(),
        value: z.unknown(),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ device_id, attribute }) => {
      try {
        const value = await ctx.maker.getAttribute(device_id, attribute);
        return createToolResponse(
          { device_id, attribute, value },
          `${attribute}=${typeof value === "object" ? JSON.stringify(value) : String(value)} on device ${device_id}`
        );
      } catch (err) {
        return createErrorResponse(handleApiError(err));
      }
    }
  );

  server.registerTool(
    "hubitat_get_device_events",
    {
      title: "Get device events",
      description:
        "Recent events for a device via Maker API /devices/{id}/events.\n\n" +
        "Use when: debugging state changes or checking last activity.\n" +
        "Do NOT use when: you only need current attributes (use hubitat_get_device).",
      inputSchema: {
        device_id: z.string().min(1).describe("Maker API device ID"),
      },
      outputSchema: {
        device_id: z.string(),
        events: z.unknown(),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ device_id }) => {
      try {
        const events = await ctx.maker.getDeviceEvents(device_id);
        const count = Array.isArray(events) ? events.length : 1;
        return createToolResponse(
          { device_id, events },
          `Device ${device_id}: ${count} recent event(s).`
        );
      } catch (err) {
        return createErrorResponse(handleApiError(err));
      }
    }
  );

  server.registerTool(
    "hubitat_set_color",
    {
      title: "Set device color (hex)",
      description:
        "Set a ColorControl device color from a hex string. Builds the URL-encoded JSON map Maker API expects " +
        "(including Hubitat's hex extension). Nobody constructs this by hand correctly.\n\n" +
        "Use when: setting bulb color from #RRGGBB or RRGGBB.\n" +
        "Do NOT use when: only changing level or on/off.",
      inputSchema: {
        device_id: z.string().min(1).describe("Maker API device ID"),
        hex: z
          .string()
          .min(6)
          .max(7)
          .describe("Hex color, e.g. FF00AA or #FF00AA"),
      },
      outputSchema: {
        device_id: z.string(),
        hex: z.string(),
        device: z.record(z.unknown()).optional(),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ device_id, hex }) => {
      try {
        const payload = buildSetColorPayload(hex);
        const device = await ctx.maker.sendCommand(device_id, "setColor", payload);
        ctx.store.invalidate(device_id);
        const { raw: _r, ...rest } = device;
        const cleaned = hex.replace(/^#/, "").toUpperCase();
        return createToolResponse(
          {
            device_id,
            hex: cleaned,
            device: rest as unknown as Record<string, unknown>,
          },
          `Set color #${cleaned} on ${rest.label || rest.name} (${device_id}).`
        );
      } catch (err) {
        return createErrorResponse(handleApiError(err));
      }
    }
  );
}

export function registerHubVariableTools(server: McpServer, ctx: ToolContext): void {
  if (!ctx.hubVariables) return;

  server.registerTool(
    "hubitat_list_virtual_devices",
    {
      title: "List virtual devices",
      description:
        "List devices that look like virtual switches/buttons (Rule Machine levers). " +
        "Rule Machine has no API — flip a virtual switch or set a hub variable to trigger rules.\n\n" +
        "Use when: finding a virtual switch to drive Rule Machine.\n" +
        "Do NOT use when: controlling physical devices (use hubitat_list_devices).",
      inputSchema: {
        query: z.string().max(200).optional().describe("Optional filter"),
        limit: z.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
        offset: z.number().int().min(0).default(0),
      },
      outputSchema: {
        total: z.number(),
        devices: z.array(
          z.object({
            id: z.string(),
            name: z.string(),
            label: z.string(),
            type: z.string().optional(),
          })
        ),
        has_more: z.boolean(),
        next_offset: z.number().optional(),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ query, limit, offset }) => {
      try {
        let devices = (await ctx.store.getAll()).filter(isLikelyVirtualDevice);
        if (query) {
          const q = query.toLowerCase();
          devices = devices.filter((d) =>
            [d.name, d.label, d.type].some((s) => s?.toLowerCase().includes(q))
          );
        }
        const total = devices.length;
        const page = devices.slice(offset, offset + limit);
        const has_more = offset + page.length < total;
        const output = {
          total,
          devices: page.map(({ id, name, label, type }) => ({ id, name, label, type })),
          has_more,
          ...(has_more ? { next_offset: offset + page.length } : {}),
        };
        return createToolResponse(output, `${total} virtual-looking device(s).`);
      } catch (err) {
        return createErrorResponse(handleApiError(err));
      }
    }
  );

  server.registerTool(
    "hubitat_list_hub_variables",
    {
      title: "List hub variables",
      description:
        "List Hubitat hub variables (admin routes; firmware-sensitive). " +
        "Hub variables are Rule Machine levers alongside virtual switches.\n\n" +
        "Use when: discovering variable names before get/set.\n" +
        "Do NOT use when: you already know the variable name (use hubitat_get_hub_variable).",
      inputSchema: {},
      outputSchema: {
        variables: z.array(
          z.object({
            name: z.string(),
            value: z.string(),
            type: z.string().optional(),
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
        const variables = await ctx.hubVariables!.list();
        return createToolResponse(
          { variables, total: variables.length },
          `${variables.length} hub variable(s).`
        );
      } catch (err) {
        return createErrorResponse(handleApiError(err));
      }
    }
  );

  server.registerTool(
    "hubitat_get_hub_variable",
    {
      title: "Get hub variable",
      description:
        "Read a Hubitat hub variable (admin route; firmware-sensitive). " +
        "Hub variables are one of two Rule Machine levers (with virtual switches).\n\n" +
        "Use when: reading a variable that rules subscribe to.\n" +
        "Do NOT use when: controlling a device attribute (use hubitat_get_device).",
      inputSchema: {
        name: z.string().min(1).describe("Hub variable name"),
      },
      outputSchema: {
        name: z.string(),
        value: z.string(),
        type: z.string().optional(),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ name }) => {
      try {
        const v = await ctx.hubVariables!.get(name);
        return createToolResponse({ ...v }, `${v.name}=${v.value}`);
      } catch (err) {
        return createErrorResponse(handleApiError(err));
      }
    }
  );

  server.registerTool(
    "hubitat_set_hub_variable",
    {
      title: "Set hub variable",
      description:
        "Write a Hubitat hub variable (admin route; firmware-sensitive). " +
        "Triggers Rule Machine subscriptions on that variable.\n\n" +
        "Use when: automating Rule Machine without a virtual switch.\n" +
        "Do NOT use when: sending a device command (use hubitat_send_command).",
      inputSchema: {
        name: z.string().min(1).describe("Hub variable name"),
        value: z.string().describe("New value"),
      },
      outputSchema: {
        name: z.string(),
        value: z.string(),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ name, value }) => {
      try {
        const v = await ctx.hubVariables!.set(name, value);
        return createToolResponse({ ...v }, `Set hub variable ${v.name}=${v.value}`);
      } catch (err) {
        return createErrorResponse(handleApiError(err));
      }
    }
  );
}

export function registerAdminTools(server: McpServer, ctx: ToolContext): void {
  if (!ctx.enableAdmin || !ctx.admin) return;

  server.registerTool(
    "hubitat_hub_info",
    {
      title: "Hub info (admin)",
      description:
        "Hub model, firmware, device count, and C-5+ compatibility recommendations. " +
        "Uses undocumented admin routes (firmware-sensitive).\n\n" +
        "Use when: checking firmware, hub model (C-5/C-7/C-8), or recommended store settings.\n" +
        "Do NOT use when: controlling devices (Maker API tools).",
      inputSchema: {},
      outputSchema: {
        hub_model: z.string(),
        firmware: z.string().optional(),
        hardware_name: z.string().optional(),
        device_count: z.number().optional(),
        rebooting: z.unknown().optional(),
        compatibility: z.record(z.unknown()),
        warnings: z.array(z.string()),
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
      const warnings = [...info.warnings];
      let rebooting: unknown;
      let device_count: number | undefined;
      try {
        rebooting = await ctx.admin!.getJson("/hub/rebootingJson");
      } catch (err) {
        warnings.push(handleApiError(err));
      }
      try {
        device_count = (await ctx.store.getAll()).length;
      } catch (err) {
        warnings.push(handleApiError(err));
      }
      return createToolResponse({
        hub_model: info.hub_model,
        firmware: info.firmware,
        hardware_name: info.hardware_name,
        device_count,
        rebooting,
        compatibility: info.compatibility,
        warnings,
      });
    }
  );

  server.registerTool(
    "hubitat_backup_status",
    {
      title: "Backup status (admin)",
      description: "Read backup schedule/status via admin routes. Firmware-sensitive. Read-only.",
      inputSchema: {},
      outputSchema: {
        backup: z.unknown().optional(),
        status: z.unknown().optional(),
        warnings: z.array(z.string()),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async () => {
      const warnings: string[] = [];
      let backup: unknown;
      let status: unknown;
      try {
        backup = await ctx.admin!.getJson("/hub2/backup/json");
      } catch (err) {
        warnings.push(handleApiError(err));
      }
      try {
        status = await ctx.admin!.getJson("/hub/backup/statusJson");
      } catch (err) {
        warnings.push(handleApiError(err));
      }
      return createToolResponse({ backup, status, warnings });
    }
  );

  server.registerTool(
    "hubitat_list_apps",
    {
      title: "List installed apps (admin)",
      description: "List installed apps via admin JSON if available on this firmware.",
      inputSchema: {},
      outputSchema: {
        apps: z.unknown(),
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
        const apps = await ctx.admin!.getJson("/installedapp/listJson");
        return createToolResponse({ apps });
      } catch (err) {
        return createErrorResponse(handleApiError(err));
      }
    }
  );

  server.registerTool(
    "hubitat_zwave_status",
    {
      title: "Z-Wave status (admin)",
      description: "Read Z-Wave version / related admin endpoints. Firmware and hub-model sensitive.",
      inputSchema: {},
      outputSchema: {
        zwaveVersion: z.unknown().optional(),
        zipgateway: z.unknown().optional(),
        warnings: z.array(z.string()),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async () => {
      const warnings: string[] = [];
      let zwaveVersion: unknown;
      let zipgateway: unknown;
      try {
        zwaveVersion = await ctx.admin!.getJson("/hub/zwaveVersion");
      } catch (err) {
        warnings.push(handleApiError(err));
      }
      try {
        const probe = await ctx.admin!.probe("/hub/advanced/zipgatewayVersion");
        zipgateway = probe.kind === "json" ? probe.json : probe.snippet;
      } catch (err) {
        warnings.push(handleApiError(err));
      }
      return createToolResponse({ zwaveVersion, zipgateway, warnings });
    }
  );

  server.registerTool(
    "hubitat_hub_reboot",
    {
      title: "Reboot hub (admin, destructive)",
      description:
        "REBOOTS THE HUB via GET /hub/reboot. Destructive. Requires confirm=true.\n\n" +
        "Use when: user explicitly asked to reboot.\n" +
        "Do NOT use when: exploring or troubleshooting non-reboot issues.",
      inputSchema: {
        confirm: z
          .boolean()
          .describe("Must be true to actually reboot"),
      },
      outputSchema: {
        rebooted: z.boolean(),
        status: z.number().optional(),
        message: z.string(),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    async ({ confirm }) => {
      if (!confirm) {
        return createErrorResponse(
          "Error: Reboot not performed. Pass confirm=true to reboot the hub."
        );
      }
      try {
        // Three-layer safety: admin enabled (caller) + confirm + recent backup
        await ctx.admin!.assertRecentBackup();
        const res = await ctx.admin!.reboot();
        return createToolResponse({
          rebooted: res.status < 400 || res.status === 302,
          status: res.status,
          message: "Reboot request sent. Hub may be unreachable for 1–2 minutes.",
        });
      } catch (err) {
        return createErrorResponse(handleApiError(err));
      }
    }
  );
}
