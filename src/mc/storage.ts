import { world } from "@minecraft/server";

/** Dynamic property strings are capped (32767 chars), so large values are split into chunks. */
const CHUNK = 30000;

export function saveJson(key: string, value: unknown): void {
  const text = JSON.stringify(value);
  const oldCount = (world.getDynamicProperty(`${key}#n`) as number | undefined) ?? 0;
  const count = Math.max(1, Math.ceil(text.length / CHUNK));
  for (let i = 0; i < count; i++) world.setDynamicProperty(`${key}#${i}`, text.slice(i * CHUNK, (i + 1) * CHUNK));
  for (let i = count; i < oldCount; i++) world.setDynamicProperty(`${key}#${i}`, undefined);
  world.setDynamicProperty(`${key}#n`, count);
}

export function loadJson<T>(key: string): T | undefined {
  const count = world.getDynamicProperty(`${key}#n`) as number | undefined;
  if (!count) return undefined;
  let text = "";
  for (let i = 0; i < count; i++) text += (world.getDynamicProperty(`${key}#${i}`) as string | undefined) ?? "";
  try {
    return JSON.parse(text) as T;
  } catch {
    return undefined;
  }
}

export function deleteJson(key: string): void {
  const count = (world.getDynamicProperty(`${key}#n`) as number | undefined) ?? 0;
  for (let i = 0; i < count; i++) world.setDynamicProperty(`${key}#${i}`, undefined);
  world.setDynamicProperty(`${key}#n`, undefined);
}
