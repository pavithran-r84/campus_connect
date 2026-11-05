import { FormEvent, ReactNode, useCallback, useEffect, useState } from 'react';
import { Link, Navigate, NavLink, Route, Routes, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, ApiError, displayValue, PERIOD_SLOTS, RecordItem, recordsFrom, recordTitle, User } from './api';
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
          <div className="art-card art-small"><span className="avatar avatar-gold">CC</span><div><b>Campus community</b><small>Coming together</small></div></div>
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
    setBusy(true);
    setLocalError('');
    try {
      await onLogin(email, password);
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
          <p className="eyebrow">WELCOME BACK</p><h2>Sign in to your account</h2><p className="muted">Use your campus account to continue.</p>
          {displayError && <div className="alert alert-error" role="alert">{displayError}</div>}
          <label>Email address<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" placeholder="you@campus.edu" required /></label>
          <label>Password<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" placeholder="Enter your password" required /></label>
          <button className="button button-primary button-full" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'} <span aria-hidden="true">→</span></button>
          <p className="login-footnote">Your campus account keeps your information secure.</p>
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
      { label: 'Year-wise in-charges', to: '/app/year-in-charges', icon: '▤' },
      { label: 'Availability', to: '/app/availability', icon: '⏱' },
      { label: 'Procedures and documents management', to: '/app/manage-resources', icon: '✳' },
      { label: 'Search', to: '/app/search', icon: '⌕' },
    ];
  }
  // Admin
  return [
    { label: 'Overview', to: '/app', icon: '⌂', end: true },
    { label: 'Faculty and student data', to: '/app/admin-directory', icon: '◉' },
    { label: 'Procedures and documents management', to: '/app/manage-resources', icon: '✳' },
    { label: 'Timetable management', to: '/app/timetable', icon: '▦' },
    { label: 'Management', to: '/app/admin', icon: '⚙' },
    { label: 'Search', to: '/app/search', icon: '⌕' },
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
          <div className="sidebar-help">
            <span className="help-symbol">?</span>
            <span><b>Need assistance?</b><small>Search CSE records</small></span>
            <Link to="/app/search" aria-label="Open assistant">→</Link>
          </div>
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
                          {n.note ? <p style={{ margin: '2px 0', color: '#444' }}>"{String(n.note)}"</p> : null}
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
            <Route path="search" element={<SearchPage user={user} />} />

            {/* Faculty & HOD routes */}
            <Route path="timetable" element={<TimetableRouter user={user} />} />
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
            <Link to="/app/in-charges"><span className="quick-icon quick-gold">▤</span><span><b>Year coordinators & in-charges</b><small>Find assigned faculty coordinators</small></span><span className="quick-arrow">→</span></Link>
            <Link to="/app/procedures"><span className="quick-icon quick-olive">✳</span><span><b>Official procedures</b><small>Step-by-step guidance for certificates & leaves</small></span><span className="quick-arrow">→</span></Link>
          </>
        )}
        {user.role === 'faculty' && (
          <>
            <Link to="/app/timetable"><span className="quick-icon">▦</span><span><b>My weekly timetable</b><small>Check scheduled classes and mark availability</small></span><span className="quick-arrow">→</span></Link>
            <Link to="/app/profile"><span className="quick-icon quick-gold">◉</span><span><b>My profile & cabin</b><small>Update cabin, phone, and office hours</small></span><span className="quick-arrow">→</span></Link>
            <Link to="/app/documents"><span className="quick-icon quick-olive">▧</span><span><b>Download forms & documents</b><small>Access official departmental documents</small></span><span className="quick-arrow">→</span></Link>
          </>
        )}
        {(user.role === 'hod' || user.role === 'admin') && (
          <>
            <Link to="/app/staff-students"><span className="quick-icon">▦</span><span><b>Staff & students view</b><small>Breakdown by designation and academic year</small></span><span className="quick-arrow">→</span></Link>
            <Link to="/app/year-in-charges"><span className="quick-icon quick-gold">▤</span><span><b>Year coordinators</b><small>Assign year-wise coordinators (1st - 4th)</small></span><span className="quick-arrow">→</span></Link>
            <Link to="/app/manage-resources"><span className="quick-icon quick-olive">✳</span><span><b>Manage procedures & documents</b><small>Add, update, or publish official records</small></span><span className="quick-arrow">→</span></Link>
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
function StudentMyFacultyPage() {
  const [state, setState] = useState<LoadState<{ class_info: { year: number; section: string } | null; faculty: RecordItem[] }>>({
    loading: true,
    error: '',
    data: { class_info: null, faculty: [] },
  });

  const load = useCallback(async () => {
    setState((s) => ({ ...s, loading: true, error: '' }));
    try {
      const res = await api.get<{ class_info: { year: number; section: string } | null; faculty: RecordItem[] }>('/student/my-faculty');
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
          <b>Class: Year {class_info.year} · Section {class_info.section || 'General'}</b>
          <span className="badge">Published Timetable</span>
        </div>
      ) : (
        <div className="notice" role="status">
          Your student profile does not have an assigned academic year or section. Please contact your department advisor to link your class.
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

                {fac.is_hod ? (
                  <p className="muted" style={{ fontSize: 11, marginTop: 12 }}>
                    For appointments with the HOD, please submit an official request through the departmental office.
                  </p>
                ) : (
                  <>
                    <h4 style={{ margin: '14px 0 8px', fontSize: 13, borderTop: '1px solid #edf2ed', paddingTop: 10 }}>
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
                            <div key={idx} style={{ padding: '6px 8px', background: '#f8faf8', borderRadius: 6, fontSize: 11 }}>
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                <b>{String(slot.day)} · Period {String(slot.period)} ({String(slot.time)})</b>
                                <span className={isAvailable ? 'badge-open' : isBusy ? 'badge-busy' : 'badge-neutral'}>
                                  {String(slot.status)}
                                </span>
                              </div>
                              {slot.note ? <p style={{ margin: '3px 0 0', color: '#555' }}>Note: {String(slot.note)}</p> : null}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </>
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
// SECTION B4: FACULTY IN-CHARGES
// --------------------------------------------------------------------
function FacultyInChargesPage() {
  const [state, setState] = useState<LoadState<{ year_coordinators: RecordItem[]; other_in_charges: RecordItem[] }>>({
    loading: true,
    error: '',
    data: { year_coordinators: [], other_in_charges: [] },
  });

  const load = useCallback(async () => {
    setState((s) => ({ ...s, loading: true, error: '' }));
    try {
      const data = await api.get<{ year_coordinators: RecordItem[]; other_in_charges: RecordItem[] }>('/in-charges');
      setState({ loading: false, error: '', data });
    } catch (err) {
      setState({ loading: false, error: err instanceof Error ? err.message : 'Unable to load in-charges.', data: { year_coordinators: [], other_in_charges: [] } });
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const { year_coordinators, other_in_charges } = state.data;

  return (
    <>
      <PageHeading
        eyebrow="DEPARTMENT LEADERSHIP"
        title="Faculty In-Charges"
        description="Assigned year coordinators and departmental cell in-charges."
      />

      <section className="section-block">
        <div className="section-title-row">
          <div>
            <p className="eyebrow">YEAR COORDINATORS</p>
            <h2>Academic Year In-Charges (1st - 4th Year)</h2>
          </div>
          <span className="live-label">OFFICIAL</span>
        </div>

        {state.loading ? (
          <LoadingState label="Loading coordinators…" />
        ) : state.error ? (
          <InlineError message={state.error} retry={() => void load()} />
        ) : year_coordinators.length === 0 ? (
          <EmptyState icon="▤" title="No year coordinators assigned" message="The department head will assign coordinators for each year." />
        ) : (
          <div className="record-grid">
            {year_coordinators.map((c) => (
              <article className="record-card" key={String(c.id)}>
                <div className="record-card-top">
                  <span className="badge badge-gold">Year {String(c.year_scope)}</span>
                  <span className="record-avatar">{String(c.faculty_name).slice(0, 1).toUpperCase()}</span>
                </div>
                <h3>{String(c.faculty_name)}</h3>
                <p className="muted" style={{ fontSize: 12 }}>{String(c.name)}</p>
                <dl>
                  <div>
                    <dt>Cabin / Office</dt>
                    <dd>{String(c.cabin)}</dd>
                  </div>
                  <div>
                    <dt>Official Email</dt>
                    <dd>{c.email !== '—' ? <a href={`mailto:${c.email}`}>{String(c.email)}</a> : '—'}</dd>
                  </div>
                  <div>
                    <dt>Official Phone</dt>
                    <dd>{String(c.phone)}</dd>
                  </div>
                  <div>
                    <dt>Office Hours</dt>
                    <dd>{String(c.office_hours)}</dd>
                  </div>
                </dl>
              </article>
            ))}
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
            {other_in_charges.map((r) => (
              <article className="record-card" key={String(r.id)}>
                <h3>{String(r.name)}</h3>
                <p className="muted" style={{ fontSize: 12 }}>{String(r.description || 'Assigned departmental responsibility')}</p>
                <dl>
                  <div>
                    <dt>Responsible Faculty</dt>
                    <dd><b>{String(r.faculty_name)}</b></dd>
                  </div>
                  <div>
                    <dt>Cabin</dt>
                    <dd>{String(r.cabin)}</dd>
                  </div>
                  <div>
                    <dt>Official Email</dt>
                    <dd>{String(r.email)}</dd>
                  </div>
                </dl>
              </article>
            ))}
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

// FACULTY: "My timetable" (Weekly Mon-Sat 8 periods grid + Mark Availability)
function FacultyTimetablePage({ user: _user }: { user?: User }) {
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
      <PageHeading
        eyebrow="FACULTY WORKSPACE"
        title="My Timetable"
        description="Weekly schedule of your published classes and free periods. Click any free period to mark your reported availability."
      />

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
                            <span>{String(slot.class_name)}</span>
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
                            <span style={{ fontSize: 10, color: '#888' }}>FREE PERIOD</span>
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
                <div key={String(r.id)} style={{ padding: 10, background: '#f8faf8', borderRadius: 8, border: '1px solid #e5eee6' }}>
                  <b>{String(r.name)}</b>
                  <p className="muted" style={{ fontSize: 12, margin: '4px 0 0' }}>{String(r.description || 'Department responsibility')}</p>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </>
  );
}

// AVAILABILITY PAGE (Direct reporting for Faculty, or All Faculty for HOD)
function AvailabilityPage({ user }: { user: User }) {
  const isHodOrAdmin = user.role === 'hod' || user.role === 'admin';
  const [allFaculty, setAllFaculty] = useState<RecordItem[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.get<RecordItem[]>('/availability/all');
      setAllFaculty(data);
    } catch {
      // silent
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isHodOrAdmin) void load();
  }, [isHodOrAdmin, load]);

  if (!isHodOrAdmin) {
    // If regular faculty, redirect to their timetable to mark free period availability
    return <FacultyTimetablePage user={user} />;
  }

  return (
    <>
      <PageHeading
        eyebrow="FACULTY AVAILABILITY"
        title="Today's Reported Availability"
        description="Department-wide overview of reported status and notes from faculty members."
      />

      {loading ? (
        <LoadingState label="Loading reported availability…" />
      ) : allFaculty.length === 0 ? (
        <EmptyState icon="⏱" title="No faculty records found" message="Active faculty profiles will be shown here." />
      ) : (
        <div className="record-grid">
          {allFaculty.map((f) => {
            const updates = Array.isArray(f.updates) ? (f.updates as RecordItem[]) : [];
            return (
              <article className="record-card" key={String(f.id)}>
                <div className="record-card-top">
                  <span className="record-avatar">{String(f.full_name).slice(0, 1).toUpperCase()}</span>
                  <span className="badge">{String(f.cabin || 'Cabin —')}</span>
                </div>
                <h3>{String(f.full_name)}</h3>
                <p className="muted" style={{ fontSize: 12 }}>{String(f.designation || 'Faculty')}</p>

                <h4 style={{ margin: '14px 0 8px', fontSize: 13, borderTop: '1px solid #edf2ed', paddingTop: 10 }}>
                  Today's reported updates
                </h4>
                {updates.length === 0 ? (
                  <p className="muted" style={{ fontSize: 12 }}>No reported updates for today.</p>
                ) : (
                  <div style={{ display: 'grid', gap: 6 }}>
                    {updates.map((u, i) => (
                      <div key={i} style={{ padding: '6px 8px', background: '#f8faf8', borderRadius: 6, fontSize: 11 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <b>Period {String(u.period_number || 'Free')}</b>
                          <span className={u.status === 'Open' || u.status === 'open' ? 'badge-open' : 'badge-busy'}>
                            {String(u.status)}
                          </span>
                        </div>
                        {u.note || u.message ? <p style={{ margin: '3px 0 0', color: '#555' }}>"{String(u.note || u.message)}"</p> : null}
                      </div>
                    ))}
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
// SECTION D2: HOD OVERALL VIEW (STAFF & STUDENTS)
// --------------------------------------------------------------------
function HodStaffStudentsPage() {
  const [data, setData] = useState<{
    staff_total: number;
    staff_by_designation: Record<string, number>;
    students_total: number;
    students_by_year: Record<string, number>;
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
          <h2>Students by Academic Year</h2>
          <dl>
            <div><dt>1st Year (Freshmen)</dt><dd><b>{data.students_by_year['1'] || 0}</b> students</dd></div>
            <div><dt>2nd Year (Sophomores)</dt><dd><b>{data.students_by_year['2'] || 0}</b> students</dd></div>
            <div><dt>3rd Year (Juniors)</dt><dd><b>{data.students_by_year['3'] || 0}</b> students</dd></div>
            <div><dt>4th Year (Seniors)</dt><dd><b>{data.students_by_year['4'] || 0}</b> students</dd></div>
          </dl>

          {Object.keys(data.students_by_section).length > 0 && (
            <>
              <h2 style={{ marginTop: 20 }}>Section Breakdown</h2>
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
// SECTION D3: HOD YEAR-WISE IN-CHARGES
// --------------------------------------------------------------------
function HodYearInChargesPage() {
  const [inCharges, setInCharges] = useState<{ year_coordinators: RecordItem[]; other_in_charges: RecordItem[] }>({
    year_coordinators: [],
    other_in_charges: [],
  });
  const [facultyList, setFacultyList] = useState<RecordItem[]>([]);
  const [assigningYear, setAssigningYear] = useState<number | null>(null);
  const [selectedFacultyId, setSelectedFacultyId] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    try {
      const [ic, fac] = await Promise.all([
        api.get<{ year_coordinators: RecordItem[]; other_in_charges: RecordItem[] }>('/in-charges'),
        api.get<RecordItem[]>('/faculty'),
      ]);
      setInCharges(ic);
      setFacultyList(recordsFrom(fac));
    } catch {
      // silent
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const saveAssignment = async (e: FormEvent) => {
    e.preventDefault();
    if (!assigningYear || !selectedFacultyId) return;
    setBusy(true);
    setNotice('');
    try {
      await api.post('/hod/assign-year-coordinator', {
        year_scope: assigningYear,
        faculty_id: selectedFacultyId,
      });
      setNotice(`Assigned Year ${assigningYear} Coordinator.`);
      setAssigningYear(null);
      setSelectedFacultyId('');
      await load();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Unable to assign coordinator.');
    } finally {
      setBusy(false);
    }
  };

  const years = [1, 2, 3, 4];

  return (
    <>
      <PageHeading
        eyebrow="DEPARTMENT ADMINISTRATION"
        title="Year-Wise In-Charges"
        description="See and assign which faculty member coordinates each year (1st, 2nd, 3rd, 4th). Exactly one coordinator per year."
      />

      {notice && <div className="notice" role="status">{notice}</div>}

      {assigningYear && (
        <form className="upload-panel" onSubmit={saveAssignment} style={{ marginBottom: 20 }}>
          <div className="section-title-row">
            <div>
              <p className="eyebrow">ASSIGN COORDINATOR</p>
              <h3>Assign Coordinator for Academic Year {assigningYear}</h3>
            </div>
            <button type="button" className="text-button" onClick={() => setAssigningYear(null)}>Cancel ✕</button>
          </div>

          <label>
            Select Faculty Member
            <select
              required
              value={selectedFacultyId}
              onChange={(e) => setSelectedFacultyId(e.target.value)}
              style={{ width: '100%', marginTop: 6 }}
            >
              <option value="">Choose active faculty...</option>
              {facultyList.map((f) => (
                <option key={String(f.id)} value={String(f.id)}>
                  {String(f.full_name)} ({String(f.designation || 'Faculty')}) · Cabin {String(f.cabin || '—')}
                </option>
              ))}
            </select>
          </label>

          <button className="button button-primary" disabled={busy || !selectedFacultyId} style={{ marginTop: 12 }}>
            {busy ? 'Assigning…' : `Confirm Year ${assigningYear} Coordinator`}
          </button>
        </form>
      )}

      <div className="record-grid">
        {years.map((y) => {
          const coord = inCharges.year_coordinators.find((c) => Number(c.year_scope) === y);
          return (
            <article className="record-card" key={y}>
              <div className="record-card-top">
                <span className="badge badge-gold">Year {y} Coordinator</span>
                <span className="record-avatar">{coord ? String(coord.faculty_name).slice(0, 1).toUpperCase() : '?'}</span>
              </div>
              <h3>{coord ? String(coord.faculty_name) : 'Unassigned'}</h3>
              <p className="muted" style={{ fontSize: 12 }}>{coord ? String(coord.name) : `Coordinates Year ${y} operations`}</p>

              <dl>
                <div><dt>Cabin</dt><dd>{coord ? String(coord.cabin) : '—'}</dd></div>
                <div><dt>Email</dt><dd>{coord ? String(coord.email) : '—'}</dd></div>
                <div><dt>Office hours</dt><dd>{coord ? String(coord.office_hours) : '—'}</dd></div>
              </dl>

              <button
                className="button button-outline"
                style={{ width: '100%', marginTop: 12 }}
                onClick={() => {
                  setAssigningYear(y);
                  setSelectedFacultyId(coord?.faculty_id ? String(coord.faculty_id) : '');
                }}
              >
                {coord ? 'Change Coordinator' : 'Assign Coordinator'} ↗
              </button>
            </article>
          );
        })}
      </div>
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

  const load = useCallback(async () => {
    try {
      const fac = await api.get<RecordItem[]>('/faculty');
      setFaculty(recordsFrom(fac));
    } catch {
      // silent
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  return (
    <>
      <PageHeading
        eyebrow="ADMINISTRATION DIRECTORY"
        title="Faculty & Student Data"
        description="View registered faculty and student academic mappings in the department."
        action={
          <Link to="/app/admin" className="button button-primary">+ Add New User Account ↗</Link>
        }
      />

      <div style={{ display: 'flex', gap: 10, marginBottom: 16 }}>
        <button
          className={`button ${tab === 'faculty' ? 'button-primary' : 'button-outline'}`}
          onClick={() => setTab('faculty')}
        >
          Faculty Directory ({faculty.length})
        </button>
      </div>

      <div className="record-grid">
        {faculty.map((f) => (
          <article className="record-card" key={String(f.id)}>
            <div className="record-card-top">
              <span className="record-avatar">{String(f.full_name).slice(0, 1).toUpperCase()}</span>
              <span className="badge">{String(f.faculty_id)}</span>
            </div>
            <h3>{String(f.full_name)}</h3>
            <p className="muted" style={{ fontSize: 12 }}>{String(f.designation || 'Faculty')}</p>
            <dl>
              <div><dt>Cabin</dt><dd>{String(f.cabin || '—')}</dd></div>
              <div><dt>Email</dt><dd>{String(f.email || '—')}</dd></div>
              <div><dt>Phone</dt><dd>{String(f.phone || '—')}</dd></div>
              <div><dt>Office hours</dt><dd>{String(f.office_hours || '—')}</dd></div>
            </dl>
          </article>
        ))}
      </div>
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

  const editEntry = (index: number, key: string, value: string) => {
    setEntries((current) => current.map((e, i) => (i === index ? { ...e, [key]: value } : e)));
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
                    {Object.keys(entries[0]).map((key) => <th key={key}>{key.replace(/_/g, ' ')}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {entries.map((entry, index) => (
                    <tr key={String(entry.id ?? index)}>
                      {Object.entries(entry).map(([key, value]) => (
                        <td key={key}>
                          {canPublish && typeof value !== 'object' && key !== 'faculty_name' ? (
                            <input
                              aria-label={`${key} row ${index + 1}`}
                              value={String(value ?? '')}
                              onChange={(e) => editEntry(index, key, e.target.value)}
                            />
                          ) : (
                            displayValue(value)
                          )}
                        </td>
                      ))}
                    </tr>
                  ))}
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
// SECTION F: SEARCH PAGE (Available to all roles)
// --------------------------------------------------------------------
function SearchPage({ user }: { user: User }) {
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
        description="Search verified departmental records or ask a grounded question."
      />

      <div className="discovery-grid">
        <section className="discovery-panel">
          <p className="eyebrow">DEPARTMENT SEARCH</p>
          <h2>Find the right information</h2>
          <p className="muted">
            {user.role === 'student' && 'Search faculty by name, subject, or cabin; in-charges; procedures; and official documents.'}
            {user.role === 'faculty' && 'Search other faculty, students (by roll number, name), documents, and procedures.'}
            {(user.role === 'hod' || user.role === 'admin') && 'Search all faculty, students, in-charges, procedures, documents, and schedules.'}
          </p>

          <form className="search-form" onSubmit={search}>
            <input
              aria-label="Search departmental information"
              placeholder="Search faculty, subject, in-charge, procedure..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <button className="button button-primary" disabled={!query.trim()}>Search <span>⌕</span></button>
          </form>

          {results.loading && <LoadingState label="Searching CSE information…" />}
          {results.error && <InlineError message={results.error} />}
          {submitted && !results.loading && !results.error && results.data.length === 0 && (
            <EmptyState title="No verified matches found" message={`No results found for “${submitted}”. Try a different search.`} />
          )}

          {results.data.length > 0 && (
            <div className="search-results">
              <p className="eyebrow">{results.data.length} RESULT{results.data.length === 1 ? '' : 'S'}</p>
              {results.data.map((r, i) => (
                <article key={String(r.id ?? i)}>
                  <span className="quick-icon">⌕</span>
                  <div>
                    <p className="eyebrow">{String(r.type ?? 'Record')}</p>
                    <h3>{recordTitle(r)}</h3>
                    <p>{String(r.detail ?? '')}</p>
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
              placeholder="Who is the 3rd year coordinator? Where can I submit a leave letter?"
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
    </>
  );
}

// --------------------------------------------------------------------
// SECTION E2: ADMIN PAGE (USER ACCOUNTS)
// --------------------------------------------------------------------
function AdminPage() {
  const [users, setUsers] = useState<RecordItem[]>([]);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<User['role']>('student');
  const [facultyId, setFacultyId] = useState('');
  const [studentId, setStudentId] = useState('');
  const [section, setSection] = useState('');
  const [year, setYear] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    try {
      const data = await api.get<RecordItem[]>('/users');
      setUsers(recordsFrom(data));
    } catch {
      // silent
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const createUser = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setNotice('');
    try {
      const { data: authUser, error: authErr } = await supabase.auth.signUp({
        email: email.trim().toLowerCase(),
        password,
        options: {
          data: {
            role,
            display_name: name.trim(),
          },
        },
      });

      if (authErr) throw new ApiError(authErr.message, 400);
      const newUserId = authUser.user?.id;

      if (newUserId) {
        if (role === 'faculty' && facultyId.trim()) {
          await supabase
            .from('faculty_profiles')
            .update({ user_id: newUserId })
            .ilike('faculty_id', facultyId.trim());
        }
        if (role === 'student') {
          await supabase.from('student_profiles').insert({
            user_id: newUserId,
            student_id: studentId.trim() || null,
            section: section.trim() || null,
            year: year ? Number(year) : null,
          });
        }
      }

      setNotice('User account created.');
      setName(''); setEmail(''); setPassword(''); setFacultyId(''); setStudentId(''); setSection(''); setYear('');
      await load();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Unable to create account.');
    } finally {
      setBusy(false);
    }
  };

  const toggleUser = async (record: RecordItem) => {
    if (!record.id) return;
    const active = record.is_active !== true;
    if (!active && !window.confirm(`Deactivate ${recordTitle(record)}?`)) return;
    setBusy(true);
    try {
      await api.patch(`/users/${record.id}/active?active=${active}`, {});
      setNotice(`Account ${active ? 'activated' : 'deactivated'}.`);
      await load();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Unable to update user.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeading
        eyebrow="CSE ADMINISTRATION"
        title="Authorized Accounts"
        description="Provision authorized users and assign departmental roles."
      />

      {notice && <div className="notice" role="status">{notice}</div>}

      <form className="upload-panel" onSubmit={createUser}>
        <div>
          <p className="eyebrow">CREATE ACCOUNT</p>
          <h2>Add an authorized user</h2>
        </div>
        <div className="form-grid">
          <label>Full name<input required maxLength={160} value={name} onChange={(e) => setName(e.target.value)} /></label>
          <label>Email<input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
          <label>Temporary password (12+ characters)<input required minLength={12} type="password" value={password} onChange={(e) => setPassword(e.target.value)} /></label>
          <label>
            Role
            <select value={role} onChange={(e) => setRole(e.target.value as User['role'])}>
              <option value="student">Student</option>
              <option value="faculty">Faculty</option>
              <option value="hod">HOD / Department Head</option>
              <option value="admin">Administrator</option>
            </select>
          </label>
          {role === 'faculty' && <label>Existing Faculty ID<input required value={facultyId} onChange={(e) => setFacultyId(e.target.value)} /></label>}
          {role === 'student' && (
            <>
              <label>Student ID (Roll Number)<input value={studentId} onChange={(e) => setStudentId(e.target.value)} /></label>
              <label>Academic Year (1-4)<input type="number" min={1} max={4} value={year} onChange={(e) => setYear(e.target.value)} /></label>
              <label>Section<input value={section} onChange={(e) => setSection(e.target.value)} placeholder="e.g. A" /></label>
            </>
          )}
        </div>
        <button className="button button-primary" disabled={busy}>{busy ? 'Saving…' : 'Create Account'}</button>
      </form>

      <section className="section-block">
        <div className="section-title-row">
          <div><p className="eyebrow">USER ACCOUNTS</p><h2>Registered accounts ({users.length})</h2></div>
          <button className="text-button" onClick={() => void load()}>Refresh ↻</button>
        </div>

        <div className="document-list">
          {users.map((u) => (
            <article className="document-row" key={String(u.id)}>
              <span className="document-icon">◉</span>
              <div className="document-copy">
                <h3>{recordTitle(u)} <span className="badge">{String(u.role)}</span></h3>
                <p>{String(u.email)} · {u.is_active ? 'Active' : 'Inactive'}</p>
              </div>
              <button className="button button-outline" onClick={() => void toggleUser(u)}>
                {u.is_active ? 'Deactivate' : 'Activate'}
              </button>
            </article>
          ))}
        </div>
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
