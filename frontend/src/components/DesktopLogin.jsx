import React, { useEffect, useRef, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import axios from 'axios';
import { CheckCircle2, ExternalLink, Loader2 } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { openExternal, useEdition } from '../lib/edition.jsx';
import { useAuth } from '../contexts/AuthContext';
import { AuthCard, AuthError, SubmitButton } from '../pages/Login';

/**
 * Desktop sign-in through the web app (backend/api/routes_desktop_auth.py). The desktop app never
 * asks for a password itself: it opens the browser, waits, and confirms the account online.
 */
export default function DesktopLogin({ returnTo = '/' }) {
  const [phase, setPhase] = useState('idle'); // idle | starting | waiting | checking | success
  const [error, setError] = useState('');
  const [login, setLogin] = useState(null); // { login_id, url }
  const [email, setEmail] = useState('');
  const { user, notice } = useAuth();
  const { webAppUrl } = useEdition();
  const navigate = useNavigate();
  const returnRef = useRef(returnTo);

  useEffect(() => {
    if (phase !== 'waiting' || !login) return undefined;
    let active = true;
    let timer;
    const fail = (message) => { setError(message); setLogin(null); setPhase('idle'); };
    const poll = async () => {
      try {
        const { data } = await axios.post('/api/auth/desktop/status', { login_id: login.login_id });
        if (!active) return;
        if (data.status === 'complete') {
          active = false;
          setPhase('checking');
          const { data: result, error: sessionError } = await supabase.auth.setSession(data.session);
          if (sessionError) return fail(sessionError.message);
          setEmail(result.user?.email || '');
          setPhase('success');
          return;
        }
        if (data.status === 'error') return fail(data.error);
        if (data.status === 'expired') return fail('The login request timed out. Please try again.');
      } catch {
        // The local server is briefly busy: keep waiting.
      }
      if (active) timer = setTimeout(poll, 1500);
    };
    poll();
    return () => { active = false; clearTimeout(timer); };
  }, [phase, login]);

  useEffect(() => {
    if (phase !== 'success') return undefined;
    const timer = setTimeout(() => navigate(returnRef.current, { replace: true }), 1800);
    return () => clearTimeout(timer);
  }, [phase, navigate]);

  if (user && phase === 'idle') return <Navigate to={returnRef.current} replace />;

  const start = async (event) => {
    event.preventDefault();
    setError('');
    setPhase('starting');
    try {
      const { data } = await axios.post('/api/auth/desktop/start');
      setLogin(data);
      setPhase('waiting');
      await openExternal(data.url);
    } catch (err) {
      setError(err.response?.data?.error || 'Could not open the browser login. Please try again.');
      setPhase('idle');
    }
  };

  const cancel = () => {
    axios.post('/api/auth/desktop/cancel', { login_id: login?.login_id }).catch(() => {});
    setLogin(null);
    setPhase('idle');
  };

  if (phase === 'success') {
    return <AuthCard title="Successfully logged in" subtitle={email ? `Signed in as ${email}` : 'Your account is verified'}>
      <div role="status" className="flex flex-col items-center gap-3 text-sm font-medium text-slate-600">
        <CheckCircle2 className="h-14 w-14 text-emerald-600" />
        Opening PBI QA Suite...
      </div>
    </AuthCard>;
  }

  if (phase === 'waiting' || phase === 'checking') {
    return <AuthCard title={phase === 'waiting' ? 'Finish login in your browser' : 'Checking your login'} subtitle={phase === 'waiting' ? 'We opened the VTAB Square login page. Come back here after you log in.' : 'Verifying your account online'}>
      <div className="space-y-5 text-center">
        <Loader2 className="mx-auto h-10 w-10 animate-spin text-indigo-600" />
        {phase === 'waiting' && <>
          <p role="status" className="text-sm font-medium text-slate-600">Waiting for your login...</p>
          <div className="flex items-center justify-between text-sm">
            <button type="button" onClick={cancel} className="font-medium text-slate-600 hover:text-slate-900">Cancel</button>
            <button type="button" onClick={() => openExternal(login.url)} className="flex items-center gap-1.5 font-semibold text-indigo-600 hover:text-indigo-700"><ExternalLink className="h-4 w-4" />Open browser again</button>
          </div>
        </>}
      </div>
    </AuthCard>;
  }

  return <AuthCard title="Welcome" subtitle="Log in with your VTAB Square account (works on both Web & Desktop)">
    <form onSubmit={start} className="space-y-4">
      {(error || notice) && <AuthError message={error || notice} />}
      <SubmitButton loading={phase === 'starting'}>Log in with browser</SubmitButton>
      <p className="text-center text-xs leading-relaxed text-slate-500">Your browser opens the secure web login. An internet connection is needed.</p>
      <p className="text-center text-sm text-slate-600">New here? <button type="button" onClick={() => openExternal(`${webAppUrl}/register`)} className="font-semibold text-indigo-600">Create an account</button></p>
    </form>
  </AuthCard>;
}
