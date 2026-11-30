import type { ExportContentFormat, MetricsRange } from '../types/analysis';

export type TextScaleOption = 'normal' | 'large' | 'xlarge';

export interface UserPreferences {
  textScale: TextScaleOption;
  highContrast: boolean;
  reduceMotion: boolean;
  defaultExportFormat: ExportContentFormat;
  defaultMetricsRange: MetricsRange;
}

export const DEFAULT_USER_PREFERENCES: UserPreferences = {
  textScale: 'normal',
  highContrast: false,
  reduceMotion: false,
  defaultExportFormat: 'docx',
  defaultMetricsRange: '7d',
};

const STORAGE_KEY = 'via_user_preferences_v1';

const VALID_TEXT_SCALES = new Set<TextScaleOption>(['normal', 'large', 'xlarge']);
const VALID_EXPORT_FORMATS = new Set<ExportContentFormat>(['docx', 'pdf', 'md', 'txt']);
const VALID_METRICS_RANGES = new Set<MetricsRange>(['24h', '7d', '30d']);

export function loadUserPreferences(): UserPreferences {
  if (typeof window === 'undefined') return { ...DEFAULT_USER_PREFERENCES };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_USER_PREFERENCES };
    const parsed = JSON.parse(raw) as Partial<UserPreferences> | null;
    if (!parsed || typeof parsed !== 'object') {
      return { ...DEFAULT_USER_PREFERENCES };
    }
    return {
      textScale:
        parsed.textScale && VALID_TEXT_SCALES.has(parsed.textScale)
          ? parsed.textScale
          : DEFAULT_USER_PREFERENCES.textScale,
      highContrast:
        typeof parsed.highContrast === 'boolean'
          ? parsed.highContrast
          : DEFAULT_USER_PREFERENCES.highContrast,
      reduceMotion:
        typeof parsed.reduceMotion === 'boolean'
          ? parsed.reduceMotion
          : DEFAULT_USER_PREFERENCES.reduceMotion,
      defaultExportFormat:
        parsed.defaultExportFormat &&
        VALID_EXPORT_FORMATS.has(parsed.defaultExportFormat)
          ? parsed.defaultExportFormat
          : DEFAULT_USER_PREFERENCES.defaultExportFormat,
      defaultMetricsRange:
        parsed.defaultMetricsRange &&
        VALID_METRICS_RANGES.has(parsed.defaultMetricsRange)
          ? parsed.defaultMetricsRange
          : DEFAULT_USER_PREFERENCES.defaultMetricsRange,
    };
  } catch {
    return { ...DEFAULT_USER_PREFERENCES };
  }
}

export function applyAccessibilityPreferences(prefs: UserPreferences): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.dataset.viaTextScale = prefs.textScale;
  root.classList.toggle('via-high-contrast', prefs.highContrast);
  root.classList.toggle('via-reduce-motion', prefs.reduceMotion);
}

export function saveUserPreferences(prefs: UserPreferences): void {
  applyAccessibilityPreferences(prefs);
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Si localStorage está bloqueado, las preferencias siguen activas en la sesión actual
  }
}

export function resetUserPreferences(): UserPreferences {
  const defaults = { ...DEFAULT_USER_PREFERENCES };
  saveUserPreferences(defaults);
  return defaults;
}
