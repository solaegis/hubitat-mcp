/**
 * Shared constants for the Hubitat MCP server.
 */

/** Soft character limit for tool text responses (~25K). */
export const CHARACTER_LIMIT = 25_000;

/** Default pagination page size for list tools. */
export const DEFAULT_PAGE_SIZE = 50;

/** Max pagination page size. */
export const MAX_PAGE_SIZE = 200;

/** HTTP request timeout for Maker API / admin routes (ms). */
export const HTTP_TIMEOUT_MS = 30_000;

/** EventSocket reconnect base delay (ms). */
export const EVENTSOCKET_RECONNECT_BASE_MS = 1_000;

/** EventSocket reconnect max delay (ms). */
export const EVENTSOCKET_RECONNECT_MAX_MS = 60_000;

/** Silent socket duration before full re-poll (ms). */
export const EVENTSOCKET_SILENCE_REPOLL_MS = 5 * 60_1000;

/** Admin routes probed during recon (GET). Firmware-sensitive. */
export const ADMIN_RECON_ROUTES: readonly string[] = [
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
] as const;
