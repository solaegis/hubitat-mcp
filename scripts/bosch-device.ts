/**
 * Resolve the Bolton Bosch fridge device from Maker API list results.
 */

export interface MakerDevice {
  id: string;
  label: string;
  name: string;
  type: string;
}

export function boschDeviceLabelHint(): string {
  return (process.env.HUBITAT_BOSCH_DEVICE_LABEL ?? "Kitchen fridge").toLowerCase();
}

export function findBoschDevice(devices: MakerDevice[]): MakerDevice | undefined {
  const hint = boschDeviceLabelHint();
  return devices.find((d) => {
    const type = d.type.toLowerCase();
    const name = d.name.toLowerCase();
    const label = d.label.toLowerCase();
    if (type.includes("bosch") || name.includes("bosch")) return true;
    if (label === hint || label.includes(hint)) return true;
    if (label.includes("fridge") && type.includes("bosch home connect")) return true;
    return false;
  });
}
