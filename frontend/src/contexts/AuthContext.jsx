import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { isDesktopHost, isLoopbackHost } from '../lib/desktop.js';
import { loadEdition } from '../lib/edition.jsx';

const AuthContext = createContext(null);
const OFFLINE_NOTICE = 'Your login could not be checked online. Connect to the internet, then open the app again.';
const DEMO_STORAGE_KEY = 'pbi_qa_demo_session';
export const DEMO_EMAIL = 'vtabpublicuser@gmail.com';

async function restoreDemoSession(edition) {
  if (edition.isDesktop || isDesktopHost()) {
    localStorage.removeItem(DEMO_STORAGE_KEY);
    return null;
  }
  try {
    const raw = localStorage.getItem(DEMO_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.access_token) return null;
    const { data } = await axios.get('/api/auth/demo-status', {
      headers: { Authorization: `Bearer ${parsed.access_token}` },
      timeout: 10000,
    });
    if (data?.is_demo) return parsed;
  } catch {
    // Fall through and clear invalid demo session
  }
  localStorage.removeItem(DEMO_STORAGE_KEY);
  return null;
}

/**
 * The saved session. The desktop app does not trust it on its own: at every start the account is
 * confirmed with Supabase, and without that confirmation the login page is shown.
 */
async function restoreSession() {
  const edition = await loadEdition();
  const demoSession = await restoreDemoSession(edition);
  if (demoSession) return { session: demoSession };

  if (!isSupabaseConfigured) {
    if (edition.isDesktop || isDesktopHost()) {
      return { session: null, notice: 'Sign-in is not configured. Please use a build connected to the web application.' };
    }
    return {
      session: {
        access_token: 'local-dev-token',
        user: { id: '00000000-0000-0000-0000-000000000000', email: 'dev@pbi-qa.local' }
      }
    };
  }
  const { data } = await supabase.auth.getSession();
  if (!data.session || !isLoopbackHost || !edition.isDesktop) return { session: data.session };
  const { error } = await supabase.auth.getUser();
  if (!error) return { session: (await supabase.auth.getSession()).data.session };
  if (error.status >= 400 && error.status < 500) {
    await supabase.auth.signOut({ scope: 'local' });
    return { session: null, notice: 'Your login has ended. Please log in again.' };
  }
  return { session: null, notice: OFFLINE_NOTICE };
}

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let active = true;
    let restored = false;
    restoreSession().catch(() => ({ session: null, notice: OFFLINE_NOTICE })).then((result) => {
      if (!active) return;
      restored = true;
      setSession(result.session);
      setNotice(result.notice || '');
      setLoading(false);
    });

    if (!isSupabaseConfigured) {
      return () => { active = false; };
    }

    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      // Events fired while the saved session is still being checked must not let the user in early.
      if (!restored) return;
      setSession(nextSession);
      if (nextSession) setNotice('');
    });

    // The account was signed out elsewhere or the session ended: go back to the login page.
    const interceptor = axios.interceptors.response.use(undefined, (error) => {
      if (error.response?.status === 401 && error.response.data?.error === 'Invalid or expired session') {
        supabase.auth.signOut({ scope: 'local' });
      }
      return Promise.reject(error);
    });

    return () => {
      active = false;
      listener.subscription.unsubscribe();
      axios.interceptors.response.eject(interceptor);
    };
  }, []);

  useEffect(() => {
    if (session?.access_token) {
      axios.defaults.headers.common.Authorization = `Bearer ${session.access_token}`;
    } else {
      delete axios.defaults.headers.common.Authorization;
    }
  }, [session]);

  const signInAsDemo = async (email, password) => {
    const { data } = await axios.post('/api/auth/demo-login', { email, password });
    const demoSession = {
      access_token: data.access_token,
      user: data.user,
    };
    localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(demoSession));
    axios.defaults.headers.common.Authorization = `Bearer ${demoSession.access_token}`;
    setNotice('');
    setSession(demoSession);
    return demoSession;
  };

  const signInAsDemoAuto = async () => {
    const { data } = await axios.get('/api/auth/demo-session');
    const demoSession = {
      access_token: data.access_token,
      user: data.user,
    };
    localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(demoSession));
    axios.defaults.headers.common.Authorization = `Bearer ${demoSession.access_token}`;
    setNotice('');
    setSession(demoSession);
    return demoSession;
  };

  const value = useMemo(() => ({
    session,
    user: session?.user ?? null,
    loading,
    notice,
    isSupabaseConfigured,
    signInAsDemo,
    signInAsDemoAuto,
    signOut: () => {
      localStorage.removeItem(DEMO_STORAGE_KEY);
      if (session?.user?.is_demo) {
        setSession(null);
        return Promise.resolve();
      }
      if (isSupabaseConfigured) {
        return supabase.auth.signOut();
      }
      setSession(null);
    },
  }), [session, loading, notice]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider');
  return context;
}
