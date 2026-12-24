import React, { useEffect, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { DEMO_EMAIL, useAuth } from '../contexts/AuthContext';
import { useEdition } from '../lib/edition.jsx';
import { AuthCard, AuthError } from './Login';

export default function DemoLogin() {
  const [error, setError] = useState('');
  const { user, signInAsDemoAuto, signOut } = useAuth();
  const edition = useEdition();
  const navigate = useNavigate();

  const isDemoUser = Boolean(user?.email && user.email.toLowerCase() === DEMO_EMAIL);

  useEffect(() => {
    if (edition.isDesktop) return;
    let active = true;
    const enterDemo = async () => {
      try {
        if (user && !isDemoUser) {
          await signOut().catch(() => {});
        }
        if (!isDemoUser) {
          await signInAsDemoAuto();
        }
        if (active) {
          navigate('/landing', { replace: true });
        }
      } catch (err) {
        if (active) {
          setError(err.response?.data?.error || 'Could not start demo session.');
        }
      }
    };
    enterDemo();
    return () => { active = false; };
  }, [edition.isDesktop, isDemoUser, navigate, signInAsDemoAuto, signOut, user]);

  if (edition.isDesktop) {
    return <Navigate to="/login" replace />;
  }

  return (
    <AuthCard title="Opening Demo..." subtitle="Launching BIQA Pro directly to the landing page">
      {error ? (
        <AuthError message={error} />
      ) : (
        <div className="flex flex-col items-center justify-center py-8 gap-3">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-emerald-200 border-t-emerald-600" />
          <p className="text-sm font-medium text-slate-600">Preparing your demo workspace...</p>
        </div>
      )}
    </AuthCard>
  );
}
