import { useState, useEffect, useRef } from 'react';
import { useAuth, AuthenticateWithRedirectCallback } from '@clerk/clerk-react';
import {
  FileUploader,
  type UploadAnalysisProgress,
} from './components/FileUploader';
import { AnalysisProgressView } from './components/AnalysisProgressView';
import { AnalysisResults } from './components/AnalysisResults';
import { AdaptedVersionView } from './components/AdaptedVersionView';
import { LandingPage } from './components/LandingPage';
import { TransformMaterialView } from './components/views/TransformMaterialView';
import { AppLayout } from './components/layout/AppLayout';
import type { NavSectionId } from './components/layout/Sidebar';
import type { AnalysisStage } from './components/layout/Topbar';
import { HomeView } from './components/HomeView';
import { LoginView } from './components/views/LoginView';
import { MetricsView } from './components/views/MetricsView';
import { MyMaterialsView } from './components/views/MyMaterialsView';
import { SettingsView } from './components/views/SettingsView';
import {
  ApiError,
  analyzeFileById,
  analyzeSample,
  uploadFile,
  setAuthTokenProvider,
} from './services/api';
import type {
  AccessibilityAnalysisResponse,
  AdaptationProposal,
  FileInfo,
  SensitiveFinding,
} from './types/analysis';
import { getFileCacheKey } from './utils/fileValidation';
import {
  applyAccessibilityPreferences,
  loadUserPreferences,
} from './utils/userPreferences';

const VALID_SECTIONS: NavSectionId[] = [
  'inicio',
  'analisis',
  'transformar',
  'materiales',
  'metricas',
  'configuracion',
];

function getSectionFromHash(): NavSectionId {
  const raw = window.location.hash.replace(/^#\/?/, '').split('/')[0];
  return VALID_SECTIONS.includes(raw as NavSectionId)
    ? (raw as NavSectionId)
    : 'inicio';
}

interface UploadedFileCache {
  key: string;
  fileId: string;
  filename: string;
  expiresAt: string;
}

type PendingSensitiveRetry =
  | { kind: 'file'; file: File }
  | { kind: 'stored_file'; file: FileInfo }
  | { kind: 'text'; text: string };

export function App() {
  if (window.location.pathname.includes('/sso-callback')) {
    return <AuthenticateWithRedirectCallback />;
  }

  const { getToken, isSignedIn, isLoaded } = useAuth();

  // Configura el proveedor de token de forma síncrona antes de renderizar vistas hijas
  // para evitar requests 401 al entrar directo a #/metricas, #/materiales o #/configuracion.
  if (isLoaded) {
    setAuthTokenProvider(isSignedIn ? () => getToken() : null);
  }

  useEffect(() => {
    if (!isLoaded) return;
    setAuthTokenProvider(isSignedIn ? () => getToken() : null);
    return () => {
      setAuthTokenProvider(null);
    };
  }, [isLoaded, isSignedIn, getToken]);

  const [activeSection, setActiveSection] = useState<NavSectionId>(getSectionFromHash);
  const [currentStage, setCurrentStage] = useState<AnalysisStage>('upload');
  const [loading, setLoading] = useState<boolean>(false);
  const [showAnalysisProgress, setShowAnalysisProgress] = useState<boolean>(false);
  const [progress, setProgress] = useState<UploadAnalysisProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<AccessibilityAnalysisResponse | null>(null);
  const [originalSourceText, setOriginalSourceText] = useState<string>('');
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [sensitiveUploadAlert, setSensitiveUploadAlert] = useState<boolean>(false);
  const [sensitiveFindings, setSensitiveFindings] = useState<SensitiveFinding[]>([]);
  const [dismissedFindingIds, setDismissedFindingIds] = useState<string[]>([]);
  const [pendingSensitiveRetry, setPendingSensitiveRetry] =
    useState<PendingSensitiveRetry | null>(null);
  const [authScreen, setAuthScreen] = useState<'landing' | 'login'>('landing');
  const [adaptedProposals, setAdaptedProposals] = useState<Record<string, AdaptationProposal>>({});
  const [hasAdaptedVersion, setHasAdaptedVersion] = useState<boolean>(false);

  const uploadedCacheRef = useRef<UploadedFileCache | null>(null);

  useEffect(() => {
    applyAccessibilityPreferences(loadUserPreferences());
  }, []);

  useEffect(() => {
    const onHashChange = () => setActiveSection(getSectionFromHash());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  function handleSelectSection(section: NavSectionId) {
    setActiveSection(section);
    window.location.hash = `#/${section}`;
  }

  function clearSensitiveState() {
    setSensitiveUploadAlert(false);
    setSensitiveFindings([]);
    setDismissedFindingIds([]);
    setPendingSensitiveRetry(null);
  }

  async function ensureFileUploaded(file: File): Promise<string> {
    const cacheKey = getFileCacheKey(file);
    const cached = uploadedCacheRef.current;
    if (
      cached &&
      cached.key === cacheKey &&
      new Date(cached.expiresAt).getTime() > Date.now()
    ) {
      return cached.fileId;
    }

    const fileInfo = await uploadFile(file, {
      onStage: (stage) => {
        setProgress({
          step: stage,
          percent: stage === 'uploading' ? 0 : undefined,
        });
      },
      onProgress: (percent) => {
        setProgress({ step: 'uploading', percent });
      },
    });

    uploadedCacheRef.current = {
      key: cacheKey,
      fileId: fileInfo.file_id,
      filename: fileInfo.filename || file.name,
      expiresAt: fileInfo.expires_at,
    };
    return fileInfo.file_id;
  }

  async function handleAnalyzeFile(file: File, dismissed?: string[]) {
    setSourceFile(file);
    setSensitiveUploadAlert(false);
    setSensitiveFindings([]);
    if (!dismissed) {
      setDismissedFindingIds([]);
    }
    setPendingSensitiveRetry(null);
    setLoading(true);
    setShowAnalysisProgress(true);
    setError(null);
    setOriginalSourceText('');
    setHasAdaptedVersion(false);
    setAdaptedProposals({});
    setProgress({ step: 'requesting_url' });
    try {
      const fileId = await ensureFileUploaded(file);
      setProgress({ step: 'analyzing' });
      const data = await analyzeFileById(fileId, {
        mock: false,
        dismissed: dismissed && dismissed.length > 0 ? dismissed : undefined,
      });
      setResults(data);
      setCurrentStage('results');
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        uploadedCacheRef.current = null;
      }
      if (
        err instanceof ApiError &&
        (err.code === 'sensitive_data_detected' || (err.findings?.length ?? 0) > 0)
      ) {
        setSensitiveUploadAlert(true);
        setSensitiveFindings(err.findings ?? []);
        setPendingSensitiveRetry({ kind: 'file', file });
        setError(null);
      } else {
        setError(
          err instanceof Error
            ? err.message
            : 'Error al subir o analizar el documento.',
        );
      }
    } finally {
      setLoading(false);
      setShowAnalysisProgress(false);
      setProgress(null);
    }
  }

  // Re-analiza un archivo ya subido desde "Mis materiales" (Issue #153), sin volver a subirlo
  async function handleReanalyzeStoredFile(file: FileInfo, dismissed?: string[]) {
    handleSelectSection('analisis');
    uploadedCacheRef.current = {
      key: `stored-${file.file_id}`,
      fileId: file.file_id,
      filename: file.filename,
      expiresAt: file.expires_at,
    };
    setSourceFile(null);
    setSensitiveUploadAlert(false);
    setSensitiveFindings([]);
    if (!dismissed) {
      setDismissedFindingIds([]);
    }
    setPendingSensitiveRetry(null);
    setLoading(true);
    setShowAnalysisProgress(true);
    setError(null);
    setOriginalSourceText('');
    setHasAdaptedVersion(false);
    setAdaptedProposals({});
    setProgress({ step: 'analyzing' });
    try {
      const data = await analyzeFileById(file.file_id, {
        mock: false,
        dismissed: dismissed && dismissed.length > 0 ? dismissed : undefined,
      });
      setResults(data);
      setCurrentStage('results');
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        uploadedCacheRef.current = null;
      }
      if (
        err instanceof ApiError &&
        (err.code === 'sensitive_data_detected' || (err.findings?.length ?? 0) > 0)
      ) {
        setSensitiveUploadAlert(true);
        setSensitiveFindings(err.findings ?? []);
        setPendingSensitiveRetry({ kind: 'stored_file', file });
        setError(null);
      } else {
        setError(
          err instanceof Error ? err.message : 'Error al analizar el documento.',
        );
      }
      setResults(null);
      setCurrentStage('upload');
    } finally {
      setLoading(false);
      setShowAnalysisProgress(false);
      setProgress(null);
    }
  }

  async function handleAnalyzeText(text: string, dismissed?: string[]) {
    setSourceFile(null);
    setSensitiveUploadAlert(false);
    setSensitiveFindings([]);
    if (!dismissed) {
      setDismissedFindingIds([]);
    }
    setPendingSensitiveRetry(null);
    setLoading(true);
    setShowAnalysisProgress(false);
    setError(null);
    setOriginalSourceText(text);
    setHasAdaptedVersion(false);
    setAdaptedProposals({});
    setProgress({ step: 'analyzing' });
    try {
      const data = await analyzeSample(text, {
        mock: false,
        dismissed: dismissed && dismissed.length > 0 ? dismissed : undefined,
      });
      setResults(data);
      setCurrentStage('results');
    } catch (err) {
      if (
        err instanceof ApiError &&
        (err.code === 'sensitive_data_detected' || (err.findings?.length ?? 0) > 0)
      ) {
        setSensitiveUploadAlert(true);
        setSensitiveFindings(err.findings ?? []);
        setPendingSensitiveRetry({ kind: 'text', text });
        setError(null);
      } else {
        setError(
          err instanceof Error ? err.message : 'Error al procesar el texto.',
        );
      }
    } finally {
      setLoading(false);
      setProgress(null);
    }
  }

  async function handleDismissSensitiveAndRetry() {
    if (!pendingSensitiveRetry) return;
    const nextDismissed = Array.from(
      new Set([
        ...dismissedFindingIds,
        ...sensitiveFindings.map((f) => f.id),
      ]),
    );
    setDismissedFindingIds(nextDismissed);

    if (pendingSensitiveRetry.kind === 'file') {
      await handleAnalyzeFile(pendingSensitiveRetry.file, nextDismissed);
    } else if (pendingSensitiveRetry.kind === 'stored_file') {
      await handleReanalyzeStoredFile(pendingSensitiveRetry.file, nextDismissed);
    } else {
      await handleAnalyzeText(pendingSensitiveRetry.text, nextDismissed);
    }
  }

  function handleOpenAdaptedVersion(proposals: Record<string, AdaptationProposal>) {
    setAdaptedProposals(proposals);
    setHasAdaptedVersion(true);
    setCurrentStage('adapted');
  }

  function handleResetAnalysis() {
    setResults(null);
    setOriginalSourceText('');
    setSourceFile(null);
    clearSensitiveState();
    setAdaptedProposals({});
    setHasAdaptedVersion(false);
    setError(null);
    setProgress(null);
    setCurrentStage('upload');
  }

  if (!isLoaded) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh', fontFamily: 'sans-serif' }}>
        <p>Cargando sesión...</p>
      </div>
    );
  }

  if (!isSignedIn) {
    return authScreen === 'login' ? (
      <LoginView onBackToLanding={() => setAuthScreen('landing')} />
    ) : (
      <LandingPage onLogin={() => setAuthScreen('login')} />
    );
  }

  const transformInitialSource = results?.analysis_id
    ? {
        analysisId: results.analysis_id,
        fileId: uploadedCacheRef.current?.fileId ?? null,
        filename:
          results.metadata?.filename ||
          uploadedCacheRef.current?.filename ||
          'Material analizado',
        isUploaded: true,
      }
    : uploadedCacheRef.current &&
        new Date(uploadedCacheRef.current.expiresAt).getTime() > Date.now()
      ? {
          fileId: uploadedCacheRef.current.fileId,
          analysisId: null,
          filename: uploadedCacheRef.current.filename,
          isUploaded: true,
        }
      : null;

  return (
    <AppLayout
      activeSection={activeSection}
      onSelectSection={handleSelectSection}
      currentStage={currentStage}
      onSelectStage={setCurrentStage}
      hasResults={Boolean(results)}
      hasAdaptedVersion={hasAdaptedVersion}
      showSensitiveAlert={sensitiveUploadAlert}
      onDismissSensitiveAlert={clearSensitiveState}
    >
      {activeSection === 'inicio' ? (
        <HomeView
          onGoToAnalysis={() => handleSelectSection('analisis')}
          onSelectSection={(section: NavSectionId) => handleSelectSection(section)}
        />
      ) : activeSection === 'transformar' ? (
        <TransformMaterialView
          initialSource={transformInitialSource}
          onSourceChange={(nextSource) => {
            if (nextSource?.fileId && nextSource?.filename) {
              uploadedCacheRef.current = {
                key: `manual-${nextSource.fileId}`,
                fileId: nextSource.fileId,
                filename: nextSource.filename,
                expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
              };
            }
          }}
        />
      ) : activeSection === 'metricas' ? (
        <MetricsView />
      ) : activeSection === 'materiales' ? (
        <MyMaterialsView
          onGoToAnalysis={() => handleSelectSection('analisis')}
          onReanalyze={(file) => void handleReanalyzeStoredFile(file)}
          onFileDeleted={(fileId) => {
            if (uploadedCacheRef.current?.fileId === fileId) {
              uploadedCacheRef.current = null;
            }
          }}
        />
      ) : activeSection === 'configuracion' ? (
        <SettingsView />
      ) : (
        <>
          {error && (
            <div className="via-alert via-alert-danger" role="alert">
              <span>🚨 {error}</span>
              <button
                type="button"
                className="via-alert-close"
                onClick={() => setError(null)}
                aria-label="Cerrar mensaje de error"
              >
                ✕
              </button>
            </div>
          )}

          {sensitiveUploadAlert && sensitiveFindings.length > 0 && (
            <div className="via-alert-banner" role="alert" style={{ marginBottom: '16px' }}>
              <div className="via-alert-content">
                <div>
                  <strong>Se detectaron posibles datos personales en el material</strong>
                  <ul style={{ margin: '8px 0', paddingLeft: '18px', fontSize: '0.88rem' }}>
                    {sensitiveFindings.map((f) => (
                      <li key={f.id}>
                        <strong>{f.label}:</strong> {f.masked} (línea {f.line})
                      </li>
                    ))}
                  </ul>
                  {pendingSensitiveRetry && (
                    <div className="via-alert-actions">
                      <button
                        type="button"
                        className="via-btn via-btn-secondary via-btn-sm"
                        disabled={loading}
                        onClick={() => void handleDismissSensitiveAndRetry()}
                      >
                        Marcar hallazgos como no sensibles y analizar igual
                      </button>
                    </div>
                  )}
                </div>
              </div>
              <button
                type="button"
                className="via-icon-btn"
                aria-label="Cerrar aviso de hallazgos sensibles"
                onClick={clearSensitiveState}
              >
                ✕
              </button>
            </div>
          )}

          {loading && showAnalysisProgress ? (
            <AnalysisProgressView />
          ) : currentStage === 'upload' || !results ? (
            <FileUploader
              onAnalyzeFile={(file) => void handleAnalyzeFile(file)}
              onAnalyzeText={(text) => void handleAnalyzeText(text)}
              onGoToTransform={() => handleSelectSection('transformar')}
              initialFile={sourceFile}
              onClearSensitiveAlert={clearSensitiveState}
              isLoading={loading}
              progress={progress}
            />
          ) : currentStage === 'adapted' ? (
            <AdaptedVersionView
              analysis={results}
              proposalsByBarrier={adaptedProposals}
              originalSourceText={originalSourceText}
              onBackToAnalysis={() => setCurrentStage('results')}
            />
          ) : (
            <div className="via-results-wrapper">
              <AnalysisResults
                data={results}
                sourceFile={sourceFile}
                originalSourceText={originalSourceText}
                onViewAdapted={handleOpenAdaptedVersion}
                onResetAnalysis={handleResetAnalysis}
              />
            </div>
          )}
        </>
      )}
    </AppLayout>
  );
}

export default App;
