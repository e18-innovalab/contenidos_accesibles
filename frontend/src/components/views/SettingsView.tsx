import { useCallback, useEffect, useState } from 'react';
import { useClerk, useUser } from '@clerk/clerk-react';
import {
  Clock,
  Eye,
  GraduationCap,
  LogOut,
  RefreshCw,
  RotateCcw,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  UserCircle2,
} from 'lucide-react';
import {
  ApiError,
  getPrivacyPolicy,
  getRetentionSettings,
  updateRetentionSettings,
} from '../../services/api';
import type {
  ExportContentFormat,
  MetricsRange,
  PrivacyPolicyResponse,
  RetentionInfo,
} from '../../types/analysis';
import {
  loadUserPreferences,
  resetUserPreferences,
  saveUserPreferences,
  type TextScaleOption,
  type UserPreferences,
} from '../../utils/userPreferences';

const TEXT_SCALE_OPTIONS: { value: TextScaleOption; label: string }[] = [
  { value: 'normal', label: 'Normal' },
  { value: 'large', label: 'Grande' },
  { value: 'xlarge', label: 'Muy grande' },
];

const EXPORT_FORMAT_OPTIONS: { value: ExportContentFormat; label: string }[] = [
  { value: 'docx', label: 'Word (.docx) — recomendado' },
  { value: 'pdf', label: 'PDF (.pdf)' },
  { value: 'md', label: 'Markdown (.md)' },
  { value: 'txt', label: 'Texto plano (.txt)' },
];

const METRICS_RANGE_OPTIONS: { value: MetricsRange; label: string }[] = [
  { value: '24h', label: 'Últimas 24 h' },
  { value: '7d', label: '7 días' },
  { value: '30d', label: '30 días' },
];

function formatProviderName(provider: string): string {
  const normalized = provider.toLowerCase().replace(/^oauth_/, '');
  if (normalized === 'google') return 'Google';
  if (normalized === 'microsoft') return 'Microsoft';
  return normalized.charAt(0).toUpperCase() + normalized.slice(1);
}

function formatDateTime(value: Date | string | null | undefined): string {
  if (!value) return '—';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('es-AR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function SettingsView() {
  const { user } = useUser();
  const { signOut } = useClerk();

  const clerkRole = (user?.publicMetadata as { role?: string } | undefined)?.role;
  const isAdmin = clerkRole === 'admin';

  const [prefs, setPrefs] = useState<UserPreferences>(() => loadUserPreferences());
  const [policy, setPolicy] = useState<PrivacyPolicyResponse | null>(null);
  const [retention, setRetention] = useState<RetentionInfo | null>(null);
  const [hoursInput, setHoursInput] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(true);
  const [savingRetention, setSavingRetention] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadSettings = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const requests: [
        Promise<PrivacyPolicyResponse>,
        Promise<RetentionInfo | null>,
      ] = [
        getPrivacyPolicy(),
        isAdmin ? getRetentionSettings() : Promise.resolve(null),
      ];

      const [policyRes, retentionRes] = await Promise.allSettled(requests);

      if (policyRes.status === 'fulfilled') {
        setPolicy(policyRes.value);
      } else {
        const err = policyRes.reason;
        setError(
          err instanceof ApiError
            ? err.message
            : 'No se pudo consultar la política de privacidad.',
        );
      }

      if (retentionRes.status === 'fulfilled' && retentionRes.value) {
        setRetention(retentionRes.value);
        setHoursInput(String(retentionRes.value.hours));
      } else {
        setRetention(null);
      }
    } finally {
      setLoading(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  function updatePref<K extends keyof UserPreferences>(
    key: K,
    value: UserPreferences[K],
  ) {
    setPrefs((prev) => {
      const next = { ...prev, [key]: value };
      saveUserPreferences(next);
      return next;
    });
  }

  function handleResetPrefs() {
    const defaults = resetUserPreferences();
    setPrefs(defaults);
    setNotice('Se restablecieron las preferencias de visualización y trabajo.');
  }

  async function handleSaveRetention(e: React.FormEvent) {
    e.preventDefault();
    const parsed = Number.parseInt(hoursInput, 10);
    if (!Number.isFinite(parsed) || parsed < 1) {
      setError('Ingresá un número entero válido de horas (mínimo 1).');
      return;
    }

    setSavingRetention(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await updateRetentionSettings(parsed);
      setRetention(updated);
      setHoursInput(String(updated.hours));
      setNotice(`Retención de archivos actualizada a ${updated.hours} horas.`);
      const refreshedPolicy = await getPrivacyPolicy().catch(() => null);
      if (refreshedPolicy) setPolicy(refreshedPolicy);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'No se pudo actualizar la retención de archivos.',
      );
    } finally {
      setSavingRetention(false);
    }
  }

  async function handleSignOut() {
    window.location.hash = '';
    await signOut();
  }

  const roleLabel = isAdmin ? 'Administrador' : 'Docente';
  const email = user?.primaryEmailAddress?.emailAddress ?? 'Sin correo registrado';
  const displayName = user?.fullName || user?.firstName || email;
  const connectedProviders = Array.from(
    new Set(
      (user?.externalAccounts ?? [])
        .map((acc) => acc.provider)
        .filter(Boolean)
        .map(formatProviderName),
    ),
  );

  return (
    <div className="via-metrics-page">
      <header className="via-metrics-header">
        <div>
          <div className="via-metrics-eyebrow">
            <Settings size={14} />
            <span>CUENTA, VISUALIZACIÓN Y PRIVACIDAD</span>
          </div>
          <h1 className="via-page-title">Configuración</h1>
          <p className="via-page-subtitle">
            Personalizá tu experiencia en VIA, revisá los datos de tu cuenta y consultá cómo se protegen tus materiales.
          </p>
        </div>

        <div className="via-metrics-controls">
          <button
            type="button"
            className="via-btn-new-analysis"
            onClick={() => void loadSettings()}
            disabled={loading}
          >
            <RefreshCw size={15} className={loading ? 'via-spin' : ''} />
            <span>{loading ? 'Actualizando…' : 'Actualizar'}</span>
          </button>
        </div>
      </header>

      {error && (
        <div className="via-alert via-alert-danger" role="alert">
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div className="via-notice-banner" role="status">
          {notice}
        </div>
      )}

      {/* Cuenta docente + Preferencias de trabajo */}
      <section className="via-metrics-two-col">
        <article className="via-metrics-panel">
          <div className="via-metrics-panel-head">
            <h2 className="via-metrics-panel-title">Cuenta docente</h2>
            <UserCircle2 size={18} color="#063f4e" />
          </div>

          <div className="via-settings-account-card">
            <div className="via-settings-avatar" aria-hidden="true">
              {user?.imageUrl ? (
                <img src={user.imageUrl} alt={displayName} />
              ) : (
                <GraduationCap size={24} />
              )}
            </div>
            <div>
              <div className="via-settings-account-name">{displayName}</div>
              <div className="via-settings-account-email">{email}</div>
            </div>
          </div>

          <div className="via-breakdown-list">
            <div className="via-breakdown-row">
              <span>Rol</span>
              <strong>{roleLabel}</strong>
            </div>
            <div className="via-breakdown-row">
              <span>Acceso vinculado</span>
              <strong>
                {connectedProviders.length > 0
                  ? connectedProviders.join(' · ')
                  : 'Cuenta institucional'}
              </strong>
            </div>
            <div className="via-breakdown-row">
              <span>Último inicio de sesión</span>
              <strong>{formatDateTime(user?.lastSignInAt)}</strong>
            </div>
          </div>

          <div className="via-settings-actions-row">
            <button
              type="button"
              className="via-btn via-btn-outline-danger via-btn-sm"
              onClick={() => void handleSignOut()}
            >
              <LogOut size={15} />
              <span>Cerrar sesión</span>
            </button>
          </div>
        </article>

        <article className="via-metrics-panel">
          <div className="via-metrics-panel-head">
            <div>
              <h2 className="via-metrics-panel-title">Preferencias de trabajo</h2>
              <p className="via-metrics-panel-sub">
                Se guardan en este navegador y se aplican automáticamente.
              </p>
            </div>
            <SlidersHorizontal size={18} color="#0072ce" />
          </div>

          <div className="via-settings-form-stack">
            <div className="via-settings-field">
              <label htmlFor="via-pref-export-format" className="via-settings-label">
                Formato de descarga predeterminado (material adaptado)
              </label>
              <select
                id="via-pref-export-format"
                className="via-adaptation-select via-settings-select"
                value={prefs.defaultExportFormat}
                onChange={(e) =>
                  updatePref(
                    'defaultExportFormat',
                    e.target.value as ExportContentFormat,
                  )
                }
              >
                {EXPORT_FORMAT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="via-settings-field">
              <label htmlFor="via-pref-metrics-range" className="via-settings-label">
                Período inicial en Métricas
              </label>
              <select
                id="via-pref-metrics-range"
                className="via-adaptation-select via-settings-select"
                value={prefs.defaultMetricsRange}
                onChange={(e) =>
                  updatePref(
                    'defaultMetricsRange',
                    e.target.value as MetricsRange,
                  )
                }
              >
                {METRICS_RANGE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </article>
      </section>

      {/* Accesibilidad y visualización */}
      <section className="via-metrics-panel" aria-label="Accesibilidad y visualización">
        <div className="via-metrics-panel-head">
          <div>
            <h2 className="via-metrics-panel-title">Accesibilidad y visualización</h2>
            <p className="via-metrics-panel-sub">
              Ajustá la lectura y el contraste de toda la plataforma según tu preferencia.
            </p>
          </div>
          <Eye size={18} color="#087c89" />
        </div>

        <div className="via-settings-a11y-list">
          <div className="via-settings-a11y-row">
            <div>
              <div className="via-settings-row-title">Tamaño de texto</div>
              <p className="via-settings-row-desc">
                Escala la tipografía de menús, tarjetas y resultados.
              </p>
            </div>
            <div className="via-segmented" role="group" aria-label="Tamaño de texto">
              {TEXT_SCALE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  className={`via-segmented-btn ${
                    prefs.textScale === opt.value ? 'active' : ''
                  }`}
                  aria-pressed={prefs.textScale === opt.value}
                  onClick={() => updatePref('textScale', opt.value)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="via-settings-a11y-row">
            <div>
              <label htmlFor="via-pref-contrast" className="via-settings-row-title">
                Alto contraste
              </label>
              <p className="via-settings-row-desc">
                Refuerza contrastes de textos, bordes y foco por teclado.
              </p>
            </div>
            <input
              id="via-pref-contrast"
              type="checkbox"
              role="switch"
              className="via-settings-switch"
              checked={prefs.highContrast}
              onChange={(e) => updatePref('highContrast', e.target.checked)}
            />
          </div>

          <div className="via-settings-a11y-row">
            <div>
              <label htmlFor="via-pref-motion" className="via-settings-row-title">
                Reducir animaciones
              </label>
              <p className="via-settings-row-desc">
                Desactiva transiciones y movimientos automáticos en pantalla.
              </p>
            </div>
            <input
              id="via-pref-motion"
              type="checkbox"
              role="switch"
              className="via-settings-switch"
              checked={prefs.reduceMotion}
              onChange={(e) => updatePref('reduceMotion', e.target.checked)}
            />
          </div>
        </div>

        <div className="via-settings-actions-row">
          <button
            type="button"
            className="via-btn via-btn-outline via-btn-sm"
            onClick={handleResetPrefs}
          >
            <RotateCcw size={14} />
            <span>Restablecer valores predeterminados</span>
          </button>
        </div>
      </section>

      {/* Privacidad y protección de datos */}
      {policy && (
        <section className="via-metrics-panel" aria-label="Privacidad y protección de datos">
          <div className="via-metrics-panel-head">
            <div>
              <h2 className="via-metrics-panel-title">Privacidad y protección de datos</h2>
              <p className="via-metrics-panel-sub">
                Cómo se tratan tus documentos, qué se conserva y cuáles son tus garantías.
              </p>
            </div>
            <ShieldCheck size={20} color="#087c89" />
          </div>

          <div className="via-breakdown-list via-settings-privacy-list">
            <div className="via-breakdown-row">
              <span>Retención automática de materiales</span>
              <strong>
                {policy.storage_policy.retention_period_hours} horas (
                {Math.round((policy.storage_policy.retention_period_hours / 24) * 10) / 10}{' '}
                días)
              </strong>
            </div>
            <div className="via-breakdown-row">
              <span>Procesamiento de documentos</span>
              <strong>{policy.storage_policy.local_disk_storage}</strong>
            </div>
            <div className="via-breakdown-row">
              <span>Protección de datos personales</span>
              <strong>{policy.external_ai_processing.pii_protection}</strong>
            </div>
            <div className="via-breakdown-row">
              <span>Contenido analizado</span>
              <strong>{policy.external_ai_processing.data_sent_description}</strong>
            </div>
          </div>

          <div className="via-settings-privacy-notes">
            <p>
              <strong>Nunca se registra:</strong>{' '}
              {policy.usage_statistics.never_recorded.join(' · ')}
            </p>
            <p>{policy.user_rights}</p>
          </div>
        </section>
      )}

      {/* Retención de archivos (solo rol admin) */}
      {isAdmin && retention && (
        <section
          className="via-metrics-panel"
          aria-label="Retención de archivos (Administración)"
        >
          <div className="via-metrics-panel-head">
            <div>
              <h2 className="via-metrics-panel-title">
                Retención de archivos (Administración)
              </h2>
              <p className="via-metrics-panel-sub">
                Configurá cuántas horas se conservan los archivos nuevos (máximo permitido:{' '}
                {retention.max_hours} h).
              </p>
            </div>
            <Clock size={18} color="#063f4e" />
          </div>

          <form
            onSubmit={(e) => void handleSaveRetention(e)}
            className="via-settings-retention-form"
          >
            <label htmlFor="via-retention-hours" className="via-settings-label">
              Horas de retención:
            </label>
            <input
              id="via-retention-hours"
              type="number"
              min={1}
              max={retention.max_hours}
              value={hoursInput}
              onChange={(e) => setHoursInput(e.target.value)}
              className="via-settings-number-input"
            />
            <button
              type="submit"
              className="via-btn via-btn-primary via-btn-sm"
              disabled={savingRetention}
            >
              {savingRetention ? 'Guardando…' : 'Guardar retención'}
            </button>
          </form>

          {retention.last_cleanup && (
            <p className="via-settings-cleanup-note">
              Última limpieza automática: {formatDateTime(retention.last_cleanup.ran_at)} ·{' '}
              {retention.last_cleanup.expired} vencidos eliminados ·{' '}
              {retention.last_cleanup.abandoned} subidas incompletas limpiadas
            </p>
          )}
        </section>
      )}
    </div>
  );
}
