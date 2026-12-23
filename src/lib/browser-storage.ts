export const GUIDE_DISMISSAL_KEY = "arasair_guide_v1";
export const SAVED_ZONE_KEY = "arasair_last_zone";

export function readLocalPreference(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeLocalPreference(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Preferences are optional when storage is unavailable.
  }
}
