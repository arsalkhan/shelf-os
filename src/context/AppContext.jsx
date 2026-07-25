import { createContext, useContext, useEffect, useState } from 'react';
import { firebaseConfigured, observeAuth, signIn, signOutUser } from '../lib/firebase';
import { getSettings, saveSettings as persistSettings } from '../lib/settings';

const AppContext = createContext(null);

export function AppProvider({ children }) {
  const [uid, setUid] = useState(null);
  const [user, setUser] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [settings, setSettings] = useState(getSettings());

  useEffect(() => {
    if (!firebaseConfigured) {
      setAuthReady(true);
      return;
    }
    const allowedEmail = import.meta.env.VITE_ALLOWED_USER_EMAIL?.trim().toLowerCase();
    return observeAuth(async (currentUser) => {
      if (currentUser && allowedEmail && currentUser.email?.toLowerCase() !== allowedEmail) {
        await signOutUser();
        return;
      }
      setUser(currentUser);
      setUid(currentUser?.uid || null);
      setAuthReady(true);
    });
  }, []);

  async function login(email, password) {
    const credential = await signIn(email, password);
    return credential.user;
  }

  async function logout() {
    await signOutUser();
  }

  function updateSettings(partial) {
    const next = persistSettings(partial);
    setSettings(next);
  }

  return (
    <AppContext.Provider value={{
      uid,
      user,
      authReady,
      firebaseConfigured,
      settings,
      updateSettings,
      login,
      logout,
    }}>
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
