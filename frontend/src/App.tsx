import { FormEvent, ReactNode, useCallback, useEffect, useState } from 'react';
import { Link, Navigate, NavLink, Route, Routes, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import * as XLSX from 'xlsx';
import { api, ApiError, displayValue, RecordItem, recordsFrom, recordTitle, resolveLoginEmail, User } from './api';
import {
  calculateYearFromBatch,
  extractBatchFromClassCode,
  formatBatchWithYear,
  formatOrdinalYear,
  getAcademicYearLabel,
  isBatchGraduated,
} from './batchUtils';
import { formatPeriodRange, getDayName, getPeriodSlot, PERIOD_SLOTS, SCHEDULE_DAYS } from './scheduleConfig';
import { supabase } from './supabase';

type LoadState<T> = { loading: boolean; error: string; data: T };

const roleLabels: Record<User['role'], string> = {
  student: 'Student',
  faculty: 'Faculty',
  hod: 'Department Head',
  admin: 'Administrator',
};

function App() {
  const [user, setUser] = useState<User | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [authError, setAuthError] = useState('');

  const refreshUser = useCallback(async () => {
    try {
      const current = await api.get<User>('/auth/me');
      setUser(current);
      setAuthError('');
    } catch (error) {
      setUser(null);
      if (error instanceof ApiError && error.status === 403) {
        setAuthError(error.message);
      }
    } finally {
      setCheckingAuth(false);
    }
  }, []);

  useEffect(() => {
    void refreshUser();

    // Never await a Supabase query directly inside onAuthStateChange callback
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      setTimeout(() => {
        if (event === 'SIGNED_OUT' || !session) {
          setUser(null);
          setCheckingAuth(false);
        } else if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') {
          void refreshUser();
        }
      }, 0);
    });

    return () => {
      subscription.unsubscribe();
    };
  }, [refreshUser]);

  const login = async (email: string, password: string) => {
    setAuthError('');
    try {
      const current = await api.post<User>('/auth/login', { email, password });
      setUser(current);
    } catch (error) {
      setUser(null);
      const msg = error instanceof Error ? error.message : 'Unable to sign in.';
      setAuthError(msg);
      throw error;
    }
  };

  const logout = async () => {
    try {
      await api.post('/auth/logout');
    } finally {
      setUser(null);
    }
  };

  if (checkingAuth) return <div className="boot-screen"><span className="brand-mark">CC</span><p>Connecting to Campus Connect…</p></div>;

  return (
    <Routes>
      <Route path="/login" element={user ? <Navigate to="/app" replace /> : <LoginPage onLogin={login} error={authError} />} />
      <Route path="/" element={user ? <Navigate to="/app" replace /> : <LandingPage />} />
      <Route path="/app/*" element={user ? <Shell user={user} onLogout={logout} /> : <Navigate to="/login" replace />} />
      <Route path="*" element={<Navigate to={user ? '/app' : '/'} replace />} />
    </Routes>
  );
}

function LandingPage() {
  return (
    <main className="landing">
      <header className="public-header">
        <Link to="/" className="brand"><span className="brand-mark">CC</span><span>Campus<span className="brand-light">Connect</span></span></Link>
        <Link to="/login" className="button button-primary">Sign in <span aria-hidden="true">↗</span></Link>
      </header>
      <section className="hero">
        <div className="hero-copy">
          <p className="eyebrow">KARE · COMPUTER SCIENCE & ENGINEERING</p>
          <h1>Your college information,<br /><em>connected in one place.</em></h1>
          <p className="hero-description">Campus Connect helps CSE students find the right faculty contact, departmental service, official procedure, and document—without searching across scattered sources.</p>
          <Link to="/login" className="button button-primary button-large">Sign in to Campus Connect <span aria-hidden="true">→</span></Link>
          <ul className="capability-list">
            <li>Find the Right Person</li>
            <li>Know Where and When</li>
            <li>Find Services and Procedures</li>
            <li>Access Forms and Documents</li>
            <li>Ask Campus Connect</li>
          </ul>
        </div>
        <div className="hero-art" aria-hidden="true">
          <div className="art-orbit orbit-one" /><div className="art-orbit orbit-two" />
          <div className="art-card art-main"><span className="art-icon">✳</span><div className="art-lines"><b /><i /><i /></div><span className="art-tag">LEARN · CONNECT · GROW</span></div>
          <div className="art-card art-small"><span className="avatar avatar-accent">CC</span><div><b>Campus community</b><small>Coming together</small></div></div>
          <span className="art-spark spark-one">✦</span><span className="art-spark spark-two">✧</span>
        </div>
      </section>
      <section className="landing-footer"><span>KARE · CSE</span><span>Your college information, connected in one place.</span><Link to="/login">Login →</Link></section>
    </main>
  );
}

function LoginPage({ onLogin, error }: {
  onLogin: (email: string, password: string) => Promise<void>;
  error: string;
}) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [localError, setLocalError] = useState('');

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setLocalError('');

    const resolved = resolveLoginEmail(email);
    if ('error' in resolved) {
      setLocalError(resolved.error);
      return;
    }

    setBusy(true);
    try {
      await onLogin(resolved.email, password);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setBusy(false);
    }
  };

  const displayError = localError || error;

  return (
    <main className="login-layout">
      <section className="login-aside">
        <Link to="/" className="brand brand-on-dark"><span className="brand-mark">CC</span><span>Campus<span className="brand-light">Connect</span></span></Link>
        <div><p className="eyebrow">YOUR CAMPUS, CONNECTED</p><h1>Good things<br />happen <em>together.</em></h1><p>Sign in to find your people, discover campus resources, and stay in the know.</p></div>
        <span className="aside-caption">A SHARED SPACE FOR ACADEMIC LIFE</span>
      </section>
      <section className="login-panel">
        <Link to="/" className="back-link">← Back to home</Link>
        <form className="login-form" onSubmit={submit}>
          <p className="eyebrow">WELCOME BACK</p><h2>Sign in to your account</h2><p className="muted">Use your campus account or student register number to continue.</p>
          {displayError && <div className="alert alert-error" role="alert">{displayError}</div>}
          <label>Email address or Register Number<input type="text" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" placeholder="e.g. 99240040112 or you@campus.edu" required /></label>
          <label>Password<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" placeholder="Enter your password" required /></label>
          <button className="button button-primary button-full" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'} <span aria-hidden="true">→</span></button>
          <p className="login-footnote">Students can sign in using their register number (initial password is the register number).</p>
        </form>
      </section>
    </main>
  );
}

function getNavItems(role: User['role']) {
  if (role === 'student') {
    return [
      { label: 'Overview', to: '/app', icon: '⌂', end: true },
      { label: 'My faculty', to: '/app/my-faculty', icon: '◉' },
      { label: 'Faculty in-charges', to: '/app/in-charges', icon: '▤' },
      { label: 'Documents', to: '/app/documents', icon: '▧' },
      { label: 'Procedures', to: '/app/procedures', icon: '✳' },
      { label: 'Search', to: '/app/search', icon: '⌕' },
    ];
  }
  if (role === 'faculty') {
    return [
      { label: 'Overview', to: '/app', icon: '⌂', end: true },
      { label: 'My timetable', to: '/app/timetable', icon: '▦' },
      { label: 'Profile and responsibilities', to: '/app/profile', icon: '◉' },
      { label: 'Availability', to: '/app/availability', icon: '⏱' },
      { label: 'Procedures', to: '/app/procedures', icon: '✳' },
      { label: 'Documents', to: '/app/documents', icon: '▧' },
      { label: 'Search', to: '/app/search', icon: '⌕' },
    ];
  }
  if (role === 'hod') {
    return [
      { label: 'Overview', to: '/app', icon: '⌂', end: true },
      { label: 'Profile and own timetable', to: '/app/profile', icon: '◉' },
      { label: 'Overall view', to: '/app/staff-students', icon: '▦' },
      { label: 'Faculty in-charges', to: '/app/year-in-charges', icon: '▤' },
      { label: 'Availability', to: '/app/availability', icon: '⏱' },
      { label: 'Procedures and documents management', to: '/app/manage-resources', icon: '✳' },
    ];
  }
  // Admin
  return [
    { label: 'Overview', to: '/app', icon: '⌂', end: true },
    { label: 'Faculty and student data', to: '/app/admin-directory', icon: '◉' },
    { label: 'Procedures and documents management', to: '/app/manage-resources', icon: '✳' },
    { label: 'Timetable management', to: '/app/timetable', icon: '▦' },
    { label: 'Management', to: '/app/admin', icon: '⚙' },
  ];
}

function Shell({ user, onLogout }: { user: User; onLogout: () => Promise<void> }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [notifications, setNotifications] = useState<RecordItem[]>([]);
  const [showNotifications, setShowNotifications] = useState(false);

  // For students: notification count & realtime subscription
  useEffect(() => {
    if (user.role !== 'student') return;

    let active = true;
    const fetchNotifications = async () => {
      try {
        const res = await api.get<{ notifications: RecordItem[]; unread_count: number }>('/student/notifications');
        if (active) {
          setNotifications(res.notifications || []);
          setUnreadCount(res.unread_count || 0);
        }
      } catch {
        // silent fallback
      }
    };

    void fetchNotifications();

    // Listen to availability changes in realtime
    const channel = supabase
      .channel('public:availability_updates')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'availability_updates' }, () => {
        void fetchNotifications();
      })
      .subscribe();

    const onFocus = () => void fetchNotifications();
    window.addEventListener('focus', onFocus);

    return () => {
      active = false;
      window.removeEventListener('focus', onFocus);
      void supabase.removeChannel(channel);
    };
  }, [user.role]);

  const toggleNotifications = async () => {
    const next = !showNotifications;
    setShowNotifications(next);
    if (next && unreadCount > 0) {
      try {
        await api.post('/student/notifications/mark-read');
        setUnreadCount(0);
      } catch {
        // silent
      }
    }
  };

  const navItems = getNavItems(user.role);

  return (
    <div className="app-frame">
      <aside className={`sidebar ${menuOpen ? 'sidebar-open' : ''}`}>
        <Link to="/app" className="brand sidebar-brand" onClick={() => setMenuOpen(false)}>
          <span className="brand-mark">CC</span>
          <span>Campus<span className="brand-light">Connect</span></span>
        </Link>
        <div className="nav-section-label">WORKSPACE</div>
        <nav className="side-nav" aria-label="Main navigation">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              onClick={() => setMenuOpen(false)}
              className={({ isActive }) => `nav-link ${isActive ? 'nav-active' : ''}`}
            >
              <span className="nav-icon">{item.icon}</span>
              {item.label}
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-bottom">
          {user.role !== 'admin' && (
            <div className="sidebar-help">
              <span className="help-symbol">?</span>
              <span><b>Need assistance?</b><small>Search CSE records</small></span>
              <Link to="/app/search" aria-label="Open assistant">→</Link>
            </div>
          )}
          <div className="sidebar-version">CAMPUS CONNECT <span>•</span> CSE DEPARTMENT</div>
        </div>
      </aside>

      {menuOpen && <button className="mobile-scrim" aria-label="Close menu" onClick={() => setMenuOpen(false)} />}

      <div className="app-main">
        <header className="topbar">
          <button className="mobile-menu" onClick={() => setMenuOpen((open) => !open)} aria-label="Toggle navigation">☰</button>
          <div className="breadcrumb">Campus Connect <span>/</span> <b>{roleLabels[user.role]}</b></div>

          <div className="topbar-user">
            {user.role === 'student' && (
              <div className="notification-bell-wrap">
                <button
                  className="notification-bell-btn"
                  onClick={() => void toggleNotifications()}
                  aria-label="Availability notifications"
                >
                  <span>🔔</span>
                  {unreadCount > 0 && <span className="notification-badge">{unreadCount}</span>}
                </button>
                {showNotifications && (
                  <div className="notification-popover" role="region" aria-label="Notifications list">
                    <div className="section-title-row" style={{ marginBottom: 8 }}>
                      <p className="eyebrow" style={{ margin: 0 }}>FACULTY AVAILABILITY UPDATES</p>
                      <button className="text-button" onClick={() => setShowNotifications(false)}>✕</button>
                    </div>
                    {notifications.length === 0 ? (
                      <p className="muted" style={{ fontSize: 12, margin: '8px 0' }}>No recent faculty availability updates.</p>
                    ) : (
                      notifications.map((n) => (
                        <div key={String(n.id)} className={`notification-item ${n.is_unread ? 'unread' : ''}`}>
                          <b>{String(n.faculty_name)}</b> marked <em>{String(n.status)}</em> for {String(n.period_text)}.
                          {n.note ? <p style={{ margin: '2px 0', color: 'var(--text-secondary)' }}>"{String(n.note)}"</p> : null}
                          <small>{new Date(String(n.created_at)).toLocaleString()}</small>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
            )}

            <span className="user-avatar">{user.display_name?.slice(0, 1).toUpperCase() || 'U'}</span>
            <span className="user-details">
              <b>{user.display_name}</b>
              <small>{roleLabels[user.role] ?? user.role}</small>
            </span>
            <button className="text-button" onClick={() => void onLogout()}>Sign out</button>
          </div>
        </header>

        <main className="page-area">
          <Routes>
            <Route index element={<OverviewPage user={user} />} />
            {/* Student routes */}
            <Route path="my-faculty" element={<StudentMyFacultyPage />} />
            <Route path="in-charges" element={<FacultyInChargesPage />} />

            {/* Common resources */}
            <Route path="documents" element={<DocumentsPage user={user} />} />
            <Route path="procedures" element={<ProceduresPage />} />
            <Route path="search" element={user.role !== 'admin' && user.role !== 'hod' ? <SearchPage user={user} /> : <Navigate to="/app" replace />} />

            {/* Faculty & HOD routes */}
            <Route path="timetable" element={user.role !== 'student' ? <TimetableRouter user={user} /> : <Navigate to="/app" replace />} />
            <Route path="timetable/:id" element={<TimetableReview user={user} />} />
            <Route path="profile" element={<FacultyProfilePage user={user} />} />
            <Route path="availability" element={<AvailabilityPage user={user} />} />

            {/* HOD & Admin routes */}
            <Route path="staff-students" element={user.role === 'hod' || user.role === 'admin' ? <HodStaffStudentsPage /> : <Navigate to="/app" replace />} />
            <Route path="year-in-charges" element={user.role === 'hod' || user.role === 'admin' ? <HodYearInChargesPage /> : <Navigate to="/app" replace />} />
            <Route path="manage-resources" element={user.role === 'hod' || user.role === 'admin' ? <ManageResourcesPage /> : <Navigate to="/app" replace />} />
            <Route path="admin-directory" element={user.role === 'admin' ? <AdminDirectoryPage /> : <Navigate to="/app" replace />} />
            <Route path="admin" element={user.role === 'admin' ? <AdminPage /> : <Navigate to="/app" replace />} />

            <Route path="*" element={<Navigate to="/app" replace />} />
          </Routes>
        </main>
      </div>
    </div>
  );
}

function PageHeading({ eyebrow, title, description, action }: { eyebrow: string; title: string; description: string; action?: ReactNode }) {
  return (
    <div className="page-heading">
      <div>
        <p className="eyebrow">{eyebrow}</p>
        <h1>{title}</h1>
        <p className="page-description">{description}</p>
      </div>
      {action && <div className="heading-action">{action}</div>}
    </div>
  );
}

// --------------------------------------------------------------------
// SECTION A: OVERVIEW PAGE (All roles)
// --------------------------------------------------------------------
function OverviewPage({ user }: { user: User }) {
  const navigate = useNavigate();
  const [searchQuery, setSearchQuery] = useState('');
  const [counts, setCounts] = useState<{ active_faculty: number; active_students: number; active_procedures: number; active_documents: number } | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    api.get<{ active_faculty: number; active_students: number; active_procedures: number; active_documents: number }>('/overview/counts')
      .then((data) => {
        if (active) setCounts(data);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load department counts.');
      });
    return () => { active = false; };
  }, []);

  const firstName = user.display_name?.split(' ')[0] || 'there';

  return (
    <>
      <PageHeading
        eyebrow="KARE · COMPUTER SCIENCE & ENGINEERING"
        title={`Welcome, ${firstName}.`}
        description="CSE Department centralized information, verified schedules, and official procedures."
      />

      <form className="dashboard-search" onSubmit={(e) => { e.preventDefault(); if (searchQuery.trim()) navigate(`/app/search?q=${encodeURIComponent(searchQuery.trim())}`); }}>
        <input
          aria-label="Search departmental information"
          placeholder="Search faculty, in-charges, procedures, or documents..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
        />
        <button className="button button-primary" disabled={!searchQuery.trim()}>Search <span>⌕</span></button>
      </form>

      <section className="welcome-card">
        <div>
          <p className="eyebrow">CAMPUS CONNECT · CSE</p>
          <h2>Department information.<br /><em>All in one place.</em></h2>
          <p>Explore verified faculty profiles, departmental procedures, documents, and real-time availability.</p>
          <Link to="/app/search" className="button button-light">Ask Campus Connect <span>→</span></Link>
        </div>
        <div className="welcome-graphic" aria-hidden="true">
          <span className="graphic-ring ring-a" />
          <span className="graphic-ring ring-b" />
          <span className="graphic-center">✳</span>
          <span className="graphic-star">✦</span>
        </div>
      </section>

      <section className="section-block">
        <div className="section-title-row">
          <div>
            <p className="eyebrow">DEPARTMENT OVERVIEW</p>
            <h2>Department strength & verified records</h2>
          </div>
          <span className="live-label">LIVE DATA</span>
        </div>

        {error ? (
          <InlineError message={`Couldn't load department metrics: ${error}`} />
        ) : !counts ? (
          <LoadingState label="Loading department data…" />
        ) : (
          <div className="metric-grid">
            <MetricCard icon="◉" label="Department staff" count={counts.active_faculty} href={user.role === 'student' ? '/app/my-faculty' : '/app/in-charges'} />
            <MetricCard icon="🎓" label="Enrolled students" count={counts.active_students} href={user.role === 'hod' || user.role === 'admin' ? '/app/staff-students' : '/app/overview'} />
            <MetricCard icon="✳" label="Official procedures" count={counts.active_procedures} href="/app/procedures" />
            <MetricCard icon="▧" label="Department documents" count={counts.active_documents} href="/app/documents" />
          </div>
        )}
      </section>

      {/* Role specific quick links */}
      <section className="quick-links">
        {user.role === 'student' && (
          <>
            <Link to="/app/my-faculty"><span className="quick-icon">◉</span><span><b>My class faculty</b><small>View teachers, free periods, and availability</small></span><span className="quick-arrow">→</span></Link>
            <Link to="/app/in-charges"><span className="quick-icon quick-blue">▤</span><span><b>Batch coordinators & in-charges</b><small>Find assigned faculty coordinators</small></span><span className="quick-arrow">→</span></Link>
            <Link to="/app/procedures"><span className="quick-icon quick-cyan">✳</span><span><b>Official procedures</b><small>Step-by-step guidance for certificates & leaves</small></span><span className="quick-arrow">→</span></Link>
          </>
        )}
        {user.role === 'faculty' && (
          <>
            <Link to="/app/timetable"><span className="quick-icon">▦</span><span><b>My weekly timetable</b><small>Check scheduled classes and mark availability</small></span><span className="quick-arrow">→</span></Link>
            <Link to="/app/profile"><span className="quick-icon quick-blue">◉</span><span><b>My profile & cabin</b><small>Update cabin, phone, and office hours</small></span><span className="quick-arrow">→</span></Link>
            <Link to="/app/documents"><span className="quick-icon quick-cyan">▧</span><span><b>Download forms & documents</b><small>Access official departmental documents</small></span><span className="quick-arrow">→</span></Link>
          </>
        )}
        {(user.role === 'hod' || user.role === 'admin') && (
          <>
            <Link to="/app/staff-students"><span className="quick-icon">▦</span><span><b>Staff & students view</b><small>Breakdown by designation and academic year</small></span><span className="quick-arrow">→</span></Link>
            <Link to="/app/year-in-charges"><span className="quick-icon quick-blue">▤</span><span><b>Faculty in-charges</b><small>Assign batch coordinators & custom roles</small></span><span className="quick-arrow">→</span></Link>
            <Link to="/app/manage-resources"><span className="quick-icon quick-cyan">✳</span><span><b>Manage procedures & documents</b><small>Add, update, or publish official records</small></span><span className="quick-arrow">→</span></Link>
          </>
        )}
      </section>
    </>
  );
}

function MetricCard({ icon, label, count, href }: { icon: string; label: string; count: number; href: string }) {
  return (
    <Link to={href} className="metric-card">
      <span className="metric-icon">{icon}</span>
      <span className="metric-count">{count}</span>
      <span className="metric-label">{label}</span>
      <span className="metric-link">Open details <span>↗</span></span>
    </Link>
  );
}

// --------------------------------------------------------------------
// SECTION B: STUDENT "MY FACULTY"
// --------------------------------------------------------------------
type StudentClassInfo = {
  class_code?: string | null;
  batch?: number | null;
  year: number | null;
  year_label?: string;
  academic_year?: string;
  section: string | null;
};

function FreePeriodsPreview({ isHod, freePeriods }: { isHod: boolean; freePeriods: RecordItem[] }) {
  if (isHod) {
    return (
      <p className="muted" style={{ fontSize: 11, marginTop: 12 }}>
        For appointments with the HOD, please submit an official request through the departmental office.
      </p>
    );
  }
  return (
    <>
      <h4 style={{ margin: '14px 0 8px', fontSize: 13, borderTop: '1px solid var(--border)', paddingTop: 10 }}>
        Free Periods & Availability
      </h4>
      {freePeriods.length === 0 ? (
        <p className="muted" style={{ fontSize: 11 }}>No free timetable periods recorded.</p>
      ) : (
        <div style={{ display: 'grid', gap: 6, maxHeight: 220, overflowY: 'auto' }}>
          {freePeriods.map((slot, idx) => {
            const isAvailable = slot.status === 'Open';
            const isBusy = slot.status === 'Busy';
            return (
              <div key={idx} style={{ padding: '6px 8px', background: 'var(--bg-secondary)', borderRadius: 6, fontSize: 11 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <b>{String(slot.day)} · Period {String(slot.period)} ({String(slot.time)})</b>
                  <span className={isAvailable ? 'badge-open' : isBusy ? 'badge-busy' : 'badge-neutral'}>
                    {String(slot.status)}
                  </span>
                </div>
                {slot.note ? <p style={{ margin: '3px 0 0', color: 'var(--text-secondary)' }}>Note: {String(slot.note)}</p> : null}
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}

function StudentMyFacultyPage() {
  const [state, setState] = useState<LoadState<{ class_info: StudentClassInfo | null; faculty: RecordItem[] }>>({
    loading: true,
    error: '',
    data: { class_info: null, faculty: [] },
  });

  const load = useCallback(async () => {
    setState((s) => ({ ...s, loading: true, error: '' }));
    try {
      const res = await api.get<{ class_info: StudentClassInfo | null; faculty: RecordItem[] }>('/student/my-faculty');
      setState({ loading: false, error: '', data: res });
    } catch (err) {
      setState({ loading: false, error: err instanceof Error ? err.message : 'Unable to load class faculty.', data: { class_info: null, faculty: [] } });
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const { class_info, faculty } = state.data;

  return (
    <>
      <PageHeading
        eyebrow="STUDENT ACADEMICS"
        title="My Faculty"
        description="Faculty who teach your class, their cabin locations, free periods, and reported availability."
      />

      {class_info ? (
        <div className="review-meta" style={{ marginBottom: 16 }}>
          <b>
            Class {class_info.class_code || class_info.section || 'General'}
            {class_info.batch ? ` · ${class_info.batch} Batch` : ''}
            {class_info.year_label && class_info.year_label !== '—'
              ? ` · ${class_info.year_label}`
              : class_info.year
                ? ` · ${formatOrdinalYear(class_info.year)}`
                : ''}
            {class_info.academic_year ? ` (${class_info.academic_year})` : ''}
          </b>
          <span className="badge">Published Timetable</span>
        </div>
      ) : (
        <div className="notice" role="status">
          Your student profile does not have an assigned class code. Please contact your department advisor to link your class.
        </div>
      )}

      {state.loading ? (
        <LoadingState label="Loading faculty for your class…" />
      ) : state.error ? (
        <InlineError message={state.error} retry={() => void load()} />
      ) : faculty.length === 0 ? (
        <EmptyState
          icon="◉"
          title="No faculty assigned to your class yet"
          message="Once the published timetable for your class is uploaded by the department, your teachers and their free periods will appear here."
        />
      ) : (
        <div className="record-grid">
          {faculty.map((fac) => {
            const freePeriods = Array.isArray(fac.free_periods) ? (fac.free_periods as RecordItem[]) : [];
            return (
              <article className="record-card" key={String(fac.id)}>
                <div className="record-card-top">
                  <span className="record-avatar">{String(fac.name).slice(0, 1).toUpperCase()}</span>
                  {Boolean(fac.is_hod) && <span className="badge">Department Head</span>}
                </div>
                <h3>{String(fac.name)}</h3>
                <dl>
                  <div>
                    <dt>Subject taught</dt>
                    <dd>{String(fac.subject)}</dd>
                  </div>
                  <div>
                    <dt>Cabin / Office</dt>
                    <dd>{String(fac.cabin)}</dd>
                  </div>
                  <div>
                    <dt>Official contact</dt>
                    <dd>{String(fac.email || fac.phone || 'Available via cabin')}</dd>
                  </div>
                </dl>

                <FreePeriodsPreview isHod={Boolean(fac.is_hod)} freePeriods={freePeriods} />
              </article>
            );
          })}
        </div>
      )}
    </>
  );
}

// --------------------------------------------------------------------
// SECTION B4: FACULTY IN-CHARGES
// --------------------------------------------------------------------
function FacultyInChargesPage() {
  const [state, setState] = useState<LoadState<{ batch_coordinators: RecordItem[]; other_in_charges: RecordItem[] }>>({
    loading: true,
    error: '',
    data: { batch_coordinators: [], other_in_charges: [] },
  });

  const load = useCallback(async () => {
    setState((s) => ({ ...s, loading: true, error: '' }));
    try {
      const data = await api.get<{ batch_coordinators?: RecordItem[]; year_coordinators?: RecordItem[]; other_in_charges: RecordItem[] }>('/in-charges');
      setState({
        loading: false,
        error: '',
        data: {
          batch_coordinators: data.batch_coordinators || data.year_coordinators || [],
          other_in_charges: data.other_in_charges || [],
        },
      });
    } catch (err) {
      setState({ loading: false, error: err instanceof Error ? err.message : 'Unable to load in-charges.', data: { batch_coordinators: [], other_in_charges: [] } });
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const { batch_coordinators, other_in_charges } = state.data;

  const renderInChargeCard = (c: RecordItem, badgeText: string) => {
    const freePeriods = Array.isArray(c.free_periods) ? (c.free_periods as RecordItem[]) : [];
    const hasFaculty = Boolean(c.faculty_id && c.faculty_name !== 'Unassigned');
    return (
      <article className="record-card" key={String(c.id)}>
        <div className="record-card-top">
          <span className="badge badge-accent">{badgeText}</span>
          <span className="record-avatar">{String(c.faculty_name || '?').slice(0, 1).toUpperCase()}</span>
        </div>
        <h3>{String(c.faculty_name)}</h3>
        <p className="muted" style={{ fontSize: 12 }}>
          {String(c.name)}{c.description ? ` — ${String(c.description)}` : ''}
        </p>
        <dl>
          <div>
            <dt>Cabin / Office</dt>
            <dd>{String(c.cabin || '—')}</dd>
          </div>
          <div>
            <dt>Official Email</dt>
            <dd>{c.email && c.email !== '—' ? <a href={`mailto:${String(c.email)}`}>{String(c.email)}</a> : '—'}</dd>
          </div>
          <div>
            <dt>Official Phone</dt>
            <dd>{String(c.phone || '—')}</dd>
          </div>
          <div>
            <dt>Office Hours</dt>
            <dd>{String(c.office_hours || '—')}</dd>
          </div>
        </dl>
        {hasFaculty && <FreePeriodsPreview isHod={Boolean(c.is_hod)} freePeriods={freePeriods} />}
      </article>
    );
  };

  return (
    <>
      <PageHeading
        eyebrow="DEPARTMENT LEADERSHIP"
        title="Faculty In-Charges"
        description="Assigned admission batch coordinators and departmental cell in-charges, with cabin locations, contact info, and free hours."
      />

      <section className="section-block">
        <div className="section-title-row">
          <div>
            <p className="eyebrow">BATCH COORDINATORS</p>
            <h2>Admission Batch In-Charges ({getAcademicYearLabel()})</h2>
          </div>
          <span className="live-label">OFFICIAL</span>
        </div>

        {state.loading ? (
          <LoadingState label="Loading coordinators…" />
        ) : state.error ? (
          <InlineError message={state.error} retry={() => void load()} />
        ) : batch_coordinators.length === 0 ? (
          <EmptyState icon="▤" title="No batch coordinators assigned" message="The department head will assign coordinators for each active batch." />
        ) : (
          <div className="record-grid">
            {batch_coordinators.map((c) => {
              const batchNum = Number(c.batch || c.year_scope);
              const yearLabel = c.year_label ? String(c.year_label) : formatOrdinalYear(calculateYearFromBatch(batchNum));
              return renderInChargeCard(c, `${batchNum} Batch · ${yearLabel}`);
            })}
          </div>
        )}
      </section>

      <section className="section-block">
        <div className="section-title-row">
          <div>
            <p className="eyebrow">DEPARTMENT ROLES & CELLS</p>
            <h2>Other Faculty In-Charges</h2>
          </div>
        </div>

        {other_in_charges.length === 0 && !state.loading ? (
          <p className="muted">No additional cell in-charges currently recorded.</p>
        ) : (
          <div className="record-grid">
            {other_in_charges.map((r) =>
              renderInChargeCard(
                r,
                r.batch || r.year_scope ? formatBatchWithYear(Number(r.batch || r.year_scope)) : 'Department-Wide',
              ),
            )}
          </div>
        )}
      </section>
    </>
  );
}

// --------------------------------------------------------------------
// SECTION B6: PROCEDURES PAGE
// --------------------------------------------------------------------
function ProceduresPage() {
  const [items, setItems] = useState<LoadState<RecordItem[]>>({ loading: true, error: '', data: [] });

  const load = useCallback(async () => {
    setItems((s) => ({ ...s, loading: true, error: '' }));
    try {
      const data = recordsFrom(await api.get<unknown>('/procedures'));
      setItems({ loading: false, error: '', data });
    } catch (err) {
      setItems({ loading: false, error: err instanceof Error ? err.message : 'Unable to load procedures.', data: [] });
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  return (
    <>
      <PageHeading
        eyebrow="STUDENT & FACULTY SERVICES"
        title="Official Procedures"
        description="Step-by-step guidance, who to approach, and required documents for common departmental processes."
      />

      {items.loading ? (
        <LoadingState label="Loading procedures…" />
      ) : items.error ? (
        <InlineError message={items.error} retry={() => void load()} />
      ) : items.data.length === 0 ? (
        <EmptyState
          icon="✳"
          title="No procedures listed yet"
          message="Verified procedures (bonafide certificate, leave permission, hall ticket reprint, od permission) will appear here."
        />
      ) : (
        <div className="record-grid">
          {items.data.map((proc) => {
            const steps = Array.isArray(proc.steps) ? (proc.steps as string[]) : [];
            const docs = Array.isArray(proc.required_documents) ? (proc.required_documents as string[]) : [];
            const fac = proc.responsible_faculty as RecordItem | undefined;

            return (
              <article className="record-card" key={String(proc.id)}>
                <div className="record-card-top">
                  <span className="badge">{String(proc.category)}</span>
                  <span className="record-avatar">✳</span>
                </div>
                <h3>{String(proc.title)}</h3>
                {proc.description ? <p className="muted" style={{ fontSize: 13 }}>{String(proc.description)}</p> : null}

                {steps.length > 0 && (
                  <>
                    <h4 style={{ margin: '12px 0 6px', fontSize: 13 }}>Step-by-step instructions</h4>
                    <ol className="steps-list">
                      {steps.map((st, i) => <li key={i}>{String(st)}</li>)}
                    </ol>
                  </>
                )}

                <dl style={{ marginTop: 12 }}>
                  <div>
                    <dt>Who to approach</dt>
                    <dd>{fac ? `${String(fac.full_name)} (${String(fac.cabin || 'Cabin not recorded')})` : 'Department Office'}</dd>
                  </div>
                </dl>

                {docs.length > 0 && (
                  <div style={{ marginTop: 10 }}>
                    <small style={{ fontWeight: 600, color: 'var(--muted)' }}>REQUIRED DOCUMENTS</small>
                    <div className="tags-row">
                      {docs.map((doc, idx) => <span key={idx} className="tag-pill">{doc}</span>)}
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </>
  );
}

// --------------------------------------------------------------------
// SECTION B5: DOCUMENTS PAGE (Read-only list + direct download)
// --------------------------------------------------------------------
function DocumentsPage({ user }: { user: User }) {
  const [items, setItems] = useState<LoadState<RecordItem[]>>({ loading: true, error: '', data: [] });
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    setItems((s) => ({ ...s, loading: true, error: '' }));
    try {
      const data = recordsFrom(await api.get<unknown>('/documents'));
      setItems({ loading: false, error: '', data });
    } catch (err) {
      setItems({ loading: false, error: err instanceof Error ? err.message : 'Unable to load documents.', data: [] });
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const download = async (doc: RecordItem) => {
    if (!doc.storage_path) return;
    try {
      setNotice('Preparing download…');
      await api.downloadDocument(String(doc.storage_path), String(doc.original_filename || doc.title || 'document.pdf'));
      setNotice('');
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Download failed.');
    }
  };

  return (
    <>
      <PageHeading
        eyebrow="OFFICIAL CSE LIBRARY"
        title="Documents & Forms"
        description="Published academic calendar, regulations, syllabus, and downloadable blank forms."
        action={
          (user.role === 'hod' || user.role === 'admin') ? (
            <Link to="/app/manage-resources" className="button button-outline">Manage Library ↗</Link>
          ) : undefined
        }
      />

      {notice && <div className="notice" role="status">{notice}</div>}

      {items.loading ? (
        <LoadingState label="Loading documents…" />
      ) : items.error ? (
        <InlineError message={items.error} retry={() => void load()} />
      ) : items.data.length === 0 ? (
        <EmptyState
          icon="▧"
          title="No official documents yet"
          message="When verified departmental documents and forms are uploaded, they will be available here."
        />
      ) : (
        <div className="document-list">
          {items.data.map((doc) => (
            <article className="document-row" key={String(doc.id)}>
              <span className="document-icon">▧</span>
              <div className="document-copy">
                <h3>{recordTitle(doc)} <span className="badge">{String(doc.category)}</span></h3>
                <p>{displayValue(doc.description)}</p>
              </div>
              <button className="button button-primary" onClick={() => void download(doc)}>
                Download ↓
              </button>
            </article>
          ))}
        </div>
      )}
    </>
  );
}

// --------------------------------------------------------------------
// SECTION C: FACULTY / TIMETABLE ROUTER
// --------------------------------------------------------------------
function TimetableRouter({ user }: { user: User }) {
  if (user.role === 'faculty') return <FacultyTimetablePage user={user} />;
  if (user.role === 'admin') return <AdminTimetablePage user={user} />;
  // HOD can see their own timetable via profile or administration
  return <FacultyTimetablePage user={user} />;
}

// FACULTY: "My timetable" (Weekly Mon-Fri 8 periods grid + Mark Availability)
function FacultyTimetablePage({ user: _user, isEmbedded = false }: { user?: User; isEmbedded?: boolean }) {
  const [state, setState] = useState<LoadState<{
    faculty: RecordItem | null;
    grid: Array<{ day_name: string; day_of_week: number; periods: RecordItem[] }>;
    free_slots: RecordItem[];
  }>>({
    loading: true,
    error: '',
    data: { faculty: null, grid: [], free_slots: [] },
  });

  const [selectedSlot, setSelectedSlot] = useState<RecordItem | null>(null);
  const [status, setStatus] = useState('Open');
  const [note, setNote] = useState('');
  const [isRecurring, setIsRecurring] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    setState((s) => ({ ...s, loading: true, error: '' }));
    try {
      const data = await api.get<{
        faculty: RecordItem | null;
        grid: Array<{ day_name: string; day_of_week: number; periods: RecordItem[] }>;
        free_slots: RecordItem[];
      }>('/faculty/my-schedule');
      setState({ loading: false, error: '', data });
    } catch (err) {
      setState({ loading: false, error: err instanceof Error ? err.message : 'Unable to load your timetable.', data: { faculty: null, grid: [], free_slots: [] } });
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const saveAvailability = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedSlot) return;
    setBusy(true);
    setNotice('');
    try {
      await api.post('/faculty/availability', {
        day_of_week: selectedSlot.day_of_week,
        period_number: selectedSlot.period,
        status,
        note: note.trim() || undefined,
        is_recurring: isRecurring,
      });
      setNotice(`Reported availability for ${selectedSlot.day_name} Period ${selectedSlot.period} updated.`);
      setSelectedSlot(null);
      setNote('');
      await load();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Unable to update availability.');
    } finally {
      setBusy(false);
    }
  };

  const { faculty, grid } = state.data;

  return (
    <>
      {!isEmbedded ? (
        <PageHeading
          eyebrow="FACULTY WORKSPACE"
          title="My Timetable"
          description="Weekly schedule of your published classes and free periods. Click any free period to mark your reported availability."
        />
      ) : (
        <div style={{ marginTop: 24, marginBottom: 12 }}>
          <p className="eyebrow">WEEKLY SCHEDULE</p>
          <h2>Published Weekly Timetable</h2>
          <p className="muted" style={{ fontSize: 13 }}>Weekly schedule of your published classes and free periods.</p>
        </div>
      )}

      {notice && <div className="notice" role="status">{notice}</div>}

      {state.loading ? (
        <LoadingState label="Loading your published timetable…" />
      ) : state.error ? (
        <InlineError message={state.error} retry={() => void load()} />
      ) : !faculty ? (
        <EmptyState
          icon="◉"
          title="Account not linked to faculty profile"
          message="Your login email does not match a verified faculty profile in the department database. Contact the administrator."
        />
      ) : (
        <>
          <div className="review-meta">
            <b>{String(faculty.full_name)} ({String(faculty.designation || 'Faculty')})</b>
            <span>Cabin: {String(faculty.cabin || 'Not recorded')}</span>
          </div>

          {(() => {
            const taughtClassesMap = new Map<string, string>();
            grid.forEach((row) => {
              row.periods.forEach((slot) => {
                if (slot.is_taught && slot.class_name) {
                  const code = String(slot.class_name);
                  if (!taughtClassesMap.has(code)) {
                    const bLabel = slot.batch ? formatBatchWithYear(Number(slot.batch)) : '';
                    taughtClassesMap.set(code, bLabel);
                  }
                }
              });
            });
            const taughtClasses = Array.from(taughtClassesMap.entries());
            if (taughtClasses.length === 0) return null;
            return (
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 10 }}>
                <span className="muted" style={{ fontSize: 12 }}>Classes taught ({getAcademicYearLabel()}):</span>
                {taughtClasses.map(([code, bLabel]) => (
                  <span key={code} className="badge badge-neutral">
                    {code}{bLabel ? ` · ${bLabel}` : ''}
                  </span>
                ))}
              </div>
            );
          })()}

          {/* Availability Edit Modal / Form */}
          {selectedSlot && (
            <form className="upload-panel availability-form" onSubmit={saveAvailability} style={{ marginTop: 16 }}>
              <div className="section-title-row">
                <div>
                  <p className="eyebrow">UPDATE AVAILABILITY</p>
                  <h3>{String(selectedSlot.day_name)} · Period {String(selectedSlot.period)} ({String(selectedSlot.time)})</h3>
                </div>
                <button type="button" className="text-button" onClick={() => setSelectedSlot(null)}>Cancel ✕</button>
              </div>

              <div className="form-grid">
                <label>
                  Reported Status
                  <select value={status} onChange={(e) => setStatus(e.target.value)}>
                    <option value="Open">Open (Available)</option>
                    <option value="Busy">Busy</option>
                  </select>
                </label>

                <label>
                  Frequency
                  <select value={isRecurring ? 'recurring' : 'today'} onChange={(e) => setIsRecurring(e.target.value === 'recurring')}>
                    <option value="today">Today only</option>
                    <option value="recurring">Recurring weekly slot</option>
                  </select>
                </label>

                <label className="field-wide">
                  Optional Note (e.g., "Available in cabin", "On lab duty")
                  <input
                    placeholder="e.g. In cabin for student queries"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    maxLength={200}
                  />
                </label>
              </div>

              <button className="button button-primary" disabled={busy}>
                {busy ? 'Saving…' : 'Save availability'}
              </button>
            </form>
          )}

          {/* Weekly Grid */}
          <div className="timetable-grid-wrap">
            <table className="timetable-grid-table">
              <thead>
                <tr>
                  <th>Day</th>
                  {PERIOD_SLOTS.map((slot) => (
                    <th key={slot.period}>
                      Period {slot.period}
                      <small style={{ display: 'block', fontWeight: 400, color: 'var(--muted)' }}>{slot.start}-{slot.end}</small>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {grid.map((row) => (
                  <tr key={row.day_of_week}>
                    <td>{row.day_name}</td>
                    {row.periods.map((slot) => (
                      <td key={String(slot.period)}>
                        {slot.is_taught ? (
                          <div className="slot-card slot-taught">
                            <b>{String(slot.subject)}</b>
                            <span>
                              {String(slot.class_name)}
                              {slot.year_label && slot.year_label !== '—' ? ` (${String(slot.year_label)})` : ''}
                            </span>
                            <small style={{ display: 'block' }}>Room {String(slot.room)}</small>
                          </div>
                        ) : (
                          <div
                            className="slot-card slot-free"
                            style={{ cursor: 'pointer' }}
                            onClick={() => {
                              setSelectedSlot(slot);
                              setStatus(slot.status === 'Open' || slot.status === 'Busy' ? slot.status : 'Open');
                              setNote(String(slot.note || ''));
                            }}
                            title="Click to update availability"
                          >
                            <span style={{ fontSize: 10, color: 'var(--text-secondary)' }}>FREE PERIOD</span>
                            <div style={{ marginTop: 4 }}>
                              <span className={slot.status === 'Open' ? 'badge-open' : slot.status === 'Busy' ? 'badge-busy' : 'badge-neutral'}>
                                {String(slot.status)}
                              </span>
                            </div>
                            {slot.note ? <small style={{ display: 'block', marginTop: 3 }}>{String(slot.note)}</small> : null}
                          </div>
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}

// FACULTY / HOD: Profile & Responsibilities
function FacultyProfilePage({ user }: { user: User }) {
  const [profile, setProfile] = useState<RecordItem | null>(null);
  const [responsibilities, setResponsibilities] = useState<RecordItem[]>([]);
  const [cabin, setCabin] = useState('');
  const [phone, setPhone] = useState('');
  const [officeHours, setOfficeHours] = useState('');
  const [bio, setBio] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.get<{ faculty: RecordItem | null; responsibilities: RecordItem[] }>('/faculty/my-profile');
      setProfile(data.faculty);
      setResponsibilities(data.responsibilities || []);
      if (data.faculty) {
        setCabin(String(data.faculty.cabin || ''));
        setPhone(String(data.faculty.phone || ''));
        setOfficeHours(String(data.faculty.office_hours || ''));
        setBio(String(data.faculty.bio || ''));
      }
    } catch {
      // silent
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const update = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setNotice('');
    try {
      await api.patch('/faculty/my-profile', {
        cabin: cabin.trim(),
        phone: phone.trim(),
        office_hours: officeHours.trim(),
        bio: bio.trim(),
      });
      setNotice('Profile updated successfully.');
      await load();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Unable to update profile.');
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <LoadingState label="Loading profile…" />;

  return (
    <>
      <PageHeading
        eyebrow="FACULTY DETAILS"
        title="Profile & Responsibilities"
        description="Maintain your contact information, office hours, and review your assigned department responsibilities."
      />

      {notice && <div className="notice" role="status">{notice}</div>}

      <div className="faculty-profile-grid">
        <section className="record-card">
          <h2>Official Information</h2>
          <dl>
            <div><dt>Full name</dt><dd>{String(profile?.full_name || user.display_name)}</dd></div>
            <div><dt>Designation</dt><dd>{String(profile?.designation || roleLabels[user.role])}</dd></div>
            <div><dt>Official email</dt><dd>{user.email}</dd></div>
            <div><dt>Faculty ID</dt><dd>{String(profile?.faculty_id || 'Not assigned')}</dd></div>
          </dl>

          <h2 style={{ marginTop: 24 }}>Update Contact & Hours</h2>
          <form onSubmit={update} className="form-grid" style={{ marginTop: 12 }}>
            <label>
              Cabin / Office
              <input value={cabin} onChange={(e) => setCabin(e.target.value)} placeholder="e.g. Tech Block 304" />
            </label>
            <label>
              Official Phone
              <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="e.g. +91 9876543210" />
            </label>
            <label className="field-wide">
              Office Hours
              <input value={officeHours} onChange={(e) => setOfficeHours(e.target.value)} placeholder="e.g. Mon & Wed 2:00 PM - 4:00 PM" />
            </label>
            <label className="field-wide">
              Profile Summary / Bio
              <textarea value={bio} onChange={(e) => setBio(e.target.value)} rows={3} placeholder="Brief academic background" />
            </label>
            <button className="button button-primary" disabled={busy} style={{ gridColumn: '1 / -1' }}>
              {busy ? 'Saving changes…' : 'Save profile changes'}
            </button>
          </form>
        </section>

        <section className="record-card">
          <h2>Assigned Department Responsibilities</h2>
          {responsibilities.length === 0 ? (
            <p className="muted">No specific administrative responsibilities are currently assigned to your profile.</p>
          ) : (
            <div style={{ display: 'grid', gap: 12 }}>
              {responsibilities.map((r) => (
                <div key={String(r.id)} style={{ padding: 10, background: 'var(--bg-secondary)', borderRadius: 8, border: '1px solid var(--border)' }}>
                  <b>{String(r.name)}</b>
                  <p className="muted" style={{ fontSize: 12, margin: '4px 0 0' }}>{String(r.description || 'Department responsibility')}</p>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {user.role === 'hod' && (
        <div style={{ marginTop: 28 }}>
          <FacultyTimetablePage user={user} isEmbedded={true} />
        </div>
      )}
    </>
  );
}

// --------------------------------------------------------------------
// SECTION D1: AVAILABILITY PAGE
// --------------------------------------------------------------------
function AvailabilityPage({ user }: { user: User }) {
  if (user.role === 'hod') {
    return <HodAvailabilityPage user={user} />;
  }
  return <FacultyFreePeriodsAvailabilityPage user={user} />;
}

// HOD: Own Availability Only (Strictly two states: In cabin / Not in cabin + optional note)
function HodAvailabilityPage({ user: _user }: { user: User }) {
  const [status, setStatus] = useState<'In cabin' | 'Not in cabin'>('Not in cabin');
  const [note, setNote] = useState('');
  const [currentUpdate, setCurrentUpdate] = useState<RecordItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const schedule = await api.get<{ faculty: RecordItem | null; grid: any[] }>('/faculty/my-schedule');
      if (schedule?.faculty?.id) {
        const { data: updates } = await supabase
          .from('availability_updates')
          .select('*')
          .eq('faculty_id', schedule.faculty.id)
          .in('status', ['In cabin', 'Not in cabin'])
          .order('created_at', { ascending: false })
          .limit(1);
        if (updates && updates.length > 0) {
          const u = updates[0];
          setCurrentUpdate(u);
          setStatus(u.status === 'In cabin' ? 'In cabin' : 'Not in cabin');
          setNote(u.note || u.message || '');
        } else {
          setCurrentUpdate(null);
          setStatus('Not in cabin');
          setNote('');
        }
      }
    } catch {
      // silent
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const saveAvailability = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setNotice('');
    setError('');
    try {
      await api.post('/faculty/availability', {
        status,
        note: note.trim() || undefined,
      });
      setNotice('HOD availability status updated successfully.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update availability.');
    } finally {
      setBusy(false);
    }
  };

  const displayedStatus = currentUpdate?.status === 'In cabin' ? 'In cabin' : 'Not in cabin';
  const displayedNote = currentUpdate?.note || currentUpdate?.message ? String(currentUpdate.note || currentUpdate.message) : '';
  const currentBadgeClass = displayedStatus === 'In cabin' ? 'badge-open' : 'badge-neutral';

  return (
    <>
      <PageHeading
        eyebrow="DEPARTMENT LEADERSHIP"
        title="Head of Department Availability"
        description="Set and report whether you are currently in cabin for departmental consultations, meetings, and student inquiries."
      />

      {notice && <div className="notice" role="status">{notice}</div>}
      {error && <div className="alert alert-error" role="alert">{error}</div>}

      {loading ? (
        <LoadingState label="Loading current availability status…" />
      ) : (
        <div style={{ display: 'grid', gap: 20, maxWidth: 640 }}>
          <section className="record-card">
            <h2>Current Reported Status</h2>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 12 }}>
              <span className={currentBadgeClass} style={{ fontSize: 13, padding: '6px 12px' }}>
                {displayedStatus}
              </span>
              <span className="muted" style={{ fontSize: 13 }}>
                {currentUpdate?.created_at ? `Updated: ${new Date(String(currentUpdate.created_at)).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : 'Default status'}
              </span>
            </div>
            {displayedNote ? (
              <p style={{ marginTop: 12, padding: '8px 12px', background: 'var(--bg-secondary)', borderRadius: 6, fontSize: 13, border: '1px solid var(--border)' }}>
                “{displayedNote}”
              </p>
            ) : null}
          </section>

          <form onSubmit={saveAvailability} className="upload-panel">
            <p className="eyebrow">UPDATE HOD STATUS</p>
            <h3 style={{ marginTop: 2, marginBottom: 16 }}>Set Your Cabin Availability</h3>

            <label>
              Reported Status
              <select value={status} onChange={(e) => setStatus(e.target.value as 'In cabin' | 'Not in cabin')} style={{ width: '100%', marginTop: 6 }}>
                <option value="In cabin">In cabin</option>
                <option value="Not in cabin">Not in cabin</option>
              </select>
            </label>

            <label style={{ marginTop: 14 }}>
              Optional Note / Directive
              <input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="e.g. Available in Cabin 201 until 3:30 PM, or In Academic Council Meeting"
                maxLength={200}
                style={{ width: '100%', marginTop: 6 }}
              />
            </label>

            <button className="button button-primary" disabled={busy} style={{ marginTop: 18 }}>
              {busy ? 'Updating…' : 'Publish HOD Availability'}
            </button>
          </form>
        </div>
      )}
    </>
  );
}

// FACULTY: Free Periods Availability Page (Only lists free periods grouped by day)
function FacultyFreePeriodsAvailabilityPage({ user: _user }: { user: User }) {
  const [state, setState] = useState<LoadState<{
    faculty: RecordItem | null;
    free_slots: RecordItem[];
  }>>({
    loading: true,
    error: '',
    data: { faculty: null, free_slots: [] },
  });

  const [editingSlot, setEditingSlot] = useState<RecordItem | null>(null);
  const [status, setStatus] = useState('Open');
  const [note, setNote] = useState('');
  const [isRecurring, setIsRecurring] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    setState((s) => ({ ...s, loading: true, error: '' }));
    try {
      const data = await api.get<{
        faculty: RecordItem | null;
        free_slots: RecordItem[];
      }>('/faculty/my-schedule');
      setState({ loading: false, error: '', data });
    } catch (err) {
      setState({
        loading: false,
        error: err instanceof Error ? err.message : 'Unable to load timetable availability.',
        data: { faculty: null, free_slots: [] },
      });
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const saveAvailability = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingSlot) return;
    setBusy(true);
    setNotice('');
    try {
      await api.post('/faculty/availability', {
        day_of_week: editingSlot.day_of_week,
        period_number: editingSlot.period,
        status,
        note: note.trim() || undefined,
        is_recurring: isRecurring,
      });
      setNotice(`Availability updated for ${editingSlot.day_name} Period ${editingSlot.period}.`);
      setEditingSlot(null);
      setNote('');
      await load();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Unable to save availability.');
    } finally {
      setBusy(false);
    }
  };

  const { faculty, free_slots } = state.data;

  // Group free periods by day of week (Monday to Friday)
  const groupedDays: Array<{ dayName: string; dayIdx: number; slots: RecordItem[] }> = SCHEDULE_DAYS.map((dayCfg) => ({
    dayName: dayCfg.name,
    dayIdx: dayCfg.day_of_week,
    slots: free_slots.filter((s: RecordItem) => s.day_of_week === dayCfg.day_of_week),
  }));

  return (
    <>
      <PageHeading
        eyebrow="FACULTY WORKSPACE"
        title="Free Period Availability"
        description="Report your availability for each free period from your published timetable. Classes are protected and cannot be modified."
      />

      {notice && <div className="notice" role="status">{notice}</div>}

      {state.loading ? (
        <LoadingState label="Loading your published schedule…" />
      ) : state.error ? (
        <InlineError message={state.error} retry={() => void load()} />
      ) : !faculty ? (
        <EmptyState
          icon="◉"
          title="Account not linked to faculty profile"
          message="Your login email does not match a verified faculty profile in the department database. Contact the administrator."
        />
      ) : (
        <>
          <div className="review-meta" style={{ marginBottom: 20 }}>
            <b>{String(faculty.full_name)} ({String(faculty.designation || 'Faculty')})</b>
            <span>Cabin: {String(faculty.cabin || 'Not recorded')}</span>
            <span className="badge">{free_slots.length} Free Periods This Week</span>
          </div>

          {/* Form to update a specific free period */}
          {editingSlot && (
            <form className="upload-panel availability-form" onSubmit={saveAvailability} style={{ marginBottom: 24 }}>
              <div className="section-title-row">
                <div>
                  <p className="eyebrow">UPDATE FREE PERIOD</p>
                  <h3>{String(editingSlot.day_name)} · Period {String(editingSlot.period)} ({String(editingSlot.time)})</h3>
                </div>
                <button type="button" className="text-button" onClick={() => setEditingSlot(null)}>Cancel ✕</button>
              </div>

              <div className="form-grid">
                <label>
                  Reported Status
                  <select value={status} onChange={(e) => setStatus(e.target.value)}>
                    <option value="Open">Open (Available for students / mentoring)</option>
                    <option value="Busy">Busy (Research / Grading / Review)</option>
                  </select>
                </label>

                <label>
                  Frequency
                  <select value={isRecurring ? 'recurring' : 'today'} onChange={(e) => setIsRecurring(e.target.value === 'recurring')}>
                    <option value="today">Today only</option>
                    <option value="recurring">Recurring weekly slot</option>
                  </select>
                </label>

                <label className="field-wide">
                  Optional Note (e.g. "Free on paper but busy with project review")
                  <input
                    placeholder="e.g. In cabin for project guidance"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    maxLength={200}
                  />
                </label>
              </div>

              <button className="button button-primary" disabled={busy}>
                {busy ? 'Saving…' : 'Save period availability'}
              </button>
            </form>
          )}

          {/* Free periods grouped by day */}
          <div style={{ display: 'grid', gap: 20 }}>
            {groupedDays.map(({ dayName, slots }: { dayName: string; slots: RecordItem[] }) => (
              <section key={dayName} className="record-card" style={{ padding: '16px 20px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                  <h3 style={{ margin: 0 }}>{dayName}</h3>
                  <span className="badge" style={{ fontSize: 11 }}>
                    {slots.length === 0 ? 'No free periods' : `${slots.length} free ${slots.length === 1 ? 'period' : 'periods'}`}
                  </span>
                </div>

                {slots.length === 0 ? (
                  <p className="muted" style={{ fontSize: 12, margin: '4px 0' }}>All 8 periods scheduled with classes.</p>
                ) : (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 12 }}>
                    {slots.map((s: RecordItem) => {
                      const isOpen = s.status === 'Open';
                      const isBusy = s.status === 'Busy';
                      return (
                        <div
                          key={String(s.period)}
                          style={{
                            padding: 12,
                            background: 'var(--bg-main)',
                            borderRadius: 8,
                            border: '1px solid var(--border)',
                            display: 'flex',
                            flexDirection: 'column',
                            justifyContent: 'space-between',
                          }}
                        >
                          <div>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                              <b>Period {String(s.period)}</b>
                              <span className={isOpen ? 'badge-open' : isBusy ? 'badge-busy' : 'badge-neutral'}>
                                {String(s.status)}
                              </span>
                            </div>
                            <small className="muted" style={{ display: 'block', marginTop: 2 }}>{String(s.time)}</small>
                            {s.note ? (
                              <p style={{ margin: '8px 0 0', fontSize: 12, color: 'var(--text-secondary)' }}>
                                “{String(s.note)}”
                              </p>
                            ) : null}
                          </div>

                          <button
                            className="button button-outline"
                            style={{ marginTop: 12, padding: '4px 8px', fontSize: 12 }}
                            onClick={() => {
                              setEditingSlot(s);
                              setStatus(s.status === 'Busy' ? 'Busy' : 'Open');
                              setNote(String(s.note || ''));
                            }}
                          >
                            Update Availability ↗
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            ))}
          </div>
        </>
      )}
    </>
  );
}

// --------------------------------------------------------------------
// SECTION D2: HOD OVERALL VIEW (STAFF & STUDENTS)
// --------------------------------------------------------------------
function HodStaffStudentsPage() {
  const [data, setData] = useState<{
    staff_total: number;
    staff_by_designation: Record<string, number>;
    students_total: number;
    academic_year?: string;
    students_by_year: Record<string, number>;
    students_by_batch?: Record<string, number>;
    students_by_section: Record<string, number>;
  } | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.get<typeof data>('/hod/staff-students')
      .then(setData)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <LoadingState label="Loading department demographics…" />;
  if (!data) return <InlineError message="Could not load staff and student records." />;

  return (
    <>
      <PageHeading
        eyebrow="HEAD OF DEPARTMENT OVERVIEW"
        title="Department Strength: Staff & Students"
        description="Comprehensive active count of department personnel and student enrollment."
      />

      <div className="metric-grid" style={{ marginBottom: 24 }}>
        <div className="metric-card">
          <span className="metric-icon">◉</span>
          <span className="metric-count">{data.staff_total}</span>
          <span className="metric-label">Total Teaching Staff</span>
        </div>
        <div className="metric-card">
          <span className="metric-icon">🎓</span>
          <span className="metric-count">{data.students_total}</span>
          <span className="metric-label">Total Enrolled Students</span>
        </div>
      </div>

      <div className="faculty-profile-grid">
        <section className="record-card">
          <h2>Staff by Designation</h2>
          <dl>
            {Object.entries(data.staff_by_designation).map(([desig, count]) => (
              <div key={desig}>
                <dt>{desig}</dt>
                <dd><b>{count}</b> faculty</dd>
              </div>
            ))}
          </dl>
        </section>

        <section className="record-card">
          <h2>Students by Academic Year ({data.academic_year || getAcademicYearLabel()})</h2>
          <dl>
            <div><dt>1st Year</dt><dd><b>{data.students_by_year['1'] || 0}</b> students</dd></div>
            <div><dt>2nd Year</dt><dd><b>{data.students_by_year['2'] || 0}</b> students</dd></div>
            <div><dt>3rd Year</dt><dd><b>{data.students_by_year['3'] || 0}</b> students</dd></div>
            <div><dt>4th Year</dt><dd><b>{data.students_by_year['4'] || 0}</b> students</dd></div>
          </dl>

          {data.students_by_batch && Object.keys(data.students_by_batch).length > 0 && (
            <>
              <h2 style={{ marginTop: 20 }}>Admission Batch Breakdown</h2>
              <dl>
                {Object.entries(data.students_by_batch).map(([bLabel, count]) => (
                  <div key={bLabel}><dt>{bLabel}</dt><dd><b>{count}</b> students</dd></div>
                ))}
              </dl>
            </>
          )}

          {Object.keys(data.students_by_section).length > 0 && (
            <>
              <h2 style={{ marginTop: 20 }}>Class & Section Breakdown</h2>
              <dl>
                {Object.entries(data.students_by_section).map(([sec, count]) => (
                  <div key={sec}><dt>{sec}</dt><dd><b>{count}</b> students</dd></div>
                ))}
              </dl>
            </>
          )}
        </section>
      </div>
    </>
  );
}

// --------------------------------------------------------------------
// SECTION D3: HOD BATCH-WISE IN-CHARGES & CUSTOM ACADEMIC ROLES
// --------------------------------------------------------------------
function HodYearInChargesPage() {
  const [inCharges, setInCharges] = useState<{
    batches: number[];
    batch_coordinators: RecordItem[];
    custom_in_charges: RecordItem[];
    other_in_charges: RecordItem[];
  }>({
    batches: [],
    batch_coordinators: [],
    custom_in_charges: [],
    other_in_charges: [],
  });
  const [facultyList, setFacultyList] = useState<RecordItem[]>([]);
  const [history, setHistory] = useState<RecordItem[]>([]);
  const [loading, setLoading] = useState(true);

  // Assign/Reassign panel state
  const [assignTarget, setAssignTarget] = useState<{
    responsibility_id?: string;
    batch?: number;
    role_name: string;
    current_faculty_id?: string;
    current_faculty_name?: string;
  } | null>(null);
  const [selectedFacultyId, setSelectedFacultyId] = useState('');

  // Create custom role panel state
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newRoleName, setNewRoleName] = useState('');
  const [newRoleScope, setNewRoleScope] = useState<string>('');
  const [newRoleDesc, setNewRoleDesc] = useState('');
  const [newRoleFacultyId, setNewRoleFacultyId] = useState('');

  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const [ic, fac, hist] = await Promise.all([
        api.get<{
          batches?: number[];
          batch_coordinators?: RecordItem[];
          year_coordinators?: RecordItem[];
          custom_in_charges: RecordItem[];
          other_in_charges: RecordItem[];
        }>('/in-charges'),
        api.get<RecordItem[]>('/faculty'),
        api.get<RecordItem[]>('/hod/responsibility-history'),
      ]);
      setInCharges({
        batches: ic.batches || [],
        batch_coordinators: ic.batch_coordinators || ic.year_coordinators || [],
        custom_in_charges: ic.custom_in_charges || [],
        other_in_charges: ic.other_in_charges || [],
      });
      setFacultyList(recordsFrom(fac));
      setHistory(recordsFrom(hist));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load in-charges and history.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  // Create new custom in-charge role
  const handleCreateRole = async (e: FormEvent) => {
    e.preventDefault();
    if (!newRoleName.trim()) return;
    setBusy(true);
    setNotice('');
    setError('');
    try {
      await api.post('/hod/create-in-charge-role', {
        role_name: newRoleName.trim(),
        description: newRoleDesc.trim() || undefined,
        year_scope: newRoleScope ? Number(newRoleScope) : null,
        faculty_id: newRoleFacultyId || undefined,
      });
      setNotice(`Created academic in-charge role: "${newRoleName.trim()}".`);
      setShowCreateForm(false);
      setNewRoleName('');
      setNewRoleScope('');
      setNewRoleDesc('');
      setNewRoleFacultyId('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create role.');
    } finally {
      setBusy(false);
    }
  };

  // Assign or reassign faculty for any role
  const handleSaveAssignment = async (e: FormEvent) => {
    e.preventDefault();
    if (!assignTarget || !selectedFacultyId) return;
    setBusy(true);
    setNotice('');
    setError('');
    try {
      if (assignTarget.responsibility_id) {
        await api.post('/hod/assign-in-charge', {
          responsibility_id: assignTarget.responsibility_id,
          faculty_id: selectedFacultyId,
        });
      } else if (assignTarget.batch) {
        await api.post('/hod/assign-batch-coordinator', {
          batch: assignTarget.batch,
          faculty_id: selectedFacultyId,
        });
      }
      setNotice(`Assigned faculty to "${assignTarget.role_name}".`);
      setAssignTarget(null);
      setSelectedFacultyId('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to assign role.');
    } finally {
      setBusy(false);
    }
  };

  // Remove assigned faculty from any role
  const handleRemoveAssignment = async (respId: string, roleTitle: string) => {
    if (!window.confirm(`Are you sure you want to remove the assigned faculty from "${roleTitle}"?`)) return;
    setBusy(true);
    setNotice('');
    setError('');
    try {
      await api.post('/hod/remove-in-charge', { responsibility_id: respId });
      setNotice(`Removed faculty assignment from "${roleTitle}".`);
      if (assignTarget?.responsibility_id === respId) {
        setAssignTarget(null);
      }
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove faculty.');
    } finally {
      setBusy(false);
    }
  };

  // Delete / Deactivate custom role
  const handleDeleteRole = async (respId: string, roleTitle: string) => {
    if (!window.confirm(`Are you sure you want to delete the role "${roleTitle}"?`)) return;
    setBusy(true);
    setNotice('');
    setError('');
    try {
      await api.post('/hod/delete-in-charge-role', { responsibility_id: respId });
      setNotice(`Deactivated in-charge role: "${roleTitle}".`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete role.');
    } finally {
      setBusy(false);
    }
  };

  const batches = inCharges.batches || [];
  const customRoles = inCharges.custom_in_charges || [];

  const renderInlineAssignForm = () => (
    <form
      onSubmit={handleSaveAssignment}
      style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid var(--border)' }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
        <span className="eyebrow" style={{ margin: 0 }}>ASSIGN / REASSIGN FACULTY</span>
        <button type="button" className="text-button" onClick={() => setAssignTarget(null)}>Cancel ✕</button>
      </div>

      {assignTarget?.current_faculty_name && assignTarget.current_faculty_name !== 'Unassigned' && (
        <div style={{ margin: '0 0 10px', padding: '6px 10px', background: 'var(--bg-secondary)', borderRadius: 6, fontSize: 11, border: '1px solid var(--border)' }}>
          Current: <b>{assignTarget.current_faculty_name}</b>
          <span className="muted" style={{ display: 'block', marginTop: 2 }}>
            Reassigning logs a history entry automatically.
          </span>
        </div>
      )}

      <label style={{ fontSize: 11 }}>
        Select Faculty Member *
        <select
          required
          value={selectedFacultyId}
          onChange={(e) => setSelectedFacultyId(e.target.value)}
          style={{ width: '100%', marginTop: 4 }}
        >
          <option value="">Choose active faculty...</option>
          {facultyList.map((f) => (
            <option key={String(f.id)} value={String(f.id)}>
              {String(f.full_name)} ({String(f.designation || 'Faculty')}) · Cabin {String(f.cabin || '—')}
            </option>
          ))}
        </select>
      </label>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
        <button className="button button-primary" disabled={busy || !selectedFacultyId} style={{ flex: 1 }}>
          {busy ? 'Saving…' : 'Confirm Assignment'}
        </button>
        {assignTarget?.responsibility_id && assignTarget.current_faculty_id && (
          <button
            type="button"
            className="button button-outline"
            style={{ color: 'var(--error-text)', borderColor: 'var(--error-border)' }}
            disabled={busy}
            onClick={() => void handleRemoveAssignment(assignTarget.responsibility_id!, assignTarget.role_name)}
          >
            Remove
          </button>
        )}
      </div>
    </form>
  );

  return (
    <>
      <PageHeading
        eyebrow="DEPARTMENT ADMINISTRATION"
        title="Faculty In-Charges"
        description="Assign admission batch coordinators (derived from active class codes) and custom departmental in-charge roles."
        action={
          <button
            className={`button ${showCreateForm ? 'button-outline' : 'button-primary'}`}
            onClick={() => {
              setShowCreateForm((v) => !v);
              setAssignTarget(null);
            }}
          >
            {showCreateForm ? '✕ Close Form' : '+ Create Named In-Charge Role'}
          </button>
        }
      />

      {notice && <div className="notice" role="status">{notice}</div>}
      {error && <div className="alert alert-error" role="alert">{error}</div>}

      {/* PANEL 1: CREATE NEW CUSTOM IN-CHARGE ROLE */}
      {showCreateForm && (
        <form className="upload-panel" onSubmit={handleCreateRole} style={{ marginBottom: 24 }}>
          <div className="section-title-row">
            <div>
              <p className="eyebrow">NEW ACADEMIC IN-CHARGE ROLE</p>
              <h3>Create Custom Department Role</h3>
            </div>
            <button type="button" className="text-button" onClick={() => setShowCreateForm(false)}>Cancel ✕</button>
          </div>

          <div className="form-grid">
            <label className="field-wide">
              Role Title (e.g. Non-CGPA Overall Coordinator, Non-CGPA Group 3 Coordinator) *
              <input
                required
                value={newRoleName}
                onChange={(e) => setNewRoleName(e.target.value)}
                placeholder="e.g. Non-CGPA Overall Coordinator"
              />
            </label>

            <label>
              Admission Batch Scope (Optional)
              <select value={newRoleScope} onChange={(e) => setNewRoleScope(e.target.value)}>
                <option value="">General / All Batches</option>
                {batches.map((b) => (
                  <option key={b} value={String(b)}>
                    {formatBatchWithYear(b)}
                  </option>
                ))}
              </select>
            </label>

            <label>
              Initial Assigned Faculty (Optional)
              <select value={newRoleFacultyId} onChange={(e) => setNewRoleFacultyId(e.target.value)}>
                <option value="">Leave unassigned for now</option>
                {facultyList.map((f) => (
                  <option key={String(f.id)} value={String(f.id)}>
                    {String(f.full_name)} ({String(f.designation || 'Faculty')})
                  </option>
                ))}
              </select>
            </label>

            <label className="field-wide">
              Description / Scope of Responsibility
              <textarea
                value={newRoleDesc}
                onChange={(e) => setNewRoleDesc(e.target.value)}
                rows={2}
                placeholder="e.g. Oversees non-CGPA course registration, credit validation, and student progress."
              />
            </label>
          </div>

          <button className="button button-primary" disabled={busy || !newRoleName.trim()} style={{ marginTop: 14 }}>
            {busy ? 'Creating…' : 'Create In-Charge Role'}
          </button>
        </form>
      )}

      {loading ? (
        <LoadingState label="Loading in-charge roles…" />
      ) : (
        <>
          {/* SECTION 1: BATCH COORDINATORS (DERIVED FROM CLASS CODES) */}
          <div style={{ marginBottom: 28 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <div>
                <p className="eyebrow">FACULTY IN-CHARGES · BATCH COORDINATORS</p>
                <h2 style={{ margin: 0 }}>Faculty In-Charges ({getAcademicYearLabel()})</h2>
              </div>
            </div>

            {batches.length === 0 ? (
              <EmptyState
                icon="▤"
                title="No admission batches detected"
                message="Upload a timetable or student records with class codes (e.g. 24S01, 25S09) to assign batch coordinators."
              />
            ) : (
              <div className="record-grid">
                {batches.map((b) => {
                  const coord = inCharges.batch_coordinators.find((c) => Number(c.batch || c.year_scope) === b);
                  const yearLabel = formatOrdinalYear(calculateYearFromBatch(b));
                  const isEditingThisBatch = assignTarget?.batch === b;
                  return (
                    <article className="record-card" key={b}>
                      <div className="record-card-top">
                        <span className="badge badge-accent">{b} Batch · {yearLabel}</span>
                        <span className="record-avatar">{coord && coord.faculty_name !== 'Unassigned' ? String(coord.faculty_name).slice(0, 1).toUpperCase() : '?'}</span>
                      </div>
                      <h3>{coord ? String(coord.faculty_name) : 'Unassigned'}</h3>
                      <p className="muted" style={{ fontSize: 12 }}>
                        {coord ? String(coord.name) : `${b} Batch Coordinator (${yearLabel})`}
                      </p>

                      <dl>
                        <div><dt>Cabin</dt><dd>{coord ? String(coord.cabin) : '—'}</dd></div>
                        <div><dt>Email</dt><dd>{coord ? String(coord.email) : '—'}</dd></div>
                        <div><dt>Office hours</dt><dd>{coord ? String(coord.office_hours) : '—'}</dd></div>
                      </dl>

                      <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
                        <button
                          className="button button-outline"
                          style={{ flex: 1 }}
                          onClick={() => {
                            if (isEditingThisBatch) {
                              setAssignTarget(null);
                              return;
                            }
                            setAssignTarget({
                              responsibility_id: coord?.id ? String(coord.id) : undefined,
                              batch: b,
                              role_name: `${b} Batch Coordinator`,
                              current_faculty_id: coord?.faculty_id ? String(coord.faculty_id) : undefined,
                              current_faculty_name: coord?.faculty_name ? String(coord.faculty_name) : undefined,
                            });
                            setSelectedFacultyId(coord?.faculty_id ? String(coord.faculty_id) : '');
                            setShowCreateForm(false);
                          }}
                        >
                          {isEditingThisBatch ? 'Close ✕' : `${coord && coord.faculty_name !== 'Unassigned' ? 'Change' : 'Assign'} ↗`}
                        </button>
                        {coord?.id && coord.faculty_name !== 'Unassigned' && (
                          <button
                            className="button button-outline"
                            style={{ padding: '6px 10px', color: 'var(--error-text)', borderColor: 'var(--error-border)' }}
                            title="Remove coordinator"
                            onClick={() => void handleRemoveAssignment(String(coord.id), `${b} Batch Coordinator`)}
                          >
                            ✕
                          </button>
                        )}
                      </div>

                      {isEditingThisBatch && renderInlineAssignForm()}
                    </article>
                  );
                })}
              </div>
            )}
          </div>

          {/* SECTION 2: CUSTOM ACADEMIC IN-CHARGES */}
          <div style={{ marginBottom: 32 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <div>
                <p className="eyebrow">FACULTY IN-CHARGES · DEPARTMENT ROLES</p>
                <h2 style={{ margin: 0 }}>Departmental Faculty In-Charges</h2>
                <p className="muted" style={{ fontSize: 13, margin: '2px 0 0' }}>
                  Specialized academic coordinators (e.g. Non-CGPA Overall Coordinator, Non-CGPA Group 3 Coordinator).
                </p>
              </div>
            </div>

            {customRoles.length === 0 ? (
              <div className="upload-panel" style={{ textAlign: 'center', padding: '24px 16px' }}>
                <p className="muted" style={{ margin: 0 }}>No custom academic in-charge roles created yet.</p>
                <button
                  className="button button-primary"
                  style={{ marginTop: 12 }}
                  onClick={() => setShowCreateForm(true)}
                >
                  + Create First Custom Role
                </button>
              </div>
            ) : (
              <div className="record-grid">
                {customRoles.map((r) => {
                  const isEditingThisRole = !assignTarget?.batch && assignTarget?.responsibility_id === String(r.id);
                  return (
                    <article className="record-card" key={String(r.id)}>
                      <div className="record-card-top">
                        <span className="badge badge-neutral">
                          {r.batch || r.year_scope ? formatBatchWithYear(Number(r.batch || r.year_scope)) : 'Department-Wide'}
                        </span>
                        <span className="record-avatar">{r.faculty_name !== 'Unassigned' ? String(r.faculty_name).slice(0, 1).toUpperCase() : '?'}</span>
                      </div>
                      <h3>{String(r.name)}</h3>
                      <p className="muted" style={{ fontSize: 12 }}>{String(r.description || 'Assigned in-charge responsibility')}</p>

                      <dl style={{ marginTop: 8 }}>
                        <div><dt>Assigned Faculty</dt><dd><b>{String(r.faculty_name)}</b></dd></div>
                        <div><dt>Cabin</dt><dd>{String(r.cabin)}</dd></div>
                        <div><dt>Email</dt><dd>{String(r.email)}</dd></div>
                        <div><dt>Office hours</dt><dd>{String(r.office_hours)}</dd></div>
                      </dl>

                      <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
                        <button
                          className="button button-outline"
                          style={{ flex: 1 }}
                          onClick={() => {
                            if (isEditingThisRole) {
                              setAssignTarget(null);
                              return;
                            }
                            setAssignTarget({
                              responsibility_id: String(r.id),
                              role_name: String(r.name),
                              current_faculty_id: r.faculty_id ? String(r.faculty_id) : undefined,
                              current_faculty_name: r.faculty_name ? String(r.faculty_name) : undefined,
                            });
                            setSelectedFacultyId(r.faculty_id ? String(r.faculty_id) : '');
                            setShowCreateForm(false);
                          }}
                        >
                          {isEditingThisRole ? 'Close ✕' : `${r.faculty_name !== 'Unassigned' ? 'Change' : 'Assign'} ↗`}
                        </button>
                        {r.faculty_name !== 'Unassigned' && (
                          <button
                            className="button button-outline"
                            style={{ padding: '6px 10px', color: 'var(--error-text)', borderColor: 'var(--error-border)' }}
                            title="Remove assigned faculty"
                            onClick={() => void handleRemoveAssignment(String(r.id), String(r.name))}
                          >
                            ✕
                          </button>
                        )}
                        <button
                          className="button button-outline"
                          style={{ padding: '6px 10px', color: 'var(--text-secondary)' }}
                          title="Delete this role"
                          onClick={() => void handleDeleteRole(String(r.id), String(r.name))}
                        >
                          🗑
                        </button>
                      </div>

                      {isEditingThisRole && renderInlineAssignForm()}
                    </article>
                  );
                })}
              </div>
            )}
          </div>

          {/* SECTION 3: ROLE REASSIGNMENT HISTORY (VISIBLE ONLY TO HOD) */}
          <div style={{ marginTop: 36 }}>
            <div style={{ marginBottom: 12 }}>
              <p className="eyebrow">AUDIT TRAIL (EXCLUSIVE TO HOD)</p>
              <h2 style={{ margin: 0 }}>Role Reassignment History</h2>
              <p className="muted" style={{ fontSize: 13, margin: '2px 0 0' }}>
                Chronological log of role transitions between faculty members. Visible only to department leadership; never visible to students or faculty.
              </p>
            </div>

            {history.length === 0 ? (
              <div className="upload-panel" style={{ padding: '16px 20px' }}>
                <p className="muted" style={{ margin: 0 }}>No role reassignments recorded yet. When a role is reassigned from one faculty member to another, history is automatically logged here.</p>
              </div>
            ) : (
              <div className="timetable-grid-wrap">
                <table className="timetable-grid-table">
                  <thead>
                    <tr>
                      <th>Date & Time</th>
                      <th>In-Charge Role</th>
                      <th>Previous Faculty</th>
                      <th>New Faculty</th>
                      <th>Changed By</th>
                    </tr>
                  </thead>
                  <tbody>
                    {history.map((h) => (
                      <tr key={String(h.id)}>
                        <td style={{ fontSize: 12 }}>
                          {new Date(String(h.changed_at)).toLocaleDateString()} {new Date(String(h.changed_at)).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </td>
                        <td><b>{String(h.role_name)}</b></td>
                        <td style={{ color: 'var(--text-secondary)' }}>{String(h.old_faculty_name)}</td>
                        <td style={{ color: 'var(--primary-blue)', fontWeight: 600 }}>{String(h.new_faculty_name)}</td>
                        <td style={{ fontSize: 12 }}>{String(h.changed_by_name || 'HOD')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </>
  );
}

// --------------------------------------------------------------------
// SECTION D6: PROCEDURES & DOCUMENTS MANAGEMENT (HOD & Admin)
// --------------------------------------------------------------------
function ManageResourcesPage() {
  const [tab, setTab] = useState<'procedures' | 'documents'>('procedures');
  const [procedures, setProcedures] = useState<RecordItem[]>([]);
  const [documents, setDocuments] = useState<RecordItem[]>([]);
  const [facultyList, setFacultyList] = useState<RecordItem[]>([]);
  const [notice, setNotice] = useState('');
  const [showProcForm, setShowProcForm] = useState(false);
  const [showDocForm, setShowDocForm] = useState(false);

  // Procedure form fields
  const [pTitle, setPTitle] = useState('');
  const [pCategory, setPCategory] = useState('Certificate');
  const [pDesc, setPDesc] = useState('');
  const [pSteps, setPSteps] = useState('');
  const [pDocs, setPDocs] = useState('');
  const [pFacId, setPFacId] = useState('');

  // Document form fields
  const [dFile, setDFile] = useState<File | null>(null);
  const [dTitle, setDTitle] = useState('');
  const [dCategory, setDCategory] = useState('Regulations');
  const [dDesc, setDDesc] = useState('');

  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [procs, docs, facs] = await Promise.all([
        api.get<RecordItem[]>('/procedures'),
        api.get<RecordItem[]>('/documents'),
        api.get<RecordItem[]>('/faculty'),
      ]);
      setProcedures(recordsFrom(procs));
      setDocuments(recordsFrom(docs));
      setFacultyList(recordsFrom(facs));
    } catch {
      // silent
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const createProcedure = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setNotice('');
    try {
      const stepsArr = pSteps.split('\n').map((s) => s.trim()).filter(Boolean);
      const docsArr = pDocs.split(',').map((d) => d.trim()).filter(Boolean);

      await api.post('/procedures', {
        title: pTitle,
        category: pCategory,
        description: pDesc,
        steps: stepsArr,
        required_documents: docsArr,
        responsible_faculty_id: pFacId || undefined,
      });

      setNotice('Procedure created successfully.');
      setShowProcForm(false);
      setPTitle(''); setPDesc(''); setPSteps(''); setPDocs(''); setPFacId('');
      await load();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Unable to create procedure.');
    } finally {
      setBusy(false);
    }
  };

  const createDocument = async (e: FormEvent) => {
    e.preventDefault();
    if (!dFile) return;
    setBusy(true);
    setNotice('');
    try {
      const form = new FormData();
      form.append('file', dFile);
      form.append('title', dTitle);
      form.append('category', dCategory);
      form.append('description', dDesc);

      await api.post('/documents/upload', form);
      setNotice('Document uploaded successfully.');
      setShowDocForm(false);
      setDFile(null); setDTitle(''); setDDesc('');
      await load();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Unable to upload document.');
    } finally {
      setBusy(false);
    }
  };

  const archiveProcedure = async (id: string | number) => {
    if (!window.confirm('Archive this procedure?')) return;
    try {
      await api.patch(`/procedures/${id}/archive`, {});
      setNotice('Procedure archived.');
      await load();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Failed to archive.');
    }
  };

  const archiveDocument = async (id: string | number) => {
    if (!window.confirm('Archive this document?')) return;
    try {
      await api.patch(`/documents/${id}/archive`, {});
      setNotice('Document archived.');
      await load();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Failed to archive.');
    }
  };

  return (
    <>
      <PageHeading
        eyebrow="RESOURCE MANAGEMENT"
        title="Procedures & Documents Management"
        description="Publish, update, or archive official departmental procedures and documents."
      />

      {notice && <div className="notice" role="status">{notice}</div>}

      <div style={{ display: 'flex', gap: 10, marginBottom: 16 }}>
        <button
          className={`button ${tab === 'procedures' ? 'button-primary' : 'button-outline'}`}
          onClick={() => setTab('procedures')}
        >
          Manage Procedures ({procedures.length})
        </button>
        <button
          className={`button ${tab === 'documents' ? 'button-primary' : 'button-outline'}`}
          onClick={() => setTab('documents')}
        >
          Manage Documents ({documents.length})
        </button>
      </div>

      {tab === 'procedures' && (
        <section className="section-block">
          <div className="section-title-row">
            <div>
              <p className="eyebrow">DEPARTMENT PROCEDURES</p>
              <h2>Official Procedures</h2>
            </div>
            <button className="button button-primary" onClick={() => setShowProcForm((s) => !s)}>
              {showProcForm ? 'Cancel' : '+ Add Procedure'}
            </button>
          </div>

          {showProcForm && (
            <form className="upload-panel" onSubmit={createProcedure} style={{ marginBottom: 20 }}>
              <div className="form-grid">
                <label>
                  Procedure Title
                  <input required value={pTitle} onChange={(e) => setPTitle(e.target.value)} placeholder="e.g. Bonafide Certificate Application" />
                </label>
                <label>
                  Category
                  <select value={pCategory} onChange={(e) => setPCategory(e.target.value)}>
                    <option value="Certificate">Certificate</option>
                    <option value="Permission">Permission / OD</option>
                    <option value="Leave">Leave Request</option>
                    <option value="Exam">Examination</option>
                    <option value="General">General</option>
                  </select>
                </label>
                <label className="field-wide">
                  Description
                  <input value={pDesc} onChange={(e) => setPDesc(e.target.value)} placeholder="Brief summary of what this procedure handles" />
                </label>
                <label className="field-wide">
                  Steps (One per line)
                  <textarea rows={3} value={pSteps} onChange={(e) => setPSteps(e.target.value)} placeholder="Step 1: Download form&#10;Step 2: Sign from advisor&#10;Step 3: Submit to office" />
                </label>
                <label>
                  Required Documents (comma separated)
                  <input value={pDocs} onChange={(e) => setPDocs(e.target.value)} placeholder="ID Card, Fee Receipt, Application Form" />
                </label>
                <label>
                  Who to approach (Faculty in charge)
                  <select value={pFacId} onChange={(e) => setPFacId(e.target.value)}>
                    <option value="">Department Office (Default)</option>
                    {facultyList.map((f) => (
                      <option key={String(f.id)} value={String(f.id)}>
                        {String(f.full_name)} ({String(f.cabin || 'Cabin —')})
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <button className="button button-primary" disabled={busy}>
                {busy ? 'Saving…' : 'Publish Procedure'}
              </button>
            </form>
          )}

          <div className="document-list">
            {procedures.map((p) => (
              <article className="document-row" key={String(p.id)}>
                <span className="document-icon">✳</span>
                <div className="document-copy">
                  <h3>{recordTitle(p)} <span className="badge">{String(p.category)}</span></h3>
                  <p>{displayValue(p.description)}</p>
                </div>
                <button className="text-button danger-text" onClick={() => p.id && void archiveProcedure(p.id)}>
                  Archive
                </button>
              </article>
            ))}
          </div>
        </section>
      )}

      {tab === 'documents' && (
        <section className="section-block">
          <div className="section-title-row">
            <div>
              <p className="eyebrow">DOCUMENT REPOSITORY</p>
              <h2>Official CSE Library</h2>
            </div>
            <button className="button button-primary" onClick={() => setShowDocForm((s) => !s)}>
              {showDocForm ? 'Cancel' : '+ Upload Document'}
            </button>
          </div>

          {showDocForm && (
            <form className="upload-panel" onSubmit={createDocument} style={{ marginBottom: 20 }}>
              <div className="form-grid">
                <label>
                  Document Title
                  <input required value={dTitle} onChange={(e) => setDTitle(e.target.value)} placeholder="e.g. Academic Calendar 2026-27" />
                </label>
                <label>
                  Category
                  <select value={dCategory} onChange={(e) => setDCategory(e.target.value)}>
                    <option value="Regulations">Regulations</option>
                    <option value="Syllabus">Syllabus</option>
                    <option value="Calendar">Academic Calendar</option>
                    <option value="Form">Official Form</option>
                    <option value="General">General</option>
                  </select>
                </label>
                <label className="field-wide">
                  Description
                  <input value={dDesc} onChange={(e) => setDDesc(e.target.value)} placeholder="Official purpose of this document" />
                </label>
                <label className="field-wide">
                  Choose PDF Document
                  <input type="file" accept=".pdf,application/pdf" required onChange={(e) => setDFile(e.target.files?.[0] || null)} />
                </label>
              </div>
              <button className="button button-primary" disabled={busy || !dFile}>
                {busy ? 'Uploading…' : 'Upload & Publish'}
              </button>
            </form>
          )}

          <div className="document-list">
            {documents.map((d) => (
              <article className="document-row" key={String(d.id)}>
                <span className="document-icon">▧</span>
                <div className="document-copy">
                  <h3>{recordTitle(d)} <span className="badge">{String(d.category)}</span></h3>
                  <p>{displayValue(d.description)}</p>
                </div>
                <button className="button button-outline" onClick={() => d.storage_path && void api.downloadDocument(String(d.storage_path), String(d.original_filename || 'document.pdf'))}>
                  Download ↓
                </button>
                <button className="text-button danger-text" onClick={() => d.id && void archiveDocument(d.id)}>
                  Archive
                </button>
              </article>
            ))}
          </div>
        </section>
      )}
    </>
  );
}

// --------------------------------------------------------------------
// SECTION E1: ADMIN DIRECTORY PAGE
// --------------------------------------------------------------------
function AdminDirectoryPage() {
  const [tab, setTab] = useState<'faculty' | 'students'>('faculty');
  const [faculty, setFaculty] = useState<RecordItem[]>([]);
  const [students, setStudents] = useState<RecordItem[]>([]);
  const [dirSearch, setDirSearch] = useState('');
  const [panelMode, setPanelMode] = useState<'none' | 'bulk' | 'single'>('none');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [createdCredentials, setCreatedCredentials] = useState<Array<{ email: string; password: string; role: string }>>([]);
  const [bulkRowErrors, setBulkRowErrors] = useState<Array<{ email: string; error: string }>>([]);

  // Bulk import state
  const [bulkFile, setBulkFile] = useState<File | null>(null);
  const [previewRows, setPreviewRows] = useState<Array<{ rowNum: number; data: Record<string, any>; errors: string[]; isValid: boolean }>>([]);
  const [importBusy, setImportBusy] = useState(false);

  // Single add state - Faculty
  const [facAliasOrEmail, setFacAliasOrEmail] = useState('');
  const [facName, setFacName] = useState('');
  const [facDesignation, setFacDesignation] = useState('');
  const [facCabin, setFacCabin] = useState('');
  const [facPhone, setFacPhone] = useState('');
  const [facOfficeHours, setFacOfficeHours] = useState('');
  const [singleBusy, setSingleBusy] = useState(false);

  // Single add state - Student
  const [stuRegNo, setStuRegNo] = useState('');
  const [stuName, setStuName] = useState('');
  const [stuClassCode, setStuClassCode] = useState('');
  const [stuYear, setStuYear] = useState('3');

  // Edit Faculty state
  const [editingFaculty, setEditingFaculty] = useState<RecordItem | null>(null);
  const [editName, setEditName] = useState('');
  const [editDesignation, setEditDesignation] = useState('');
  const [editCabin, setEditCabin] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editOfficeHours, setEditOfficeHours] = useState('');
  const [editBusy, setEditBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [fac, stu] = await Promise.all([
        api.get<RecordItem[]>('/faculty'),
        api.get<RecordItem[]>('/students'),
      ]);
      setFaculty(recordsFrom(fac));
      setStudents(recordsFrom(stu));
    } catch {
      // silent
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  // Handle parsing of CSV or XLSX for bulk import
  const onFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBulkFile(file);
    setNotice('');
    setError('');

    try {
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: 'array' });
      const firstSheetName = workbook.SheetNames[0];
      if (!firstSheetName) {
        setError('No sheet found in workbook.');
        setPreviewRows([]);
        return;
      }
      const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(workbook.Sheets[firstSheetName], { defval: '' });
      if (rawRows.length === 0) {
        setError('No data rows found in uploaded file.');
        setPreviewRows([]);
        return;
      }

      const parsedList: Array<{ rowNum: number; data: Record<string, any>; errors: string[]; isValid: boolean }> = [];
      const seenUnique = new Set<string>();

      if (tab === 'faculty') {
        rawRows.forEach((r, idx) => {
          const rowNum = idx + 2;
          const norm: Record<string, string> = {};
          Object.entries(r).forEach(([k, v]) => {
            const cleanKey = k.toLowerCase().trim().replace(/[^a-z0-9_]/g, '_');
            norm[cleanKey] = String(v ?? '').trim();
          });

          const aliasOrEmail = (norm['alias_or_email'] || norm['alias'] || norm['faculty_alias'] || norm['email'] || norm['official_email'] || norm['faculty_id'] || '').trim().toLowerCase();
          const displayName = norm['display_name'] || norm['name'] || norm['full_name'] || norm['faculty_name'] || norm['staff_name'] || '';
          const designation = norm['designation'] || norm['title'] || norm['role'] || 'Faculty';
          const cabin = norm['cabin'] || norm['office'] || norm['room'] || norm['cabin_number'] || '';
          const phone = norm['phone'] || norm['mobile'] || norm['contact'] || '';
          const officeHours = norm['office_hours'] || norm['visiting_hours'] || '';

          const errors: string[] = [];
          if (!aliasOrEmail) errors.push('Missing alias or email');
          if (!displayName) errors.push('Missing display name');

          const uniqueKey = aliasOrEmail.toLowerCase();
          if (uniqueKey) {
            if (seenUnique.has(uniqueKey)) {
              errors.push(`Duplicate alias/email in file: ${aliasOrEmail}`);
            } else {
              seenUnique.add(uniqueKey);
            }
          }

          parsedList.push({
            rowNum,
            data: { alias_or_email: aliasOrEmail, display_name: displayName, designation, cabin, phone, office_hours: officeHours },
            errors,
            isValid: errors.length === 0,
          });
        });
      } else {
        // Students tab
        rawRows.forEach((r, idx) => {
          const rowNum = idx + 2;
          const norm: Record<string, string> = {};
          Object.entries(r).forEach(([k, v]) => {
            const cleanKey = k.toLowerCase().trim().replace(/[^a-z0-9_]/g, '_');
            norm[cleanKey] = String(v ?? '').trim();
          });

          const regNo = norm['register_number'] || norm['reg_no'] || norm['reg_number'] || norm['student_id'] || norm['roll_number'] || norm['roll_no'] || '';
          const name = norm['name'] || norm['student_name'] || norm['display_name'] || norm['full_name'] || '';
          const classCode = (norm['class_code'] || norm['class'] || norm['section'] || '').toUpperCase();
          const batch = extractBatchFromClassCode(classCode);
          const graduated = batch ? isBatchGraduated(batch) : false;
          const derivedYear = batch ? calculateYearFromBatch(batch) : null;
          const fallbackYearStr = norm['year'] || norm['academic_year'] || '';
          const fallbackYear = fallbackYearStr ? parseInt(fallbackYearStr, 10) : NaN;
          const yearNum = graduated ? null : (derivedYear ?? (isNaN(fallbackYear) ? null : fallbackYear));

          const errors: string[] = [];
          if (!regNo) errors.push('Missing register_number');
          if (!name) errors.push('Missing student name');
          if (!classCode) errors.push('Missing class_code');
          if (!graduated && (yearNum === null || yearNum < 1)) errors.push('Cannot derive batch/year from class_code (expected e.g. 24S01)');

          const uniqueKey = regNo.toLowerCase();
          if (uniqueKey) {
            if (seenUnique.has(uniqueKey)) {
              errors.push(`Duplicate register_number in file: ${regNo}`);
            } else {
              seenUnique.add(uniqueKey);
            }
          }

          parsedList.push({
            rowNum,
            data: {
              register_number: regNo,
              name,
              class_code: classCode,
              batch,
              is_graduated: graduated,
              year: yearNum,
              year_label: graduated ? 'Graduated' : (yearNum ? formatOrdinalYear(yearNum) : '—'),
              email: `${regNo.toLowerCase()}@kare.ac.in`,
            },
            errors,
            isValid: errors.length === 0,
          });
        });
      }

      setPreviewRows(parsedList);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error reading spreadsheet file.');
    }
  };

  const commitBulkImport = async () => {
    const validRows = previewRows.filter((r) => r.isValid).map((r) => r.data);
    if (validRows.length === 0) {
      setError('No valid rows to commit.');
      return;
    }
    setImportBusy(true);
    setNotice('');
    setError('');
    setBulkRowErrors([]);

    try {
      setCreatedCredentials([]);
      const endpoint = tab === 'faculty' ? '/bulk-import/faculty' : '/bulk-import/students';
      const res = await api.post<{
        count: number;
        reusedCount?: number;
        credentials?: Array<{ email: string; password: string; role: string }>;
        rowErrors?: Array<{ email: string; error: string }>;
        auth_warning?: string;
      }>(endpoint, validRows);

      const rowErrors = res.rowErrors || [];
      setBulkRowErrors(rowErrors);
      if (res.credentials?.length) setCreatedCredentials(res.credentials);

      if (res.count > 0 && rowErrors.length === 0 && !res.auth_warning) {
        setNotice(
          tab === 'faculty'
            ? `Successfully imported ${res.count} faculty record(s).`
            : `Successfully imported ${res.count} student record(s) (email: {reg}@kare.ac.in).`,
        );
        setPreviewRows([]);
        setBulkFile(null);
        setPanelMode('none');
      } else if (res.count > 0) {
        setNotice(`Imported ${res.count} record(s)${res.reusedCount ? ` (${res.reusedCount} reused existing Auth)` : ''}. ${rowErrors.length} row(s) had errors.`);
        if (res.auth_warning) setError(res.auth_warning);
      } else {
        setError(res.auth_warning || 'No records were imported. Check the row errors below.');
      }
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to commit import.');
    } finally {
      setImportBusy(false);
    }
  };

  const submitSingleFaculty = async (e: FormEvent) => {
    e.preventDefault();
    setSingleBusy(true);
    setNotice('');
    setError('');
    setBulkRowErrors([]);
    setCreatedCredentials([]);
    const normalizedAliasOrEmail = facAliasOrEmail.trim().toLowerCase();
    try {
      const res = await api.post<{ credentials?: Array<{ email: string; password: string; role: string }>; auth_warning?: string }>('/faculty', {
        alias_or_email: normalizedAliasOrEmail,
        display_name: facName.trim(),
        designation: facDesignation.trim() || 'Faculty',
        cabin: facCabin.trim(),
        phone: facPhone.trim(),
        office_hours: facOfficeHours.trim(),
      });
      if (res.credentials?.length) setCreatedCredentials(res.credentials);
      if (res.auth_warning || !res.credentials?.length) {
        setError(res.auth_warning || 'Auth login was not provisioned for this faculty record.');
        return;
      }
      setNotice(`Faculty record "${facName.trim()}" and confirmed login provisioned.`);
      setFacAliasOrEmail(''); setFacName(''); setFacDesignation(''); setFacCabin(''); setFacPhone(''); setFacOfficeHours('');
      setPanelMode('none');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create faculty record.');
    } finally {
      setSingleBusy(false);
    }
  };

  const submitSingleStudent = async (e: FormEvent) => {
    e.preventDefault();
    setSingleBusy(true);
    setNotice('');
    setError('');
    setBulkRowErrors([]);
    setCreatedCredentials([]);
    const normalizedRegNo = stuRegNo.trim();
    try {
      const normalizedClassCode = stuClassCode.trim().toUpperCase();
      const batch = extractBatchFromClassCode(normalizedClassCode);
      const graduated = batch ? isBatchGraduated(batch) : false;
      const calculatedYear = graduated ? null : (batch ? calculateYearFromBatch(batch) : (parseInt(stuYear, 10) || 1));
      const res = await api.post<{ credentials?: Array<{ email: string; password: string; role: string }>; auth_warning?: string }>('/students', {
        register_number: normalizedRegNo,
        name: stuName.trim(),
        class_code: normalizedClassCode,
        year: calculatedYear ?? undefined,
      });
      if (res.credentials?.length) setCreatedCredentials(res.credentials);
      if (res.auth_warning || !res.credentials?.length) {
        setError(res.auth_warning || 'Auth login was not provisioned for this student record.');
        return;
      }
      setNotice(`Student "${stuName.trim()}" (${normalizedRegNo.toLowerCase()}@kare.ac.in) created with confirmed login.`);
      setStuRegNo(''); setStuName(''); setStuClassCode(''); setStuYear('3');
      setPanelMode('none');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create student record.');
    } finally {
      setSingleBusy(false);
    }
  };

  const openFacultyEdit = (f: RecordItem) => {
    setEditingFaculty(f);
    setEditName(String(f.full_name || ''));
    setEditDesignation(String(f.designation || 'Faculty'));
    setEditCabin(String(f.cabin || ''));
    setEditPhone(String(f.phone || ''));
    setEditOfficeHours(String(f.office_hours || ''));
  };

  const saveFacultyEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingFaculty?.id) return;
    setEditBusy(true);
    setNotice('');
    setError('');
    try {
      await api.patch(`/faculty/${editingFaculty.id}`, {
        full_name: editName.trim(),
        designation: editDesignation.trim(),
        cabin: editCabin.trim(),
        phone: editPhone.trim(),
        office_hours: editOfficeHours.trim(),
      });
      setNotice(`Updated details for "${editName}".`);
      setEditingFaculty(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update faculty details.');
    } finally {
      setEditBusy(false);
    }
  };

  const validCount = previewRows.filter((r) => r.isValid).length;
  const errorRows = previewRows.filter((r) => !r.isValid);

  const dirQuery = dirSearch.trim().toLowerCase();
  const filteredFaculty = dirQuery
    ? faculty.filter((f) =>
        [f.full_name, f.email, f.faculty_id, f.faculty_alias, f.designation, f.cabin]
          .some((v) => v !== null && v !== undefined && String(v).toLowerCase().includes(dirQuery)),
      )
    : faculty;
  const filteredStudents = dirQuery
    ? students.filter((s) =>
        [s.name, s.display_name, s.register_number, s.student_id, s.email, s.class_code, s.section]
          .some((v) => v !== null && v !== undefined && String(v).toLowerCase().includes(dirQuery)),
      )
    : students;

  return (
    <>
      <PageHeading
        eyebrow="ADMINISTRATION DIRECTORY"
        title="Faculty & Student Data"
        description="Manage official departmental faculty directories, student register numbers, cabin assignments, and bulk academic uploads."
        action={
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              className={`button ${panelMode === 'bulk' ? 'button-outline' : 'button-primary'}`}
              onClick={() => setPanelMode((m) => (m === 'bulk' ? 'none' : 'bulk'))}
            >
              {panelMode === 'bulk' ? '✕ Close Import' : '📥 Upload CSV/Excel'}
            </button>
            <button
              className="button button-outline"
              onClick={() => setPanelMode((m) => (m === 'single' ? 'none' : 'single'))}
            >
              {panelMode === 'single' ? '✕ Close Form' : '+ Add Single Record'}
            </button>
          </div>
        }
      />

      {notice && <div className="notice" role="status">{notice}</div>}
      {error && <div className="alert alert-error" role="alert">{error}</div>}
      {bulkRowErrors.length > 0 && (
        <section className="alert alert-error" role="alert" style={{ marginBottom: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
            <strong>Per-Row Import Errors ({bulkRowErrors.length})</strong>
            <button type="button" className="text-button" onClick={() => setBulkRowErrors([])}>Dismiss ✕</button>
          </div>
          <ul style={{ margin: 0, paddingLeft: 18 }}>
            {bulkRowErrors.map((re, i) => (
              <li key={`${re.email}-${i}`}><code>{re.email}</code>: {re.error}</li>
            ))}
          </ul>
        </section>
      )}
      {createdCredentials.length > 0 && (
        <section className="upload-panel" style={{ marginBottom: 20 }}>
          <div className="section-title-row">
            <div>
              <p className="eyebrow">PROVISIONED LOGIN CREDENTIALS</p>
              <h3>New Confirmed Auth Accounts ({createdCredentials.length})</h3>
            </div>
            <button type="button" className="text-button" onClick={() => setCreatedCredentials([])}>Dismiss ✕</button>
          </div>
          <div className="table-wrap" style={{ maxHeight: 220, overflowY: 'auto' }}>
            <table>
              <thead>
                <tr>
                  <th>Email</th>
                  <th>Role</th>
                  <th>Initial Password</th>
                </tr>
              </thead>
              <tbody>
                {createdCredentials.map((c) => (
                  <tr key={c.email}>
                    <td><code>{c.email}</code></td>
                    <td>{c.role}</td>
                    <td><code>{c.password}</code></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Directory Tab Selector */}
      <div style={{ display: 'flex', gap: 10, marginBottom: 16 }}>
        <button
          className={`button ${tab === 'faculty' ? 'button-primary' : 'button-outline'}`}
          onClick={() => { setTab('faculty'); setPreviewRows([]); setBulkFile(null); }}
        >
          Faculty Directory ({dirQuery ? `${filteredFaculty.length} of ${faculty.length}` : faculty.length})
        </button>
        <button
          className={`button ${tab === 'students' ? 'button-primary' : 'button-outline'}`}
          onClick={() => { setTab('students'); setPreviewRows([]); setBulkFile(null); }}
        >
          Student Directory ({dirQuery ? `${filteredStudents.length} of ${students.length}` : students.length})
        </button>
      </div>

      {/* Live Search Bar */}
      <div className="dashboard-search" style={{ marginBottom: 16 }}>
        <input
          type="search"
          aria-label="Search faculty and student directory"
          placeholder="Search by name, email, register number, faculty ID, or class code..."
          value={dirSearch}
          onChange={(e) => setDirSearch(e.target.value)}
        />
        {dirSearch && (
          <button type="button" className="text-button" onClick={() => setDirSearch('')}>
            Clear ✕
          </button>
        )}
      </div>

      {/* PANEL 1: BULK IMPORT (PRIMARY PATH) */}
      {panelMode === 'bulk' && (
        <section className="upload-panel" style={{ marginBottom: 24 }}>
          <div>
            <p className="eyebrow">BULK SPREADSHEET IMPORT</p>
            <h2>Upload {tab === 'faculty' ? 'Faculty' : 'Student'} Data (.csv or .xlsx)</h2>
            <p className="muted">
              {tab === 'faculty'
                ? 'Expected columns: alias or email, display name, designation, cabin, phone, office hours.'
                : 'Expected columns: register_number, name, class_code. Batch and current year are calculated from class_code (e.g. 24S01 = 2024 batch); emails default to {register_number}@kare.ac.in.'}
            </p>
          </div>

          <label>
            Choose CSV or Excel Spreadsheet (.csv, .xlsx)
            <input
              type="file"
              accept=".csv,.xlsx,.xls,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              onChange={(e) => void onFileChange(e)}
            />
          </label>
          {bulkFile && (
            <p className="muted" style={{ fontSize: 13, marginTop: 4 }}>
              Selected file: <strong>{bulkFile.name}</strong> ({(bulkFile.size / 1024).toFixed(1)} KB)
            </p>
          )}

          {previewRows.length > 0 && (
            <div style={{ marginTop: 16 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                <b>
                  Preview: {previewRows.length} total rows ({validCount} valid, {errorRows.length} with errors)
                </b>
                <button
                  className="button button-primary"
                  onClick={() => void commitBulkImport()}
                  disabled={importBusy || validCount === 0}
                >
                  {importBusy ? 'Importing…' : `Commit ${validCount} Valid Row(s)`}
                </button>
              </div>

              {/* Per-row Error Summary Box */}
              {errorRows.length > 0 && (
                <div className="alert alert-error" style={{ marginBottom: 16 }}>
                  <b>Per-Row Validation Issues ({errorRows.length} row(s)):</b>
                  <ul style={{ margin: '6px 0 0 16px', padding: 0 }}>
                    {errorRows.map((r) => (
                      <li key={r.rowNum}>
                        <strong>Row {r.rowNum}:</strong> {r.errors.join('; ')}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Preview Table */}
              <div className="table-wrap" style={{ maxHeight: 320, overflowY: 'auto' }}>
                <table>
                  <thead>
                    <tr>
                      <th>Row</th>
                      <th>Status</th>
                      {tab === 'faculty' ? (
                        <>
                          <th>Alias / Email</th>
                          <th>Display Name</th>
                          <th>Designation</th>
                          <th>Cabin</th>
                          <th>Phone</th>
                          <th>Office Hours</th>
                        </>
                      ) : (
                        <>
                          <th>Register Number</th>
                          <th>Name</th>
                          <th>Auto Email</th>
                          <th>Class Code</th>
                          <th>Batch & Calculated Year</th>
                        </>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {previewRows.map((r) => (
                      <tr key={r.rowNum} style={{ backgroundColor: r.isValid ? 'transparent' : 'var(--error-bg)' }}>
                        <td>{r.rowNum}</td>
                        <td>
                          {r.isValid ? (
                            <span className="badge" style={{ background: 'var(--cyan-tint)', color: 'var(--secondary-blue)' }}>✓ Ready</span>
                          ) : (
                            <span className="badge" style={{ background: 'var(--error-icon-bg)', color: 'var(--error-text)' }}>✗ Error</span>
                          )}
                        </td>
                        {tab === 'faculty' ? (
                          <>
                            <td>{r.data.alias_or_email || '—'}</td>
                            <td>{r.data.display_name || '—'}</td>
                            <td>{r.data.designation || '—'}</td>
                            <td>{r.data.cabin || '—'}</td>
                            <td>{r.data.phone || '—'}</td>
                            <td>{r.data.office_hours || '—'}</td>
                          </>
                        ) : (
                          <>
                            <td><b>{r.data.register_number || '—'}</b></td>
                            <td>{r.data.name || '—'}</td>
                            <td><small>{r.data.email || '—'}</small></td>
                            <td><span className="badge">{r.data.class_code || '—'}</span></td>
                            <td>{r.data.batch ? `${r.data.batch} Batch · ${r.data.year_label}` : (r.data.year_label || '—')}</td>
                          </>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </section>
      )}

      {/* PANEL 2: SINGLE RECORD ADD (FALLBACK PATH) */}
      {panelMode === 'single' && (
        <section className="upload-panel" style={{ marginBottom: 24 }}>
          <div>
            <p className="eyebrow">SINGLE RECORD ADDITION</p>
            <h2>Add Single {tab === 'faculty' ? 'Faculty Member' : 'Student'}</h2>
            <p className="muted">One-off addition for individual updates and adjustments.</p>
          </div>

          {tab === 'faculty' ? (
            <form onSubmit={submitSingleFaculty} className="form-grid">
              <label>
                Alias or Email *
                <input
                  required
                  placeholder="e.g. faculty1 or faculty1@kare.ac.in"
                  value={facAliasOrEmail}
                  onChange={(e) => setFacAliasOrEmail(e.target.value)}
                  onBlur={(e) => setFacAliasOrEmail(e.target.value.trim().toLowerCase())}
                />
              </label>
              <label>
                Display Name *
                <input
                  required
                  placeholder="e.g. Dr. A. Sharma"
                  value={facName}
                  onChange={(e) => setFacName(e.target.value)}
                />
              </label>
              <label>
                Designation
                <input
                  placeholder="e.g. Professor & HoD"
                  value={facDesignation}
                  onChange={(e) => setFacDesignation(e.target.value)}
                />
              </label>
              <label>
                Cabin Location
                <input
                  placeholder="e.g. Tech Block 304"
                  value={facCabin}
                  onChange={(e) => setFacCabin(e.target.value)}
                />
              </label>
              <label>
                Phone Number
                <input
                  placeholder="e.g. +91 9876543210"
                  value={facPhone}
                  onChange={(e) => setFacPhone(e.target.value)}
                />
              </label>
              <label>
                Office Hours
                <input
                  placeholder="e.g. Mon/Wed 2-4 PM"
                  value={facOfficeHours}
                  onChange={(e) => setFacOfficeHours(e.target.value)}
                />
              </label>
              <div style={{ gridColumn: '1 / -1', marginTop: 10 }}>
                <button className="button button-primary" disabled={singleBusy}>
                  {singleBusy ? 'Saving…' : 'Save Faculty Record'}
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={submitSingleStudent} className="form-grid">
              <label>
                Register Number (Roll Number) *
                <input
                  required
                  placeholder="e.g. 99240040112"
                  value={stuRegNo}
                  onChange={(e) => setStuRegNo(e.target.value)}
                />
              </label>
              <label>
                Student Full Name *
                <input
                  required
                  placeholder="e.g. Jane Doe"
                  value={stuName}
                  onChange={(e) => setStuName(e.target.value)}
                />
              </label>
              <label>
                Class Code (e.g. 24S01) *
                <input
                  required
                  placeholder="e.g. 24S01"
                  value={stuClassCode}
                  onChange={(e) => setStuClassCode(e.target.value)}
                />
              </label>
              <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', fontSize: 13 }}>
                <span className="muted" style={{ fontSize: 12 }}>Calculated Batch & Current Year ({getAcademicYearLabel()})</span>
                <b style={{ marginTop: 4 }}>
                  {extractBatchFromClassCode(stuClassCode)
                    ? formatBatchWithYear(stuClassCode)
                    : 'Enter class code (e.g. 24S01)'}
                </b>
              </div>
              <div style={{ gridColumn: '1 / -1', background: 'var(--bg-secondary)', padding: '10px 14px', borderRadius: 6, fontSize: 13, border: '1px solid var(--border)' }}>
                <b>Auto-Generated Credentials:</b>
                <div style={{ marginTop: 4 }}>Email: <code>{stuRegNo.trim() ? `${stuRegNo.trim().toLowerCase()}@kare.ac.in` : '—'}</code></div>
                <div>Initial Password: <code>{stuRegNo.trim() ? stuRegNo.trim() : '—'}</code></div>
              </div>
              <div style={{ gridColumn: '1 / -1', marginTop: 10 }}>
                <button className="button button-primary" disabled={singleBusy}>
                  {singleBusy ? 'Saving…' : 'Save Student Record'}
                </button>
              </div>
            </form>
          )}
        </section>
      )}

      {/* DIRECTORY DISPLAY */}
      {tab === 'faculty' ? (
        filteredFaculty.length === 0 ? (
          <EmptyState
            icon="⌕"
            title={dirQuery ? 'No matching faculty records' : 'No faculty records'}
            message={dirQuery ? `No faculty records matched “${dirSearch.trim()}”.` : 'Add or import faculty records above.'}
          />
        ) : (
        <div className="record-grid">
          {filteredFaculty.map((f) => (
            <article className="record-card" key={String(f.id)}>
              <div className="record-card-top">
                <span className="record-avatar">{String(f.full_name || 'F').slice(0, 1).toUpperCase()}</span>
                <span className="badge">{String(f.faculty_alias || f.faculty_id)}</span>
              </div>
              <h3>{String(f.full_name)}</h3>
              <p className="muted" style={{ fontSize: 12 }}>{String(f.designation || 'Faculty')}</p>
              <dl>
                <div><dt>Cabin</dt><dd><b>{String(f.cabin || '—')}</b></dd></div>
                <div><dt>Email</dt><dd>{String(f.email || '—')}</dd></div>
                <div><dt>Phone</dt><dd>{String(f.phone || '—')}</dd></div>
                <div><dt>Office hours</dt><dd>{String(f.office_hours || '—')}</dd></div>
              </dl>
              <div style={{ marginTop: 14 }}>
                <button
                  className="button button-outline button-small"
                  onClick={() => openFacultyEdit(f)}
                >
                  ✏️ Edit Cabin & Details
                </button>
              </div>
            </article>
          ))}
        </div>
        )
      ) : (
        <section className="section-block">
          {filteredStudents.length === 0 ? (
            <EmptyState
              icon="⌕"
              title={dirQuery ? 'No matching student records' : 'No student records'}
              message={dirQuery ? `No student records matched “${dirSearch.trim()}”.` : 'Add or import student records above.'}
            />
          ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Register Number</th>
                  <th>Student Name</th>
                  <th>Login Email</th>
                  <th>Class Code</th>
                  <th>Batch & Current Year ({getAcademicYearLabel()})</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {filteredStudents.map((s) => (
                  <tr key={String(s.id)}>
                    <td><b>{String(s.register_number || s.student_id)}</b></td>
                    <td>{String(s.name || s.display_name)}</td>
                    <td><small>{String(s.email)}</small></td>
                    <td><span className="badge">{String(s.class_code)}</span></td>
                    <td>
                      {s.batch
                        ? `${String(s.batch)} Batch · ${String(s.year_label || formatOrdinalYear(Number(s.year)))}`
                        : (s.year_label ? String(s.year_label) : '—')}
                    </td>
                    <td>
                      {s.is_graduated ? (
                        <span className="badge badge-neutral">Graduated</span>
                      ) : (
                        <span className="badge" style={{ background: 'var(--cyan-tint)', color: 'var(--secondary-blue)' }}>Active</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          )}
        </section>
      )}

      {/* FACULTY EDIT MODAL */}
      {editingFaculty && (
        <div style={{ position: 'fixed', inset: 0, backgroundColor: 'var(--scrim)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999, padding: 16 }}>
          <div style={{ backgroundColor: 'var(--white)', borderRadius: 8, maxWidth: 540, width: '100%', padding: 24, boxShadow: 'var(--shadow-elevated)' }}>
            <div className="section-title-row" style={{ marginBottom: 16 }}>
              <div>
                <p className="eyebrow" style={{ margin: 0 }}>EDIT FACULTY DETAILS</p>
                <h2 style={{ margin: '4px 0 0 0' }}>{String(editingFaculty.full_name || editingFaculty.faculty_alias)}</h2>
                <small className="muted">{String(editingFaculty.email || editingFaculty.faculty_alias)}</small>
              </div>
              <button className="text-button" onClick={() => setEditingFaculty(null)}>✕ Close</button>
            </div>

            <form onSubmit={saveFacultyEdit} className="form-grid">
              <label>
                Display Name *
                <input required value={editName} onChange={(e) => setEditName(e.target.value)} />
              </label>
              <label>
                Designation
                <input value={editDesignation} onChange={(e) => setEditDesignation(e.target.value)} placeholder="e.g. Associate Professor" />
              </label>
              <label>
                Cabin Location
                <input value={editCabin} onChange={(e) => setEditCabin(e.target.value)} placeholder="e.g. Tech Block 304" />
              </label>
              <label>
                Phone
                <input value={editPhone} onChange={(e) => setEditPhone(e.target.value)} placeholder="e.g. +91 9876543210" />
              </label>
              <label style={{ gridColumn: '1 / -1' }}>
                Office Hours
                <input value={editOfficeHours} onChange={(e) => setEditOfficeHours(e.target.value)} placeholder="e.g. Mon/Wed 2-4 PM" />
              </label>

              <div style={{ gridColumn: '1 / -1', display: 'flex', gap: 10, marginTop: 16 }}>
                <button type="submit" className="button button-primary" disabled={editBusy}>
                  {editBusy ? 'Saving…' : 'Save Changes'}
                </button>
                <button type="button" className="button button-outline" onClick={() => setEditingFaculty(null)}>
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}

// ADMIN: Timetable Management
function AdminTimetablePage({ user: _user }: { user?: User }) {
  const [items, setItems] = useState<LoadState<RecordItem[]>>({ loading: true, error: '', data: [] });
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const load = useCallback(async () => {
    setItems((s) => ({ ...s, loading: true, error: '' }));
    try {
      const data = recordsFrom(await api.get<unknown>('/timetables'));
      setItems({ loading: false, error: '', data });
    } catch (err) {
      setItems({ loading: false, error: err instanceof Error ? err.message : 'Unable to load timetables.', data: [] });
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const upload = async (e: FormEvent) => {
    e.preventDefault();
    if (!file) return;
    setBusy(true);
    setMessage('');
    try {
      const form = new FormData();
      form.append('file', file);
      await api.post('/timetables/upload', form);
      setMessage('Timetable PDF uploaded. Ready for review and schedule publication.');
      setFile(null);
      await load();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Unable to upload timetable.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeading
        eyebrow="ADMIN TIMETABLE MANAGEMENT"
        title="Timetable Management"
        description="Upload official timetable PDFs, review class slots, and publish verified departmental schedules."
      />

      {message && <div className="notice" role="status">{message}</div>}

      <form className="upload-panel timetable-upload" onSubmit={upload}>
        <div>
          <p className="eyebrow">UPLOAD SCHEDULE</p>
          <h2>Upload official timetable PDF</h2>
          <p className="muted">Upload the complete schedule PDF. Timetables require review before publishing.</p>
        </div>
        <label>
          Choose timetable PDF
          <input type="file" accept=".pdf,application/pdf" required onChange={(e) => setFile(e.target.files?.[0] || null)} />
        </label>
        <button className="button button-primary" disabled={busy || !file}>
          {busy ? 'Uploading…' : 'Upload for review'} <span>↑</span>
        </button>
      </form>

      <section className="section-block">
        <div className="section-title-row">
          <div><p className="eyebrow">UPLOAD HISTORY</p><h2>Timetable versions</h2></div>
          <button className="text-button" onClick={() => void load()}>Refresh ↻</button>
        </div>

        {items.loading ? (
          <LoadingState label="Loading timetables…" />
        ) : items.error ? (
          <InlineError message={items.error} retry={() => void load()} />
        ) : items.data.length === 0 ? (
          <EmptyState icon="▦" title="No timetable uploads yet" message="Upload a timetable PDF above to get started." />
        ) : (
          <div className="document-list">
            {items.data.map((item) => (
              <article className="document-row" key={String(item.id)}>
                <span className="document-icon">▦</span>
                <div className="document-copy">
                  <h3>{String(item.original_filename ?? 'Timetable')}</h3>
                  <p>{String(item.status)} · {String(item.entry_count ?? 0)} entries</p>
                </div>
                {String(item.status) === 'review' && (
                  <Link className="button button-outline" to={`/app/timetable/${item.id}`}>Review →</Link>
                )}
              </article>
            ))}
          </div>
        )}
      </section>
    </>
  );
}

function TimetableReview({ user }: { user: User }) {
  const { id = '' } = useParams();
  const [item, setItem] = useState<LoadState<RecordItem | null>>({ loading: true, error: '', data: null });
  const [entries, setEntries] = useState<RecordItem[]>([]);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const canPublish = user.role === 'admin';

  const load = useCallback(async () => {
    setItem({ loading: true, error: '', data: null });
    try {
      const result = await api.get<RecordItem>(`/timetables/${encodeURIComponent(id)}`);
      setItem({ loading: false, error: '', data: result });
      setEntries(Array.isArray(result.entries) ? (result.entries as RecordItem[]) : []);
    } catch (err) {
      setItem({ loading: false, error: err instanceof Error ? err.message : 'Unable to load timetable.', data: null });
    }
  }, [id]);

  useEffect(() => { void load(); }, [load]);

  const editEntry = (index: number, key: string, value: string | number) => {
    setEntries((current) =>
      current.map((e, i) => {
        if (i !== index) return e;
        if (key === 'period_number') {
          const periodNum = Number(value);
          const slot = getPeriodSlot(periodNum);
          return {
            ...e,
            period_number: periodNum,
            start_time: slot ? slot.start : e.start_time,
            end_time: slot ? slot.end : e.end_time,
          };
        }
        if (key === 'day_of_week') {
          return { ...e, day_of_week: Number(value) };
        }
        return { ...e, [key]: value };
      }),
    );
  };

  const publish = async () => {
    setBusy(true);
    setMessage('');
    try {
      await api.post(`/timetables/${encodeURIComponent(id)}/publish`, {
        entries,
      });
      setMessage('Reviewed timetable published.');
      await load();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Unable to publish timetable.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeading
        eyebrow="SCHEDULE REVIEW"
        title="Review Timetable"
        description="Verify extracted class and slot entries before publishing."
        action={<Link className="button button-outline" to="/app/timetable">← Back to timetables</Link>}
      />

      {item.loading ? (
        <LoadingState label="Loading timetable review…" />
      ) : item.error ? (
        <InlineError message={item.error} retry={() => void load()} />
      ) : !item.data ? (
        <EmptyState title="Timetable not found" message="This timetable could not be found." />
      ) : (
        <>
          {message && <div className="notice" role="status">{message}</div>}
          <div className="review-meta">
            <b>{recordTitle(item.data)}</b>
            <span className="badge">{displayValue(item.data.status ?? 'Pending review')}</span>
          </div>

          {entries.length === 0 ? (
            <EmptyState icon="▦" title="No entries extracted" message="Please review the uploaded PDF." />
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Faculty</th>
                    <th>Day</th>
                    <th>Period</th>
                    <th>Time</th>
                    <th>Course</th>
                    <th>Class</th>
                    <th>Room</th>
                  </tr>
                </thead>
                <tbody>
                  {entries.map((entry, index) => {
                    const dayNum = Number(entry.day_of_week);
                    const periodNum = Number(entry.period_number);
                    const timeText = formatPeriodRange(
                      periodNum,
                      entry.start_time as string | undefined,
                      entry.end_time as string | undefined,
                    );
                    return (
                      <tr key={String(entry.id ?? index)}>
                        <td>{displayValue(entry.faculty_name || entry.faculty_id)}</td>
                        <td>
                          {canPublish ? (
                            <select
                              aria-label={`day row ${index + 1}`}
                              value={Number.isNaN(dayNum) ? '' : dayNum}
                              onChange={(e) => editEntry(index, 'day_of_week', e.target.value)}
                            >
                              {SCHEDULE_DAYS.map((d) => (
                                <option key={d.day_of_week} value={d.day_of_week}>{d.name}</option>
                              ))}
                            </select>
                          ) : (
                            getDayName(dayNum) || displayValue(entry.day_of_week)
                          )}
                        </td>
                        <td>
                          {canPublish ? (
                            <select
                              aria-label={`period row ${index + 1}`}
                              value={Number.isNaN(periodNum) ? '' : periodNum}
                              onChange={(e) => editEntry(index, 'period_number', e.target.value)}
                            >
                              {PERIOD_SLOTS.map((slot) => (
                                <option key={slot.period} value={slot.period}>Period {slot.period}</option>
                              ))}
                            </select>
                          ) : (
                            periodNum ? `Period ${periodNum}` : '—'
                          )}
                        </td>
                        <td>{timeText}</td>
                        <td>
                          {canPublish ? (
                            <input
                              aria-label={`course_label row ${index + 1}`}
                              value={String(entry.course_label ?? '')}
                              onChange={(e) => editEntry(index, 'course_label', e.target.value)}
                            />
                          ) : (
                            displayValue(entry.course_label)
                          )}
                        </td>
                        <td>
                          {canPublish ? (
                            <input
                              aria-label={`class_name row ${index + 1}`}
                              value={String(entry.class_name ?? '')}
                              onChange={(e) => editEntry(index, 'class_name', e.target.value)}
                            />
                          ) : (
                            displayValue(entry.class_name)
                          )}
                        </td>
                        <td>
                          {canPublish ? (
                            <input
                              aria-label={`room_number row ${index + 1}`}
                              value={String(entry.room_number ?? '')}
                              onChange={(e) => editEntry(index, 'room_number', e.target.value)}
                            />
                          ) : (
                            displayValue(entry.room_number)
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {canPublish && item.data.status === 'review' && (
            <div className="form-actions" style={{ marginTop: 16 }}>
              <button className="button button-primary" onClick={() => void publish()} disabled={busy || entries.length === 0}>
                {busy ? 'Publishing…' : 'Publish reviewed timetable'}
              </button>
            </div>
          )}
        </>
      )}
    </>
  );
}

// --------------------------------------------------------------------
// SECTION F: SEARCH PAGE (Available to Students and Faculty)
// --------------------------------------------------------------------
function SearchPage({ user }: { user: User }) {
  if (user.role === 'admin' || user.role === 'hod') {
    return (
      <div className="upload-panel" style={{ margin: '24px 0' }}>
        <h2>Access Restricted</h2>
        <p className="muted">Search and campus discovery are only available for students and faculty members.</p>
        <Link to="/app" className="button button-primary" style={{ marginTop: 12, display: 'inline-block' }}>
          Back to Overview
        </Link>
      </div>
    );
  }

  const [searchParams, setSearchParams] = useSearchParams();
  const initialQuery = searchParams.get('q') ?? '';
  const [query, setQuery] = useState(initialQuery);
  const [submitted, setSubmitted] = useState(initialQuery);
  const [results, setResults] = useState<LoadState<RecordItem[]>>({ loading: false, error: '', data: [] });
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const [sources, setSources] = useState<RecordItem[]>([]);
  const [chatBusy, setChatBusy] = useState(false);
  const [chatError, setChatError] = useState('');

  // Selected faculty for detailed profile + availability view
  const [selectedFaculty, setSelectedFaculty] = useState<RecordItem | null>(null);
  const [loadingFaculty, setLoadingFaculty] = useState(false);
  const [facultyError, setFacultyError] = useState('');

  useEffect(() => {
    if (!initialQuery) return;
    setQuery(initialQuery);
    setSubmitted(initialQuery);
    setResults({ loading: true, error: '', data: [] });
    void api.get<unknown>(`/search?q=${encodeURIComponent(initialQuery)}`)
      .then((val) => setResults({ loading: false, error: '', data: recordsFrom(val) }))
      .catch((err) => setResults({ loading: false, error: err instanceof Error ? err.message : 'Search failed.', data: [] }));
  }, [initialQuery]);

  const search = (e: FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    setSearchParams({ q: query.trim() });
  };

  const openFacultyProfile = async (facultyId: string) => {
    setLoadingFaculty(true);
    setFacultyError('');
    try {
      const res = await api.get<RecordItem>(`/faculty/${facultyId}/public-profile`);
      setSelectedFaculty(res);
    } catch (err) {
      setFacultyError(err instanceof Error ? err.message : 'Unable to load faculty details.');
    } finally {
      setLoadingFaculty(false);
    }
  };

  const ask = async (e: FormEvent) => {
    e.preventDefault();
    if (!question.trim()) return;
    setChatBusy(true);
    setChatError('');
    setAnswer('');
    setSources([]);
    try {
      const res = await api.post<Record<string, unknown>>('/chat', { question: question.trim() });
      setAnswer(typeof res.answer === 'string' ? res.answer : 'No direct answer available.');
      setSources(recordsFrom(res.sources));
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Assistant unavailable.');
    } finally {
      setChatBusy(false);
    }
  };

  return (
    <>
      <PageHeading
        eyebrow="CSE KNOWLEDGE"
        title="Search & Campus Assistant"
        description="Search verified faculty by name or role (e.g. non-cgpa coordinator), procedures, and official documents."
      />

      {facultyError && <div className="alert alert-error" role="alert">{facultyError}</div>}
      {loadingFaculty && <LoadingState label="Loading faculty profile and availability…" />}

      <div className="discovery-grid">
        <section className="discovery-panel">
          <p className="eyebrow">DEPARTMENT SEARCH</p>
          <h2>Find the right information</h2>
          <p className="muted">
            {user.role === 'student' && 'Search faculty by name or in-charge role (e.g. "non-cgpa coordinator"), view free periods, procedures, and forms.'}
            {user.role === 'faculty' && 'Search faculty members by name or role, student roll numbers, and department procedures.'}
          </p>

          <form className="search-form" onSubmit={search}>
            <input
              aria-label="Search departmental information"
              placeholder="Search faculty name, role (e.g. non-cgpa coordinator), procedure..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <button className="button button-primary" disabled={!query.trim()}>Search <span>⌕</span></button>
          </form>

          {results.loading && <LoadingState label="Searching CSE information…" />}
          {results.error && <InlineError message={results.error} />}
          {submitted && !results.loading && !results.error && results.data.length === 0 && (
            <EmptyState title="No verified matches found" message={`No results found for “${submitted}”. Try searching by faculty name, subject, or role.`} />
          )}

          {results.data.length > 0 && (
            <div className="search-results">
              <p className="eyebrow">{results.data.length} RESULT{results.data.length === 1 ? '' : 'S'}</p>
              {results.data.map((r, i) => (
                <article key={String(r.id ?? i)}>
                  <span className="quick-icon">⌕</span>
                  <div style={{ flex: 1 }}>
                    <p className="eyebrow">{String(r.type ?? 'Record')}</p>
                    <h3>{recordTitle(r)}</h3>
                    <p>{String(r.detail ?? '')}</p>
                    {r.type === 'faculty' && (
                      <button
                        className="text-button"
                        style={{ marginTop: 8, display: 'inline-block' }}
                        onClick={() => void openFacultyProfile(String(r.faculty_id || r.id))}
                      >
                        View Profile & Availability →
                      </button>
                    )}
                    {r.storage_path ? (
                      <button className="text-button" onClick={() => void api.downloadDocument(String(r.storage_path), String(r.title || 'document.pdf'))}>
                        Download document ↓
                      </button>
                    ) : null}
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>

        <section className="assistant-panel">
          <div className="assistant-title">
            <span className="assistant-mark">✳</span>
            <div>
              <p className="eyebrow">CAMPUS ASSISTANT</p>
              <h2>Ask a question</h2>
            </div>
          </div>
          <p className="muted">Answers use verified CSE records. If verified information is missing, the assistant will say so.</p>
          <form onSubmit={ask}>
            <label htmlFor="question">Your question</label>
            <textarea
              id="question"
              rows={4}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Who is the 2024 batch coordinator? Where can I submit a leave letter?"
              required
            />
            <button className="button button-primary button-full" disabled={chatBusy || !question.trim()}>
              {chatBusy ? 'Thinking…' : 'Ask Campus Connect'} <span>→</span>
            </button>
          </form>

          {chatError && <div className="alert alert-error">{chatError}</div>}
          {answer && (
            <div className="assistant-answer">
              <p className="eyebrow">GROUNDED RESPONSE</p>
              <p style={{ whiteSpace: 'pre-line' }}>{answer}</p>
              {sources.length > 0 && (
                <div className="assistant-sources">
                  <b>Sources consulted:</b>
                  {sources.map((s, idx) => <span key={idx}>• {String(s.title)}</span>)}
                </div>
              )}
            </div>
          )}
        </section>
      </div>

      {/* FACULTY PROFILE & AVAILABILITY MODAL */}
      {selectedFaculty && (
        <div style={{ position: 'fixed', inset: 0, backgroundColor: 'var(--scrim)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999, padding: 16 }}>
          <div style={{ backgroundColor: 'var(--white)', borderRadius: 8, maxWidth: 640, width: '100%', maxHeight: '90vh', overflowY: 'auto', padding: 24, boxShadow: 'var(--shadow-elevated)' }}>
            {(() => {
              const facName = String(selectedFaculty.name || selectedFaculty.full_name || 'Faculty');
              const facDesignation = String(selectedFaculty.designation || 'Faculty');
              const isHod = Boolean(selectedFaculty.is_hod);
              const facSubject = String(selectedFaculty.subject || 'Head of Department');
              const facCabin = String(selectedFaculty.cabin || 'Not recorded');
              const facEmail = String(selectedFaculty.email || '—');
              const facPhone = String(selectedFaculty.phone || '—');
              const resps = Array.isArray(selectedFaculty.responsibilities) ? (selectedFaculty.responsibilities as RecordItem[]) : [];
              const freePeriods = Array.isArray(selectedFaculty.free_periods) ? (selectedFaculty.free_periods as RecordItem[]) : [];

              return (
                <>
                  <div className="section-title-row" style={{ marginBottom: 16 }}>
                    <div>
                      <p className="eyebrow" style={{ margin: 0 }}>FACULTY PROFILE</p>
                      <h2 style={{ margin: '4px 0 0 0' }}>{facName}</h2>
                      <small className="muted">{facDesignation}</small>
                    </div>
                    <button className="text-button" onClick={() => setSelectedFaculty(null)}>✕ Close</button>
                  </div>

                  {isHod ? (
                    <div style={{ padding: '16px 20px', background: 'var(--bg-secondary)', borderRadius: 8, border: '1px solid var(--border)' }}>
                      <span className="badge badge-accent" style={{ marginBottom: 8, display: 'inline-block' }}>Department Leadership</span>
                      <p style={{ margin: '4px 0 8px' }}><b>Subject / Responsibility:</b> {facSubject}</p>
                      <p className="muted" style={{ fontSize: 13, margin: 0 }}>
                        For official inquiries, appointments, or administrative requests with the Head of Department, please submit a request through the departmental office.
                      </p>
                    </div>
                  ) : (
                    <div>
                      <dl style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12, marginBottom: 16 }}>
                        <div><dt>Cabin / Office</dt><dd><b>{facCabin}</b></dd></div>
                        <div><dt>Email</dt><dd>{facEmail}</dd></div>
                        <div><dt>Phone</dt><dd>{facPhone}</dd></div>
                      </dl>

                      {resps.length > 0 && (
                        <div style={{ marginBottom: 16 }}>
                          <h4 style={{ margin: '0 0 8px', fontSize: 13 }}>Assigned Department Responsibilities</h4>
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                            {resps.map((resp: RecordItem) => (
                              <span key={String(resp.id)} className="badge badge-neutral" title={String(resp.description || '')}>
                                {String(resp.role_name || resp.name)}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}

                      <h4 style={{ margin: '18px 0 8px', fontSize: 14, borderTop: '1px solid var(--border)', paddingTop: 14 }}>
                        Current Free Periods & Reported Availability
                      </h4>
                      {freePeriods.length === 0 ? (
                        <p className="muted" style={{ fontSize: 12 }}>No free timetable periods recorded for this week.</p>
                      ) : (
                        <div style={{ display: 'grid', gap: 8, maxHeight: 280, overflowY: 'auto' }}>
                          {freePeriods.map((slot: RecordItem, idx: number) => {
                            const isOpen = slot.status === 'Open';
                            const isBusy = slot.status === 'Busy';
                            return (
                              <div key={idx} style={{ padding: '8px 12px', background: 'var(--bg-main)', borderRadius: 6, border: '1px solid var(--border)', fontSize: 12 }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                  <b>{String(slot.day)} · Period {String(slot.period)} ({String(slot.time)})</b>
                                  <span className={isOpen ? 'badge-open' : isBusy ? 'badge-busy' : 'badge-neutral'}>
                                    {String(slot.status)}
                                  </span>
                                </div>
                                {slot.note ? <p style={{ margin: '4px 0 0', color: 'var(--text-secondary)' }}>Note: “{String(slot.note)}”</p> : null}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </>
              );
            })()}
          </div>
        </div>
      )}
    </>
  );
}

// --------------------------------------------------------------------
// SECTION E2: ADMIN PAGE (USER ACCOUNTS)
// --------------------------------------------------------------------
function AdminPage() {
  const [users, setUsers] = useState<RecordItem[]>([]);
  const [facultyRecords, setFacultyRecords] = useState<RecordItem[]>([]);
  const [studentRecords, setStudentRecords] = useState<RecordItem[]>([]);
  const [adminSearch, setAdminSearch] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<User['role']>('student');
  const [facultyId, setFacultyId] = useState('');
  const [cabin, setCabin] = useState('');
  const [studentId, setStudentId] = useState('');
  const [section, setSection] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);

  const load = useCallback(async () => {
    const [usersRes, facRes, stuRes] = await Promise.allSettled([
      api.get<RecordItem[]>('/users'),
      api.get<RecordItem[]>('/faculty'),
      api.get<RecordItem[]>('/students'),
    ]);
    if (usersRes.status === 'fulfilled') setUsers(recordsFrom(usersRes.value));
    if (facRes.status === 'fulfilled') setFacultyRecords(recordsFrom(facRes.value));
    if (stuRes.status === 'fulfilled') setStudentRecords(recordsFrom(stuRes.value));
  }, []);

  useEffect(() => { void load(); }, [load]);

  const targetEmail = role === 'student' && studentId.trim()
    ? `${studentId.trim().toLowerCase()}@kare.ac.in`
    : email.trim().toLowerCase();

  const targetPassword = role === 'student' && !password.trim()
    ? studentId.trim()
    : password;

  const createUser = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setNotice('');
    setError('');
    try {
      await api.post('/admin/create-user', {
        email: targetEmail,
        password: targetPassword,
        role,
        display_name: name.trim(),
        register_number: role === 'student' ? studentId.trim() : undefined,
        faculty_id: role === 'faculty' && facultyId.trim() ? facultyId.trim() : undefined,
        cabin: role === 'faculty' ? cabin.trim() : undefined,
        class_code: role === 'student' ? section.trim().toUpperCase() : undefined,
      });

      setNotice(`Confirmed account provisioned for ${targetEmail}.`);
      setName(''); setEmail(''); setPassword(''); setFacultyId(''); setCabin(''); setStudentId(''); setSection('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create account.');
    } finally {
      setBusy(false);
    }
  };

  const toggleUser = async (record: RecordItem) => {
    if (!record.id) return;
    const active = record.is_active !== true;
    if (!active && !window.confirm(`Deactivate ${recordTitle(record)}?`)) return;
    setBusy(true);
    setNotice('');
    setError('');
    try {
      await api.patch(`/users/${record.id}/active?active=${active}`, {});
      setNotice(`Account ${active ? 'activated' : 'deactivated'}.`);
      setSelectedUserIds((prev) => prev.filter((id) => id !== String(record.id)));
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update user.');
    } finally {
      setBusy(false);
    }
  };

  const deactivateSelected = async () => {
    if (selectedUserIds.length === 0) return;
    if (!window.confirm(`Deactivate ${selectedUserIds.length} selected account(s)?`)) return;
    setBusy(true);
    setNotice('');
    setError('');
    try {
      const res = await api.post<{ count: number }>('/users/bulk-deactivate', { user_ids: selectedUserIds });
      setNotice(`Deactivated ${res.count} selected account(s).`);
      setSelectedUserIds([]);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to deactivate selected accounts.');
    } finally {
      setBusy(false);
    }
  };

  const resetUserPassword = async (record: RecordItem) => {
    const targetEmail = String(record.email || '').trim().toLowerCase();
    if (!targetEmail) return;
    const customPassword = window.prompt(
      `Reset password for ${targetEmail}.\nEnter a new password (min 6 chars), or leave blank to auto-generate a secure temporary password:`,
      '',
    );
    if (customPassword === null) return;
    if (customPassword && customPassword.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    setBusy(true);
    setNotice('');
    setError('');
    try {
      const res = await api.post<{ email: string; password: string }>('/admin/reset-password', {
        email: targetEmail,
        role: record.role,
        display_name: record.display_name,
        password: customPassword || undefined,
      });
      setNotice(`Password reset for ${res.email}. Temporary password: ${res.password}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reset password.');
    } finally {
      setBusy(false);
    }
  };

  const qLower = adminSearch.trim().toLowerCase();
  const matchesQuery = (fields: unknown[]) => {
    if (!qLower) return true;
    return fields.some((f) => f !== null && f !== undefined && String(f).toLowerCase().includes(qLower));
  };

  const facultyByUserId = new Map<string, RecordItem>();
  const facultyByEmail = new Map<string, RecordItem>();
  facultyRecords.forEach((f) => {
    if (f.user_id) facultyByUserId.set(String(f.user_id), f);
    if (f.email) facultyByEmail.set(String(f.email).toLowerCase(), f);
  });

  const studentByUserId = new Map<string, RecordItem>();
  const studentByEmail = new Map<string, RecordItem>();
  studentRecords.forEach((s) => {
    if (s.user_id) studentByUserId.set(String(s.user_id), s);
    if (s.email) studentByEmail.set(String(s.email).toLowerCase(), s);
  });

  const enrichedUsers = users.map((u) => {
    const uid = u.id ? String(u.id) : '';
    const uEmail = u.email ? String(u.email).toLowerCase() : '';
    const linkedFac = (uid && facultyByUserId.get(uid)) || (uEmail && facultyByEmail.get(uEmail)) || null;
    const linkedStu = (uid && studentByUserId.get(uid)) || (uEmail && studentByEmail.get(uEmail)) || null;
    return { user: u, linkedFac, linkedStu };
  });

  const filteredUsers = enrichedUsers.filter(({ user: u, linkedFac, linkedStu }) => {
    const uRole = String(u.role || '') as User['role'];
    const roleDisplay = roleLabels[uRole] || '';
    return matchesQuery([
      u.display_name,
      u.email,
      u.role,
      roleDisplay,
      linkedFac?.faculty_id,
      linkedFac?.faculty_alias,
      linkedFac?.designation,
      linkedFac?.cabin,
      linkedStu?.register_number,
      linkedStu?.student_id,
      linkedStu?.class_code,
    ]);
  });

  const filteredFaculty = qLower
    ? facultyRecords.filter((f) => {
        const isHod = f.faculty_alias === 'faculty2' || String(f.designation || '').toLowerCase().includes('head of department');
        return matchesQuery([
          f.full_name,
          f.email,
          f.faculty_id,
          f.faculty_alias,
          f.designation,
          f.cabin,
          isHod ? 'hod' : 'faculty',
        ]);
      })
    : [];

  const filteredStudents = qLower
    ? studentRecords.filter((s) =>
        matchesQuery([
          s.name,
          s.display_name,
          s.register_number,
          s.student_id,
          s.email,
          s.class_code,
          s.section,
          'student',
        ]),
      )
    : [];

  return (
    <>
      <PageHeading
        eyebrow="CSE ADMINISTRATION"
        title="Authorized Accounts"
        description="Provision authorized users and assign departmental roles."
      />

      {notice && <div className="notice" role="status">{notice}</div>}
      {error && <div className="alert alert-error" role="alert">{error}</div>}

      <form className="upload-panel" onSubmit={createUser}>
        <div>
          <p className="eyebrow">CREATE ACCOUNT</p>
          <h2>Add an authorized user</h2>
        </div>
        <div className="form-grid">
          <label>Full name<input required maxLength={160} value={name} onChange={(e) => setName(e.target.value)} /></label>

          <label>
            Role
            <select value={role} onChange={(e) => setRole(e.target.value as User['role'])}>
              <option value="student">Student</option>
              <option value="faculty">Faculty</option>
              <option value="hod">HOD / Department Head</option>
              <option value="admin">Administrator</option>
            </select>
          </label>

          {role === 'student' ? (
            <>
              <label>
                Student Register Number (Roll Number) *
                <input required value={studentId} onChange={(e) => setStudentId(e.target.value)} placeholder="e.g. 99240040112" />
              </label>
              <label>
                Assigned Class Code (e.g. 24S01) *
                <input required value={section} onChange={(e) => setSection(e.target.value)} placeholder="e.g. 24S01" />
              </label>
              <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', fontSize: 13 }}>
                <span className="muted" style={{ fontSize: 12 }}>Calculated Batch & Current Year ({getAcademicYearLabel()})</span>
                <b style={{ marginTop: 4 }}>
                  {extractBatchFromClassCode(section)
                    ? formatBatchWithYear(section)
                    : 'Enter class code (e.g. 24S01)'}
                </b>
              </div>
              <div style={{ gridColumn: '1 / -1', background: 'var(--bg-secondary)', padding: '10px 14px', borderRadius: 6, fontSize: 13, border: '1px solid var(--border)' }}>
                <b>Auto-Generated Student Login Details:</b>
                <div style={{ marginTop: 4 }}>Login Email: <code>{studentId.trim() ? `${studentId.trim().toLowerCase()}@kare.ac.in` : '—'}</code></div>
                <div>Initial Password: <code>{studentId.trim() ? studentId.trim() : '—'}</code></div>
              </div>
            </>
          ) : (
            <>
              <label>Email<input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} onBlur={(e) => setEmail(e.target.value.trim().toLowerCase())} /></label>
              <label>Temporary password (12+ characters)<input required minLength={12} type="password" value={password} onChange={(e) => setPassword(e.target.value)} /></label>
              {role === 'faculty' && (
                <>
                  <label>Faculty ID (optional — blank creates a new ID)<input value={facultyId} onChange={(e) => setFacultyId(e.target.value)} onBlur={(e) => setFacultyId(e.target.value.trim())} placeholder="Optional, e.g. FAC_99 (leave blank for new)" /></label>
                  <label>Cabin Location<input value={cabin} onChange={(e) => setCabin(e.target.value)} placeholder="e.g. Tech Block 304" /></label>
                </>
              )}
            </>
          )}
        </div>
        <button className="button button-primary" disabled={busy}>{busy ? 'Saving…' : 'Create Account'}</button>
      </form>

      <section className="section-block">
        <div className="section-title-row">
          <div>
            <p className="eyebrow">USER ACCOUNTS & DIRECTORY</p>
            <h2>
              Registered accounts ({qLower ? `${filteredUsers.length} of ${users.length}` : users.length})
            </h2>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            {selectedUserIds.length > 0 && (
              <button
                type="button"
                className="button button-outline"
                style={{ color: 'var(--error-text)', borderColor: 'var(--error-border)' }}
                disabled={busy}
                onClick={() => void deactivateSelected()}
              >
                Deactivate selected ({selectedUserIds.length})
              </button>
            )}
            <button className="text-button" onClick={() => void load()}>Refresh ↻</button>
          </div>
        </div>

        <div className="dashboard-search" style={{ marginBottom: 16 }}>
          <input
            type="search"
            aria-label="Search accounts, faculty, and students"
            placeholder="Search faculty, students, or accounts by name, email, register number, or role..."
            value={adminSearch}
            onChange={(e) => setAdminSearch(e.target.value)}
          />
          {adminSearch && (
            <button type="button" className="text-button" onClick={() => setAdminSearch('')}>
              Clear ✕
            </button>
          )}
        </div>

        {filteredUsers.length === 0 ? (
          <EmptyState
            icon="⌕"
            title={qLower ? 'No matching user accounts' : 'No registered accounts'}
            message={qLower ? `No accounts matched “${adminSearch.trim()}”.` : 'Provisioned accounts will appear here.'}
          />
        ) : (
          <div className="document-list">
            {(() => {
              const activeVisibleIds = filteredUsers
                .filter(({ user: u }) => u.is_active === true && u.id)
                .map(({ user: u }) => String(u.id));
              const allVisibleSelected = activeVisibleIds.length > 0 && activeVisibleIds.every((id) => selectedUserIds.includes(id));
              return (
                <div className="document-row" style={{ background: 'var(--bg-secondary)', padding: '8px 16px', justifyContent: 'space-between' }}>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, margin: 0, cursor: 'pointer', fontSize: 12 }}>
                    <input
                      type="checkbox"
                      style={{ width: 15, height: 15 }}
                      checked={allVisibleSelected}
                      disabled={activeVisibleIds.length === 0}
                      onChange={(e) => {
                        if (e.target.checked) {
                          setSelectedUserIds((prev) => Array.from(new Set([...prev, ...activeVisibleIds])));
                        } else {
                          setSelectedUserIds((prev) => prev.filter((id) => !activeVisibleIds.includes(id)));
                        }
                      }}
                    />
                    Select all active ({activeVisibleIds.length})
                  </label>
                  <span className="muted" style={{ fontSize: 11 }}>{selectedUserIds.length} selected</span>
                </div>
              );
            })()}
            {filteredUsers.map(({ user: u, linkedFac, linkedStu }) => {
              const uid = String(u.id || '');
              const isChecked = uid !== '' && selectedUserIds.includes(uid);
              const extraParts: string[] = [];
              if (linkedStu?.register_number) extraParts.push(`Reg: ${String(linkedStu.register_number)}`);
              if (linkedStu?.class_code && linkedStu.class_code !== '—') extraParts.push(`Class ${String(linkedStu.class_code)}`);
              if (linkedFac?.faculty_id) extraParts.push(String(linkedFac.faculty_id));
              if (linkedFac?.cabin) extraParts.push(`Cabin ${String(linkedFac.cabin)}`);
              return (
                <article className="document-row" key={uid}>
                  <input
                    type="checkbox"
                    aria-label={`Select ${recordTitle(u)}`}
                    style={{ width: 15, height: 15, flexShrink: 0, cursor: u.is_active ? 'pointer' : 'not-allowed' }}
                    checked={isChecked}
                    disabled={!u.is_active || !uid}
                    onChange={(e) => {
                      if (!uid) return;
                      setSelectedUserIds((prev) =>
                        e.target.checked ? [...prev, uid] : prev.filter((id) => id !== uid),
                      );
                    }}
                  />
                  <span className="document-icon">◉</span>
                  <div className="document-copy">
                    <h3>{recordTitle(u)} <span className="badge">{String(u.role)}</span></h3>
                    <p>
                      {String(u.email)}
                      {extraParts.length > 0 ? ` · ${extraParts.join(' · ')}` : ''}
                      {' · '}
                      {u.is_active ? 'Active' : 'Inactive'}
                    </p>
                  </div>
                  <div style={{ display: 'flex', gap: 8, flexShrink: 0 }}>
                    <button type="button" className="button button-outline" disabled={busy} onClick={() => void resetUserPassword(u)}>
                      Reset password
                    </button>
                    <button type="button" className="button button-outline" disabled={busy} onClick={() => void toggleUser(u)}>
                      {u.is_active ? 'Deactivate' : 'Activate'}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {qLower && (
          <>
            <div className="section-title-row" style={{ marginTop: 28 }}>
              <div>
                <p className="eyebrow">FACULTY DIRECTORY MATCHES</p>
                <h3>Faculty ({filteredFaculty.length})</h3>
              </div>
            </div>
            {filteredFaculty.length === 0 ? (
              <p className="muted" style={{ fontSize: 13 }}>No faculty profiles matched “{adminSearch.trim()}”.</p>
            ) : (
              <div className="document-list">
                {filteredFaculty.map((f) => (
                  <article className="document-row" key={String(f.id)}>
                    <span className="document-icon">◉</span>
                    <div className="document-copy">
                      <h3>
                        {String(f.full_name || 'Faculty')}{' '}
                        <span className="badge">{String(f.faculty_alias || f.faculty_id || 'faculty')}</span>
                      </h3>
                      <p>
                        {String(f.designation || 'Faculty')} · {String(f.email || 'No email')} · Cabin {String(f.cabin || '—')}
                      </p>
                    </div>
                  </article>
                ))}
              </div>
            )}

            <div className="section-title-row" style={{ marginTop: 28 }}>
              <div>
                <p className="eyebrow">STUDENT DIRECTORY MATCHES</p>
                <h3>Students ({filteredStudents.length})</h3>
              </div>
            </div>
            {filteredStudents.length === 0 ? (
              <p className="muted" style={{ fontSize: 13 }}>No student records matched “{adminSearch.trim()}”.</p>
            ) : (
              <div className="document-list">
                {filteredStudents.map((s) => (
                  <article className="document-row" key={String(s.id)}>
                    <span className="document-icon">🎓</span>
                    <div className="document-copy">
                      <h3>
                        {String(s.name || s.display_name || 'Student')}{' '}
                        <span className="badge">{String(s.register_number || s.student_id || '—')}</span>
                      </h3>
                      <p>
                        {String(s.email || '—')} · Class {String(s.class_code || '—')} · {s.batch ? `${String(s.batch)} Batch · ` : ''}{s.year_label ? String(s.year_label) : formatOrdinalYear(Number(s.year))}
                      </p>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </>
        )}
      </section>
    </>
  );
}

// --------------------------------------------------------------------
// UI HELPERS
// --------------------------------------------------------------------
function LoadingState({ label }: { label: string }) {
  return <div className="loading-card"><span className="spinner" />{label}</div>;
}

function InlineError({ message, retry }: { message: string; retry?: () => void }) {
  return (
    <div className="inline-error">
      <span className="error-symbol">!</span>
      <div>
        <b>We couldn’t load this information</b>
        <p>{message}</p>
        {retry && <button className="text-button" onClick={retry}>Try again ↻</button>}
      </div>
    </div>
  );
}

function EmptyState({ icon = '✳', title, message }: { icon?: string; title: string; message: string }) {
  return (
    <section className="empty-state">
      <span className="empty-icon">{icon}</span>
      <h2>{title}</h2>
      <p>{message}</p>
    </section>
  );
}

export default App;
