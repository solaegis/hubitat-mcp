#!/usr/bin/env npx tsx
/**
 * After Bosch discovery, list dashboard tile attributes that are still empty
 * and should be removed per docs/dashboard-configs.yaml.
 *
 * Usage: task bosch-prune-tiles (or: npx tsx scripts/prune-bosch-tiles.ts)
 */

import { readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { findBoschDevice } from "./bosch-device.js";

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

function isBlank(value: unknown): boolean {
  if (value === null || value === undefined) return true;
  const s = String(value).trim();
  return s === "" || s === "null" || s === "undefined";
}

function parsePruneCandidates(yaml: string): string[] {
  const candidates: string[] = [];
  let inSection = false;
  for (const line of yaml.split("\n")) {
    if (line.startsWith("prune_candidates:")) {
      inSection = true;
      continue;
    }
    if (inSection) {
      const m = line.match(/^\s*-\s+(\w+)/);
      if (m) candidates.push(m[1]);
      else if (line.trim() && !line.startsWith(" ")) inSection = false;
    }
  }
  return candidates;
}

function parseDashboardAttributes(yaml: string): string[] {
  const attrs: string[] = [];
  for (const line of yaml.split("\n")) {
    const single = line.match(/^\s+attribute:\s+(\w+)/);
    if (single) attrs.push(single[1]);
    const multi = line.match(/^\s+attributes:\s*\[([^\]]+)\]/);
    if (multi) {
      for (const part of multi[1].split(",")) {
        const name = part.trim();
        if (name) attrs.push(name);
      }
    }
    const listItem = line.match(/^\s+-\s+(\w+)\s*$/);
    if (listItem && (line.includes("setpoint") || line.includes("door"))) {
      attrs.push(listItem[1]);
    }
  }
  return [...new Set(attrs)];
}

async function main(): Promise<void> {
  loadDotEnv();
  const host = process.env.HUBITAT_HOST;
  const appId = process.env.HUBITAT_APP_ID;
  const token = process.env.HUBITAT_ACCESS_TOKEN;
  if (!host || !appId || !token) {
    console.error("Set HUBITAT_HOST, HUBITAT_APP_ID, HUBITAT_ACCESS_TOKEN in .env");
    process.exit(1);
  }

  const configPath = join(root, "docs/dashboard-configs.yaml");
  const configYaml = readFileSync(configPath, "utf8");
  const pruneCandidates = parsePruneCandidates(configYaml);
  const dashboardAttrs = parseDashboardAttributes(configYaml);
  const checkAttrs = [...new Set([...pruneCandidates, ...dashboardAttrs])];

  const listUrl = `http://${host}/apps/api/${appId}/devices?access_token=${token}`;
  const listRes = await fetch(listUrl);
  if (!listRes.ok) {
    console.error(`Maker API device list failed: ${listRes.status}`);
    process.exit(1);
  }
  const devices = (await listRes.json()) as Array<{
    id: string;
    label: string;
    name: string;
    type: string;
  }>;

  const bosch = findBoschDevice(devices);

  if (!bosch) {
    console.log("Kitchen fridge not in Maker API yet.");
    console.log("Authorize device label 'Kitchen fridge' in Apps → Maker API, then re-run.");
    process.exit(0);
  }

  console.log(`Bosch device: id=${bosch.id} label=${bosch.label}`);

  const detailUrl = `http://${host}/apps/api/${appId}/devices/${bosch.id}?access_token=${token}`;
  const detailRes = await fetch(detailUrl);
  if (!detailRes.ok) {
    console.error(`Device detail failed: ${detailRes.status}`);
    process.exit(1);
  }
  const detail = (await detailRes.json()) as {
    attributes?: Record<string, { value?: unknown }>;
  };
  const attributes = detail.attributes ?? {};

  const populated: string[] = [];
  const empty: string[] = [];
  const missing: string[] = [];

  for (const name of checkAttrs) {
    const entry = attributes[name];
    if (!entry) {
      missing.push(name);
      continue;
    }
    if (isBlank(entry.value)) empty.push(name);
    else populated.push(name);
  }

  console.log("\n--- Remove dashboard tiles (empty after discovery) ---");
  if (empty.length === 0) console.log("  (none — all checked attributes have values)");
  else empty.forEach((a) => console.log(`  - ${a}`));

  console.log("\n--- Keep tiles (populated) ---");
  populated.slice(0, 30).forEach((a) => {
    const v = attributes[a]?.value;
    console.log(`  + ${a} = ${v}`);
  });
  if (populated.length > 30) {
    console.log(`  ... and ${populated.length - 30} more`);
  }

  if (missing.length > 0) {
    console.log("\n--- Not reported by driver (no attribute key) ---");
    missing.forEach((a) => console.log(`  ? ${a}`));
  }

  console.log(
    "\nUpdate docs/dashboard-configs.yaml bosch_device_id and docs/bosch-provisioning.yaml after binding dashboards."
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
