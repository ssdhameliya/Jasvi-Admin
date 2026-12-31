import { useEffect, useState } from 'react';
import { ErpIcon, ErpProgressBar, StatusBadge } from '../../components/erp/ErpControls';
import {
  fetchAuthHealth,
  fetchLicenseStatus,
  fetchSetupStatus,
  type LicenseStatusDto,
  type SetupStatusDto,
} from '../../core/auth/authApi';
import { loadCachedBrandSnapshot, resolveEffectiveBrandTitle } from '../../core/auth/authBranding';
import { AuthShellLayout } from './AuthShell';

type StageState = 'pending' | 'active' | 'done' | 'warn';

interface SplashStage {
  id: string;
  title: string;
  copy: string;
  state: StageState;
  timeText: string;
}

export interface StartupProbeResult {
  healthOk: boolean;
  setup: SetupStatusDto | null;
  license: LicenseStatusDto | null;
  version?: string;
}

export function StartupSplash({ onReady }: { onReady: (probe: StartupProbeResult) => void }) {
  const brand = loadCachedBrandSnapshot();
  const appTitle = resolveEffectiveBrandTitle(brand);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [progress, setProgress] = useState(15);
  const [statusLine, setStatusLine] = useState(brand.startingText || 'Loading workspace and configuration…');
  const [stages, setStages] = useState<SplashStage[]>([
    { id: 'ws', title: '1. Web Workspace', copy: 'Loading cached branding & theme preferences', state: 'done', timeText: 'Ready' },
    { id: 'api', title: '2. Backend API', copy: 'Verifying Spring Boot service health', state: 'active', timeText: '' },
    { id: 'setup', title: '3. Setup Status', copy: 'Checking administrator initialization state', state: 'pending', timeText: '' },
    { id: 'lic', title: '4. License & Policy', copy: 'Reading terminal license status', state: 'pending', timeText: '' },
    { id: 'app', title: '5. Sign-In Workspace', copy: 'Finalizing and opening authentication', state: 'pending', timeText: '' },
  ]);

  useEffect(() => {
    const timer = window.setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const setStage = (id: string, state: StageState, timeText: string) => {
      setStages((prev) => prev.map((s) => (s.id === id ? { ...s, state, timeText } : s)));
    };

    const run = async () => {
      const t0 = performance.now();
      let healthOk = false;
      let version: string | undefined;
      try {
        const h = await fetchAuthHealth();
        healthOk = (h.status ?? '').toUpperCase() === 'UP';
        version = h.version;
        setStage('api', healthOk ? 'done' : 'warn', `${Math.round(performance.now() - t0)} ms`);
      } catch {
        setStage('api', 'warn', 'Offline');
      }
      if (cancelled) return;
      setProgress(45);
      setStatusLine('Checking setup & administrator status…');
      setStage('setup', 'active', '');

      const t1 = performance.now();
      let setup: SetupStatusDto | null = null;
      try {
        setup = await fetchSetupStatus();
        setStage('setup', 'done', `${Math.round(performance.now() - t1)} ms`);
      } catch {
        setStage('setup', 'warn', 'Unavailable');
      }
      if (cancelled) return;
      setProgress(70);
      setStatusLine('Verifying license policy…');
      setStage('lic', 'active', '');

      const t2 = performance.now();
      let license: LicenseStatusDto | null = null;
      try {
        license = await fetchLicenseStatus();
        setStage('lic', 'done', `${Math.round(performance.now() - t2)} ms`);
      } catch {
        setStage('lic', 'warn', 'Pending');
      }
      if (cancelled) return;
      setProgress(100);
      setStatusLine('Opening sign-in workspace…');
      setStage('app', 'done', 'Ready');

      window.setTimeout(() => {
        if (!cancelled) onReady({ healthOk, setup, license, version });
      }, 220);
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [onReady]);

  const doneCount = stages.filter((s) => s.state === 'done' || s.state === 'warn').length;
  const elapsedLabel = `${String(Math.floor(elapsedSec / 60)).padStart(2, '0')}:${String(elapsedSec % 60).padStart(2, '0')}`;

  return (
    <AuthShellLayout>
      <section className="auth-card auth-splash-card">
        <div className="auth-section-icon">
          <ErpIcon name="dashboard" size={26} tone="primary" />
        </div>
        <h2 className="auth-title">Welcome to {appTitle}</h2>
        <p className="auth-description">Please wait while we prepare everything for you.</p>

        <div className="auth-stage-list">
          {stages.map((s) => (
            <div key={s.id} className="auth-stage-row">
              <div className="auth-stage-info">
                <div className="text-xs font-bold">{s.title}</div>
                <div className="text-xs erp-fg-neutral">{s.copy}</div>
              </div>
              <div className="flex items-center gap-2">
                {s.timeText ? <span className="erp-mono text-xs erp-fg-neutral">{s.timeText}</span> : null}
                <StatusBadge
                  status={s.state === 'done' ? 'COMPLETED' : s.state === 'active' ? 'CHECKING' : s.state === 'warn' ? 'LIMITED' : 'PENDING'}
                  tone={s.state === 'done' ? 'success' : s.state === 'active' ? 'primary' : s.state === 'warn' ? 'warning' : 'neutral'}
                />
              </div>
            </div>
          ))}
        </div>

        <div className="w-full space-y-1.5">
          <div className="flex items-center justify-between text-xs font-semibold">
            <span className="erp-fg-neutral">{statusLine}</span>
            <span className="erp-mono erp-fg-primary">{progress}%</span>
          </div>
          <ErpProgressBar value={progress} max={100} tone="primary" label="Startup progress" />
        </div>

        <div className="auth-splash-strip">
          <div>
            <div className="text-xs erp-fg-neutral">Elapsed</div>
            <div className="erp-mono text-xs font-bold erp-fg-primary">{elapsedLabel}</div>
          </div>
          <div>
            <div className="text-xs erp-fg-neutral">Startup Stage</div>
            <div className="erp-mono text-xs font-bold erp-fg-info">{doneCount} / 5</div>
          </div>
          <div>
            <div className="text-xs erp-fg-neutral">Client</div>
            <div className="text-xs font-bold erp-fg-teal">Web Admin</div>
          </div>
          <div>
            <div className="text-xs erp-fg-neutral">Backend</div>
            <div className="text-xs font-bold erp-fg-purple">PostgreSQL</div>
          </div>
        </div>
      </section>
    </AuthShellLayout>
  );
}
