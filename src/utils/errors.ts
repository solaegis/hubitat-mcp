/**
 * Error helpers — map failures to actionable MCP messages (no secrets).
 */

export class HubitatApiError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly path?: string
  ) {
    super(message);
    this.name = "HubitatApiError";
  }
}

export function handleApiError(error: unknown): string {
  if (error instanceof HubitatApiError) {
    switch (error.status) {
      case 401:
      case 403:
        return "Error: Maker API rejected the request. Check HUBITAT_ACCESS_TOKEN and that the device is authorized in Maker API.";
      case 404:
        return `Error: Resource not found${error.path ? ` (${error.path})` : ""}. Check device ID or that the route exists on this firmware.`;
      case 429:
        return "Error: Hub rate-limited the request. Wait briefly and retry.";
      default:
        return `Error: Hubitat request failed${error.status ? ` (HTTP ${error.status})` : ""}: ${error.message}`;
    }
  }
  if (error instanceof Error) {
    return `Error: ${error.message}`;
  }
  return `Error: ${String(error)}`;
}
