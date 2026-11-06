export interface AssistantPosition {
  readonly x: number;
  readonly y: number;
}

export interface AssistantSize {
  readonly width: number;
  readonly height: number;
}

export interface AssistantSettings {
  readonly position: AssistantPosition;
  readonly paused: boolean;
}

export const assistantLauncherSize: AssistantSize = { width: 96, height: 132 };
export const assistantSettingsKey = 'grammer.inventory.clippy';
export const assistantDefaultSettings: AssistantSettings = {
  position: { x: 1, y: 1 },
  paused: false,
};

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, Number.isFinite(value) ? value : minimum));
}

function dimension(value: number): number {
  return Number.isFinite(value) ? Math.max(0, value) : 0;
}

function bounds(viewport: number, size: number): { minimum: number; maximum: number } {
  const available = Math.max(0, dimension(viewport) - dimension(size));
  const margin = Math.min(12, available / 2);
  return { minimum: margin, maximum: available - margin };
}

function settingsFrom(value: unknown): AssistantSettings {
  if (typeof value !== 'object' || value === null) return assistantDefaultSettings;
  const record = value as Record<string, unknown>;
  const position = record.position;
  let validPosition = assistantDefaultSettings.position;
  if (typeof position === 'object' && position !== null) {
    const point = position as Record<string, unknown>;
    if (
      typeof point.x === 'number' &&
      Number.isFinite(point.x) &&
      point.x >= 0 &&
      point.x <= 1 &&
      typeof point.y === 'number' &&
      Number.isFinite(point.y) &&
      point.y >= 0 &&
      point.y <= 1
    )
      validPosition = { x: point.x, y: point.y };
  }
  return { position: validPosition, paused: record.paused === true };
}

export function readAssistantSettings(storage?: Pick<Storage, 'getItem'>): AssistantSettings {
  try {
    const target = storage ?? (typeof window === 'undefined' ? null : window.localStorage);
    const saved = target?.getItem(assistantSettingsKey);
    return saved ? settingsFrom(JSON.parse(saved) as unknown) : assistantDefaultSettings;
  } catch {
    return assistantDefaultSettings;
  }
}

export function saveAssistantSettings(
  settings: AssistantSettings,
  storage?: Pick<Storage, 'setItem'>,
): void {
  try {
    const target = storage ?? (typeof window === 'undefined' ? null : window.localStorage);
    target?.setItem(assistantSettingsKey, JSON.stringify(settingsFrom(settings)));
  } catch {
    // A blocked preference store must not interfere with inventory work.
  }
}

export function assistantPixels(
  position: AssistantPosition,
  viewport: AssistantSize,
): AssistantPosition {
  const horizontal = bounds(viewport.width, assistantLauncherSize.width);
  const vertical = bounds(viewport.height, assistantLauncherSize.height);
  return {
    x: horizontal.minimum + clamp(position.x, 0, 1) * (horizontal.maximum - horizontal.minimum),
    y: vertical.minimum + clamp(position.y, 0, 1) * (vertical.maximum - vertical.minimum),
  };
}

export function normalizeAssistantPosition(
  point: AssistantPosition,
  viewport: AssistantSize,
): AssistantPosition {
  const horizontal = bounds(viewport.width, assistantLauncherSize.width);
  const vertical = bounds(viewport.height, assistantLauncherSize.height);
  return {
    x:
      horizontal.maximum > horizontal.minimum
        ? (clamp(point.x, horizontal.minimum, horizontal.maximum) - horizontal.minimum) /
          (horizontal.maximum - horizontal.minimum)
        : 1,
    y:
      vertical.maximum > vertical.minimum
        ? (clamp(point.y, vertical.minimum, vertical.maximum) - vertical.minimum) /
          (vertical.maximum - vertical.minimum)
        : 1,
  };
}

export function assistantPanelPosition(
  anchor: AssistantPosition,
  viewport: AssistantSize,
  panel: AssistantSize,
): AssistantPosition {
  const width = Math.min(dimension(panel.width), Math.max(0, dimension(viewport.width) - 24));
  const height = Math.min(dimension(panel.height), assistantPanelMaxHeight(anchor, viewport));
  const horizontal = bounds(viewport.width, width);
  const vertical = bounds(viewport.height, height);
  const above = anchor.y - height - 12;
  const below = anchor.y + assistantLauncherSize.height + 12;
  const preferredY =
    above >= vertical.minimum ? above : below + height <= viewport.height - 12 ? below : above;
  return {
    x: clamp(
      anchor.x + assistantLauncherSize.width - width,
      horizontal.minimum,
      horizontal.maximum,
    ),
    y: clamp(preferredY, vertical.minimum, vertical.maximum),
  };
}

export function assistantPanelMaxHeight(
  anchor: AssistantPosition,
  viewport: AssistantSize,
): number {
  const height = dimension(viewport.height);
  const top = clamp(anchor.y, 0, height);
  const above = Math.max(0, top - 24);
  const below = Math.max(0, height - top - assistantLauncherSize.height - 24);
  const available = Math.max(above, below);
  return available >= 200 ? available : Math.max(0, height - 24);
}

export function moveAssistantWithKey(
  position: AssistantPosition,
  key: string,
  viewport: AssistantSize,
): AssistantPosition | null {
  if (key === 'Home') return assistantDefaultSettings.position;
  const delta =
    key === 'ArrowLeft'
      ? { x: -24, y: 0 }
      : key === 'ArrowRight'
        ? { x: 24, y: 0 }
        : key === 'ArrowUp'
          ? { x: 0, y: -24 }
          : key === 'ArrowDown'
            ? { x: 0, y: 24 }
            : null;
  if (!delta) return null;
  const pixels = assistantPixels(position, viewport);
  return normalizeAssistantPosition({ x: pixels.x + delta.x, y: pixels.y + delta.y }, viewport);
}
