import { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  BookOpen,
  ListTree,
  Eye,
  Sparkles,
  ArrowRight,
  RotateCcw,
  Save,
  Undo2,
  XCircle,
} from 'lucide-react';
import {
  ApiError,
  createAdaptationProposal,
  decideAdaptation,
  getAdaptationProposal,
  listAdaptations,
  undoAdaptation,
} from '../services/api';
import { PdfPreview } from './PdfPreview';
import type {
  AccessibilityAnalysisResponse,
  AdaptationProposal,
  AdaptationType,
  Barrier,
  Dimension,
} from '../types/analysis';

interface AnalysisResultsProps {
  data: AccessibilityAnalysisResponse | null;
  sourceFile: File | null;
  originalSourceText: string;
  onGenerateAdapted?: () => void;
  onViewAdapted?: (proposals: Record<string, AdaptationProposal>) => void;
  onResetAnalysis?: () => void;
}

const ADAPTATION_TYPE_OPTIONS: { value: AdaptationType; label: string }[] = [
  { value: 'lenguaje_claro', label: 'Lenguaje claro' },
  { value: 'consigna_en_pasos', label: 'Consigna en pasos' },
  { value: 'reorganizar', label: 'Reorganizar en bloques' },
  { value: 'mejorar_estructura', label: 'Mejorar estructura' },
];

function inferDefaultAdaptationType(category: string, issue: string): AdaptationType {
  const text = `${category} ${issue}`.toLowerCase();
  if (text.includes('paso') || text.includes('acción') || text.includes('accion') || text.includes('consigna')) {
    return 'consigna_en_pasos';
  }
  if (text.includes('estructur') || text.includes('título') || text.includes('titulo') || text.includes('lista')) {
    return 'mejorar_estructura';
  }
  if (text.includes('párrafo') || text.includes('parrafo') || text.includes('extens') || text.includes('reorganiz')) {
    return 'reorganizar';
  }
  return 'lenguaje_claro';
}

function isSevereBarrier(severity?: string): boolean {
  const normalized = (severity || '').toLowerCase();
  return normalized === 'barrera_detectada' || normalized === 'high' || normalized === 'alta';
}

function isPlaceholderFragment(text?: string | null): boolean {
  const trimmed = (text ?? '').trim();
  return !trimmed || (trimmed.startsWith('[') && trimmed.endsWith(']'));
}

function getGlobalBarrierHint(category: string): string {
  const cat = (category || '').toLowerCase();
  if (cat.includes('estructur')) {
    return 'Esta barrera de estructura evalúa la organización general del documento (títulos, jerarquía o secciones) y no señala un párrafo puntual. Para pedir una propuesta con IA, pegá abajo el fragmento específico del material que querés reorganizar (mín. 10 caracteres).';
  }
  if (cat.includes('visual')) {
    return 'Esta barrera de accesibilidad visual evalúa el formato del archivo (tipografía, contraste o imágenes) y no un fragmento de texto puntual. Corregila en el documento original o pegá abajo un fragmento concreto si querés adaptar su redacción (mín. 10 caracteres).';
  }
  return 'Esta barrera corresponde a una evaluación general del documento y no cita un fragmento textual. Para generar una propuesta con IA, pegá abajo el fragmento específico del material (mín. 10 caracteres).';
}

const BATCH_INTERVAL_MS = 1500;
const MAX_RETRY_WAIT_SECONDS = 90;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

export function AnalysisResults({
  data,
  sourceFile,
  originalSourceText,
  onGenerateAdapted,
  onViewAdapted,
  onResetAnalysis,
}: AnalysisResultsProps) {
  const [openDimensions, setOpenDimensions] = useState<Record<string, boolean>>({});
  const [openBarriers, setOpenBarriers] = useState<Record<string, boolean>>({});

  // Estado de propuestas por barrier.id
  const [proposalsByBarrier, setProposalsByBarrier] = useState<Record<string, AdaptationProposal>>({});
  const [selectedTypeByBarrier, setSelectedTypeByBarrier] = useState<Record<string, AdaptationType>>({});
  const [editableTextByBarrier, setEditableTextByBarrier] = useState<Record<string, string>>({});
  const [customFragmentByBarrier, setCustomFragmentByBarrier] = useState<Record<string, string>>({});

  // Estados de carga y error por barrera
  const [generatingByBarrier, setGeneratingByBarrier] = useState<Record<string, boolean>>({});
  const [savingByBarrier, setSavingByBarrier] = useState<Record<string, boolean>>({});
  const [errorByBarrier, setErrorByBarrier] = useState<Record<string, string | null>>({});
  const [batchGenerating, setBatchGenerating] = useState<boolean>(false);
  const [batchProgress, setBatchProgress] = useState<{ done: number; total: number } | null>(null);
  const [batchWaitSeconds, setBatchWaitSeconds] = useState<number | null>(null);
  const [batchNotice, setBatchNotice] = useState<string | null>(null);
  const batchCancelRef = useRef<boolean>(false);

  useEffect(() => {
    if (!data?.analysis_id) return;
    let cancelled = false;

    listAdaptations(data.analysis_id)
      .then((existingProposals) => {
        if (cancelled || !Array.isArray(existingProposals)) return;
        const latestByBarrier: Record<string, AdaptationProposal> = {};
        for (const prop of existingProposals) {
          latestByBarrier[prop.barrier_id] = prop;
        }
        setProposalsByBarrier(latestByBarrier);
        setEditableTextByBarrier((prev) => {
          const next = { ...prev };
          for (const [bId, prop] of Object.entries(latestByBarrier)) {
            if (next[bId] === undefined) {
              next[bId] = prop.final_text ?? prop.edited_text ?? prop.proposed_text;
            }
          }
          return next;
        });
      })
      .catch(() => {
        // Si no hay propuestas previas o el diagnóstico es local/sin persistencia, no bloquea la vista
      });

    return () => {
      cancelled = true;
    };
  }, [data?.analysis_id]);

  if (!data) return null;

  const { analysis_id, estimated_score, summary, dimensions, barriers } = data;

  const resolvedCount = Object.values(proposalsByBarrier).filter(
    (p) => p.status === 'aceptada' || p.status === 'editada'
  ).length;

  const criticalDimensionsCount = dimensions
    ? dimensions.filter((d) => {
        const st = (d.status || '').toLowerCase();
        return st !== 'correcta' && st !== 'ok' && st !== 'óptimo' && st !== 'optimo';
      }).length
    : 0;

  function toggleDimension(category: string) {
    setOpenDimensions((prev) => ({
      ...prev,
      [category]: prev[category] === undefined ? false : !prev[category],
    }));
  }

  function toggleBarrier(barrier: Barrier) {
    setOpenBarriers((prev) => {
      const nextOpen = !prev[barrier.id];
      if (nextOpen) {
        setSelectedTypeByBarrier((typePrev) => ({
          ...typePrev,
          [barrier.id]:
            typePrev[barrier.id] ?? inferDefaultAdaptationType(barrier.category, barrier.issue),
        }));
        setEditableTextByBarrier((textPrev) => {
          if (textPrev[barrier.id] !== undefined) return textPrev;
          const existing = proposalsByBarrier[barrier.id];
          const safeOriginal = isPlaceholderFragment(barrier.original_text)
            ? ''
            : (barrier.original_text ?? '');
          const initialText =
            existing?.final_text ??
            existing?.edited_text ??
            existing?.proposed_text ??
            barrier.suggested_rewrite ??
            safeOriginal;
          return { ...textPrev, [barrier.id]: initialText };
        });
      }
      return { ...prev, [barrier.id]: nextOpen };
    });
  }

  async function handleGenerateAiSuggestion(barrier: Barrier) {
    if (!analysis_id) {
      setErrorByBarrier((prev) => ({
        ...prev,
        [barrier.id]: 'No se encontró un ID de diagnóstico válido para generar propuestas con IA.',
      }));
      return;
    }

    const adaptationType =
      selectedTypeByBarrier[barrier.id] ?? inferDefaultAdaptationType(barrier.category, barrier.issue);
    const isGlobal = isPlaceholderFragment(barrier.original_text);
    const customFragment = (customFragmentByBarrier[barrier.id] ?? '').trim();

    if (isGlobal && (customFragment.length < 10 || isPlaceholderFragment(customFragment))) {
      setErrorByBarrier((prev) => ({
        ...prev,
        [barrier.id]: getGlobalBarrierHint(barrier.category),
      }));
      return;
    }

    const fragmentToSend =
      customFragment.length >= 10 && !isPlaceholderFragment(customFragment)
        ? customFragment
        : undefined;

    setGeneratingByBarrier((prev) => ({ ...prev, [barrier.id]: true }));
    setErrorByBarrier((prev) => ({ ...prev, [barrier.id]: null }));

    try {
      const proposal = await createAdaptationProposal(
        {
          analysis_id,
          barrier_id: barrier.id,
          adaptation_type: adaptationType,
          fragment: fragmentToSend,
        },
        { mock: false }
      );

      setProposalsByBarrier((prev) => ({ ...prev, [barrier.id]: proposal }));
      setEditableTextByBarrier((prev) => ({ ...prev, [barrier.id]: proposal.proposed_text }));
    } catch (err) {
      if (err instanceof ApiError && err.status === 409 && err.proposal_id) {
        try {
          const pendingProp = await getAdaptationProposal(err.proposal_id);
          setProposalsByBarrier((prev) => ({ ...prev, [barrier.id]: pendingProp }));
          setEditableTextByBarrier((prev) => ({
            ...prev,
            [barrier.id]: pendingProp.proposed_text,
          }));
          setErrorByBarrier((prev) => ({
            ...prev,
            [barrier.id]:
              'Ya existe una propuesta pendiente para esta barrera. Se cargó para que puedas aceptarla, editarla o descartarla.',
          }));
        } catch {
          setErrorByBarrier((prev) => ({
            ...prev,
            [barrier.id]: err.message,
          }));
        }
      } else if (err instanceof ApiError) {
        setErrorByBarrier((prev) => ({ ...prev, [barrier.id]: err.message }));
      } else {
        setErrorByBarrier((prev) => ({
          ...prev,
          [barrier.id]: 'Ocurrió un error al generar la sugerencia con IA.',
        }));
      }
    } finally {
      setGeneratingByBarrier((prev) => ({ ...prev, [barrier.id]: false }));
    }
  }

  async function waitWithCountdown(seconds: number): Promise<boolean> {
    for (let remaining = seconds; remaining > 0; remaining -= 1) {
      if (batchCancelRef.current) {
        setBatchWaitSeconds(null);
        return false;
      }
      setBatchWaitSeconds(remaining);
      await sleep(1000);
    }
    setBatchWaitSeconds(null);
    return !batchCancelRef.current;
  }

  function handleCancelBatch() {
    batchCancelRef.current = true;
    setBatchWaitSeconds(null);
  }

  async function handleGenerateAllProposals() {
    if (onGenerateAdapted) {
      onGenerateAdapted();
      return;
    }
    if (!analysis_id || !barriers || barriers.length === 0) return;

    const remainingBarriers = barriers.filter((b) => !proposalsByBarrier[b.id]);
    const candidates: Barrier[] = [];
    const skippedGlobal: Barrier[] = [];

    for (const b of remainingBarriers) {
      const customFragment = (customFragmentByBarrier[b.id] ?? '').trim();
      const hasValidCustom =
        customFragment.length >= 10 && !isPlaceholderFragment(customFragment);
      const hasValidOriginal = !isPlaceholderFragment(b.original_text);

      if (hasValidOriginal || hasValidCustom) {
        candidates.push(b);
      } else {
        skippedGlobal.push(b);
      }
    }

    if (candidates.length === 0) {
      if (skippedGlobal.length > 0) {
        setBatchNotice(
          `No hay barreras con fragmento textual pendientes. Las ${skippedGlobal.length} barrera(s) restante(s) son evaluaciones generales (como estructura o formato visual) que no pueden reescribirse automáticamente sin indicar un párrafo puntual; abrí cada una para ver su recomendación o pegar un fragmento.`
        );
      } else {
        setBatchNotice(
          'Todas las barreras adaptables ya tienen una propuesta generada. Revisalas arriba o abrí la versión adaptada.'
        );
      }
      return;
    }

    batchCancelRef.current = false;
    setBatchGenerating(true);
    setBatchWaitSeconds(null);
    setBatchNotice(null);
    setBatchProgress({ done: 0, total: candidates.length });

    let createdCount = 0;
    let failedCount = 0;
    let stoppedByDailyLimit = false;

    for (let i = 0; i < candidates.length; i += 1) {
      if (batchCancelRef.current) break;

      if (i > 0) {
        await sleep(BATCH_INTERVAL_MS);
        if (batchCancelRef.current) break;
      }

      const barrier = candidates[i];
      const adaptationType =
        selectedTypeByBarrier[barrier.id] ?? inferDefaultAdaptationType(barrier.category, barrier.issue);
      const customFragment = (customFragmentByBarrier[barrier.id] ?? '').trim();
      const fragmentToSend =
        customFragment.length >= 10 && !isPlaceholderFragment(customFragment)
          ? customFragment
          : undefined;

      setGeneratingByBarrier((prev) => ({ ...prev, [barrier.id]: true }));
      setErrorByBarrier((prev) => ({ ...prev, [barrier.id]: null }));

      let attempts = 0;
      let handled = false;

      while (!handled && !batchCancelRef.current) {
        attempts += 1;
        try {
          const proposal = await createAdaptationProposal(
            {
              analysis_id,
              barrier_id: barrier.id,
              adaptation_type: adaptationType,
              fragment: fragmentToSend,
            },
            { mock: false }
          );
          setProposalsByBarrier((prev) => ({ ...prev, [barrier.id]: proposal }));
          setEditableTextByBarrier((prev) => ({ ...prev, [barrier.id]: proposal.proposed_text }));
          createdCount += 1;
          handled = true;
        } catch (err) {
          if (err instanceof ApiError && err.status === 409 && err.proposal_id) {
            try {
              const pendingProp = await getAdaptationProposal(err.proposal_id);
              setProposalsByBarrier((prev) => ({ ...prev, [barrier.id]: pendingProp }));
              setEditableTextByBarrier((prev) => ({
                ...prev,
                [barrier.id]: pendingProp.proposed_text,
              }));
              createdCount += 1;
            } catch {
              failedCount += 1;
              setErrorByBarrier((prev) => ({ ...prev, [barrier.id]: err.message }));
            }
            handled = true;
          } else if (err instanceof ApiError && err.status === 429) {
            const rawWait = err.retryAfterSeconds ?? 15;
            if (rawWait > MAX_RETRY_WAIT_SECONDS) {
              stoppedByDailyLimit = true;
              failedCount += candidates.length - i;
              setErrorByBarrier((prev) => ({ ...prev, [barrier.id]: err.message }));
              handled = true;
            } else if (attempts <= 2) {
              const waitSec = Math.min(Math.max(Math.ceil(rawWait) + 1, 3), MAX_RETRY_WAIT_SECONDS);
              const keepGoing = await waitWithCountdown(waitSec);
              if (!keepGoing) {
                handled = true;
              }
            } else {
              failedCount += 1;
              setErrorByBarrier((prev) => ({ ...prev, [barrier.id]: err.message }));
              handled = true;
            }
          } else {
            failedCount += 1;
            setErrorByBarrier((prev) => ({
              ...prev,
              [barrier.id]:
                err instanceof ApiError
                  ? err.message
                  : 'Ocurrió un error al generar la sugerencia con IA.',
            }));
            handled = true;
          }
        }
      }

      setGeneratingByBarrier((prev) => ({ ...prev, [barrier.id]: false }));
      setBatchProgress({ done: i + 1, total: candidates.length });

      if (stoppedByDailyLimit || batchCancelRef.current) {
        break;
      }
    }

    setBatchGenerating(false);
    setBatchWaitSeconds(null);
    setBatchProgress(null);

    const parts: string[] = [];
    if (batchCancelRef.current) {
      parts.push(
        `Generación detenida: se completaron ${createdCount} de ${candidates.length} propuestas.`
      );
    } else if (stoppedByDailyLimit) {
      parts.push(
        `Se alcanzó el límite diario de solicitudes de IA luego de generar ${createdCount} propuesta(s).`
      );
    } else if (failedCount === 0) {
      parts.push(
        `Se generaron ${createdCount} propuesta(s) con IA. Abrí cada barrera para revisarlas y guardar los cambios.`
      );
    } else {
      parts.push(
        `Se generaron ${createdCount} propuesta(s) y ${failedCount} no pudieron completarse.`
      );
    }

    if (skippedGlobal.length > 0) {
      parts.push(
        `Se omitieron ${skippedGlobal.length} barrera(s) globales (de estructura o formato visual) porque no señalan un párrafo puntual; podés ver su recomendación o pegar un fragmento dentro de cada una.`
      );
    }

    setBatchNotice(parts.join(' '));
  }

  function handleApplyProposalToEditor(barrierId: string, text: string) {
    setEditableTextByBarrier((prev) => ({ ...prev, [barrierId]: text }));
  }

  async function handleSaveDecision(barrier: Barrier) {
    const proposal = proposalsByBarrier[barrier.id];
    const currentText = (editableTextByBarrier[barrier.id] ?? '').trim();

    if (!currentText) {
      setErrorByBarrier((prev) => ({
        ...prev,
        [barrier.id]: 'La versión editable no puede estar vacía para guardar cambios.',
      }));
      return;
    }

    if (!proposal) {
      setErrorByBarrier((prev) => ({
        ...prev,
        [barrier.id]: 'Primero generá una sugerencia con IA para registrar la decisión en el backend.',
      }));
      return;
    }

    setSavingByBarrier((prev) => ({ ...prev, [barrier.id]: true }));
    setErrorByBarrier((prev) => ({ ...prev, [barrier.id]: null }));

    try {
      let activeProposal = proposal;
      if (activeProposal.status !== 'pendiente') {
        activeProposal = await undoAdaptation(activeProposal.proposal_id);
      }

      const isModified = currentText !== activeProposal.proposed_text.trim();
      const updated = await decideAdaptation(
        activeProposal.proposal_id,
        isModified
          ? { decision: 'editada', edited_text: currentText }
          : { decision: 'aceptada' }
      );

      setProposalsByBarrier((prev) => ({ ...prev, [barrier.id]: updated }));
      setEditableTextByBarrier((prev) => ({
        ...prev,
        [barrier.id]: updated.final_text ?? currentText,
      }));
    } catch (err) {
      setErrorByBarrier((prev) => ({
        ...prev,
        [barrier.id]: err instanceof ApiError ? err.message : 'No se pudo guardar la decisión.',
      }));
    } finally {
      setSavingByBarrier((prev) => ({ ...prev, [barrier.id]: false }));
    }
  }

  async function handleDiscardProposal(barrierId: string) {
    const proposal = proposalsByBarrier[barrierId];
    if (!proposal) return;

    setSavingByBarrier((prev) => ({ ...prev, [barrierId]: true }));
    setErrorByBarrier((prev) => ({ ...prev, [barrierId]: null }));

    try {
      let activeProposal = proposal;
      if (activeProposal.status !== 'pendiente') {
        activeProposal = await undoAdaptation(activeProposal.proposal_id);
      }
      const updated = await decideAdaptation(activeProposal.proposal_id, {
        decision: 'descartada',
      });
      setProposalsByBarrier((prev) => ({ ...prev, [barrierId]: updated }));
    } catch (err) {
      setErrorByBarrier((prev) => ({
        ...prev,
        [barrierId]: err instanceof ApiError ? err.message : 'No se pudo descartar la propuesta.',
      }));
    } finally {
      setSavingByBarrier((prev) => ({ ...prev, [barrierId]: false }));
    }
  }

  async function handleUndoDecision(barrierId: string) {
    const proposal = proposalsByBarrier[barrierId];
    if (!proposal || proposal.status === 'pendiente') return;

    setSavingByBarrier((prev) => ({ ...prev, [barrierId]: true }));
    setErrorByBarrier((prev) => ({ ...prev, [barrierId]: null }));

    try {
      const reverted = await undoAdaptation(proposal.proposal_id);
      setProposalsByBarrier((prev) => ({ ...prev, [barrierId]: reverted }));
      setEditableTextByBarrier((prev) => ({ ...prev, [barrierId]: reverted.proposed_text }));
    } catch (err) {
      setErrorByBarrier((prev) => ({
        ...prev,
        [barrierId]: err instanceof ApiError ? err.message : 'No se pudo deshacer la decisión.',
      }));
    } finally {
      setSavingByBarrier((prev) => ({ ...prev, [barrierId]: false }));
    }
  }

  function getDimensionIcon(category: string) {
    const cat = category.toLowerCase();
    if (cat.includes('comprens')) return <BookOpen size={20} />;
    if (cat.includes('estructur')) return <ListTree size={20} />;
    return <Eye size={20} />;
  }

  const radius = 42;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - (estimated_score / 100) * circumference;

  return (
    <div className="via-detail-container">
      <div className="via-detail-top-meta">
        {onResetAnalysis ? (
          <button type="button" className="via-btn-new-analysis" onClick={onResetAnalysis}>
            <RotateCcw size={16} />
            <span>Nuevo análisis</span>
          </button>
        ) : (
          <span className="via-detail-file-info">Documento analizado</span>
        )}

        <span className="via-status-pill-success">
          <CheckCircle2 size={14} /> ANÁLISIS COMPLETADO
        </span>
      </div>

      <section className="via-summary-card">
        <div className="via-score-column">
          <div className="via-donut-wrapper">
            <svg width="104" height="104" viewBox="0 0 104 104">
              <circle
                cx="52"
                cy="52"
                r={radius}
                fill="none"
                stroke="#E5E9F0"
                strokeWidth="9"
              />
              <circle
                cx="52"
                cy="52"
                r={radius}
                fill="none"
                stroke="#0B6E86"
                strokeWidth="9"
                strokeDasharray={circumference}
                strokeDashoffset={strokeDashoffset}
                strokeLinecap="round"
                transform="rotate(-90 52 52)"
              />
            </svg>
            <div className="via-donut-center">
              <span className="via-donut-number">{estimated_score}</span>
              <span className="via-donut-total">de 100</span>
            </div>
          </div>
          <p className="via-score-caption">
            Nivel orientativo<br />de accesibilidad
          </p>
        </div>

        <div className="via-summary-content">
          <span className="via-section-eyebrow">RESUMEN GENERAL</span>
          <h2 className="via-summary-title">Resultados del análisis de accesibilidad</h2>
          <p className="via-summary-text">
            {summary ||
              'Se analizaron las dimensiones de accesibilidad: comprensión, estructura, presentación visual, representación alternativa y navegación. El puntaje es orientativo y no constituye una certificación formal de accesibilidad.'}
          </p>

          <div className="via-summary-pills">
            {criticalDimensionsCount > 0 && (
              <span className="via-pill-alert via-pill-danger">
                <span className="via-pill-dot">{criticalDimensionsCount}</span>
                Dimensiones requieren atención
              </span>
            )}
            {barriers && barriers.length > 0 && (
              <span className="via-pill-alert via-pill-warning">
                <span className="via-pill-dot">{barriers.length}</span>
                Contenidos para revisar
              </span>
            )}
          </div>
        </div>
      </section>

      <section className="via-findings-section">
        <div className="via-findings-header">
          <div>
            <span className="via-section-eyebrow">REVISIÓN DETALLADA</span>
            <h3 className="via-findings-title">Detalle de hallazgos</h3>
          </div>
          <div className="via-findings-header-right">
            <span className="via-selected-counter">
              {resolvedCount} {resolvedCount === 1 ? 'hallazgo resuelto' : 'hallazgos resueltos'}
            </span>
          </div>
        </div>

        <div className="via-dimensions-accordion-list">
          {dimensions &&
            dimensions.map((dim: Dimension, idx: number) => {
              const dimBarriers = (barriers || []).filter(
                (b) => b.category.toLowerCase() === dim.category.toLowerCase()
              );
              const isOpen =
                openDimensions[dim.category] !== undefined
                  ? openDimensions[dim.category]
                  : idx === 0;

              return (
                <div key={dim.category} className="via-dimension-card">
                  <button
                    type="button"
                    className="via-dimension-header"
                    onClick={() => toggleDimension(dim.category)}
                    aria-expanded={isOpen}
                  >
                    <div className="via-dimension-left">
                      <div className="via-dimension-icon">
                        {getDimensionIcon(dim.category)}
                      </div>
                      <div>
                        <div className="via-dimension-title-row">
                          <span className="via-dimension-name">{dim.category}</span>
                          {dimBarriers.length > 0 && (
                            <span className="via-barrier-count-badge">
                              {dimBarriers.length}{' '}
                              {dimBarriers.length === 1 ? 'Barrera' : 'Barreras'}
                            </span>
                          )}
                        </div>
                        <p className="via-dimension-subtitle">{dim.comment}</p>
                      </div>
                    </div>
                    <span className="via-chevron-icon">
                      {isOpen ? <ChevronUp size={20} /> : <ChevronDown size={20} />}
                    </span>
                  </button>

                  {isOpen && dimBarriers.length > 0 && (
                    <div className="via-dimension-body">
                      {dimBarriers.map((barrier: Barrier) => {
                        const isDetailOpen = Boolean(openBarriers[barrier.id]);
                        const proposal = proposalsByBarrier[barrier.id];
                        const isGlobalBarrier = isPlaceholderFragment(barrier.original_text);
                        const safeOriginalText = isGlobalBarrier ? '' : (barrier.original_text ?? '');
                        const editableText =
                          editableTextByBarrier[barrier.id] ??
                          proposal?.final_text ??
                          proposal?.edited_text ??
                          proposal?.proposed_text ??
                          barrier.suggested_rewrite ??
                          safeOriginalText;
                        const selectedType =
                          selectedTypeByBarrier[barrier.id] ??
                          inferDefaultAdaptationType(barrier.category, barrier.issue);
                        const isGenerating = Boolean(generatingByBarrier[barrier.id]);
                        const isSaving = Boolean(savingByBarrier[barrier.id]);
                        const barrierError = errorByBarrier[barrier.id];
                        const severe = isSevereBarrier(barrier.severity);

                        return (
                          <div key={barrier.id} className="via-barrier-row-wrapper">
                            <div className="via-barrier-row">
                              <div className="via-barrier-main">
                                <span
                                  className={`via-status-dot ${
                                    severe ? 'dot-danger' : 'dot-warning'
                                  }`}
                                />
                                <span className="via-barrier-issue">{barrier.issue}</span>
                                <span
                                  className={`via-barrier-tag ${
                                    severe ? 'tag-danger' : 'tag-warning'
                                  }`}
                                >
                                  {severe ? 'Barrera detectada' : 'Para revisar'}
                                </span>
                                {proposal && proposal.status !== 'pendiente' && (
                                  <span className={`via-proposal-status-badge status-${proposal.status}`}>
                                    {proposal.status === 'aceptada' && '✓ Aceptada'}
                                    {proposal.status === 'editada' && '✎ Editada'}
                                    {proposal.status === 'descartada' && '✕ Descartada'}
                                  </span>
                                )}
                              </div>

                              <div className="via-barrier-actions">
                                <button
                                  type="button"
                                  className="via-btn-detail-toggle"
                                  onClick={() => toggleBarrier(barrier)}
                                >
                                  <span>{isDetailOpen ? 'Ocultar edición' : 'Ver detalles'}</span>
                                  {isDetailOpen ? (
                                    <ChevronUp size={15} />
                                  ) : (
                                    <ChevronDown size={15} />
                                  )}
                                </button>
                              </div>
                            </div>

                            {isDetailOpen && (
                              <div className="via-barrier-expanded-panel">
                                <p className="via-barrier-explanation">{barrier.explanation}</p>
                                <div className="via-barrier-recommendation">
                                  <strong>Recomendación:</strong> {barrier.recommendation}
                                </div>

                                <div className="via-assisted-editor-box">
                                  <div className="via-assisted-header">
                                    <div>
                                      <span className="via-assisted-eyebrow">EDICIÓN ASISTIDA</span>
                                      <h4 className="via-assisted-title">
                                        Revisá y adaptá el enunciado
                                      </h4>
                                    </div>

                                    <div className="via-assisted-controls">
                                      <select
                                        aria-label="Tipo de adaptación con IA"
                                        className="via-adaptation-select"
                                        value={selectedType}
                                        onChange={(e) =>
                                          setSelectedTypeByBarrier((prev) => ({
                                            ...prev,
                                            [barrier.id]: e.target.value as AdaptationType,
                                          }))
                                        }
                                      >
                                        {ADAPTATION_TYPE_OPTIONS.map((opt) => (
                                          <option key={opt.value} value={opt.value}>
                                            {opt.label}
                                          </option>
                                        ))}
                                      </select>

                                      <button
                                        type="button"
                                        className="via-btn via-btn-primary via-btn-sm"
                                        onClick={() => handleGenerateAiSuggestion(barrier)}
                                        disabled={isGenerating || isSaving}
                                      >
                                        <Sparkles size={15} />
                                        <span>
                                          {isGenerating ? 'Generando...' : 'Sugerencias con IA'}
                                        </span>
                                      </button>
                                    </div>
                                  </div>

                                  <div className="via-assisted-workspace">
                                    <PdfPreview
                                      file={sourceFile}
                                      fallbackText={originalSourceText || barrier.original_text || ''}
                                      pageCount={data.metadata?.page_count ?? 1}
                                    />

                                    <div className="via-assisted-editor-column">
                                      <div className="via-original-box">
                                        <span className="via-box-label">Enunciado original</span>
                                        {!isGlobalBarrier ? (
                                          <p className="via-original-text">{barrier.original_text}</p>
                                        ) : (
                                          <div className="via-custom-fragment-wrap">
                                            <p className="via-original-muted">
                                              {getGlobalBarrierHint(barrier.category)}
                                            </p>
                                            <textarea
                                              rows={3}
                                              className="via-textarea"
                                              placeholder="Pegá acá un fragmento específico del material para adaptarlo con IA..."
                                              value={customFragmentByBarrier[barrier.id] ?? ''}
                                              onChange={(e) =>
                                                setCustomFragmentByBarrier((prev) => ({
                                                  ...prev,
                                                  [barrier.id]: e.target.value,
                                                }))
                                              }
                                            />
                                          </div>
                                        )}
                                      </div>

                                      <div className="via-editable-box">
                                        <label
                                          htmlFor={`editable-${barrier.id}`}
                                          className="via-box-label"
                                        >
                                          Versión editable
                                        </label>
                                        <textarea
                                          id={`editable-${barrier.id}`}
                                          rows={4}
                                          className="via-textarea"
                                          value={editableText}
                                          onChange={(e) =>
                                            setEditableTextByBarrier((prev) => ({
                                              ...prev,
                                              [barrier.id]: e.target.value,
                                            }))
                                          }
                                          placeholder="Escribí la versión adaptada o generá una sugerencia con IA..."
                                        />
                                        <div className="via-editable-footer">
                                          <span className="via-text-counter">
                                            {editableText.length} caracteres
                                          </span>

                                          <div className="via-editable-actions">
                                            {proposal && proposal.status !== 'pendiente' && (
                                              <button
                                                type="button"
                                                className="via-btn via-btn-outline via-btn-sm"
                                                onClick={() => handleUndoDecision(barrier.id)}
                                                disabled={isSaving || isGenerating}
                                              >
                                                <Undo2 size={14} />
                                                <span>Deshacer</span>
                                              </button>
                                            )}

                                            {proposal && proposal.status !== 'descartada' && (
                                              <button
                                                type="button"
                                                className="via-btn via-btn-outline-danger via-btn-sm"
                                                onClick={() => handleDiscardProposal(barrier.id)}
                                                disabled={isSaving || isGenerating}
                                              >
                                                <XCircle size={14} />
                                                <span>Descartar</span>
                                              </button>
                                            )}

                                            <button
                                              type="button"
                                              className="via-btn via-btn-yellow via-btn-sm"
                                              onClick={() => handleSaveDecision(barrier)}
                                              disabled={isSaving || isGenerating}
                                            >
                                              <Save size={14} />
                                              <span>
                                                {isSaving ? 'Guardando...' : 'Guardar cambios'}
                                              </span>
                                            </button>
                                          </div>
                                        </div>
                                      </div>

                                      {barrierError && (
                                        <p className="via-validation-error" role="alert">
                                          {barrierError}
                                        </p>
                                      )}

                                    </div>

                                    {(proposal || barrier.suggested_rewrite) && (
                                      <div className="via-proposals-section">
                                        <div className="via-proposals-header">
                                          <span className="via-box-label">
                                            Alternativas sugeridas
                                          </span>
                                        </div>

                                        <div className="via-proposals-grid">
                                          {proposal && (
                                            <div
                                              className={`via-proposal-card ${
                                                editableText.trim() ===
                                                proposal.proposed_text.trim()
                                                  ? 'is-selected'
                                                  : ''
                                              }`}
                                            >
                                              <div className="via-proposal-top">
                                                <span className="via-proposal-index">01</span>
                                                <span className="via-proposal-tag">
                                                  PROPUESTA IA
                                                </span>
                                              </div>
                                              <p className="via-proposal-text">
                                                {proposal.proposed_text}
                                              </p>
                                              <div className="via-proposal-why">
                                                <strong>POR QUÉ SE HACE ESTE CAMBIO</strong>
                                                <p>{proposal.explanation}</p>
                                              </div>
                                              <div className="via-proposal-objective">
                                                <strong>Objetivo conservado:</strong>{' '}
                                                {proposal.preserved_objective}
                                              </div>
                                              <button
                                                type="button"
                                                className="via-btn via-btn-outline via-btn-sm"
                                                onClick={() =>
                                                  handleApplyProposalToEditor(
                                                    barrier.id,
                                                    proposal.proposed_text
                                                  )
                                                }
                                              >
                                                Usar propuesta
                                              </button>
                                            </div>
                                          )}
                                        </div>
                                      </div>
                                    )}
                                  </div>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
        </div>
      </section>

      {batchNotice && (
        <div className="via-notice-banner" role="status">
          {batchNotice}
        </div>
      )}

      <section className="via-ai-cta-banner">
        <div className="via-ai-cta-left">
          <div className="via-ai-cta-icon">
            <Sparkles size={22} />
          </div>
          <div>
            <h4 className="via-ai-cta-title">Generar versión adaptada con IA</h4>
            <p className="via-ai-cta-desc">
              Generá propuestas con IA para todas las barreras detectadas y revisá cada cambio antes de guardarlo.
            </p>
          </div>
        </div>

        <div className="via-ai-cta-buttons">
          <button
            type="button"
            className="via-btn-cta-light"
            disabled={batchGenerating || !analysis_id}
            onClick={() => void handleGenerateAllProposals()}
          >
            <Sparkles size={16} />
            <span>
              {batchGenerating && batchWaitSeconds !== null && batchProgress
                ? `Pausa por límite (${batchWaitSeconds}s) · ${batchProgress.done}/${batchProgress.total}`
                : batchGenerating && batchProgress
                  ? `Generando (${batchProgress.done}/${batchProgress.total})...`
                  : 'Generar propuestas'}
            </span>
          </button>
          {batchGenerating && (
            <button
              type="button"
              className="via-btn-cta-outline"
              onClick={handleCancelBatch}
            >
              <span>Cancelar</span>
            </button>
          )}
          <button
            type="button"
            className="via-btn-cta-outline"
            disabled={batchGenerating}
            onClick={() => onViewAdapted?.(proposalsByBarrier)}
          >
            <span>Ver versión adaptada</span>
            <ArrowRight size={16} />
          </button>
        </div>
      </section>
    </div>
  );
}