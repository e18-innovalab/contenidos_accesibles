import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  FileCode2,
  GitBranch,
  List,
  Maximize2,
  Minimize2,
  Network,
  RotateCcw,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  buildMindMapAriaLabel,
  mindMapToMermaid,
  type MindMapLayout,
  type MindMapNode,
} from '../utils/mindMapMermaid';
import { downloadSvg, downloadSvgAsPng } from '../utils/svgExport';

interface FallbackListItem {
  text: string;
  highlight?: string;
}

interface MindMapViewerProps {
  root: MindMapNode;
  title: string;
  fallbackItems?: FallbackListItem[];
}

type ViewMode = MindMapLayout | 'list';

let mermaidInitialized = false;

async function getMermaid() {
  const mod = await import('mermaid');
  const mermaid = mod.default;
  if (!mermaidInitialized) {
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      theme: 'base',
      flowchart: {
        htmlLabels: false,
        curve: 'basis',
        nodeSpacing: 28,
        rankSpacing: 46,
        padding: 12,
      },
      mindmap: {
        padding: 16,
        maxNodeWidth: 210,
      },
      themeVariables: {
        fontFamily: 'Open Sans, Nunito, system-ui, sans-serif',
        fontSize: '14px',
        primaryColor: '#063f4e',
        primaryTextColor: '#ffffff',
        primaryBorderColor: '#063f4e',
        secondaryColor: '#e6f2fc',
        secondaryTextColor: '#101e37',
        secondaryBorderColor: '#0072ce',
        tertiaryColor: '#e2f3f5',
        tertiaryTextColor: '#063f4e',
        tertiaryBorderColor: '#0d5c70',
        lineColor: '#2488a6',
        background: '#ffffff',
      },
    });
    mermaidInitialized = true;
  }
  return mermaid;
}

export function MindMapViewer({ root, title, fallbackItems = [] }: MindMapViewerProps) {
  const rawId = useId();
  const safeId = useMemo(() => `via_mm_${rawId.replace(/[^a-zA-Z0-9]/g, '')}`, [rawId]);

  const [mode, setMode] = useState<ViewMode>('hierarchy');
  const [svgMarkup, setSvgMarkup] = useState<string>('');
  const [renderError, setRenderError] = useState<string | null>(null);
  const [isRendering, setIsRendering] = useState<boolean>(false);
  const [zoom, setZoom] = useState<number>(1);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [exportingPng, setExportingPng] = useState<boolean>(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState<boolean>(false);

  const canvasRef = useRef<HTMLDivElement | null>(null);

  const mermaidCode = useMemo(() => {
    const layout: MindMapLayout = mode === 'radial' ? 'radial' : 'hierarchy';
    return mindMapToMermaid(root, layout);
  }, [root, mode]);

  const ariaLabel = useMemo(() => buildMindMapAriaLabel(root), [root]);

  useEffect(() => {
    if (mode === 'list') return;
    let cancelled = false;

    async function renderDiagram() {
      setIsRendering(true);
      setRenderError(null);
      try {
        const mermaid = await getMermaid();
        const renderId = `${safeId}_${mode}_${Date.now()}`;
        const { svg } = await mermaid.render(renderId, mermaidCode);
        if (!cancelled) {
          setSvgMarkup(svg);
        }
      } catch (err) {
        if (!cancelled) {
          setRenderError(
            err instanceof Error
              ? err.message
              : 'No se pudo dibujar el diagrama. Podés consultar la vista de lista.',
          );
          setSvgMarkup('');
        }
      } finally {
        if (!cancelled) setIsRendering(false);
      }
    }

    void renderDiagram();
    return () => {
      cancelled = true;
    };
  }, [mermaidCode, mode, safeId]);

  useEffect(() => {
    if (!isFullscreen) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setIsFullscreen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isFullscreen]);

  function getSvgElement(): SVGSVGElement | null {
    return canvasRef.current?.querySelector('svg') ?? null;
  }

  async function handleDownloadPng() {
    const svgEl = getSvgElement();
    if (!svgEl) return;
    setExportingPng(true);
    setExportError(null);
    try {
      await downloadSvgAsPng(svgEl, title, 2);
    } catch (err) {
      setExportError(
        err instanceof Error ? err.message : 'No se pudo exportar la imagen PNG.',
      );
    } finally {
      setExportingPng(false);
    }
  }

  function handleDownloadSvg() {
    const svgEl = getSvgElement();
    if (!svgEl) return;
    setExportError(null);
    downloadSvg(svgEl, title);
  }

  async function handleCopyMermaid() {
    try {
      await navigator.clipboard.writeText(mermaidCode);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      setExportError('No se pudo copiar el código Mermaid al portapapeles.');
    }
  }

  const adjustZoom = (delta: number) =>
    setZoom((prev) => Math.max(0.5, Math.min(2.2, Math.round((prev + delta) * 10) / 10)));

  const viewerContent = (
    <div className={`via-mindmap-viewer${isFullscreen ? ' is-fullscreen' : ''}`}>
      <div className="via-mindmap-toolbar">
        <div className="via-mindmap-modes" role="tablist" aria-label="Modo de visualización del mapa mental">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'hierarchy'}
            className={`via-mindmap-tab${mode === 'hierarchy' ? ' active' : ''}`}
            onClick={() => {
              setMode('hierarchy');
              setZoom(1);
            }}
          >
            <GitBranch size={14} aria-hidden="true" />
            <span>Esquema</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'radial'}
            className={`via-mindmap-tab${mode === 'radial' ? ' active' : ''}`}
            onClick={() => {
              setMode('radial');
              setZoom(1);
            }}
          >
            <Network size={14} aria-hidden="true" />
            <span>Mapa radial</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'list'}
            className={`via-mindmap-tab${mode === 'list' ? ' active' : ''}`}
            onClick={() => setMode('list')}
          >
            <List size={14} aria-hidden="true" />
            <span>Lista accesible</span>
          </button>
        </div>

        <div className="via-mindmap-actions">
          {mode !== 'list' && (
            <div className="via-mindmap-zoom-group" aria-label="Controles de zoom">
              <button
                type="button"
                className="via-mindmap-icon-btn"
                title="Alejar"
                aria-label="Alejar mapa mental"
                onClick={() => adjustZoom(-0.2)}
              >
                <ZoomOut size={15} />
              </button>
              <span className="via-mindmap-zoom-label">{Math.round(zoom * 100)}%</span>
              <button
                type="button"
                className="via-mindmap-icon-btn"
                title="Acercar"
                aria-label="Acercar mapa mental"
                onClick={() => adjustZoom(0.2)}
              >
                <ZoomIn size={15} />
              </button>
              <button
                type="button"
                className="via-mindmap-icon-btn"
                title="Restablecer zoom"
                aria-label="Restablecer zoom"
                onClick={() => setZoom(1)}
              >
                <RotateCcw size={14} />
              </button>
              <button
                type="button"
                className="via-mindmap-icon-btn"
                title={isFullscreen ? 'Salir de pantalla completa' : 'Pantalla completa'}
                aria-label={isFullscreen ? 'Salir de pantalla completa' : 'Ver en pantalla completa'}
                onClick={() => setIsFullscreen((prev) => !prev)}
              >
                {isFullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
              </button>
            </div>
          )}

          {mode !== 'list' && svgMarkup && (
            <>
              <button
                type="button"
                className="via-btn via-btn-primary via-btn-sm"
                disabled={exportingPng}
                onClick={() => void handleDownloadPng()}
              >
                <Download size={14} aria-hidden="true" />
                <span>{exportingPng ? 'Generando PNG...' : 'Descargar imagen (PNG)'}</span>
              </button>
              <button
                type="button"
                className="via-btn via-btn-outline via-btn-sm"
                onClick={handleDownloadSvg}
                title="Descargar en formato vectorial SVG"
              >
                <FileCode2 size={14} aria-hidden="true" />
                <span>SVG</span>
              </button>
              <button
                type="button"
                className="via-btn via-btn-outline via-btn-sm"
                onClick={() => void handleCopyMermaid()}
                title="Copiar código Mermaid (compatible con Obsidian y Notion)"
              >
                {copiedCode ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                <span>{copiedCode ? 'Copiado' : 'Mermaid'}</span>
              </button>
            </>
          )}
        </div>
      </div>

      {exportError && (
        <p className="via-mindmap-error" role="alert">
          {exportError}
        </p>
      )}

      {mode === 'list' ? (
        <div className="via-showcase-items">
          {fallbackItems.map((entry, idx) => (
            <div key={`${idx}-${entry.text.slice(0, 16)}`} className="via-showcase-item">
              <span className="via-showcase-item-num">{String(idx + 1).padStart(2, '0')}</span>
              <p>{entry.text}</p>
            </div>
          ))}
        </div>
      ) : (
        <div
          className="via-mindmap-canvas-scroll"
          role="img"
          aria-label={ariaLabel}
        >
          {isRendering && (
            <div className="via-mindmap-loading">Dibujando mapa mental...</div>
          )}
          {renderError && !isRendering && (
            <div className="via-mindmap-error" role="alert">
              {renderError}
            </div>
          )}
          {svgMarkup && !renderError && (
            <div
              ref={canvasRef}
              className="via-mindmap-svg-wrap"
              style={{
                transform: `scale(${zoom})`,
                transformOrigin: 'top left',
              }}
              dangerouslySetInnerHTML={{ __html: svgMarkup }}
            />
          )}
        </div>
      )}
    </div>
  );

  if (isFullscreen) {
    return (
      <div
        className="via-mindmap-modal-backdrop"
        role="dialog"
        aria-modal="true"
        aria-label={`Mapa mental: ${title}`}
      >
        {viewerContent}
      </div>
    );
  }

  return viewerContent;
}
