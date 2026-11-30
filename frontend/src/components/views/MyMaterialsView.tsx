import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  Clock,
  Copy,
  Download,
  File as FileIcon,
  FileAudio,
  FileCode,
  FileImage,
  FileText,
  FileUp,
  Folder,
  Link2,
  Loader2,
  Presentation,
  RefreshCw,
  ScanSearch,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  ApiError,
  createShareLink,
  deleteFile,
  getDownloadUrl,
  listFiles,
  listShareLinks,
  revokeShareLink,
} from '../../services/api';
import type { FileInfo, FileKind, ShareInfo } from '../../types/analysis';
import { formatBytes, getFileExtension } from '../../utils/fileValidation';

// ---------------------------------------------------------------------------
// Sección "Mis materiales" (Issue #153): archivos subidos y exportados del
// docente, con descarga, re-análisis, enlaces para compartir (#65) y borrado.
// ---------------------------------------------------------------------------

export interface MyMaterialsViewProps {
  onGoToAnalysis: () => void;
  onReanalyze: (file: FileInfo) => void;
  onFileDeleted?: (fileId: string) => void;
}

type KindFilter = 'all' | FileKind;
type GroupId = 'today' | 'week';

const KIND_FILTERS: { id: KindFilter; label: string }[] = [
  { id: 'all', label: 'Todos' },
  { id: 'upload', label: 'Subidos' },
  { id: 'export', label: 'Generados por VIA' },
];

const GROUP_LABELS: Record<GroupId, string> = {
  today: 'Hoy',
  week: 'Esta semana',
};

// El backend solo diagnostica estos formatos (POST /analysis/files/{file_id})
const REANALYZABLE_EXTENSIONS = new Set(['.pdf', '.docx', '.pptx']);

interface FormatStyle {
  icon: React.ComponentType<{ size?: number; strokeWidth?: number }>;
  color: string;
  background: string;
}

function getFormatStyle(extension: string): FormatStyle {
  switch (extension) {
    case '.pdf':
      return { icon: FileText, color: '#D83A45', background: '#FDEBEC' };
    case '.doc':
    case '.docx':
      return { icon: FileText, color: '#336ACC', background: '#EAF1FC' };
    case '.ppt':
    case '.pptx':
      return { icon: Presentation, color: '#9A5700', background: '#FFF4E0' };
    case '.png':
    case '.jpg':
    case '.jpeg':
    case '.svg':
    case '.webp':
      return { icon: FileImage, color: '#15734D', background: '#E7F5EE' };
    case '.mp3':
    case '.wav':
    case '.ogg':
    case '.m4a':
      return { icon: FileAudio, color: '#6B46C1', background: '#F1ECFB' };
    case '.md':
    case '.txt':
    case '.html':
    case '.json':
      return { icon: FileCode, color: '#005E7A', background: '#E2F3F5' };
    default:
      return { icon: FileIcon, color: '#5C6A79', background: '#EEF2F6' };
  }
}

function getFormatLabel(extension: string): string {
  return extension ? extension.slice(1).toUpperCase() : 'ARCHIVO';
}

function isToday(iso: string, now: Date): boolean {
  const date = new Date(iso);
  return (
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  );
}

function formatDateTime(iso: string | null): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('es-AR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** "Vence en 6 días", "Vence en 5 h", "Vence en 20 min". */
function formatTimeLeft(iso: string, now: Date): string {
  const ms = new Date(iso).getTime() - now.getTime();
  if (Number.isNaN(ms)) return '';
  if (ms <= 0) return 'Vencido';
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 60) return `Vence en ${Math.max(1, minutes)} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `Vence en ${hours} h`;
  const days = Math.floor(hours / 24);
  return `Vence en ${days} ${days === 1 ? 'día' : 'días'}`;
}

function isExpiringSoon(iso: string, now: Date): boolean {
  const ms = new Date(iso).getTime() - now.getTime();
  return ms > 0 && ms < 24 * 60 * 60 * 1000;
}

function getErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof ApiError || err instanceof Error) {
    return err.message || fallback;
  }
  return fallback;
}

/** Descarga sin abrir pestañas: la URL firmada responde con `Content-Disposition: attachment`. */
function triggerDownload(url: string): void {
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}

async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Sin permiso de portapapeles: el enlace queda visible para copiarlo a mano
  }
  return false;
}

// ---------------------------------------------------------------------------
// Vista principal
// ---------------------------------------------------------------------------

export function MyMaterialsView({
  onGoToAnalysis,
  onReanalyze,
  onFileDeleted,
}: MyMaterialsViewProps) {
  const [files, setFiles] = useState<FileInfo[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [kindFilter, setKindFilter] = useState<KindFilter>('all');
  const [query, setQuery] = useState<string>('');
  const [collapsed, setCollapsed] = useState<Record<GroupId, boolean>>({
    today: false,
    week: false,
  });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [now, setNow] = useState<Date>(() => new Date());

  const lastTriggerRef = useRef<HTMLButtonElement | null>(null);

  const loadFiles = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await listFiles();
      // Las subidas sin confirmar no se pueden usar y el backend las limpia solo
      setFiles(data.filter((f) => f.status === 'uploaded'));
      setNow(new Date());
    } catch (err) {
      setLoadError(getErrorMessage(err, 'No se pudieron cargar tus materiales.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadFiles();
  }, [loadFiles]);

  // Refresca el "Vence en..." cada minuto
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  const visibleFiles = useMemo(() => {
    const term = query.trim().toLocaleLowerCase('es');
    return files.filter((f) => {
      if (new Date(f.expires_at).getTime() <= now.getTime()) return false;
      if (kindFilter !== 'all' && f.kind !== kindFilter) return false;
      if (term && !f.filename.toLocaleLowerCase('es').includes(term)) return false;
      return true;
    });
  }, [files, kindFilter, query, now]);

  const groups = useMemo(() => {
    const today: FileInfo[] = [];
    const week: FileInfo[] = [];
    for (const f of visibleFiles) {
      (isToday(f.created_at, now) ? today : week).push(f);
    }
    return [
      { id: 'today' as GroupId, files: today },
      { id: 'week' as GroupId, files: week },
    ].filter((g) => g.files.length > 0);
  }, [visibleFiles, now]);

  const selectedFile = files.find((f) => f.file_id === selectedId) ?? null;

  function openDetail(fileId: string, trigger: HTMLButtonElement) {
    lastTriggerRef.current = trigger;
    setNotice(null);
    setSelectedId(fileId);
  }

  function closeDetail() {
    setSelectedId(null);
    // Devuelve el foco a la tarjeta que abrió el panel
    window.setTimeout(() => lastTriggerRef.current?.focus(), 0);
  }

  function handleDeleted(fileId: string, filename: string) {
    setFiles((prev) => prev.filter((f) => f.file_id !== fileId));
    setSelectedId(null);
    setNotice(`Se eliminó «${filename}».`);
    onFileDeleted?.(fileId);
  }

  const totalLabel = `${visibleFiles.length} ${visibleFiles.length === 1 ? 'archivo' : 'archivos'}`;
  const hasFilters = kindFilter !== 'all' || query.trim() !== '';

  return (
    <div className="via-mm-page">
      {/* Cabecera */}
      <header className="via-mm-header">
        <div className="via-mm-header-text">
          <p className="via-mm-eyebrow">Tu archivador</p>
          <h1 className="via-mm-title">Mis materiales</h1>
          <p className="via-mm-subtitle">
            Encontrá los contenidos que subiste y los que generaste con VIA, descargalos o
            compartilos con tus estudiantes mediante un enlace.
          </p>
        </div>
        <div className="via-mm-header-actions">
          <button
            type="button"
            className="via-btn via-btn-primary via-mm-pill-btn"
            onClick={onGoToAnalysis}
          >
            <FileUp size={18} aria-hidden="true" />
            <span>Subir material</span>
          </button>
        </div>
      </header>

      {/* Filtros y búsqueda */}
      <section className="via-mm-card via-mm-toolbar" aria-label="Filtrar materiales">
        <div className="via-mm-chips" role="group" aria-label="Filtrar por origen">
          {KIND_FILTERS.map((filter) => {
            const active = kindFilter === filter.id;
            return (
              <button
                key={filter.id}
                type="button"
                className={`via-mm-chip ${active ? 'active' : ''}`}
                aria-pressed={active}
                onClick={() => setKindFilter(filter.id)}
              >
                {filter.label}
              </button>
            );
          })}
        </div>
        <div className="via-mm-search">
          <Search size={18} className="via-mm-search-icon" aria-hidden="true" />
          <label htmlFor="via-mm-search-input" className="via-mm-sr-only">
            Buscar material por nombre
          </label>
          <input
            id="via-mm-search-input"
            type="search"
            placeholder="Buscar material"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      </section>

      {notice && (
        <div className="via-mm-notice" role="status">
          <Check size={16} aria-hidden="true" />
          <span>{notice}</span>
          <button
            type="button"
            className="via-mm-icon-btn"
            onClick={() => setNotice(null)}
            aria-label="Cerrar aviso"
          >
            <X size={16} />
          </button>
        </div>
      )}

      {/* Archivos */}
      <section className="via-mm-files" aria-labelledby="via-mm-files-title">
        <div className="via-mm-section-head">
          <div>
            <h2 id="via-mm-files-title" className="via-mm-section-title">
              Archivos
            </h2>
            <p className="via-mm-section-sub">
              Tus documentos subidos y los materiales generados, ordenados por fecha. Se
              conservan por tiempo limitado: descargá lo que quieras guardar.
            </p>
          </div>
          {!loading && !loadError && (
            <span className="via-mm-count" aria-live="polite">
              {totalLabel}
            </span>
          )}
        </div>

        {loading ? (
          <div className="via-mm-state" role="status">
            <Loader2 size={22} className="via-spin" aria-hidden="true" />
            <span>Cargando tus materiales…</span>
          </div>
        ) : loadError ? (
          <div className="via-mm-state via-mm-state-error" role="alert">
            <AlertTriangle size={20} aria-hidden="true" />
            <span>{loadError}</span>
            <button
              type="button"
              className="via-btn via-btn-outline via-btn-sm"
              onClick={() => void loadFiles()}
            >
              <RefreshCw size={15} aria-hidden="true" />
              <span>Reintentar</span>
            </button>
          </div>
        ) : files.length === 0 ? (
          <div className="via-mm-empty">
            <div className="via-mm-empty-icon" aria-hidden="true">
              <Folder size={26} />
            </div>
            <p className="via-mm-empty-title">Todavía no tenés materiales</p>
            <p className="via-mm-empty-text">
              Cuando subas un documento para analizar o exportes una versión adaptada, lo vas a
              encontrar acá.
            </p>
            <button
              type="button"
              className="via-btn via-btn-primary via-mm-pill-btn"
              onClick={onGoToAnalysis}
            >
              <FileUp size={18} aria-hidden="true" />
              <span>Subir material</span>
            </button>
          </div>
        ) : visibleFiles.length === 0 ? (
          <div className="via-mm-state">
            <span>
              {hasFilters
                ? 'No hay materiales que coincidan con la búsqueda o el filtro.'
                : 'No hay materiales vigentes.'}
            </span>
          </div>
        ) : (
          groups.map((group) => {
            const isCollapsed = collapsed[group.id];
            const listId = `via-mm-group-${group.id}`;
            return (
              <div key={group.id} className="via-mm-group">
                <button
                  type="button"
                  className="via-mm-group-toggle"
                  aria-expanded={!isCollapsed}
                  aria-controls={listId}
                  onClick={() =>
                    setCollapsed((prev) => ({ ...prev, [group.id]: !prev[group.id] }))
                  }
                >
                  <ChevronDown
                    size={16}
                    aria-hidden="true"
                    className={`via-mm-group-chevron ${isCollapsed ? 'collapsed' : ''}`}
                  />
                  <span className="via-mm-group-label">{GROUP_LABELS[group.id]}</span>
                  <span className="via-mm-group-count">{group.files.length}</span>
                </button>
                {!isCollapsed && (
                  <ul id={listId} className="via-mm-grid">
                    {group.files.map((file) => (
                      <li key={file.file_id}>
                        <FileTile
                          file={file}
                          now={now}
                          isSelected={file.file_id === selectedId}
                          onOpen={(trigger) => openDetail(file.file_id, trigger)}
                        />
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })
        )}
      </section>

      {selectedFile && (
        <FileDetailPanel
          key={selectedFile.file_id}
          file={selectedFile}
          now={now}
          onClose={closeDetail}
          onReanalyze={onReanalyze}
          onDeleted={handleDeleted}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Tarjeta de archivo
// ---------------------------------------------------------------------------

interface FileTileProps {
  file: FileInfo;
  now: Date;
  isSelected: boolean;
  onOpen: (trigger: HTMLButtonElement) => void;
}

function FileTile({ file, now, isSelected, onOpen }: FileTileProps) {
  const extension = getFileExtension(file.filename);
  const format = getFormatStyle(extension);
  const Icon = format.icon;
  const soon = isExpiringSoon(file.expires_at, now);

  return (
    <button
      type="button"
      className={`via-mm-tile ${isSelected ? 'selected' : ''}`}
      onClick={(e) => onOpen(e.currentTarget)}
      aria-haspopup="dialog"
      aria-label={`${file.filename}, ${formatBytes(file.size_bytes)}, ${
        file.kind === 'export' ? 'generado por VIA' : 'subido'
      }. ${formatTimeLeft(file.expires_at, now)}. Ver detalle y acciones`}
    >
      <span
        className="via-mm-tile-thumb"
        style={{ backgroundColor: format.background, color: format.color }}
        aria-hidden="true"
      >
        <Icon size={30} strokeWidth={1.9} />
        <span className="via-mm-tile-badge">{getFormatLabel(extension)}</span>
      </span>
      <span className="via-mm-tile-name">{file.filename}</span>
      <span className="via-mm-tile-meta">{formatBytes(file.size_bytes)}</span>
      <span className={`via-mm-tile-expiry ${soon ? 'soon' : ''}`}>
        {formatTimeLeft(file.expires_at, now)}
      </span>
    </button>
  );
}

// ---------------------------------------------------------------------------
// Panel de detalle y acciones
// ---------------------------------------------------------------------------

interface FileDetailPanelProps {
  file: FileInfo;
  now: Date;
  onClose: () => void;
  onReanalyze: (file: FileInfo) => void;
  onDeleted: (fileId: string, filename: string) => void;
}

function FileDetailPanel({ file, now, onClose, onReanalyze, onDeleted }: FileDetailPanelProps) {
  const extension = getFileExtension(file.filename);
  const format = getFormatStyle(extension);
  const Icon = format.icon;
  const canReanalyze = file.kind === 'upload' && REANALYZABLE_EXTENSIONS.has(extension);

  const [shares, setShares] = useState<ShareInfo[]>([]);
  const [sharesLoading, setSharesLoading] = useState<boolean>(true);
  const [sharesError, setSharesError] = useState<string | null>(null);
  const [newShareUrl, setNewShareUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState<boolean>(false);
  const [busy, setBusy] = useState<null | 'download' | 'share' | 'delete' | string>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<boolean>(false);

  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const cancelDeleteRef = useRef<HTMLButtonElement | null>(null);
  const titleId = `via-mm-detail-title-${file.file_id}`;

  const loadShares = useCallback(async () => {
    setSharesLoading(true);
    setSharesError(null);
    try {
      setShares(await listShareLinks(file.file_id));
    } catch (err) {
      setSharesError(getErrorMessage(err, 'No se pudieron cargar los enlaces.'));
    } finally {
      setSharesLoading(false);
    }
  }, [file.file_id]);

  useEffect(() => {
    void loadShares();
  }, [loadShares]);

  useEffect(() => {
    closeBtnRef.current?.focus();
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  // Al pedir confirmación, el foco va a "Cancelar" (la opción segura) y la deja a la vista
  useEffect(() => {
    if (confirmDelete) cancelDeleteRef.current?.focus();
  }, [confirmDelete]);

  async function handleDownload() {
    setBusy('download');
    setActionError(null);
    try {
      const res = await getDownloadUrl(file.file_id);
      triggerDownload(res.download.url);
    } catch (err) {
      setActionError(getErrorMessage(err, 'No se pudo descargar el archivo.'));
    } finally {
      setBusy(null);
    }
  }

  async function handleCreateShare() {
    setBusy('share');
    setActionError(null);
    setCopied(false);
    try {
      const created = await createShareLink(file.file_id);
      setNewShareUrl(created.url);
      setCopied(await copyToClipboard(created.url));
      await loadShares();
    } catch (err) {
      setActionError(getErrorMessage(err, 'No se pudo crear el enlace.'));
    } finally {
      setBusy(null);
    }
  }

  async function handleCopyAgain() {
    if (!newShareUrl) return;
    setCopied(await copyToClipboard(newShareUrl));
  }

  async function handleRevoke(shareId: string) {
    setBusy(shareId);
    setActionError(null);
    try {
      await revokeShareLink(file.file_id, shareId);
      setShares((prev) => prev.filter((s) => s.share_id !== shareId));
    } catch (err) {
      setActionError(getErrorMessage(err, 'No se pudo revocar el enlace.'));
    } finally {
      setBusy(null);
    }
  }

  async function handleDelete() {
    setBusy('delete');
    setActionError(null);
    try {
      await deleteFile(file.file_id);
      onDeleted(file.file_id, file.filename);
    } catch (err) {
      setActionError(getErrorMessage(err, 'No se pudo eliminar el archivo.'));
      setBusy(null);
    }
  }

  return (
    <div className="via-mm-overlay">
      <div className="via-mm-backdrop" onClick={onClose} aria-hidden="true" />
      <aside
        className="via-mm-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div className="via-mm-panel-head">
          <span
            className="via-mm-panel-thumb"
            style={{ backgroundColor: format.background, color: format.color }}
            aria-hidden="true"
          >
            <Icon size={24} strokeWidth={1.9} />
          </span>
          <div className="via-mm-panel-head-text">
            <h2 id={titleId} className="via-mm-panel-title">
              {file.filename}
            </h2>
            <span className={`via-mm-kind-badge ${file.kind}`}>
              {file.kind === 'export' ? 'Generado por VIA' : 'Subido'}
            </span>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            className="via-mm-icon-btn"
            onClick={onClose}
            aria-label="Cerrar detalle del archivo"
          >
            <X size={20} />
          </button>
        </div>

        <div className="via-mm-panel-body">
          <dl className="via-mm-meta">
            <div>
              <dt>Formato</dt>
              <dd>{getFormatLabel(extension)}</dd>
            </div>
            <div>
              <dt>Tamaño</dt>
              <dd>{formatBytes(file.size_bytes)}</dd>
            </div>
            <div>
              <dt>Creado</dt>
              <dd>{formatDateTime(file.created_at)}</dd>
            </div>
            <div>
              <dt>Vencimiento</dt>
              <dd>
                <span
                  className={`via-mm-expiry-pill ${
                    isExpiringSoon(file.expires_at, now) ? 'soon' : ''
                  }`}
                >
                  <Clock size={13} aria-hidden="true" />
                  {formatTimeLeft(file.expires_at, now)}
                </span>
                <span className="via-mm-meta-hint">{formatDateTime(file.expires_at)}</span>
              </dd>
            </div>
          </dl>

          {actionError && (
            <div className="via-mm-inline-error" role="alert">
              <AlertTriangle size={16} aria-hidden="true" />
              <span>{actionError}</span>
            </div>
          )}

          <div className="via-mm-actions">
            <button
              type="button"
              className="via-btn via-btn-primary"
              onClick={() => void handleDownload()}
              disabled={busy !== null}
            >
              {busy === 'download' ? (
                <Loader2 size={16} className="via-spin" aria-hidden="true" />
              ) : (
                <Download size={16} aria-hidden="true" />
              )}
              <span>Descargar</span>
            </button>
            {canReanalyze && (
              <button
                type="button"
                className="via-btn via-btn-outline"
                onClick={() => onReanalyze(file)}
                disabled={busy !== null}
              >
                <ScanSearch size={16} aria-hidden="true" />
                <span>Re-analizar</span>
              </button>
            )}
          </div>

          {/* Compartir (Issue #65) */}
          <section className="via-mm-share" aria-labelledby={`${titleId}-share`}>
            <div className="via-mm-share-head">
              <h3 id={`${titleId}-share`} className="via-mm-subheading">
                Compartir con estudiantes
              </h3>
              <button
                type="button"
                className="via-btn via-btn-outline via-btn-sm"
                onClick={() => void handleCreateShare()}
                disabled={busy !== null}
              >
                {busy === 'share' ? (
                  <Loader2 size={15} className="via-spin" aria-hidden="true" />
                ) : (
                  <Link2 size={15} aria-hidden="true" />
                )}
                <span>Crear enlace</span>
              </button>
            </div>
            <p className="via-mm-help">
              Quien tenga el enlace puede descargar el archivo hasta que lo revoques o venza.
            </p>

            {newShareUrl && (
              <div className="via-mm-new-share">
                <label htmlFor={`${titleId}-url`} className="via-mm-new-share-label">
                  {copied ? 'Enlace copiado al portapapeles' : 'Enlace creado'}
                </label>
                <div className="via-mm-new-share-row">
                  <input
                    id={`${titleId}-url`}
                    type="text"
                    readOnly
                    value={newShareUrl}
                    onFocus={(e) => e.currentTarget.select()}
                  />
                  <button
                    type="button"
                    className="via-btn via-btn-outline via-btn-sm"
                    onClick={() => void handleCopyAgain()}
                  >
                    {copied ? (
                      <Check size={15} aria-hidden="true" />
                    ) : (
                      <Copy size={15} aria-hidden="true" />
                    )}
                    <span>{copied ? 'Copiado' : 'Copiar'}</span>
                  </button>
                </div>
                <p className="via-mm-help via-mm-help-warning" role="status">
                  Guardalo ahora: por seguridad, este enlace no se vuelve a mostrar. Si lo
                  perdés, creá otro.
                </p>
              </div>
            )}

            <h4 className="via-mm-shares-title">Enlaces activos</h4>
            {sharesLoading ? (
              <p className="via-mm-help">Cargando enlaces…</p>
            ) : sharesError ? (
              <p className="via-mm-help" role="alert">
                {sharesError}{' '}
                <button type="button" className="via-mm-link-btn" onClick={() => void loadShares()}>
                  Reintentar
                </button>
              </p>
            ) : shares.length === 0 ? (
              <p className="via-mm-help">No hay enlaces activos para este archivo.</p>
            ) : (
              <ul className="via-mm-share-list">
                {shares.map((share) => (
                  <li key={share.share_id} className="via-mm-share-item">
                    <div className="via-mm-share-info">
                      <span className="via-mm-share-opens">
                        {share.access_count}{' '}
                        {share.access_count === 1 ? 'apertura' : 'aperturas'}
                      </span>
                      <span className="via-mm-share-dates">
                        Creado {formatDateTime(share.created_at)} · Vence{' '}
                        {formatDateTime(share.expires_at)}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="via-btn via-mm-btn-outline-danger via-btn-sm"
                      onClick={() => void handleRevoke(share.share_id)}
                      disabled={busy !== null}
                      aria-label={`Revocar enlace creado el ${formatDateTime(share.created_at)}`}
                    >
                      {busy === share.share_id ? (
                        <Loader2 size={15} className="via-spin" aria-hidden="true" />
                      ) : null}
                      <span>Revocar</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Eliminar */}
          <section className="via-mm-danger-zone" aria-label="Eliminar archivo">
            {confirmDelete ? (
              <div className="via-mm-confirm" role="alertdialog" aria-labelledby={`${titleId}-confirm`}>
                <p id={`${titleId}-confirm`}>
                  ¿Eliminar «{file.filename}»? También se revocan sus enlaces compartidos. Esta
                  acción no se puede deshacer.
                </p>
                <div className="via-mm-confirm-actions">
                  <button
                    ref={cancelDeleteRef}
                    type="button"
                    className="via-btn via-btn-outline via-btn-sm"
                    onClick={() => setConfirmDelete(false)}
                    disabled={busy === 'delete'}
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    className="via-btn via-mm-btn-danger via-btn-sm"
                    onClick={() => void handleDelete()}
                    disabled={busy === 'delete'}
                  >
                    {busy === 'delete' ? (
                      <Loader2 size={15} className="via-spin" aria-hidden="true" />
                    ) : (
                      <Trash2 size={15} aria-hidden="true" />
                    )}
                    <span>Sí, eliminar</span>
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                className="via-btn via-mm-btn-outline-danger via-btn-sm"
                onClick={() => setConfirmDelete(true)}
                disabled={busy !== null}
              >
                <Trash2 size={15} aria-hidden="true" />
                <span>Eliminar archivo</span>
              </button>
            )}
          </section>
        </div>
      </aside>
    </div>
  );
}
