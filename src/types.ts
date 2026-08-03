/**
 * Shared Hubitat / Maker API types.
 */

export interface DeviceSummary {
  id: string;
  name: string;
  label: string;
  type?: string;
  room?: string;
  capabilities?: string[];
}

export interface DeviceAttribute {
  name: string;
  currentValue: unknown;
  dataType?: string;
}

export interface DeviceCommand {
  command: string;
  type?: string[] | string;
}

export interface DeviceDetail extends DeviceSummary {
  attributes: DeviceAttribute[];
  commands?: DeviceCommand[];
  /** Raw Maker API payload for structuredContent passthrough. */
  raw?: unknown;
}

export interface HubVariable {
  name: string;
  value: string;
  type?: string;
}

export interface MakerCommandResult {
  deviceId: string;
  command: string;
  value?: string;
  device?: DeviceDetail;
}

export interface PaginatedDevices {
  total: number;
  devices: DeviceSummary[];
  has_more: boolean;
  next_offset?: number;
}

export interface EventSocketEvent {
  source?: string;
  name?: string;
  displayName?: string;
  value?: string;
  type?: string | null;
  unit?: string | null;
  deviceId?: number | string;
  hubId?: string;
  installedAppId?: number | string;
  descriptionText?: string | null;
  isStateChange?: boolean;
  timestamp?: number;
}
