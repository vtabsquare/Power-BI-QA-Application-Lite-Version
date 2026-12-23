import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import axios from 'axios';
import { LockKeyhole, Mail } from 'lucide-react';
import { createDetachedClient, isSupabaseConfigured, supabase } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';
import { AuthCard, AuthError, Field, SubmitButton } from './Login';

/**
 * Web page the desktop app opens for login. It creates a separate session for the desktop app
 * (sharing the web session would make the two apps invalidate each other's refresh tokens) and
 * returns a one-time code to the app on this PC. See backend/api/routes_desktop_auth.py.
 */
export default function DesktopConnect() {
  const [params] = useSearchParams();
  const { user } = useAuth();
  const [email, setEmail] = useState(user?.email || '');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (user?.email && !email) setEmail(user.email);
  }, [user?.email, email]);

  const port = Number(params.get('port'));
  const state = params.get('state') || '';
  const challenge = params.get('challenge') || '';
  const valid = Number.isInteger(port) && port >= 1024 && port <= 65535 && state && /^[A-Za-z0-9_-]{43}$/.test(challenge);

  const submit = async (event) => {
    event.preventDefault();
    setLoading(true);
    setError('');
    try {
      const { data, error: signInError } = await createDetachedClient().auth.signInWithPassword({ email, password });
      if (signInError) throw signInError;
      // One login for both: also sign in this browser unless it already is.
      if (!user) await supabase.auth.signInWithPassword({ email, password }).catch(() => {});

      // fetch, not axios: the axios interceptor would replace the desktop session's token.
      const response = await fetch(`${axios.defaults.baseURL || ''}/api/auth/desktop/authorize`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session.access_token}` },
        body: JSON.stringify({ challenge, refresh_token: data.session.refresh_token }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || 'The login could not be passed to the desktop app.');
      window.location.replace(`http://127.0.0.1:${port}/api/auth/desktop/callback?${new URLSearchParams({ code: body.code, state })}`);
    } catch (err) {
      setError(err.message || 'Login failed. Please try again.');
      setLoading(false);
    }
  };

  if (!valid || !isSupabaseConfigured) {
    return <AuthCard title="Open this page from the desktop app" subtitle="This login link is incomplete">
      <p className="text-center text-sm text-slate-600">In the BI QA Pro desktop app, click <strong>Log in with browser</strong>. To use the web version instead, <Link className="font-semibold text-indigo-600" to="/login">sign in here</Link>.</p>
    </AuthCard>;
  }

  return <AuthCard title="Log in to the desktop app" subtitle="Use your VTAB Square account (works on both Web & Desktop)">
    <form onSubmit={submit} className="space-y-4">
      {user?.email && (
        <div className="rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2.5 text-xs text-indigo-900">
          Signed in on Web as <strong>{user.email}</strong>. Enter your password to connect this account to the Desktop app.
        </div>
      )}
      {error && <AuthError message={error} />}
      <Field icon={Mail} label="Email" type="email" value={email} onChange={setEmail} autoComplete="email" />
      <Field icon={LockKeyhole} label="Password" type="password" value={password} onChange={setPassword} autoComplete="current-password" />
      <div className="flex justify-end"><Link target="_blank" className="text-sm font-medium text-indigo-600 hover:text-indigo-700" to="/forgot-password">Forgot password?</Link></div>
      <SubmitButton loading={loading}>Log in and connect desktop app</SubmitButton>
      <p className="text-center text-xs text-slate-500">Only continue if you just clicked Log in in the BI QA Pro desktop app on this PC.</p>
    </form>
  </AuthCard>;
}
