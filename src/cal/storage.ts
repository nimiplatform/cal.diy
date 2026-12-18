import { createStarterWorkspace, DEFAULT_HOST } from './starterData';
import { isValidIanaTimezone } from './timezones';
import type { CalWorkspace } from './types';

export const WORKSPACE_STORAGE_KEY = 'caldiy.nimi.workspace.v1';

function isValidWorkspaceShape(value: unknown): value is CalWorkspace {
  if (!value || typeof value !== 'object') return false;
  const obj = value as Record<string, unknown>;
  if (obj.version !== 1) return false;
  if (!obj.host || typeof obj.host !== 'object') return false;
  if (!Array.isArray(obj.eventTypes)) return false;
  if (!Array.isArray(obj.schedules) || obj.schedules.length === 0) return false;
  if (!Array.isArray(obj.bookings)) return false;
  return true;
}

function hydrateWorkspace(raw: CalWorkspace): CalWorkspace {
  const activeScheduleId = raw.schedules.some((s) => s.id === raw.activeScheduleId)
    ? raw.activeScheduleId
    : raw.schedules[0].id;
  const rawViewerTz = raw.preferences?.viewerTimezone;
  const viewerTimezone =
    typeof rawViewerTz === 'string' && isValidIanaTimezone(rawViewerTz)
      ? rawViewerTz
      : raw.schedules[0].timezone;

  return {
    version: 1,
    host: {
      ...DEFAULT_HOST,
      ...raw.host,
    },
    activeScheduleId,
    eventTypes: raw.eventTypes,
    schedules: raw.schedules,
    bookings: raw.bookings,
    preferences: {
      timeFormat: raw.preferences?.timeFormat === '24h' ? '24h' : '12h',
      viewerTimezone,
      theme:
        raw.preferences?.theme === 'light' || raw.preferences?.theme === 'dark'
          ? raw.preferences.theme
          : 'system',
    },
  };
}

export function loadWorkspace(): CalWorkspace {
  if (typeof window === 'undefined' || !window.localStorage) {
    return createStarterWorkspace();
  }
  try {
    const serialized = window.localStorage.getItem(WORKSPACE_STORAGE_KEY);
    if (!serialized) {
      const starter = createStarterWorkspace();
      saveWorkspace(starter);
      return starter;
    }
    const parsed = JSON.parse(serialized) as unknown;
    if (isValidWorkspaceShape(parsed)) {
      return hydrateWorkspace(parsed);
    }
  } catch {
    // Fall back safely to starter workspace on corrupt localStorage
  }
  const fallback = createStarterWorkspace();
  saveWorkspace(fallback);
  return fallback;
}

export function saveWorkspace(workspace: CalWorkspace): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(workspace));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function exportWorkspaceJson(workspace: CalWorkspace): string {
  return JSON.stringify(workspace, null, 2);
}

export function parseImportedWorkspaceJson(
  jsonText: string,
): { readonly ok: true; readonly workspace: CalWorkspace } | { readonly ok: false; readonly error: string } {
  try {
    const parsed = JSON.parse(jsonText) as unknown;
    if (!isValidWorkspaceShape(parsed)) {
      return {
        ok: false,
        error: 'Invalid Cal.diy workspace JSON: missing version, eventTypes, schedules, or bookings.',
      };
    }
    return {
      ok: true,
      workspace: hydrateWorkspace(parsed),
    };
  } catch (err) {
    return {
      ok: false,
      error: `Could not parse JSON file: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

export function downloadWorkspaceJson(workspace: CalWorkspace): void {
  const blob = new Blob([exportWorkspaceJson(workspace)], {
    type: 'application/json;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `cal-diy-workspace-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
