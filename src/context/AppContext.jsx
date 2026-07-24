import { createContext, useContext, useEffect, useState } from 'react';
import { ensureSignedIn, firebaseConfigured } from '../lib/firebase';
import { getSettings, saveSettings as persistSettings } from '../lib/settings';

const AppContext = createContext(null);

export function AppProvider({ children }) {
  const [uid, setUid] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [settings, setSettings] = useState(getSettings());

  useEffect(() => {
    if (!firebaseConfigured) {
      setAuthReady(true);
      return;
    }
    ensureSignedIn((id) => {
      setUid(id);
      setAuthReady(true);
    });
  }, []);

  function updateSettings(partial) {
    const next = persistSettings(partial);
    setSettings(next);
  }

  return (
    <AppContext.Provider value={{ uid, authReady, firebaseConfigured, settings, updateSettings }}>
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
