import React, { useEffect, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { LockKeyhole, Mail, Sparkles } from 'lucide-react';
import { DEMO_EMAIL, useAuth } from '../contexts/AuthContext';
import { useEdition } from '../lib/edition.jsx';
import { AuthCard, AuthError, Field, SubmitButton } from './Login';

export default function DemoLogin() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const { user, notice, signInAsDemo, signOut } = useAuth();
  const edition = useEdition();
  const navigate = useNavigate();
  const location = useLocation();

  const isDemoUser = Boolean(user?.email && user.email.toLowerCase() === DEMO_EMAIL);

  useEffect(() => {
    if (user && !isDemoUser) {
      signOut().catch(() => {});
    }
  }, [user, isDemoUser, signOut]);

  if (edition.isDesktop) {
    return <Navigate to="/login" replace />;
  }

  if (isDemoUser) {
    return <Navigate to="/" replace />;
  }

  const submit = async (event) => {
    event.preventDefault();
    setLoading(true);
    setError('');

    if (email.trim().toLowerCase() !== DEMO_EMAIL) {
      setLoading(false);
      setError('Please enter the Demo credentials to access the Demo version.');
      return;
    }

    try {
      await signInAsDemo(email.trim(), password);
      setLoading(false);
      navigate(location.state?.from?.pathname || '/', { replace: true });
    } catch (err) {
      setLoading(false);
      setError(err.response?.data?.error || 'Invalid demo credentials');
    }
  };

  return (
    <AuthCard title="Demo Sign In" subtitle="Enter the demo credentials to try BIQA Pro">
      <div className="mb-4 flex items-center justify-center">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-bold uppercase tracking-wider text-amber-700">
          <Sparkles className="h-3.5 w-3.5" />
          Demo Version
        </span>
      </div>
      <form onSubmit={submit} className="space-y-5">
        {(error || notice) && <AuthError message={error || notice} />}
        <Field
          icon={Mail}
          label="Demo Email"
          type="email"
          value={email}
          onChange={setEmail}
          autoComplete="email"
          placeholder="vtabpublicuser@gmail.com"
        />
        <Field
          icon={LockKeyhole}
          label="Password"
          type="password"
          value={password}
          onChange={setPassword}
          autoComplete="current-password"
          placeholder="Password"
        />
        <SubmitButton loading={loading}>Sign in to Demo</SubmitButton>
      </form>
    </AuthCard>
  );
}
