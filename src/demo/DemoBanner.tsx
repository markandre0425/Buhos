import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Eye, EyeOff, HardHat, Home, ShieldCheck, X } from 'lucide-react';
import {
  getActiveDemoRole,
  getDemoBuildMode,
  resetDemoStore,
  setDemoRole,
  subscribeDemoChanges,
  toggleDemoBuildMode,
  type DemoRole,
} from './demoApi';

export function DemoBanner() {
  const navigate = useNavigate();
  const location = useLocation();
  const [role, setRole] = useState<DemoRole | null>(() => getActiveDemoRole());
  const [buildMode, setBuildMode] = useState<'turnkey' | 'self_managed'>(() =>
    getDemoBuildMode()
  );

  useEffect(() => {
    setRole(getActiveDemoRole());
    return subscribeDemoChanges(() => {
      setRole(getActiveDemoRole());
      setBuildMode(getDemoBuildMode());
    });
  }, [location.pathname, location.search]);

  if (!role) return null;

  function switchTo(nextRole: DemoRole) {
    setDemoRole(nextRole);
    if (nextRole === 'contractor') {
      navigate('/?demo=contractor');
    } else if (nextRole === 'foreman') {
      navigate('/f/demo-foreman?demo=foreman');
    } else {
      navigate('/o/demo-owner?demo=homeowner');
    }
  }

  function handleExit() {
    resetDemoStore();
    setDemoRole(null);
    navigate('/');
    window.location.reload();
  }

  return (
    <div className="print:hidden border-b border-amber-300/60 bg-slate-900 text-slate-100 shadow-sm">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-3 py-1.5 text-xs">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1 rounded-full bg-amber-400/20 px-2 py-0.5 font-semibold text-amber-300">
            LIVE DEMO
          </span>
          <span className="hidden text-slate-300 sm:inline">
            Irisan 3-Storey Build · Session-only data
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={() => switchTo('contractor')}
            className={`inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 font-medium transition-colors ${
              role === 'contractor'
                ? 'bg-primary text-primary-foreground'
                : 'text-slate-300 hover:bg-slate-800'
            }`}
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            Contractor
          </button>
          <button
            type="button"
            onClick={() => switchTo('foreman')}
            className={`inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 font-medium transition-colors ${
              role === 'foreman'
                ? 'bg-primary text-primary-foreground'
                : 'text-slate-300 hover:bg-slate-800'
            }`}
          >
            <HardHat className="h-3.5 w-3.5" />
            Foreman
          </button>
          <button
            type="button"
            onClick={() => switchTo('homeowner')}
            className={`inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 font-medium transition-colors ${
              role === 'homeowner'
                ? 'bg-primary text-primary-foreground'
                : 'text-slate-300 hover:bg-slate-800'
            }`}
          >
            <Home className="h-3.5 w-3.5" />
            Homeowner
          </button>

          <button
            type="button"
            onClick={() => {
              toggleDemoBuildMode();
              window.location.reload();
            }}
            title="Toggle Turnkey vs Self-Managed privacy"
            className="ml-1 inline-flex cursor-pointer items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-2 py-1 font-medium text-slate-200 hover:bg-slate-700"
          >
            {buildMode === 'turnkey' ? (
              <>
                <EyeOff className="h-3.5 w-3.5 text-amber-400" />
                Turnkey
              </>
            ) : (
              <>
                <Eye className="h-3.5 w-3.5 text-emerald-400" />
                Self-Managed
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleExit}
            aria-label="Exit demo mode"
            className="ml-1 inline-flex cursor-pointer items-center rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
