import { lazy, Suspense, useEffect } from 'react';
import { Activity, ArrowRight } from 'lucide-react';
import HomePage from './pages/HomePage';
import { navigate, shouldHandleLinkClick, usePathname } from './utils/router';

const DashboardPage = lazy(() => import('./pages/DashboardPage'));

function DashboardFallback() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-slate-950 px-4 text-slate-300">
      <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-600/20 ring-1 ring-indigo-500/40">
        <Activity
          className="h-5 w-5 animate-pulse text-indigo-400"
          aria-hidden="true"
        />
      </div>
      <p className="mt-3 text-xs font-medium text-slate-400">
        Loading PulseWatch dashboard...
      </p>
    </div>
  );
}

function NotFoundPage({ onNavigate }) {
  const go = (path) => (e) => {
    if (!shouldHandleLinkClick(e)) return;
    e.preventDefault();
    onNavigate(path);
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-950 px-4 text-slate-100">
      <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900/80 p-6 text-center">
        <p className="font-mono text-xs uppercase tracking-wider text-indigo-400">
          404
        </p>
        <h1 className="mt-2 text-lg font-semibold text-slate-50">
          Page not found
        </h1>
        <p className="mt-1.5 text-xs text-slate-400">
          That route does not exist in PulseWatch.
        </p>
        <div className="mt-5 flex items-center justify-center gap-2.5">
          <a
            href="/"
            onClick={go('/')}
            className="rounded-lg border border-slate-700 px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800"
          >
            Go Home
          </a>
          <a
            href="/dashboard"
            onClick={go('/dashboard')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
          >
            Open Dashboard
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
        </div>
      </div>
    </div>
  );
}

export default function App() {
  const pathname = usePathname();

  useEffect(() => {
    if (pathname === '/dashboard') {
      document.title = 'Dashboard — PulseWatch';
    } else if (pathname === '/') {
      document.title = 'PulseWatch — Know when your APIs go quiet';
    } else {
      document.title = 'Page Not Found — PulseWatch';
    }
  }, [pathname]);

  if (pathname === '/') {
    return <HomePage onNavigate={navigate} />;
  }

  if (pathname === '/dashboard') {
    return (
      <Suspense fallback={<DashboardFallback />}>
        <DashboardPage onNavigate={navigate} />
      </Suspense>
    );
  }

  return <NotFoundPage onNavigate={navigate} />;
}
