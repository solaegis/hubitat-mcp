/**
 * Optional gateway that proxies rule tools to an on-hub MCP server.
 */

import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { OnHubMcpClient } from "../bridge/on-hub-client.js";
import { createErrorResponse, createToolResponse } from "../utils/response.js";
import { handleApiError } from "../utils/errors.js";
import type { ToolContext } from "./register.js";

const RULE_TOOLS = [
  "list_rules",
  "get_rule",
  "create_rule",
  "update_rule",
  "delete_rule",
] as const;

/** Map friendly names to common on-hub tool names. */
const TOOL_ALIASES: Record<(typeof RULE_TOOLS)[number], string[]> = {
  list_rules: ["list_rules", "hubitat_list_rules"],
  get_rule: ["get_rule", "hubitat_get_rule"],
  create_rule: ["create_rule", "hubitat_create_rule"],
  update_rule: ["update_rule", "hubitat_update_rule"],
  delete_rule: ["delete_rule", "hubitat_delete_rule"],
};

export function registerRulesBridge(server: McpServer, ctx: ToolContext): void {
  if (!ctx.config.onHubMcpUrl) return;

  const client = new OnHubMcpClient(ctx.config.onHubMcpUrl);

  server.registerTool(
    "hubitat_manage_rules",
    {
      title: "Rules gateway (on-hub MCP bridge)",
      description:
        "Proxy rule tools to an on-hub MCP server (e.g. kingpanther). " +
        "Requires HUBITAT_ONHUB_MCP_URL. Not recommended on C-5. " +
        `Tools: ${RULE_TOOLS.join(", ")}. Call with no args to list.`,
      inputSchema: {
        tool: z.enum(RULE_TOOLS).optional().describe("Rule sub-tool"),
        args: z.record(z.unknown()).optional().describe("Arguments for the on-hub tool"),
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
          {
            tools: RULE_TOOLS.map((name) => ({
              name,
              aliases: TOOL_ALIASES[name],
            })),
            bridge_url_configured: true,
            note: "Requires a separately installed on-hub MCP app. Not recommended on C-5.",
          },
          "hubitat_manage_rules: pass tool=<name> and args={...}"
        );
      }
      try {
        const health = await client.healthCheck();
        if (!health.ok) {
          return createErrorResponse(
            `Error: On-hub MCP unreachable (${health.detail}). ` +
              "Check HUBITAT_ONHUB_MCP_URL, hub LAN reachability, and that the on-hub MCP app is installed. " +
              "C-5 hubs should prefer virtual switches / hub variables instead."
          );
        }
        const aliases = TOOL_ALIASES[tool];
        let lastErr: unknown;
        for (const name of aliases) {
          try {
            const result = await client.callTool(name, (args ?? {}) as Record<string, unknown>);
            return createToolResponse(
              { tool: name, result },
              `On-hub MCP ${name} completed.`
            );
          } catch (err) {
            lastErr = err;
          }
        }
        return createErrorResponse(handleApiError(lastErr));
      } catch (err) {
        return createErrorResponse(handleApiError(err));
      }
    }
  );
}
