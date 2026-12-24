import React from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Globe, Home, MonitorCheck, History, Layers, LogOut } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { openExternal, useEdition } from '../lib/edition.jsx';
import { useDemo } from './ContactDemoModal';
import { DemoTourButton } from './DemoGuidedTour';
import DesktopDownloadButton from './DesktopDownload';

export function LogoMark({ size = 'md' }) {
  const boxCls = size === 'lg' ? 'h-14 w-14 rounded-2xl' : 'h-9 w-9 rounded-xl';
  const innerCls = size === 'lg' ? 'rounded-[14px]' : 'rounded-[10px]';
  const svgCls = size === 'lg' ? 'h-9 w-9' : 'h-6 w-6';
  return (
    <div className={`relative flex ${boxCls} items-center justify-center bg-[#071f33] border border-emerald-400/40 p-[1.5px] shadow-md shadow-emerald-500/20`}>
      <div className={`flex h-full w-full items-center justify-center ${innerCls} bg-[#071f33]`}>
        <svg viewBox="0 0 64 64" className={svgCls} aria-hidden="true" fill="none">
          <circle cx="30" cy="34" r="14" stroke="#ffffff" strokeWidth="6" strokeLinecap="round" strokeDasharray="76 20" strokeDashoffset="8" />
          <path d="M27 33 L33 41 L47 19" stroke="#10b981" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </div>
    </div>
  );
}

function initialsFor(email) {
  if (!email) return '?';
  const name = email.split('@')[0].replace(/[^a-zA-Z.\-_ ]/g, '');
  const parts = name.split(/[.\-_ ]+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return (name.slice(0, 2) || '?').toUpperCase();
}

export default function Navbar() {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, signOut } = useAuth();
  const { isDemo } = useDemo();

  const handleSignOut = async () => {
    const wasDemo = isDemo;
    await signOut();
    if (wasDemo) navigate('/demo', { replace: true });
  };

  const { isDesktop, webAppUrl } = useEdition();

  const path = location.pathname;
  const links = [
    { to: '/', label: 'Home', icon: Home, active: path === '/' },
    {
      to: '/landing',
      label: 'QA Test Suite',
      icon: MonitorCheck,
      active: ['/landing', '/upload-pbix', '/test-service'].includes(path) || path.startsWith('/job') || path.startsWith('/report'),
    },
    { to: '/history', label: 'Job History', icon: History, active: path === '/history' },
    { to: '/admin', label: 'Admin', icon: Layers, active: path === '/admin' },
  ];

  return (
    <nav className="w-full bg-gradient-to-r from-[#0b1030] via-[#121a45] to-[#0b1030] text-white shadow-lg shadow-indigo-950/20">
      <div className="w-full px-4 sm:px-6 lg:px-8">
        <div className="flex h-16 items-center justify-between gap-4">
          <div className="flex items-center gap-4 lg:gap-8 min-w-0">
            <Link to="/" className="flex items-center gap-3 hover:opacity-95 transition-opacity shrink-0">
              <LogoMark />
              <div className="hidden sm:flex flex-col leading-none">
                <span className="text-lg font-extrabold tracking-tight text-white">
                  VTAB <span className="bg-gradient-to-r from-indigo-300 via-violet-300 to-cyan-300 bg-clip-text text-transparent">Square</span>
                </span>
                <span className="text-[9px] font-bold uppercase tracking-[0.18em] text-indigo-300/80 mt-0.5">
                  BI QA Pro
                </span>
              </div>
            </Link>

            <div className="flex items-center gap-0 sm:gap-1">
              {links.map(({ to, label, icon: Icon, active }) => (
                <Link
                  key={to}
                  to={to}
                  aria-current={active ? 'page' : undefined}
                  className={`nav-link whitespace-nowrap ${active ? 'nav-link-active' : 'nav-link-idle'}`}
                >
                  <Icon className="h-4 w-4" />
                  <span className="sr-only md:not-sr-only md:whitespace-nowrap">{label}</span>
                </Link>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {isDemo && (
              <>
                <DemoTourButton />
                <span className="rounded-full border border-amber-300/50 bg-amber-400/15 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-amber-200 whitespace-nowrap">
                  Demo
                </span>
              </>
            )}
            <span className="hidden xl:inline rounded-full border border-cyan-300/40 bg-cyan-400/10 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-cyan-200 whitespace-nowrap">
              {isDesktop ? 'Desktop Heavy' : 'Lite'}
            </span>
            {!isDesktop && (
              <DesktopDownloadButton className="flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-gradient-to-r from-indigo-500 to-violet-500 px-3 py-1.5 text-xs font-bold text-white shadow-md shadow-indigo-900/40 hover:from-indigo-400 hover:to-violet-400">
                <span className="sr-only lg:not-sr-only lg:whitespace-nowrap">Download Desktop</span>
              </DesktopDownloadButton>
            )}
            {isDesktop && webAppUrl && (
              <button type="button" onClick={() => openExternal(webAppUrl)} className="flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/15 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/10">
                <Globe className="h-4 w-4" />Web Lite
              </button>
            )}
            <div className="hidden sm:flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-br from-indigo-500 to-violet-500 text-xs font-bold shadow-md shadow-indigo-900/40">
                {initialsFor(user?.email)}
              </div>
              <span className="hidden 2xl:inline max-w-48 truncate text-xs font-medium text-slate-200">{user?.email}</span>
            </div>
            <button
              onClick={handleSignOut}
              className="flex items-center gap-1.5 rounded-lg border border-white/15 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/10"
            >
              <LogOut className="h-4 w-4" /><span className={isDesktop ? 'whitespace-nowrap' : 'sr-only xl:not-sr-only xl:whitespace-nowrap'}>Sign out</span>
            </button>
          </div>
        </div>
      </div>
    </nav>
  );
}
