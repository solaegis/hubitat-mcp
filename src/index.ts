#!/usr/bin/env node
/**
 * Hubitat MCP server — stdio by default; optional --http :<port> for Streamable HTTP.
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { loadConfig } from "./config.js";
import { PollingDeviceStore, type DeviceStore } from "./services/device-store.js";
import { CachedDeviceStore } from "./services/cached-device-store.js";
import { MakerApiClient } from "./services/maker-client.js";
import { AdminRouteClient } from "./services/admin-client.js";
import { HubVariableService } from "./services/hub-variables.js";
import { getCapabilityIndexJson } from "./services/capability-index.js";
import {
  registerAdminTools,
  registerCoreTools,
  registerHubVariableTools,
  type ToolContext,
} from "./tools/register.js";

const PACKAGE_VERSION = "0.1.0";

function createServer(): { server: McpServer; ctx: ToolContext; close: () => void } {
  const config = loadConfig();
  const maker = new MakerApiClient(config);
  const store: DeviceStore =
    config.deviceStore === "cached"
      ? new CachedDeviceStore(config, maker)
      : new PollingDeviceStore(config, maker);

  const admin = config.enableAdmin ? new AdminRouteClient(config) : undefined;
  // Hub variables use admin routes; register when admin enabled OR always try (Phase 2 levers).
  // Plan: Phase 2 tools always available; they call admin routes and fail gracefully if unavailable.
  const hubVariables = new HubVariableService(config);

  const ctx: ToolContext = {
    store,
    maker,
    hubVariables,
    admin,
    enableAdmin: config.enableAdmin,
  };

  const server = new McpServer({
    name: "hubitat-mcp-server",
    version: PACKAGE_VERSION,
  });

  registerCoreTools(server, ctx);
  registerHubVariableTools(server, ctx);
  registerAdminTools(server, ctx);

  server.registerResource(
    "capabilities",
    "hubitat://capabilities",
    {
      title: "Hubitat capability index",
      description:
        "Static capability → common commands map. Prefer hubitat_get_device_commands for per-device truth. " +
        "Rule Machine has no API — use virtual switches or hub variables.",
      mimeType: "application/json",
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: "application/json",
          text: getCapabilityIndexJson(),
        },
      ],
    })
  );

  return {
    server,
    ctx,
    close: () => {
      void store.close?.();
    },
  };
}

function parseHttpPort(argv: string[]): number | null {
  const idx = argv.indexOf("--http");
  if (idx === -1) return null;
  const raw = argv[idx + 1] ?? process.env.PORT ?? "3000";
  const cleaned = raw.startsWith(":") ? raw.slice(1) : raw;
  const port = Number.parseInt(cleaned, 10);
  if (!Number.isFinite(port)) {
    throw new Error(`Invalid --http port: ${raw}`);
  }
  return port;
}

async function runStdio(): Promise<void> {
  const { server, close } = createServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error(`hubitat-mcp-server v${PACKAGE_VERSION} on stdio`);
  const shutdown = () => {
    close();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

async function runHttp(port: number): Promise<void> {
  type ExpressApp = {
    (): {
      use: (...args: unknown[]) => void;
      post: (path: string, handler: (req: ExpressReq, res: ExpressRes) => unknown) => void;
      get: (path: string, handler: (req: ExpressReq, res: ExpressRes) => unknown) => void;
      listen: (port: number, cb: () => void) => void;
    };
    json: () => unknown;
  };
  type ExpressReq = { body: unknown };
  type ExpressRes = {
    on: (event: string, cb: () => void) => void;
    json: (body: unknown) => void;
  };

  let expressFn: ExpressApp;
  try {
    const mod = (await import("express")) as unknown as { default?: ExpressApp } & ExpressApp;
    expressFn = mod.default ?? mod;
  } catch {
    console.error(
      "Streamable HTTP requires the express package. Install with: npm install express"
    );
    process.exit(1);
  }

  const app = expressFn();
  app.use(expressFn.json());

  app.post("/mcp", async (req: ExpressReq, res: ExpressRes) => {
    const { server, close } = createServer();
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    res.on("close", () => {
      void transport.close();
      close();
    });
    await server.connect(transport);
    await transport.handleRequest(req as never, res as never, req.body);
  });

  app.get("/health", (_req: ExpressReq, res: ExpressRes) => {
    res.json({ ok: true, name: "hubitat-mcp-server", version: PACKAGE_VERSION });
  });

  app.listen(port, () => {
    console.error(`hubitat-mcp-server v${PACKAGE_VERSION} Streamable HTTP on :${port}/mcp`);
  });
}

async function main(): Promise<void> {
  const httpPort = parseHttpPort(process.argv.slice(2));
  if (httpPort !== null) {
    await runHttp(httpPort);
  } else {
    await runStdio();
  }
}

main().catch((err) => {
  console.error("Fatal:", err instanceof Error ? err.message : err);
  process.exit(1);
});
