import React, { useState, useEffect } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { ArrowRight, Check, Eye, EyeOff, Loader2, LockKeyhole, Mail } from 'lucide-react';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';
import { isLoopbackHost } from '../lib/desktop.js';
import { useEdition } from '../lib/edition.jsx';

function BiQaProLogo({ size = 'md' }) {
  const dim = size === 'lg' ? 'h-20 w-20' : 'h-14 w-14';
  return (
    <div className={`${dim} relative flex items-center justify-center rounded-2xl bg-gradient-to-br from-[#0e1438] via-[#131a48] to-[#0a0f2c] shadow-[0_12px_30px_-8px_rgba(99,102,241,0.55)] ring-2 ring-violet-500/50 transition-all duration-300 hover:scale-105 hover:ring-violet-400 hover:shadow-[0_0_32px_rgba(124,58,237,0.65)]`}>
      <svg viewBox="0 0 64 64" className="h-[74%] w-[74%]" fill="none" aria-hidden="true">
        <path
          d="M44 36 C44 43.7 37.7 50 30 50 C22.3 50 16 43.7 16 36 C16 28.3 22.3 22 30 22 C33.5 22 36.7 23.3 39.2 25.4"
          stroke="#ffffff"
          strokeWidth="6.5"
          strokeLinecap="round"
        />
        <path
          d="M27 32 L34 42 L51 17"
          stroke="url(#biqaPurpleCheckWeb)"
          strokeWidth="6.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <defs>
          <linearGradient id="biqaPurpleCheckWeb" x1="27" y1="42" x2="51" y2="17">
            <stop offset="0%" stopColor="#14b8a6" />
            <stop offset="100%" stopColor="#2dd4bf" />
          </linearGradient>
        </defs>
      </svg>
    </div>
  );
}

export default function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const { user, notice, signOut } = useAuth();
  const edition = useEdition();
  const navigate = useNavigate();
  const location = useLocation();
  const isDemoUser = Boolean(user?.email && user.email.toLowerCase() === 'vtabpublicuser@gmail.com');

  useEffect(() => {
    if (isDemoUser) {
      signOut().catch(() => {});
    }
  }, [isDemoUser, signOut]);

  useEffect(() => {
    // If arriving with OAuth code or error, redirect directly to ServiceTest
    const search = window.location.search || '';
    if (search.includes('code=') || search.includes('error=')) {
      navigate('/test-service' + search, { replace: true });
    }
  }, [navigate]);

  if (!edition.ready && (isLoopbackHost || edition.demoOnly)) return <div className="min-h-screen grid place-items-center bg-slate-50"><Loader2 className="h-8 w-8 animate-spin text-violet-600" /></div>;

  if (!edition.isDesktop && edition.demoOnly) {
    return <Navigate to="/demo" replace />;
  }

  if (user && !isDemoUser) return <Navigate to="/" replace />;

  const submit = async (event) => {
    event.preventDefault();
    setLoading(true);
    setError('');

    if (!isSupabaseConfigured) {
      setLoading(false);
      if (edition.isDesktop) {
        return setError('Sign-in is not configured. Please use a build connected to the web application.');
      }
      navigate(location.state?.from?.pathname || '/', { replace: true });
      return;
    }

    const { error: signInError } = await supabase.auth.signInWithPassword({ email, password });
    setLoading(false);
    if (signInError) return setError(signInError.message);
    navigate(location.state?.from?.pathname || '/', { replace: true });
  };

  return <AuthCard
    title="Sign In"
    subtitle=""
  >
    <form onSubmit={submit} className="space-y-5">
      {(error || notice) && <AuthError message={error || notice} />}
      <Field icon={Mail} label="Email" type="email" value={email} onChange={setEmail} autoComplete="email" placeholder="Email" />
      <Field icon={LockKeyhole} label="Password" type="password" value={password} onChange={setPassword} autoComplete="current-password" placeholder="Password" />
      <div className="flex justify-end">
        <Link className="text-sm font-semibold text-teal-700 hover:text-emerald-600 hover:underline transition-colors" to="/forgot-password">
          Forgot password?
        </Link>
      </div>
      <SubmitButton loading={loading}>
        <span>Sign In</span>
        <ArrowRight className="h-4.5 w-4.5 transition-transform group-hover:translate-x-1" />
      </SubmitButton>
      {!edition.isDesktop && (
        <>
          <div className="relative py-1">
            <div className="absolute inset-0 flex items-center"><div className="w-full border-t border-slate-200" /></div>
            <div className="relative flex justify-center"><span className="bg-white px-3 text-xs font-semibold text-slate-600">or</span></div>
          </div>
          <p className="text-center text-sm text-slate-600">
            New here? <Link className="font-bold text-teal-700 hover:text-emerald-600 hover:underline transition-colors" to="/register">Create an account</Link>
          </p>
        </>
      )}
    </form>
  </AuthCard>;
}

function AnimatedDashboardStage() {
  const wrapRef = React.useRef(null);
  const leftRef = React.useRef(null);
  const centerRef = React.useRef(null);
  const rightRef = React.useRef(null);

  useEffect(() => {
    const onMove = (e) => {
      const x = (e.clientX / window.innerWidth - 0.5) * 2;
      const y = (e.clientY / window.innerHeight - 0.5) * 2;
      if (wrapRef.current) wrapRef.current.style.transform = `translateX(36px) rotateY(${24 + x * 6}deg) rotateX(${4 - y * 4}deg)`;
      if (leftRef.current) leftRef.current.style.transform = `translate3d(${x * -9}px, ${y * -7}px, 0)`;
      if (centerRef.current) centerRef.current.style.transform = `translate3d(${x * 5}px, ${y * 4}px, 0)`;
      if (rightRef.current) rightRef.current.style.transform = `translate3d(${x * 10}px, ${y * -6}px, 0)`;
    };
    window.addEventListener('mousemove', onMove);
    return () => window.removeEventListener('mousemove', onMove);
  }, []);

  return (
    <div className="pointer-events-none hidden lg:flex flex-col items-center justify-center relative z-[5]" aria-hidden="true">
      <style>{`
        @keyframes biqaFloatCenter { 0%,100% { transform: translateY(0); } 50% { transform: translateY(-9px); } }
        @keyframes biqaFloatLeft   { 0%,100% { transform: translateY(4px) rotate(-1.5deg); } 50% { transform: translateY(-10px) rotate(0.5deg); } }
        @keyframes biqaFloatRight  { 0%,100% { transform: translateY(-2px) rotate(1.5deg); } 50% { transform: translateY(-12px) rotate(-0.5deg); } }
        @keyframes biqaBarBreathe  { 0% { transform: scaleY(0.52); } 100% { transform: scaleY(1); } }
        @keyframes biqaDrawDonut   { 0% { stroke-dashoffset: 170; } 100% { stroke-dashoffset: 45; } }
        @keyframes biqaDrawLine    { 0% { stroke-dashoffset: 130; } 100% { stroke-dashoffset: 0; } }
        @keyframes biqaPopTick     { 0%,75%,100% { transform: scale(1); } 88% { transform: scale(1.18); } }
        @keyframes biqaBarSlide    { 0% { background-position: 200% 0; } 100% { background-position: -200% 0; } }
        @keyframes biqaLineGrow    { 0% { transform: scaleX(0.6); opacity: 0.65; } 100% { transform: scaleX(1); opacity: 1; } }
        @keyframes biqaPedestalGlow{ 0%,100% { box-shadow: 0 0 28px rgba(34,211,238,0.55), 0 14px 28px rgba(6,34,56,0.45); } 50% { box-shadow: 0 0 56px rgba(45,212,191,0.95), 0 14px 28px rgba(6,34,56,0.45); } }
        @keyframes biqaShimmerSweep{ 0% { transform: translateX(-110%); } 55%,100% { transform: translateX(115%); } }
      `}</style>
      <div className="relative flex flex-col items-center justify-center scale-[1.12] origin-center" style={{ perspective: '1100px' }}>
        <div
          ref={wrapRef}
          className="relative flex items-center justify-center transition-transform duration-150 ease-out"
          style={{ transformStyle: 'preserve-3d', transform: 'translateX(36px) rotateY(24deg) rotateX(4deg)' }}
        >
          {/* Left Floating Trend Card */}
          <div ref={leftRef} className="-mr-6 z-[1] transition-transform duration-150 ease-out">
            <div
              className="w-[126px] h-[116px] rounded-[18px] border border-cyan-300/60 p-3 flex items-center justify-center shadow-[0_18px_36px_rgba(6,34,56,0.25),0_0_24px_rgba(34,211,238,0.25)]"
              style={{ background: 'linear-gradient(145deg, rgba(16,66,94,0.9), rgba(8,40,62,0.95))', animation: 'biqaFloatLeft 4.8s ease-in-out infinite' }}
            >
              <svg viewBox="0 0 90 56" width="96" fill="none">
                <path
                  d="M8 44 L30 26 L52 34 L82 10"
                  stroke="#67e8f9"
                  strokeWidth="4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  style={{ strokeDasharray: 130, strokeDashoffset: 130, animation: 'biqaDrawLine 2.8s ease-in-out infinite alternate' }}
                />
                <circle cx="8" cy="44" r="4" fill="#2dd4bf" />
                <circle cx="30" cy="26" r="4" fill="#2dd4bf" />
                <circle cx="52" cy="34" r="4" fill="#2dd4bf" />
                <circle cx="82" cy="10" r="4" fill="#67e8f9" />
              </svg>
            </div>
          </div>

          {/* Center Main Glass Dashboard */}
          <div ref={centerRef} className="z-[3] transition-transform duration-150 ease-out">
            <div
              className="relative overflow-hidden w-[305px] rounded-[22px] border-2 border-cyan-300/70 p-5 shadow-[0_28px_60px_rgba(6,34,56,0.38),0_0_38px_rgba(34,211,238,0.35)]"
              style={{ background: 'linear-gradient(145deg, rgba(11,50,76,0.96), rgba(6,34,56,0.98))', animation: 'biqaFloatCenter 4.2s ease-in-out infinite' }}
            >
              <div
                className="pointer-events-none absolute -inset-[20%]"
                style={{ background: 'linear-gradient(115deg, transparent 36%, rgba(255,255,255,0.22) 50%, transparent 64%)', animation: 'biqaShimmerSweep 4.8s ease-in-out infinite' }}
              />
              <div className="flex items-center justify-between gap-4 mb-3.5">
                <div className="flex items-end gap-2 h-[88px] flex-1">
                  {['34%', '56%', '76%', '96%'].map((h, i) => (
                    <div
                      key={h}
                      className="flex-1 rounded-t-md origin-bottom shadow-[0_0_12px_rgba(45,212,191,0.45)]"
                      style={{
                        height: h,
                        background: 'linear-gradient(to top, #0d9488, #2dd4bf, #67e8f9)',
                        animation: `biqaBarBreathe 2.6s ease-in-out ${i * 0.18}s infinite alternate`,
                      }}
                    />
                  ))}
                </div>
                <svg className="w-[78px] h-[78px] -rotate-90 shrink-0" viewBox="0 0 80 80">
                  <circle cx="40" cy="40" r="32" fill="none" stroke="rgba(103,232,249,0.22)" strokeWidth="10" />
                  <circle
                    cx="40" cy="40" r="32" fill="none" stroke="url(#biqaDonutWeb)" strokeWidth="10" strokeLinecap="round"
                    style={{ strokeDasharray: 201, strokeDashoffset: 201, animation: 'biqaDrawDonut 3s ease-in-out infinite alternate' }}
                  />
                  <defs>
                    <linearGradient id="biqaDonutWeb" x1="0" y1="0" x2="1" y2="1">
                      <stop offset="0%" stopColor="#2dd4bf" />
                      <stop offset="100%" stopColor="#67e8f9" />
                    </linearGradient>
                  </defs>
                </svg>
              </div>
              <div className="space-y-2">
                {[0, 0.5].map((delay, idx) => (
                  <div key={idx} className="flex items-center gap-2.5 rounded-[10px] bg-white/[0.08] border border-cyan-300/20 px-2.5 py-1.5">
                    <span
                      className="w-5 h-5 rounded-full bg-gradient-to-br from-teal-300 to-emerald-500 text-[#062238] text-[11px] font-black grid place-items-center shadow-[0_0_10px_rgba(45,212,191,0.6)]"
                      style={{ animation: `biqaPopTick 2.8s ease-in-out ${delay}s infinite` }}
                    >
                      <Check className="h-3 w-3 stroke-[3]" />
                    </span>
                    <span
                      className="h-[7px] flex-1 rounded-full"
                      style={{
                        background: 'linear-gradient(90deg, rgba(165,243,252,0.35), rgba(165,243,252,0.85), rgba(165,243,252,0.35))',
                        backgroundSize: '200% 100%',
                        animation: 'biqaBarSlide 2.2s linear infinite',
                      }}
                    />
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Right Floating Checklist Card */}
          <div ref={rightRef} className="-ml-6 z-[2] transition-transform duration-150 ease-out">
            <div
              className="w-[126px] h-[140px] rounded-[18px] border border-cyan-300/55 p-3.5 flex flex-col justify-between shadow-[0_18px_36px_rgba(6,34,56,0.25),0_0_24px_rgba(16,185,129,0.25)]"
              style={{ background: 'linear-gradient(145deg, rgba(16,66,94,0.9), rgba(8,40,62,0.95))', animation: 'biqaFloatRight 5.2s ease-in-out infinite' }}
            >
              <div className="space-y-2">
                {['100%', '82%', '62%'].map((w, i) => (
                  <span
                    key={w}
                    className="block h-[6px] rounded-full bg-cyan-200/60 origin-left"
                    style={{ width: w, animation: `biqaLineGrow 2.6s ease-in-out ${i * 0.2}s infinite alternate` }}
                  />
                ))}
              </div>
              <div
                className="self-end w-8 h-8 rounded-full bg-gradient-to-br from-teal-300 to-emerald-500 text-[#062238] grid place-items-center shadow-[0_0_18px_rgba(45,212,191,0.85)]"
                style={{ animation: 'biqaPopTick 2.4s ease-in-out infinite' }}
              >
                <Check className="h-4 w-4 stroke-[3]" />
              </div>
            </div>
          </div>
        </div>

        {/* Glowing Teal Pedestal */}
        <div
          className="mt-3 w-[380px] h-[36px] rounded-[50%] border-2 border-cyan-300/85 translate-x-9"
          style={{
            background: 'radial-gradient(ellipse at center, #22d3ee 0%, #0e7490 45%, #062238 80%)',
            animation: 'biqaPedestalGlow 3s ease-in-out infinite',
          }}
        />
      </div>
    </div>
  );
}

export function AuthCard({ title, subtitle, children }) {
  return (
    <div
      className="relative min-h-screen w-full overflow-hidden flex items-center justify-center lg:justify-end px-6 sm:px-12 lg:pr-[9%] xl:pr-[11%] py-10 bg-[#eef4f9] bg-cover bg-center bg-no-repeat"
      style={{ backgroundImage: "url('/biqa-login-bg.jpg')" }}
    >
      {/* Pure Animated 3D Dashboard in the exact area below BIQA Pro (no background box/oval) */}
      <div className="pointer-events-none hidden lg:flex items-center justify-center absolute left-[5%] top-[42%] bottom-[8%] w-[42%] z-[5]">
        <AnimatedDashboardStage />
      </div>

      {/* Right Sign In Card (proportioned cleanly to the page) */}
      <div className="relative z-10 w-full max-w-md">
        <div className="rounded-[1.75rem] bg-white/95 backdrop-blur-xl p-8 sm:p-9 shadow-[0_24px_65px_-15px_rgba(6,34,56,0.2)] border border-emerald-300/60 ring-1 ring-teal-500/15 transition-all duration-300 hover:-translate-y-1 hover:border-emerald-400 hover:shadow-[0_30px_80px_-15px_rgba(13,148,136,0.3)]">
          <div className="mb-6 text-center">
            <div className="mb-3 flex justify-center">
              <BiQaProLogo size="md" />
            </div>
            <div className="text-2xl font-black tracking-tight text-[#062238] mb-1">
              BIQA <span className="text-emerald-500">Pro</span>
            </div>
            <h1 className="text-xl font-extrabold tracking-tight text-[#062238]">{title}</h1>
            {subtitle && <p className="mt-1 text-xs sm:text-sm text-slate-500">{subtitle}</p>}
          </div>
          {children}
        </div>
      </div>
    </div>
  );
}

export function Field({ icon: Icon, label, type, value, onChange, autoComplete, ...inputProps }) {
  const [passwordVisible, setPasswordVisible] = useState(false);
  const isPassword = type === 'password';
  return (
    <label className="block text-xs font-bold uppercase tracking-wider text-slate-600">
      <span className="sr-only">{label}</span>
      <div className="relative group">
        <Icon className="absolute left-4 top-3.5 h-5 w-5 text-slate-600 transition-colors group-focus-within:text-violet-600" />
        <input
          required
          type={isPassword && passwordVisible ? 'text' : type}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          autoComplete={autoComplete}
          placeholder={inputProps.placeholder || label}
          className={`w-full rounded-xl border border-slate-300 bg-white py-3.5 pl-12 ${isPassword ? 'pr-12' : 'pr-4'} text-base font-medium text-slate-900 outline-none transition-all hover:border-indigo-300 focus:border-violet-600 focus:ring-4 focus:ring-violet-500/15`}
          {...inputProps}
        />
        {isPassword && (
          <button
            type="button"
            onClick={() => setPasswordVisible((visible) => !visible)}
            className="absolute right-3.5 top-3 rounded-lg p-1 text-slate-500 hover:bg-indigo-50 hover:text-violet-700 transition-colors cursor-pointer"
            aria-label={passwordVisible ? 'Hide password' : 'Show password'}
          >
            {passwordVisible ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
          </button>
        )}
      </div>
    </label>
  );
}

export function SubmitButton({ loading, children }) {
  return (
    <button
      disabled={loading}
      className="group flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#10b981] via-[#0d9488] to-[#062238] px-4 py-3.5 text-base font-bold text-white shadow-[0_10px_25px_-6px_rgba(13,148,136,0.5)] transition-all duration-300 hover:shadow-[0_14px_32px_-4px_rgba(16,185,129,0.65)] hover:scale-[1.015] active:scale-[0.99] disabled:opacity-60 cursor-pointer"
    >
      {loading && <Loader2 className="h-5 w-5 animate-spin" />}
      {children}
    </button>
  );
}

export function AuthError({ message }) {
  return <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{message}</div>;
}
