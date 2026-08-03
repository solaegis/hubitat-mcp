/**
 * DeviceStore abstraction — Phase 1 polling; cached/eventsocket implements later.
 */

import type { HubitatConfig } from "../config.js";
import type { DeviceDetail, DeviceSummary } from "../types.js";
import { MakerApiClient } from "./maker-client.js";

export interface DeviceStore {
  getAll(): Promise<DeviceSummary[]>;
  get(id: string): Promise<DeviceDetail>;
  invalidate(id?: string): void;
  close?(): Promise<void> | void;
}

/**
 * Always-fresh (or soft-TTL) store backed by Maker API `/devices/all` and `/devices/{id}`.
 */
export class PollingDeviceStore implements DeviceStore {
  private cache: DeviceSummary[] | null = null;
  private cacheAt = 0;
  private readonly client: MakerApiClient;

  constructor(
    private readonly config: HubitatConfig,
    client?: MakerApiClient
  ) {
    this.client = client ?? new MakerApiClient(config);
  }

  async getAll(): Promise<DeviceSummary[]> {
    const ttl = this.config.pollCacheTtlMs;
    const now = Date.now();
    if (ttl > 0 && this.cache && now - this.cacheAt < ttl) {
      return this.cache;
    }
    this.cache = await this.client.listDevices();
    this.cacheAt = now;
    return this.cache;
  }

  async get(id: string): Promise<DeviceDetail> {
    return this.client.getDevice(id);
  }

  invalidate(id?: string): void {
    void id;
    this.cache = null;
    this.cacheAt = 0;
  }
}

export function createDeviceStore(
  config: HubitatConfig,
  client?: MakerApiClient
): DeviceStore {
  return new PollingDeviceStore(config, client);
}
