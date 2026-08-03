/**
 * Cached DeviceStore: hydrate from /devices/all, apply EventSocket deltas with dedupe.
 * Selected via HUBITAT_DEVICE_STORE=cached.
 */

import WebSocket from "ws";
import type { HubitatConfig } from "../config.js";
import {
  EVENTSOCKET_RECONNECT_BASE_MS,
  EVENTSOCKET_RECONNECT_MAX_MS,
  EVENTSOCKET_SILENCE_REPOLL_MS,
} from "../constants.js";
import type { DeviceDetail, DeviceSummary, EventSocketEvent } from "../types.js";
import type { DeviceStore } from "./device-store.js";
import { MakerApiClient } from "./maker-client.js";

function dedupeKey(ev: EventSocketEvent): string {
  return [
    String(ev.deviceId ?? ""),
    String(ev.name ?? ""),
    String(ev.value ?? ""),
    String(ev.timestamp ?? ""),
  ].join("|");
}

export class CachedDeviceStore implements DeviceStore {
  private readonly client: MakerApiClient;
  private devices = new Map<string, DeviceSummary & { attributes?: Record<string, unknown> }>();
  private hydrated = false;
  private ws: WebSocket | null = null;
  private closed = false;
  private reconnectAttempt = 0;
  private lastEventAt = 0;
  private recentKeys = new Map<string, number>();
  private silenceTimer: ReturnType<typeof setInterval> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly config: HubitatConfig,
    client?: MakerApiClient
  ) {
    this.client = client ?? new MakerApiClient(config);
  }

  async ensureHydrated(): Promise<void> {
    if (this.hydrated) return;
    const list = await this.client.listDevices();
    this.devices.clear();
    for (const d of list) {
      this.devices.set(d.id, { ...d, attributes: {} });
    }
    this.hydrated = true;
    this.lastEventAt = Date.now();
    this.connectSocket();
    this.silenceTimer = setInterval(() => {
      void this.maybeRepoll();
    }, 60_000);
  }

  private connectSocket(): void {
    if (this.closed) return;
    const url = `ws://${this.config.host}/eventsocket`;
    try {
      this.ws = new WebSocket(url);
    } catch {
      this.scheduleReconnect();
      return;
    }

    this.ws.on("open", () => {
      this.reconnectAttempt = 0;
    });

    this.ws.on("message", (data) => {
      this.lastEventAt = Date.now();
      try {
        const text = typeof data === "string" ? data : data.toString("utf8");
        const ev = JSON.parse(text) as EventSocketEvent;
        this.applyEvent(ev);
      } catch {
        // ignore malformed
      }
    });

    this.ws.on("close", () => {
      this.ws = null;
      this.scheduleReconnect();
    });

    this.ws.on("error", () => {
      this.ws?.close();
    });
  }

  private scheduleReconnect(): void {
    if (this.closed) return;
    if (this.reconnectTimer) return;
    const delay = Math.min(
      EVENTSOCKET_RECONNECT_BASE_MS * 2 ** this.reconnectAttempt,
      EVENTSOCKET_RECONNECT_MAX_MS
    );
    this.reconnectAttempt += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connectSocket();
    }, delay);
  }

  private applyEvent(ev: EventSocketEvent): void {
    const key = dedupeKey(ev);
    const now = Date.now();
    // Dedupe window: identical events within 2s are dropped (eventsocket does not dedupe).
    const prev = this.recentKeys.get(key);
    if (prev !== undefined && now - prev < 2000) return;
    this.recentKeys.set(key, now);
    if (this.recentKeys.size > 5000) {
      for (const [k, t] of this.recentKeys) {
        if (now - t > 10_000) this.recentKeys.delete(k);
      }
    }

    const id = ev.deviceId !== undefined ? String(ev.deviceId) : "";
    if (!id) return;
    const existing = this.devices.get(id) ?? {
      id,
      name: ev.displayName ?? id,
      label: ev.displayName ?? id,
      attributes: {},
    };
    if (ev.name) {
      existing.attributes = { ...(existing.attributes ?? {}), [ev.name]: ev.value };
    }
    if (ev.displayName) {
      existing.label = ev.displayName;
    }
    this.devices.set(id, existing);
  }

  private async maybeRepoll(): Promise<void> {
    if (!this.hydrated) return;
    if (Date.now() - this.lastEventAt < EVENTSOCKET_SILENCE_REPOLL_MS) return;
    this.hydrated = false;
    await this.ensureHydrated();
  }

  async getAll(): Promise<DeviceSummary[]> {
    await this.ensureHydrated();
    return [...this.devices.values()].map(({ attributes: _a, ...rest }) => rest);
  }

  async get(id: string): Promise<DeviceDetail> {
    await this.ensureHydrated();
    // Always refresh detail from Maker API for authoritative attributes after writes / on demand.
    return this.client.getDevice(id);
  }

  invalidate(id?: string): void {
    if (id) {
      this.devices.delete(id);
    } else {
      this.hydrated = false;
      this.devices.clear();
    }
  }

  close(): void {
    this.closed = true;
    if (this.silenceTimer) clearInterval(this.silenceTimer);
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.ws?.close();
    this.ws = null;
  }
}
