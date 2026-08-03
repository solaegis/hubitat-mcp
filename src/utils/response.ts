/**
 * MCP response envelopes — text + structuredContent, with truncation.
 */

import { CHARACTER_LIMIT } from "../constants.js";

export interface ToolSuccess<T extends Record<string, unknown>> {
  [x: string]: unknown;
  content: Array<{ type: "text"; text: string }>;
  structuredContent: T;
}

export interface ToolFailure {
  [x: string]: unknown;
  content: Array<{ type: "text"; text: string }>;
  isError: true;
}

export function createToolResponse<T extends Record<string, unknown>>(
  data: T,
  summary?: string
): ToolSuccess<T> {
  let text = summary ?? JSON.stringify(data, null, 2);
  if (text.length > CHARACTER_LIMIT) {
    text =
      text.slice(0, CHARACTER_LIMIT) +
      `\n\n… truncated at ${CHARACTER_LIMIT} characters. Use more specific filters or hubitat_get_device.`;
  }
  return {
    content: [{ type: "text", text }],
    structuredContent: data,
  };
}

export function createErrorResponse(message: string): ToolFailure {
  return {
    content: [{ type: "text", text: message }],
    isError: true,
  };
}

/** Build Maker API setColor secondary value (URL path segment). */
export function buildSetColorPayload(hex: string): string {
  const cleaned = hex.replace(/^#/, "").toUpperCase();
  if (!/^[0-9A-F]{6}$/.test(cleaned)) {
    throw new Error(`Invalid hex color "${hex}". Expected 6 hex digits, e.g. FF00AA or #FF00AA.`);
  }
  const r = Number.parseInt(cleaned.slice(0, 2), 16);
  const g = Number.parseInt(cleaned.slice(2, 4), 16);
  const b = Number.parseInt(cleaned.slice(4, 6), 16);
  // Hubitat Maker API expects a JSON map; hex is a Hubitat extension.
  const map = JSON.stringify({ hex: cleaned, hue: rgbToHue(r, g, b), saturation: rgbToSat(r, g, b), level: rgbToLevel(r, g, b) });
  return encodeURIComponent(map);
}

function rgbToHue(r: number, g: number, b: number): number {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  let h = 0;
  if (d === 0) h = 0;
  else if (max === rn) h = ((gn - bn) / d) % 6;
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  h = Math.round(h * 60);
  if (h < 0) h += 360;
  // Hubitat hue is 0–100 scale in many drivers; map 0–360 → 0–100
  return Math.round((h / 360) * 100);
}

function rgbToSat(r: number, g: number, b: number): number {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  if (max === 0) return 0;
  return Math.round(((max - min) / max) * 100);
}

function rgbToLevel(r: number, g: number, b: number): number {
  return Math.round((Math.max(r, g, b) / 255) * 100);
}
