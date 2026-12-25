import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Activity, ChevronLeft, ChevronRight, Code2, LogOut, Pause, Play, RotateCcw, Terminal, Waves } from 'lucide-react';
import './style.css';
import { concepts, lessons, type Lesson } from './lessons';

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/+$/, '');

type Change = { name: string; before?: unknown; after: unknown };
type XRaySegment = {
  text: string;
  tone?: 'plain' | 'focus' | 'value' | 'muted' | 'true' | 'false';
};
type XRayStep = {
  kind: 'lookup' | 'compute';
  segments: XRaySegment[];
  note: string;
};
type XRayData = {
  lineText: string;
  steps: XRayStep[];
  outcome?: string;
};
// Each language adapter should normalize its runtime events into this shared scene contract.
type TraceEvent = {
  type: string;
  line: number | null;
  function: string;
  callStack?: string[];
  changes: Change[];
  focus?: { collection: string; index: number };
  xray?: XRayData;
  state: Record<string, unknown>;
  valueTypes?: Record<string, string>;
  output: string;
  narration: string;
};
type TraceResult = { events: TraceEvent[]; output: string; error: string | null };
type SavedWorkspace = { selectedLessonId: string; code: string; programInput: string };
const WORKSPACE_STORAGE_KEY = 'codeflow.workspace.v1';

function readSavedWorkspace(): SavedWorkspace {
  const firstLesson = lessons[0];
  const fallback = { selectedLessonId: firstLesson.id, code: firstLesson.code, programInput: firstLesson.input ?? '' };
  try {
    const saved = JSON.parse(window.localStorage.getItem(WORKSPACE_STORAGE_KEY) ?? 'null') as Partial<SavedWorkspace> | null;
    if (!saved) return fallback;
    const lesson = lessons.find(item => item.id === saved.selectedLessonId) ?? firstLesson;
    return {
      selectedLessonId: lesson.id,
      code: typeof saved.code === 'string' && saved.code.length <= 20_000 ? saved.code : lesson.code,
      programInput: typeof saved.programInput === 'string' && saved.programInput.length <= 5_000 ? saved.programInput : lesson.input ?? '',
    };
  } catch {
    return fallback;
  }
}

function formatTraceValue(value: unknown): string {
  if (value === undefined) return 'not set';
  if (typeof value === 'string') return value;
  if (typeof value === 'object' && value !== null) return JSON.stringify(value);
  return String(value);
}
function isDictionary(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
type AuthUser = { id: string; name: string; email: string; picture?: string | null };
type GoogleCredential = { credential: string };
type GoogleIdentityApi = {
  initialize: (options: { client_id: string; auto_select: false; callback: (response: GoogleCredential) => void }) => void;
  renderButton: (target: HTMLElement, options: { theme: 'outline'; size: 'large'; shape: 'pill'; text: 'continue_with'; width: number; logo_alignment: 'left' }) => void;
  disableAutoSelect: () => void;
};
declare global {
  interface Window { google?: { accounts?: { id?: GoogleIdentityApi } } }
  interface ImportMetaEnv { readonly VITE_GOOGLE_CLIENT_ID?: string }
}
const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID?.trim() ?? '';
let googleInitializedFor = '';

function App() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authError, setAuthError] = useState('');
  const googleButtonRef = useRef<HTMLDivElement>(null);
  const credentialHandler = useRef<(credential: string) => void>(() => undefined);

  useEffect(() => {
    let active = true;
    fetch(`${API_BASE_URL}/api/auth/session`, { credentials: 'include' })
      .then(async response => {
        if (!response.ok) throw new Error('Could not check your saved login. Make sure the CodeFlow API is running.');
        return response.json() as Promise<{ user: AuthUser | null }>;
      })
      .then(session => { if (active) setUser(session.user); })
      .catch(cause => { if (active) setAuthError(cause instanceof Error ? cause.message : 'Could not connect to the login service.'); })
      .finally(() => { if (active) setAuthLoading(false); });
    return () => { active = false; };
  }, []);

  async function signInWithCredential(credential: string) {
    setAuthError('');
    try {
      const response = await fetch(`${API_BASE_URL}/api/auth/google`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ credential }),
      });
      const result = await response.json() as { user?: AuthUser; detail?: string };
      if (!response.ok || !result.user) throw new Error(result.detail ?? 'Google sign-in could not be completed.');
      setUser(result.user);
    } catch (cause) {
      setAuthError(cause instanceof Error ? cause.message : 'Google sign-in could not be completed.');
    }
  }
  credentialHandler.current = credential => { void signInWithCredential(credential); };

  useEffect(() => {
    if (authLoading || user || !GOOGLE_CLIENT_ID || !googleButtonRef.current) return;
    const script = document.getElementById('google-identity') as HTMLScriptElement | null;
    let attempts = 0;
    const renderButton = () => {
      const google = window.google?.accounts?.id;
      const target = googleButtonRef.current;
      if (!google || !target) return;
      if (googleInitializedFor !== GOOGLE_CLIENT_ID) {
        google.initialize({ client_id: GOOGLE_CLIENT_ID, auto_select: false, callback: response => credentialHandler.current(response.credential) });
        googleInitializedFor = GOOGLE_CLIENT_ID;
      }
      if (target.dataset.ready === 'true') return;
      google.renderButton(target, { theme: 'outline', size: 'large', shape: 'pill', text: 'continue_with', width: Math.min(320, target.clientWidth || 320), logo_alignment: 'left' });
      target.dataset.ready = 'true';
    };
    const timer = window.setInterval(() => {
      renderButton();
      attempts += 1;
      if (attempts >= 80 || googleButtonRef.current?.dataset.ready === 'true') window.clearInterval(timer);
    }, 150);
    script?.addEventListener('load', renderButton);
    renderButton();
    return () => {
      window.clearInterval(timer);
      script?.removeEventListener('load', renderButton);
    };
  }, [authLoading, user]);

  async function logout() {
    setAuthError('');
    try {
      const response = await fetch(`${API_BASE_URL}/api/auth/logout`, { method: 'POST', credentials: 'include' });
      if (!response.ok) throw new Error('Could not sign out. Please try again.');
      window.google?.accounts?.id?.disableAutoSelect();
      window.localStorage.removeItem(WORKSPACE_STORAGE_KEY);
      setUser(null);
    } catch (cause) {
      setAuthError(cause instanceof Error ? cause.message : 'Could not sign out. Please try again.');
    }
  }

  if (authLoading) return <main className="auth-shell"><section className="auth-card"><div className="auth-brand"><span className="brand-mark"><Waves size={19} /></span><b>codeflow</b></div><p>Checking your sign-in…</p></section></main>;
  if (user) return <CodeFlowWorkspace key={user.id} user={user} onLogout={logout} />;
  return <main className="auth-shell"><section className="auth-card">
    <div className="auth-brand"><span className="brand-mark"><Waves size={19} /></span><b>codeflow</b></div>
    <span className="auth-eyebrow">PYTHON, MADE VISUAL</span>
    <h1>Welcome back</h1>
    <p className="auth-description">Sign in with Google to open your visual coding workspace. You’ll stay signed in on this device until you log out.</p>
    {authError && <div className="auth-error" role="alert">{authError}</div>}
    {GOOGLE_CLIENT_ID ? <div className="google-button-slot" ref={googleButtonRef} /> : <div className="auth-setup"><strong>Google login needs setup</strong><span>Add <code>VITE_GOOGLE_CLIENT_ID</code> for the web app and <code>GOOGLE_CLIENT_ID</code> for the API, then restart both.</span></div>}
    <small className="auth-footnote">Your session stays saved for one year, or until you log out.</small>
  </section></main>;
}
function CodeFlowWorkspace({ user, onLogout }: { user: AuthUser; onLogout: () => Promise<void> }) {
  const [savedWorkspace] = useState(readSavedWorkspace);
  const [selectedLessonId, setSelectedLessonId] = useState(savedWorkspace.selectedLessonId);
  const [code, setCode] = useState(savedWorkspace.code);
  const [programInput, setProgramInput] = useState(savedWorkspace.programInput);
  const [result, setResult] = useState<TraceResult | null>(null);
  const [step, setStep] = useState(0);
  const [error, setError] = useState('');
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const [speed, setSpeed] = useState(1);
  const visualWalkthroughRef = useRef<HTMLDivElement>(null);
  const pendingMobileScrollRef = useRef(false);
  const current = result?.events[Math.min(step, Math.max(0, (result?.events.length ?? 1) - 1))];
  const activeSourceLine = current?.line ? code.split('\n')[current.line - 1] : undefined;
  const currentLesson = lessons.find(lesson => lesson.id === selectedLessonId) ?? lessons[0];
  const conceptLessons = lessons.filter(lesson => lesson.concept === currentLesson.concept);
  const conceptSubtopics = [...new Set(conceptLessons.map(lesson => lesson.subtopic))];
  const subtopicLessons = conceptLessons.filter(lesson => lesson.subtopic === currentLesson.subtopic);
  const exampleCount = (topic: string) => lessons.filter(lesson => lesson.concept === topic).length;
  const subtopicExampleCount = (subtopic: string) => conceptLessons.filter(lesson => lesson.subtopic === subtopic).length;
  const showProgramInput = /\binput\s*\(/.test(code) || programInput.trim().length > 0;
  const visibleState = current?.state ?? {};
  const variables = Object.entries(visibleState).filter(([key]) => !key.startsWith('__'));
  const focusedName = current?.focus?.collection;
  const focusedRaw = focusedName ? visibleState[focusedName] : undefined;
  const focusedIsSet = focusedName ? current?.valueTypes?.[focusedName] === 'set' : false;
  const focusedIsObject = focusedName ? current?.valueTypes?.[focusedName] === 'object' : false;
  const focusedEntries: [string, unknown][] = Array.isArray(focusedRaw)
    ? focusedRaw.map((item, index) => [focusedIsSet ? '' : String(index), item])
    : isDictionary(focusedRaw)
      ? Object.entries(focusedRaw)
      : [];
  const xrayData: XRayData | null = current
    ? current.xray ?? { lineText: (activeSourceLine ?? '').trim(), steps: [], outcome: current.narration }
    : null;
  const outcomeTone = !current
    ? 'neutral'
    : current.type === 'exception'
      ? 'false'
      : current.type === 'branch'
        ? (current.narration.includes('is true') ? 'true' : current.narration.includes('is false') ? 'false' : 'neutral')
        : current.type === 'output' || current.type === 'return'
          ? 'true'
          : 'neutral';
  const progress = result?.events.length ? ((step + 1) / result.events.length) * 100 : 0;
  const changed = code !== currentLesson.code;
  const eventLabel = !current ? 'READY TO PLAY' : current.type === 'branch' ? 'CONDITION CHECKED' : current.type === 'iteration' ? 'ITEM SELECTED' : current.type === 'loop_control' ? 'LOOP CONTROL' : current.type === 'input' ? 'INPUT RECEIVED' : current.type === 'exception' ? 'ERROR CAUGHT' : current.type === 'class_def' ? 'CLASS DEFINED' : current.type === 'assignment' ? 'VARIABLE UPDATED' : current.type === 'output' ? 'OUTPUT SHOWN' : current.type === 'loop_end' ? 'LOOP FINISHED' : current.type === 'function_def' ? 'FUNCTION DEFINED' : current.type === 'call' ? 'FUNCTION CALLED' : current.type === 'return' ? 'VALUE RETURNED' : current.type === 'module' ? 'MODULE USED' : current.type === 'file' ? 'FILE STEP' : current.type === 'decorator' ? 'DECORATOR APPLIED' : current.type === 'generator_yield' ? 'VALUE YIELDED' : current.type === 'await' ? 'ASYNC STEP' : 'STARTING STATE';

  useEffect(() => {
    if (!playing || !result) return;
    if (step >= result.events.length - 1) {
      setPlaying(false);
      return;
    }
    const timer = window.setTimeout(() => setStep(step + 1), 3600 / speed);
    return () => window.clearTimeout(timer);
  }, [playing, result, step, speed]);

  useEffect(() => {
    try {
      window.localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify({ selectedLessonId, code, programInput }));
    } catch {
      // Keep the editor usable if browser storage is unavailable or full.
    }
  }, [selectedLessonId, code, programInput]);

  useEffect(() => {
    if (!pendingMobileScrollRef.current || !result) return;
    pendingMobileScrollRef.current = false;
    const timer = window.setTimeout(() => {
      visualWalkthroughRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 100);
    return () => window.clearTimeout(timer);
  }, [result]);

  const scene = useMemo(() => {
    if (!current) return { eyebrow: 'LINE BREAKDOWN', title: 'See how each line thinks.', detail: 'Run code to watch values plug in and evaluate step by step.' };
    if (current.type === 'setup') return { eyebrow: 'CREATING VALUE', title: 'Set a starting value', detail: '' };
    if (current.type === 'branch') return { eyebrow: 'DECISION', title: 'Check the condition', detail: '' };
    if (current.type === 'iteration') return { eyebrow: 'LOOP TURN', title: 'Pick the next item', detail: '' };
    if (current.type === 'class_def') return { eyebrow: 'BLUEPRINT', title: 'Define a class', detail: 'Creating an instance runs its initializer.' };
    if (current.type === 'module') return { eyebrow: 'MODULE', title: 'Use safe helper module', detail: '' };
    if (current.type === 'file') return { eyebrow: 'IN-MEMORY FILE', title: 'Virtual file step', detail: 'Runs in memory only — no device files are touched.' };
    if (current.type === 'decorator') return { eyebrow: 'DECORATOR', title: 'Wrap the function', detail: '' };
    if (current.type === 'generator_yield') return { eyebrow: 'GENERATOR', title: 'Yield the next value', detail: '' };
    if (current.type === 'await') return { eyebrow: 'ASYNC STEP', title: 'Resume after await', detail: 'Simulated in order without real delays.' };
    if (current.type === 'exception') return { eyebrow: 'ERROR CAUGHT', title: 'Jump to except block', detail: '' };
    if (current.type === 'input') return { eyebrow: 'INPUT', title: 'Read program input', detail: '' };
    if (current.type === 'loop_control') return { eyebrow: 'LOOP CONTROL', title: 'Redirect the loop', detail: '' };
    if (current.type === 'function_def') return { eyebrow: 'FUNCTION READY', title: 'Define a function', detail: 'Its body runs when called.' };
    if (current.type === 'call') return { eyebrow: 'CALL', title: 'Enter function', detail: '' };
    if (current.type === 'return') return { eyebrow: 'RETURN', title: 'Send result back', detail: '' };
    if (current.type === 'assignment') return { eyebrow: 'UPDATE', title: 'Compute and store value', detail: '' };
    if (current.type === 'output') return { eyebrow: 'OUTPUT', title: 'Print to console', detail: '' };
    if (current.type === 'loop_end') return { eyebrow: 'LOOP COMPLETE', title: 'Loop finished', detail: '' };
    return { eyebrow: 'STEP', title: current.narration, detail: '' };
  }, [current]);

  function chooseLesson(lesson: Lesson) {
    setSelectedLessonId(lesson.id);
    setCode(lesson.code);
    setProgramInput(lesson.input ?? '');
    setResult(null);
    setStep(0);
    setError('');
    setPlaying(false);
  }
  async function runTrace() {
    if (!code.trim()) {
      setResult(null);
      setError('Enter some Python code first.');
      return;
    }
    setLoading(true);
    setPlaying(false);
    setError('');
    const isMobile = window.matchMedia('(max-width: 700px)').matches;
    if (isMobile) {
      pendingMobileScrollRef.current = true;
    } else {
      visualWalkthroughRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    try {
      const response = await fetch(`${API_BASE_URL}/api/trace`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, inputs: programInput ? programInput.split(/\r?\n/) : [] }),
      });
      const trace = await response.json() as TraceResult;
      if (!response.ok) {
        throw new Error((trace as unknown as { detail?: string }).detail ?? 'The trace service could not process this code.');
      }
      setResult(trace);
      setStep(0);
      if (trace.error) setError(trace.error);
      setPlaying(trace.events.length > 0);
    } catch (cause) {
      pendingMobileScrollRef.current = false;
      setResult(null);
      setError(cause instanceof Error && cause.message.includes('Failed to fetch')
        ? 'Cannot reach the Python tracer. Start the backend in a second terminal, then try again.'
        : cause instanceof Error ? cause.message : 'Could not create a trace.');
    } finally {
      setLoading(false);
    }
  }
  function togglePlayback() {
    if (loading) return;
    if (!result || !result.events.length || step >= result.events.length - 1) {
      void runTrace();
      return;
    }
    setPlaying(!playing);
  }
  function restoreLesson() {
    setCode(currentLesson.code);
    setProgramInput(currentLesson.input ?? '');
    setError('');
    setResult(null);
    setStep(0);
    setPlaying(false);
  }

  return <main className="app-shell">
    <header className="topbar">
      <div className="brand"><div className="brand-mark"><Waves size={19} /></div><span>codeflow</span></div>
      <label className="language-picker">
        <span className="demo-dot" aria-hidden="true" />
        <span className="language-label">LANGUAGE</span>
        <select aria-label="Programming language" value="python" disabled={loading}>
          <option value="python">Python</option>
          <option value="java" disabled>Java (coming soon)</option>
        </select>
      </label>
      <div className="topbar-actions"><div className="signed-in-user"><strong>{user.name}</strong><span>{user.email}</span></div><button className="logout-button" onClick={() => { void onLogout(); }}><LogOut size={14} /><span>Log out</span></button><button className="run-button" onClick={togglePlayback} disabled={loading}>{loading ? <Activity size={15} /> : playing ? <Pause size={15} fill="currentColor" /> : <Play size={15} fill="currentColor" />} {loading ? 'Running…' : playing ? 'Pause' : result && step < result.events.length - 1 ? 'Continue' : 'Run code'}</button></div>
    </header>

    <section className="lesson-picker" aria-label="Choose a concept, type, and example">
      <label><span>CONCEPT</span><select value={currentLesson.concept} disabled={loading} onChange={event => {
        const firstLesson = lessons.find(lesson => lesson.concept === event.target.value);
        if (firstLesson) chooseLesson(firstLesson);
      }}>{concepts.map(concept => <option key={concept} value={concept}>{concept} ({exampleCount(concept)} examples)</option>)}</select></label>
      <label><span>TYPE</span><select value={currentLesson.subtopic} disabled={loading} onChange={event => {
        const firstLesson = conceptLessons.find(lesson => lesson.subtopic === event.target.value);
        if (firstLesson) chooseLesson(firstLesson);
      }}>{conceptSubtopics.map(subtopic => <option key={subtopic} value={subtopic}>{subtopic} ({subtopicExampleCount(subtopic)} examples)</option>)}</select></label>
      <label><span>EXAMPLE</span><select value={currentLesson.id} disabled={loading} onChange={event => chooseLesson(subtopicLessons.find(lesson => lesson.id === event.target.value) ?? subtopicLessons[0])}>{subtopicLessons.map(lesson => <option key={lesson.id} value={lesson.id}>{lesson.title}</option>)}</select></label>
    </section>
    <section className="lesson-intro" aria-label="Lesson overview">
      <div className="lesson-point lesson-goal"><span>GOAL</span><p>{currentLesson.goal}</p></div>
      <div className="lesson-point lesson-logic"><span>THE IDEA</span><p>{currentLesson.logic}</p></div>
      <div className="lesson-point lesson-question"><span>THINK ABOUT IT</span><p>{currentLesson.question}</p></div>
    </section>

    <section className="workspace">
      <div className="panel editor-panel">
        <div className="panel-head"><div className="panel-title"><Code2 size={15} /> <span>Your code</span></div><div className="editor-actions">{changed && <button className="reset-sample" onClick={restoreLesson}>Reset example</button>}<span className="file-pill">main.py</span></div></div>
        <div className="editor-wrap"><div className="line-numbers">{code.split('\n').map((_, i) => <div key={i} className={current?.line === i + 1 ? 'active' : ''}>{String(i + 1).padStart(2, '0')}</div>)}</div><textarea spellCheck={false} value={code} onChange={e => { setCode(e.target.value); setResult(null); setPlaying(false); setError(''); }} aria-label="Python source code" /></div>
        {showProgramInput && <label className="program-input"><span>PROGRAM INPUT</span><textarea value={programInput} onChange={e => { setProgramInput(e.target.value); setResult(null); setPlaying(false); }} aria-label="Program input values, one per line" placeholder="Enter one value for each input() call" /><small>One value per line. input() reads them in order.</small></label>}
      </div>

      <div className="panel scene-panel" ref={visualWalkthroughRef}>
        <div className="panel-head"><div className="panel-title"><Activity size={15} /> <span>Line Breakdown</span></div><span className="scene-count">{result ? `${step + 1} / ${result.events.length}` : 'READY'}</span></div>
        <div className="scene-canvas">
          <div className="scene-content">
            <div className="scene-copy xray-heading" key={step}>
              <div className="eyebrow">{scene.eyebrow}</div>
              <h1>{scene.title}</h1>
              {scene.detail && <p>{scene.detail}</p>}
            </div>

            {current?.callStack?.length ? (
              <div className="xray-stack" aria-label="Active call stack">
                <span className="xray-stack-label">CALL STACK</span>
                <span className="xray-stack-crumb">main</span>
                {current.callStack.map((name, index) => (
                  <React.Fragment key={`${name}-${index}`}>
                    <span className="xray-stack-sep">›</span>
                    <span className={index === current.callStack!.length - 1 ? 'xray-stack-crumb is-active' : 'xray-stack-crumb'}>{name.replace(/^async:/, '')}()</span>
                  </React.Fragment>
                ))}
              </div>
            ) : null}

            {xrayData ? (
              <div className="xray-card" key={`xray-${step}`} aria-live="polite">
                <div className="xray-card-head">
                  <span>{current?.function && current.function !== '<module>' ? `${current.function.replace(/^async:/, '')}()` : 'main.py'}</span>
                  {current?.line ? <span className="xray-line-pill">LINE {String(current.line).padStart(2, '0')}</span> : null}
                </div>

                <div className="xray-steps">
                  <div className="xray-row is-source">
                    <span className="xray-badge badge-code">CODE</span>
                    <code className="xray-expr">{xrayData.lineText || '(blank line)'}</code>
                  </div>

                  {xrayData.steps.map((xrayStep, index) => (
                    <React.Fragment key={index}>
                      <div className="xray-connector" aria-hidden="true"><span>↓</span></div>
                      <div className={`xray-row is-${xrayStep.kind}`}>
                        <span className={`xray-badge ${xrayStep.kind === 'lookup' ? 'badge-read' : 'badge-eval'}`}>
                          {xrayStep.kind === 'lookup' ? 'READ' : 'EVAL'}
                        </span>
                        <div className="xray-step-body">
                          <code className="xray-expr">
                            {xrayStep.segments.map((segment, segIndex) => (
                              <span
                                key={segIndex}
                                className={segment.tone && segment.tone !== 'plain' ? `xray-seg seg-${segment.tone}` : 'xray-seg'}
                              >
                                {segment.text}
                              </span>
                            ))}
                          </code>
                          {xrayStep.note && <span className="xray-note">{xrayStep.note}</span>}
                        </div>
                      </div>
                    </React.Fragment>
                  ))}
                </div>

                {xrayData.outcome && (
                  <div className={`xray-outcome outcome-${outcomeTone}`}>
                    <span className="xray-outcome-label">RESULT</span>
                    <strong>{xrayData.outcome}</strong>
                  </div>
                )}
              </div>
            ) : (
              <div className="xray-empty">
                <div className="xray-empty-preview">
                  <div className="xray-row is-source">
                    <span className="xray-badge badge-code">CODE</span>
                    <code className="xray-expr">score = score + 5</code>
                  </div>
                  <div className="xray-connector" aria-hidden="true"><span>↓</span></div>
                  <div className="xray-row is-lookup">
                    <span className="xray-badge badge-read">READ</span>
                    <div className="xray-step-body">
                      <code className="xray-expr">score = <span className="xray-seg seg-value">10</span> + 5</code>
                      <span className="xray-note">score = 10</span>
                    </div>
                  </div>
                  <div className="xray-connector" aria-hidden="true"><span>↓</span></div>
                  <div className="xray-row is-compute">
                    <span className="xray-badge badge-eval">EVAL</span>
                    <div className="xray-step-body">
                      <code className="xray-expr">score = <span className="xray-seg seg-focus">15</span></code>
                      <span className="xray-note">10 + 5 → 15</span>
                    </div>
                  </div>
                </div>
                <p>Click <strong>Run code</strong> to inspect every line like this.</p>
              </div>
            )}

            {focusedName && focusedEntries.length > 0 && (
              <div className="xray-collection" aria-label={`Focused collection ${focusedName}`}>
                <div className="xray-collection-head">
                  <strong>{focusedName}</strong>
                  <span>{focusedIsSet ? 'set' : focusedIsObject ? 'object' : isDictionary(focusedRaw) ? 'dict' : 'items'}</span>
                </div>
                <div className="xray-collection-track">
                  {focusedEntries.map(([key, item], index) => {
                    const isCurrent = index === current?.focus?.index;
                    return (
                      <div key={`${key}-${index}`} className={isCurrent ? 'xray-cell is-current' : 'xray-cell'}>
                        {key !== '' && <span>{key}</span>}
                        <b>{formatTraceValue(item)}</b>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
        <div className="scene-caption"><span><i className="demo-dot" /> {current ? eventLabel : 'READY TO PLAY'}</span><span>{current ? 'Step-by-step breakdown' : 'Waiting for code'}</span></div>
      </div>

      <aside className="right-rail">
        <div className="panel state-panel"><div className="panel-head"><div className="panel-title"><span className="braces">{ }</span><span>Values right now</span></div></div>
          <div className="state-body">{variables.length ? variables.map(([name, value]) => <div className="state-item" key={name}><div><span className="state-name">{name}</span><span className="state-type">{current?.valueTypes?.[name] ?? (Array.isArray(value) ? 'list' : isDictionary(value) ? 'dictionary' : typeof value)}</span></div><strong>{JSON.stringify(value)}</strong></div>) : <div className="empty-state">{result ? 'No tracked variables at this step.' : 'Variables appear here while code runs.'}</div>}
          </div>
        </div>
        <div className="panel guide-panel"><div className="panel-head"><div className="panel-title"><Waves size={15} /><span>How to read steps</span></div></div><div className="guide-body"><div className="guide-row"><span className="guide-swatch xray-swatch-read" /><span>Navy chip = value read / True</span></div><div className="guide-row"><span className="guide-swatch xray-swatch-eval" /><span>Amber chip = computed result</span></div><div className="guide-row"><span className="guide-swatch xray-swatch-false" /><span>Rust outline = False / skipped</span></div></div></div>
      </aside>
    </section>

    <section className="bottom-area">
      <div className="timeline-bar"><div className="timeline-title"><span className="timeline-pulse" /> PROGRAM STEPS</div><div className="timeline-track"><div className="track-fill" style={{ width: `${progress}%` }} />{result?.events.map((event, i) => <button key={i} aria-label={`Go to step ${i + 1}`} title={`${event.type} · line ${event.line ?? '—'}`} className={`event-dot ${i === step ? 'selected' : ''}`} style={{ left: `${result.events.length < 2 ? 0 : (i / (result.events.length - 1)) * 100}%` }} onClick={() => { setPlaying(false); setStep(i); }} />)}</div><div className="timeline-end">{result?.events.length ? `${result.events.length} STEPS` : 'READY'}</div></div>
      <div className="transport"><div className="transport-controls"><button title="Restart" onClick={() => setStep(0)} disabled={!result}><RotateCcw size={15} /></button><button title="Previous step" onClick={() => setStep(Math.max(0, step - 1))} disabled={!result || step === 0}><ChevronLeft size={18} /></button><button className="play-control" title="Next step" onClick={() => setStep(Math.min((result?.events.length ?? 1) - 1, step + 1))} disabled={!result}><ChevronRight size={18} /></button></div><div className="step-label">{current ? `LINE ${String(current.line ?? '—').padStart(2, '0')}  ·  ${current.type.toUpperCase()}` : 'RUN PYTHON CODE'}</div><label className="speed-control">SPEED <select value={speed} onChange={e => setSpeed(Number(e.target.value))}><option value={0.65}>0.65×</option><option value={1}>1×</option><option value={1.5}>1.5×</option></select></label></div>
      <div className="console-panel"><div className="console-head"><div className="panel-title"><Terminal size={15} /><span>Output</span></div><span className="console-status">{error ? 'INFO' : result ? 'TRACE' : 'READY'}</span></div><div className="console-content">{error ? <span className="console-error">{error}</span> : current?.output ? current.output.split('\n').filter((line, i, all) => !(i === all.length - 1 && line === '')).map((line, i) => <div className="console-line" key={i}><span>›</span>{line}</div>) : <span className="console-placeholder">Program output appears here as the trace advances.</span>}</div></div>
    </section>
    <footer><span>CODEFLOW <i>·</i> SAFE PYTHON TRACE</span><span>Restricted Python subset · unsupported syntax is not run</span></footer>
  </main>;
}

createRoot(document.getElementById('root')!).render(<React.StrictMode><App /></React.StrictMode>);




