#!/usr/bin/env npx tsx
/**
 * Verify Bosch device provisioning and print Maker API device ID for dashboard binding.
 *
 * Usage: task bosch-check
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

async function main(): Promise<void> {
  loadDotEnv();
  const host = process.env.HUBITAT_HOST;
  const appId = process.env.HUBITAT_APP_ID;
  const token = process.env.HUBITAT_ACCESS_TOKEN;
  if (!host || !appId || !token) {
    console.error("Set HUBITAT_HOST, HUBITAT_APP_ID, HUBITAT_ACCESS_TOKEN in .env");
    process.exit(1);
  }

  const url = `http://${host}/apps/api/${appId}/devices?access_token=${token}`;
  const res = await fetch(url);
  if (!res.ok) {
    console.error(`Maker API failed: ${res.status}`);
    process.exit(1);
  }
  const devices = (await res.json()) as Array<{
    id: string;
    label: string;
    name: string;
    type: string;
  }>;

  console.log(`Maker API: ${devices.length} authorized device(s)`);
  for (const d of devices) {
    console.log(`  ${d.id}: ${d.label} (${d.type})`);
  }

  const bosch = findBoschDevice(devices);

  if (!bosch) {
    console.log("\nBosch device: NOT FOUND (expected label: Kitchen fridge)");
    console.log("If the device exists on-hub, authorize it in Apps → Maker API.");
    console.log("Otherwise follow docs/bosch-provisioning.yaml steps 1–6.");
    process.exit(0);
  }

  console.log(`\nBosch device: id=${bosch.id} label=${bosch.label}`);
  console.log(`Set docs/dashboard-configs.yaml bosch_device_id: ${bosch.id}`);
  console.log(`Set docs/bosch-provisioning.yaml bosch_device.id: ${bosch.id}`);

  const detailUrl = `http://${host}/apps/api/${appId}/devices/${bosch.id}?access_token=${token}`;
  const detailRes = await fetch(detailUrl);
  if (detailRes.ok) {
    const detail = (await detailRes.json()) as {
      attributes?: Record<string, { value?: unknown }>;
    };
    const auth = detail.attributes?.authStatus?.value;
    const stream = detail.attributes?.streamStatus?.value;
    const api = detail.attributes?.apiRequestsToday?.value;
    console.log(`authStatus=${auth ?? "?"} streamStatus=${stream ?? "?"} apiRequestsToday=${api ?? "?"}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
