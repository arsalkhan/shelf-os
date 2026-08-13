import { useEffect } from 'react';
import { BrowserRouter, Navigate, Routes, Route, useParams } from 'react-router-dom';
import { AppProvider, useApp } from './context/AppContext';
import { UtilityChrome, BottomNav } from './components/Sidebar';
import TimerBar from './components/TimerBar';
import LoginScreen from './components/LoginScreen';
import Session from './pages/Session';
import Calendar from './pages/Calendar';
import Progress from './pages/Progress';
import Persona from './pages/Persona';
import Tasks from './pages/Tasks';
import { ensurePersonaGoals } from './lib/personaGoals';

function Shell() {
  const { uid, authReady, firebaseConfigured } = useApp();

  useEffect(() => {
    if (uid) ensurePersonaGoals(uid).catch(() => {});
  }, [uid]);

  if (!firebaseConfigured) {
    return (
      <div className="min-h-screen flex items-center justify-center px-6 text-center">
        <div className="max-w-md">
          <h1 className="font-display text-2xl mb-3">Firebase isn't configured yet</h1>
          <p className="text-sm" style={{ color: 'var(--paper-dim)' }}>
            Add your Firebase project keys as environment variables (VITE_FIREBASE_...) in
            Netlify's Site settings, then redeploy. See SETUP.md for the exact steps.
          </p>
        </div>
      </div>
    );
  }

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <p className="text-sm font-mono" style={{ color: 'var(--paper-dim)' }}>Loading...</p>
      </div>
    );
  }

  if (!uid) return <LoginScreen />;

  return (
    <div className="app-shell">
      <main className="app-content">
        <TimerBar actions={<UtilityChrome />} />
        <Routes>
          <Route path="/" element={<Session />} />
          <Route path="/calendar" element={<Calendar />} />
          <Route path="/progress" element={<Progress />} />
          <Route path="/visualize" element={<LegacyVisualizationRedirect />} />
          <Route path="/visualize/:goalId" element={<LegacyVisualizationRedirect />} />
          <Route path="/persona" element={<Persona />} />
          <Route path="/tasks" element={<Tasks />} />
          <Route path="/journal" element={<Navigate to="/" replace />} />
          <Route path="/coach" element={<Navigate to="/" replace />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
      <BottomNav />
    </div>
  );
}

function LegacyVisualizationRedirect() {
  const { goalId } = useParams();
  const target = goalId
    ? `/progress?view=future&goalId=${encodeURIComponent(goalId)}`
    : '/progress?view=future';
  return <Navigate to={target} replace />;
}

export default function App() {
  return (
    <AppProvider>
      <BrowserRouter>
        <Shell />
      </BrowserRouter>
    </AppProvider>
  );
}
