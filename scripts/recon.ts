#!/usr/bin/env npx tsx
/**
 * Phase 0 recon — probe Maker API, EventSocket, and admin routes on your hub.
 * Writes docs/recon-{firmware}.yaml (or docs/recon-unknown.yaml if version unknown).
 *
 * Usage: task recon  (or: npx tsx scripts/recon.ts with env from .env)
 */

import { writeFileSync, mkdirSync, existsSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import WebSocket from "ws";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, "..");

function loadDotEnv(): void {
  const envPath = join(root, ".env");
  if (!existsSync(envPath)) return;
  for (const line of readFileSync(envPath, "utf8").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = val;
  }
}

const ADMIN_ROUTES = [
  "/hub/version",
  "/hub/rebootingJson",
  "/hub/backup/statusJson",
  "/hub2/backup/json",
  "/hub2/localBackups",
  "/hub/zwaveVersion",
  "/hub/advanced/zipgatewayVersion",
  "/hub/zwaveTopology",
  "/hub/zwaveRepair2Status",
  "/installedapp/listJson",
  "/device/list/data",
  "/hub2/hubVariables",
  "/hub/hubVariables",
];

interface ProbeResult {
  path: string;
  status: number;
  content_type: string;
  kind: string;
  bytes: number;
  note?: string;
}

async function probe(host: string, path: string): Promise<ProbeResult> {
  try {
    const res = await fetch(`http://${host}${path}`, {
      headers: { Accept: "application/json, text/html, */*" },
      signal: AbortSignal.timeout(10_000),
      redirect: "manual",
    });
    const body = await res.text();
    const ct = res.headers.get("content-type") ?? "";
    let kind = "text";
    if (!body.trim()) kind = "empty";
    else if (ct.includes("json") || body.trim().startsWith("{") || body.trim().startsWith("["))
      kind = "json";
    else if (ct.includes("html") || body.trim().startsWith("<")) kind = "html";
    return {
      path,
      status: res.status,
      content_type: ct,
      kind,
      bytes: body.length,
      note: body.trim().slice(0, 120).replace(/\n/g, " "),
    };
  } catch (err) {
    return {
      path,
      status: 0,
      content_type: "",
      kind: "error",
      bytes: 0,
      note: err instanceof Error ? err.message : String(err),
    };
  }
}

async function sampleEventSocket(host: string, ms = 5000): Promise<{ ok: boolean; samples: unknown[]; error?: string }> {
  return new Promise((resolve) => {
    const samples: unknown[] = [];
    let settled = false;
    const finish = (result: { ok: boolean; samples: unknown[]; error?: string }) => {
      if (settled) return;
      settled = true;
      try {
        ws.close();
      } catch {
        /* ignore */
      }
      resolve(result);
    };
    let ws: WebSocket;
    try {
      ws = new WebSocket(`ws://${host}/eventsocket`);
    } catch (err) {
      resolve({ ok: false, samples: [], error: err instanceof Error ? err.message : String(err) });
      return;
    }
    const timer = setTimeout(() => finish({ ok: true, samples }), ms);
    ws.on("message", (data) => {
      if (samples.length >= 5) return;
      try {
        samples.push(JSON.parse(data.toString("utf8")));
      } catch {
        samples.push(data.toString("utf8").slice(0, 200));
      }
      if (samples.length >= 5) {
        clearTimeout(timer);
        finish({ ok: true, samples });
      }
    });
    ws.on("error", (err) => {
      clearTimeout(timer);
      finish({ ok: false, samples, error: err.message });
    });
    ws.on("open", () => {
      /* wait for events */
    });
  });
}

function yamlEscape(s: string): string {
  if (/[:#\n"'{}[\],&*?|>!%@`]/.test(s) || s === "") {
    return JSON.stringify(s);
  }
  return s;
}

function toYaml(obj: Record<string, unknown>, indent = 0): string {
  const pad = "  ".repeat(indent);
  const lines: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    if (v === null || v === undefined) {
      lines.push(`${pad}${k}: null`);
    } else if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") {
      lines.push(`${pad}${k}: ${typeof v === "string" ? yamlEscape(v) : v}`);
    } else if (Array.isArray(v)) {
      if (v.length === 0) {
        lines.push(`${pad}${k}: []`);
      } else if (typeof v[0] === "object" && v[0] !== null) {
        lines.push(`${pad}${k}:`);
        for (const item of v) {
          const entries = Object.entries(item as Record<string, unknown>);
          entries.forEach(([ik, iv], i) => {
            const prefix = i === 0 ? "- " : "  ";
            if (typeof iv === "string" || typeof iv === "number" || typeof iv === "boolean") {
              lines.push(`${pad}  ${prefix}${ik}: ${typeof iv === "string" ? yamlEscape(String(iv)) : iv}`);
            } else {
              lines.push(`${pad}  ${prefix}${ik}: ${JSON.stringify(iv)}`);
            }
          });
        }
      } else {
        lines.push(`${pad}${k}:`);
        for (const item of v) {
          lines.push(`${pad}  - ${typeof item === "string" ? yamlEscape(item) : JSON.stringify(item)}`);
        }
      }
    } else if (typeof v === "object") {
      lines.push(`${pad}${k}:`);
      lines.push(toYaml(v as Record<string, unknown>, indent + 1));
    }
  }
  return lines.join("\n");
}

async function main(): Promise<void> {
  loadDotEnv();
  const host = process.env.HUBITAT_HOST?.replace(/\/$/, "");
  const appId = process.env.HUBITAT_APP_ID;
  const token = process.env.HUBITAT_ACCESS_TOKEN;

  if (!host || !appId || !token) {
    console.error(
      "Missing HUBITAT_HOST / HUBITAT_APP_ID / HUBITAT_ACCESS_TOKEN.\n" +
        "Copy .env.example to .env, fill credentials, then re-run: task recon"
    );
    // Write a template so the docs path exists for the steel thread.
    mkdirSync(join(root, "docs"), { recursive: true });
    const template = {
      generated_at: new Date().toISOString(),
      status: "pending_credentials",
      note: "Run task recon after configuring .env",
      maker_api: { probed: false },
      eventsocket: { probed: false },
      admin_routes: [],
      hub_security_expected: "disabled",
    };
    writeFileSync(join(root, "docs", "recon-pending.yaml"), toYaml(template) + "\n");
    console.error("Wrote docs/recon-pending.yaml (credentials required for live probe).");
    process.exit(2);
  }

  console.error(`Probing hub at ${host}…`);

  const versionProbe = await probe(host, "/hub/version");
  let firmware = "unknown";
  if (versionProbe.kind === "json" && versionProbe.note) {
    try {
      const v = JSON.parse(versionProbe.note.includes("{") ? versionProbe.note : "{}");
      // full body needed — re-fetch
    } catch {
      /* ignore */
    }
  }
  const versionFull = await probe(host, "/hub/version");
  if (versionFull.kind === "json") {
    try {
      const res = await fetch(`http://${host}/hub/version`);
      const j = (await res.json()) as Record<string, unknown>;
      firmware = String(j.version ?? j.firmwareVersion ?? j.hubVersion ?? "unknown").replace(
        /[^\w.\-]+/g,
        "_"
      );
    } catch {
      firmware = "unknown";
    }
  }

  // Maker API
  const makerUrl = `http://${host}/apps/api/${appId}/devices/all?access_token=${encodeURIComponent(token)}`;
  let maker: Record<string, unknown> = { probed: false };
  try {
    const res = await fetch(makerUrl, { signal: AbortSignal.timeout(30_000) });
    const text = await res.text();
    let count = 0;
    try {
      const data = JSON.parse(text) as unknown;
      count = Array.isArray(data) ? data.length : 1;
    } catch {
      /* ignore */
    }
    maker = {
      probed: true,
      status: res.status,
      device_count: count,
      response_bytes: text.length,
      ok: res.ok,
    };
    console.error(`Maker API: HTTP ${res.status}, ${count} devices, ${text.length} bytes`);
  } catch (err) {
    maker = {
      probed: true,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }

  console.error("Sampling eventsocket (5s)…");
  const eventsocket = await sampleEventSocket(host, 5000);
  console.error(
    `EventSocket: ${eventsocket.ok ? "ok" : "fail"} (${eventsocket.samples.length} samples)`
  );

  console.error("Probing admin routes…");
  const admin_routes: ProbeResult[] = [];
  for (const path of ADMIN_ROUTES) {
    const r = await probe(host, path);
    admin_routes.push(r);
    console.error(`  ${r.status}\t${r.kind}\t${path}`);
  }

  const doc = {
    generated_at: new Date().toISOString(),
    status: "ok",
    hub_host: host,
    firmware,
    hub_security_expected: "disabled",
    maker_api: maker,
    eventsocket: {
      ok: eventsocket.ok,
      sample_count: eventsocket.samples.length,
      error: eventsocket.error ?? null,
      samples: eventsocket.samples.slice(0, 3),
    },
    admin_routes,
    notes: [
      "Admin routes are undocumented and break across firmware updates.",
      "Gate admin tools with HUBITAT_ENABLE_ADMIN=true.",
      "Rule Machine has no API — use virtual switches / hub variables.",
    ],
  };

  mkdirSync(join(root, "docs"), { recursive: true });
  const outPath = join(root, "docs", `recon-${firmware}.yaml`);
  writeFileSync(outPath, toYaml(doc) + "\n");
  console.error(`Wrote ${outPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
