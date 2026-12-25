/**
 * Shared constants for the Hubitat MCP server.
 */

/** Soft character limit for tool text responses (~25K). */
export const CHARACTER_LIMIT = 25_000;

/** Default pagination page size for list tools (C-7+). */
export const DEFAULT_PAGE_SIZE = 25;

/** Smaller page size for C-5 / constrained hubs. */
export const C5_PAGE_SIZE = 15;

/** Max pagination page size. */
export const MAX_PAGE_SIZE = 200;

/** Soft TTL default for C-5 polling (ms). */
export const C5_POLL_CACHE_TTL_MS = 5_000;

/** Backup must be this recent before destructive admin writes (ms). */
export const BACKUP_MAX_AGE_MS = 24 * 60 * 60 * 1000;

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
  "/hub2/hubData",
  "/hub2/roomsList",
  "/hub/zwaveVersion",
  "/hub/advanced/zipgatewayVersion",
  "/hub/zwaveTopology",
  "/hub/zwaveRepair2Status",
  "/installedapp/listJson",
  "/device/list/data",
  "/hub2/hubVariables",
  "/hub/hubVariables",
  "/hub2/modes",
  "/room/listJson",
  "/hsm/getArmedStatus",
] as const;
