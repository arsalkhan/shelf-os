import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { AppProvider, useApp } from './context/AppContext';
import Sidebar from './components/Sidebar';
import TimerBar from './components/TimerBar';
import LoginScreen from './components/LoginScreen';
import Home from './pages/Home';
import Journal from './pages/Journal';
import Coach from './pages/Coach';
import Persona from './pages/Persona';
import Tasks from './pages/Tasks';

function Shell() {
  const { uid, authReady, firebaseConfigured } = useApp();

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
      <Sidebar />
      <main className="app-content">
        <TimerBar />
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/journal" element={<Journal />} />
          <Route path="/coach" element={<Coach />} />
          <Route path="/persona" element={<Persona />} />
          <Route path="/tasks" element={<Tasks />} />
        </Routes>
      </main>
    </div>
  );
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
