/**
 * Static capability → common commands index for agents.
 */

export interface CapabilityInfo {
  capability: string;
  description: string;
  common_commands: string[];
  notes?: string;
}

export const CAPABILITY_INDEX: CapabilityInfo[] = [
  {
    capability: "Switch",
    description: "On/off devices (lights, outlets, virtual switches)",
    common_commands: ["on", "off"],
  },
  {
    capability: "SwitchLevel",
    description: "Dimmable devices",
    common_commands: ["setLevel"],
    notes: "setLevel takes 0–100 (optional duration as secondary in some drivers).",
  },
  {
    capability: "ColorControl",
    description: "RGB / color bulbs",
    common_commands: ["setColor", "setHue", "setSaturation"],
    notes: "Prefer hubitat_set_color for hex; setColor payload is URL-encoded JSON.",
  },
  {
    capability: "ColorTemperature",
    description: "Tunable white lights",
    common_commands: ["setColorTemperature"],
  },
  {
    capability: "Lock",
    description: "Door locks",
    common_commands: ["lock", "unlock"],
  },
  {
    capability: "DoorControl",
    description: "Garage / door controllers",
    common_commands: ["open", "close"],
  },
  {
    capability: "GarageDoorControl",
    description: "Garage door openers",
    common_commands: ["open", "close"],
  },
  {
    capability: "Thermostat",
    description: "HVAC thermostats",
    common_commands: [
      "setHeatingSetpoint",
      "setCoolingSetpoint",
      "setThermostatMode",
      "setThermostatFanMode",
    ],
  },
  {
    capability: "FanControl",
    description: "Fans with speed levels",
    common_commands: ["setSpeed", "on", "off"],
  },
  {
    capability: "WindowShade",
    description: "Shades / blinds",
    common_commands: ["open", "close", "setPosition"],
  },
  {
    capability: "MusicPlayer",
    description: "Media players",
    common_commands: ["play", "pause", "stop", "setLevel"],
  },
  {
    capability: "PushableButton",
    description: "Buttons that emit pushed events",
    common_commands: ["push"],
    notes: "Often used as virtual buttons to trigger Rule Machine.",
  },
  {
    capability: "Momentary",
    description: "Momentary / push virtual devices",
    common_commands: ["push"],
  },
  {
    capability: "Refresh",
    description: "Devices that support refresh",
    common_commands: ["refresh"],
  },
  {
    capability: "Battery",
    description: "Battery-powered devices (attribute only)",
    common_commands: [],
    notes: "Read-only attribute; no command.",
  },
  {
    capability: "MotionSensor",
    description: "Motion sensors (attribute only)",
    common_commands: [],
  },
  {
    capability: "ContactSensor",
    description: "Contact / door sensors (attribute only)",
    common_commands: [],
  },
  {
    capability: "PresenceSensor",
    description: "Presence sensors (attribute only)",
    common_commands: [],
  },
];

export function getCapabilityIndexJson(): string {
  return JSON.stringify(
    {
      note: "Use hubitat_get_device_commands for the authoritative per-device command list. Rule Machine has no API — use virtual switches or hub variables.",
      capabilities: CAPABILITY_INDEX,
    },
    null,
    2
  );
}

export function isLikelyVirtualDevice(device: {
  type?: string;
  name?: string;
  label?: string;
}): boolean {
  const hay = `${device.type ?? ""} ${device.name ?? ""} ${device.label ?? ""}`.toLowerCase();
  return (
    hay.includes("virtual") ||
    hay.includes("vswitch") ||
    hay.includes("virtual switch") ||
    hay.includes("virtual button")
  );
}
