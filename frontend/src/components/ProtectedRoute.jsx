import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useEdition } from '../lib/edition.jsx';

export default function ProtectedRoute({ children }) {
  const { user, loading } = useAuth();
  const edition = useEdition();
  const location = useLocation();

  if (loading || !edition.ready) {
    return <div className="min-h-screen grid place-items-center bg-slate-50"><Loader2 className="h-8 w-8 animate-spin text-indigo-600" /></div>;
  }

  // Prevent OAuth redirect parameters from hitting login page on the OAuth callback route
  const search = window.location.search || '';
  if (location.pathname === '/test-service' && (search.includes('code=') || search.includes('error='))) {
    return children;
  }

  const loginPath = edition.demoOnly ? '/demo' : '/login';
  if (!user) return <Navigate to={loginPath} replace state={{ from: location }} />;
  return children;
}
