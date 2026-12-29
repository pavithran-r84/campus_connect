import { FormEvent, KeyboardEvent, ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { Link, Navigate, NavLink, Route, Routes, useParams, useSearchParams } from 'react-router-dom';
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
import { getPeriodSlot, PERIOD_SLOTS, SCHEDULE_DAYS } from './scheduleConfig';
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
  const [showPassword, setShowPassword] = useState(false);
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
          <label>
            Password
            <div className="password-input-wrap">
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                placeholder="Enter your password"
                required
              />
              <button
                type="button"
                className="password-toggle-btn"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                aria-pressed={showPassword}
                onClick={() => setShowPassword((prev) => !prev)}
              >
                {showPassword ? 'Hide' : 'Show'}
              </button>
            </div>
          </label>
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
      { label: 'Faculty availability', to: '/app/faculty-availability', icon: '⏱' },
      { label: 'Documents', to: '/app/documents', icon: '▧' },
      { label: 'Procedures', to: '/app/procedures', icon: '✳' },
      { label: 'Profile', to: '/app/profile', icon: '◉' },
    ];
  }
  if (role === 'faculty') {
    return [
      { label: 'Overview', to: '/app', icon: '⌂', end: true },
      { label: 'My timetable', to: '/app/timetable', icon: '▦' },
      { label: 'Profile and responsibilities', to: '/app/profile', icon: '◉' },
      { label: 'Class coordinator', to: '/app/my-class', icon: '▤' },
      { label: 'Availability', to: '/app/availability', icon: '⏱' },
      { label: 'Procedures', to: '/app/procedures', icon: '✳' },
      { label: 'Documents', to: '/app/documents', icon: '▧' },
    ];
  }
  if (role === 'hod') {
    return [
      { label: 'Overview', to: '/app', icon: '⌂', end: true },
      { label: 'Profile and own timetable', to: '/app/profile', icon: '◉' },
      { label: 'Overall view', to: '/app/staff-students', icon: '▦' },
      { label: 'Faculty in-charges', to: '/app/year-in-charges', icon: '▤' },
      { label: 'Class coordinator details', to: '/app/class-coordinators', icon: '▤' },
      { label: 'Availability', to: '/app/availability', icon: '⏱' },
      { label: 'Procedures and documents management', to: '/app/manage-resources', icon: '✳' },
    ];
  }
  // Admin
  return [
    { label: 'Overview', to: '/app', icon: '⌂', end: true },
    { label: 'Faculty and student data', to: '/app/admin-directory', icon: '◉' },
    { label: 'Faculty in-charges', to: '/app/year-in-charges', icon: '▤' },
    { label: 'Class coordinator details', to: '/app/class-coordinators', icon: '▤' },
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

    // Listen to availability, documents, and procedures changes in realtime
    const channel = supabase
      .channel('public:student_notifications')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'availability_updates' }, () => {
        void fetchNotifications();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'documents' }, () => {
        void fetchNotifications();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'procedures' }, () => {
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

  const dismissNotification = async (id: string) => {
    setNotifications((prev) => prev.filter((item) => String(item.id) !== id));
    try {
      await api.post('/student/notifications/dismiss', { id });
    } catch {
      // keep dismissed in UI even if network call fails temporarily
    }
  };

  const clearNotifications = async () => {
    const ids = notifications.map((item) => String(item.id)).filter(Boolean);
    setNotifications([]);
    setUnreadCount(0);
    if (ids.length === 0) return;
    try {
      await api.post('/student/notifications/dismiss', { ids });
    } catch {
      // silent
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
          {user.role === 'student' && (
            <div className="sidebar-help">
              <span className="help-symbol">?</span>
              <span><b>Need assistance?</b><small>Ask Campus Assistant</small></span>
              <Link to="/app?assistant=1" aria-label="Open assistant">→</Link>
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
                  aria-label="Notifications"
                >
                  <span>🔔</span>
                  {unreadCount > 0 && <span className="notification-badge">{unreadCount}</span>}
                </button>
                {showNotifications && (
                  <div className="notification-popover" role="region" aria-label="Notifications list">
                    <div className="section-title-row" style={{ marginBottom: 8 }}>
                      <p className="eyebrow" style={{ margin: 0 }}>NOTIFICATIONS &amp; UPDATES</p>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        {notifications.length > 0 && (
                          <button
                            type="button"
                            className="text-button"
                            style={{ fontSize: 11 }}
                            onClick={() => void clearNotifications()}
                          >
                            Clear all
                          </button>
                        )}
                        <button type="button" className="text-button" aria-label="Close notifications" onClick={() => setShowNotifications(false)}>✕</button>
                      </div>
                    </div>
                    {notifications.length === 0 ? (
                      <p className="muted" style={{ fontSize: 12, margin: '8px 0' }}>No recent updates.</p>
                    ) : (
                      notifications.map((n) => {
                        const nType = String(n.type || 'faculty_availability');
                        const itemBody = (
                          <>
                            {nType === 'hod_availability' ? (
                              <>
                                <b>{String(n.faculty_name || 'Head of Department')}</b> <span className="muted">(HOD)</span> marked <em>{String(n.status)}</em>.
                              </>
                            ) : nType === 'document' ? (
                              <>
                                <b>New form / document:</b> {String(n.title || 'Document')}
                                {n.category ? <span className="muted"> ({String(n.category)})</span> : null}
                              </>
                            ) : nType === 'procedure' ? (
                              <>
                                <b>New procedure:</b> {String(n.title || 'Procedure')}
                                {n.category ? <span className="muted"> ({String(n.category)})</span> : null}
                              </>
                            ) : (
                              <>
                                <b>{String(n.faculty_name)}</b> marked <em>{String(n.status)}</em> for {String(n.period_text)}.
                              </>
                            )}
                            {n.note ? <p style={{ margin: '2px 0', color: 'var(--text-secondary)' }}>&ldquo;{String(n.note)}&rdquo;</p> : null}
                            <small style={{ display: 'block', marginTop: 2 }}>{new Date(String(n.created_at)).toLocaleString()}</small>
                          </>
                        );
                        return (
                          <div
                            key={String(n.id)}
                            className={`notification-item ${n.is_unread ? 'unread' : ''}`}
                            style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 }}
                          >
                            <div style={{ flex: 1, minWidth: 0 }}>
                              {n.link ? (
                                <Link
                                  to={String(n.link)}
                                  onClick={() => setShowNotifications(false)}
                                  style={{ color: 'inherit', textDecoration: 'none', display: 'block' }}
                                >
                                  {itemBody}
                                </Link>
                              ) : (
                                itemBody
                              )}
                            </div>
                            <button
                              type="button"
                              className="text-button"
                              aria-label="Remove notification"
                              title="Remove notification"
                              style={{ padding: '2px 4px', fontSize: 12, lineHeight: 1 }}
                              onClick={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                void dismissNotification(String(n.id));
                              }}
                            >
                              ✕
                            </button>
                          </div>
                        );
                      })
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
            <Route path="faculty-availability" element={user.role === 'student' ? <StudentFacultyAvailabilityPage /> : <Navigate to="/app" replace />} />

            {/* Common resources */}
            <Route path="documents" element={<DocumentsPage user={user} />} />
            <Route path="procedures" element={<ProceduresPage />} />
            <Route path="search" element={user.role !== 'admin' && user.role !== 'hod' ? <SearchPage user={user} /> : <Navigate to="/app" replace />} />

            {/* Faculty & HOD routes */}
            <Route path="timetable" element={user.role !== 'student' ? <TimetableRouter user={user} /> : <Navigate to="/app" replace />} />
            <Route path="timetable/:id" element={<TimetableReview user={user} />} />
            <Route
              path="profile"
              element={
                user.role === 'student'
                  ? <StudentProfilePage user={user} />
                  : user.role === 'faculty' || user.role === 'hod'
                    ? <FacultyProfilePage user={user} />
                    : <Navigate to="/app" replace />
              }
            />
            <Route path="availability" element={<AvailabilityPage user={user} />} />
            <Route path="my-class" element={user.role === 'faculty' ? <FacultyClassCoordinatorPage /> : <Navigate to="/app" replace />} />

            {/* HOD & Admin routes */}
            <Route path="staff-students" element={user.role === 'hod' || user.role === 'admin' ? <HodStaffStudentsPage /> : <Navigate to="/app" replace />} />
            <Route path="year-in-charges" element={user.role === 'hod' || user.role === 'admin' ? <HodYearInChargesPage /> : <Navigate to="/app" replace />} />
            <Route path="class-coordinators" element={user.role === 'hod' || user.role === 'admin' ? <ClassCoordinatorDetailsPage /> : <Navigate to="/app" replace />} />
            <Route path="manage-resources" element={user.role === 'hod' || user.role === 'admin' ? <ManageResourcesPage /> : <Navigate to="/app" replace />} />
            <Route path="admin-directory" element={user.role === 'admin' ? <AdminDirectoryPage /> : <Navigate to="/app" replace />} />
            <Route path="admin" element={user.role === 'admin' ? <AdminPage currentUserId={user.id} /> : <Navigate to="/app" replace />} />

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
// FLOATING CAMPUS ASSISTANT CHATBOT (Overview Page Only: Student Login)
// --------------------------------------------------------------------
function CampusAssistantWidget({
  user,
  open,
  onOpenChange,
  onOpenProcedure,
}: {
  user?: User;
  open: boolean;
  onOpenChange: (next: boolean) => void;
  onOpenProcedure?: (proc: RecordItem) => void;
}) {
  type ChatMessage = {
    id: string;
    role: 'assistant' | 'user';
    text: string;
    sources?: RecordItem[];
    error?: boolean;
  };

  const displayName = (user?.display_name || '').trim();
  const greetingPrefix = displayName ? `Hi ${displayName}! ` : 'Hi! ';
  const welcomeMessage: ChatMessage = {
    id: 'welcome',
    role: 'assistant',
    text: `${greetingPrefix}How can I help you today? Ask me about CSE procedures, downloadable forms, faculty cabins, availability, or your class & batch coordinators.`,
  };

  const [question, setQuestion] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>([welcomeMessage]);
  const [chatBusy, setChatBusy] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (open) {
      messagesEndRef.current?.scrollIntoView?.({ behavior: 'smooth' });
    }
  }, [open, messages, chatBusy]);

  const sendChatMessage = async (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed || chatBusy) return;

    const userMsg: ChatMessage = {
      id: `user-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      role: 'user',
      text: trimmed,
    };

    setMessages((prev) => [...prev, userMsg]);
    setQuestion('');
    setChatBusy(true);

    try {
      const res = await api.post<Record<string, unknown>>('/chat', {
        question: trimmed,
      });
      const answerText = typeof res.answer === 'string' ? res.answer : 'No direct answer available.';
      const msgSources = recordsFrom(res.sources);
      setMessages((prev) => [
        ...prev,
        {
          id: `assistant-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          role: 'assistant',
          text: answerText,
          sources: msgSources,
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `error-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          role: 'assistant',
          text: err instanceof Error ? err.message : 'Assistant unavailable.',
          error: true,
        },
      ]);
    } finally {
      setChatBusy(false);
    }
  };

  const ask = async (e: FormEvent) => {
    e.preventDefault();
    await sendChatMessage(question);
  };

  const handleChatKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void sendChatMessage(question);
    }
  };

  if (!open) {
    return (
      <button
        type="button"
        className="chat-fab-btn"
        aria-label="Campus Assistant"
        title="Campus Assistant"
        onClick={() => onOpenChange(true)}
      >
        <span aria-hidden="true">✳</span> Ask
      </button>
    );
  }

  return (
    <section
      className="chat-floating-window"
      role="dialog"
      aria-label="Campus Assistant Chat"
    >
      <header className="chat-window-header">
        <div className="chat-window-header-left">
          <span className="chat-window-badge" aria-hidden="true">✳</span>
          <div>
            <h2 className="chat-window-title">Campus Assistant</h2>
            <div className="chat-window-status">
              <span className="status-dot" /> Verified CSE records
            </div>
          </div>
        </div>
        <div className="chat-header-actions">
          {messages.length > 1 && (
            <button
              type="button"
              className="chat-header-btn"
              onClick={() => setMessages([welcomeMessage])}
            >
              Clear
            </button>
          )}
          <button
            type="button"
            className="chat-header-btn"
            aria-label="Close Campus Assistant"
            onClick={() => onOpenChange(false)}
          >
            ✕
          </button>
        </div>
      </header>

      <div className="chat-messages">
        {messages.map((m) => (
          <div key={m.id} className={`chat-bubble-row ${m.role}`}>
            <div className={`chat-bubble ${m.role}${m.error ? ' error' : ''}`}>
              <p style={{ margin: 0 }}>{m.text}</p>
              {m.sources && m.sources.length > 0 && (
                <div className="assistant-sources">
                  <b>Sources consulted:</b>
                  {m.sources.map((s, idx) => (
                    <div key={idx} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
                      <span>• {String(s.title)}</span>
                      {s.type === 'procedure' && onOpenProcedure && (
                        <button
                          type="button"
                          className="text-button"
                          style={{ fontSize: 11, padding: 0 }}
                          onClick={() => onOpenProcedure({ ...s, title: s.raw_title || s.title })}
                        >
                          View Details →
                        </button>
                      )}
                      {s.type === 'document' && s.storage_path ? (
                        <>
                          <button
                            type="button"
                            className="text-button"
                            style={{ fontSize: 11, padding: 0 }}
                            onClick={() =>
                              void api.openDocument(
                                String(s.storage_path),
                                String(s.original_filename || s.title || 'document.pdf'),
                                typeof s.mime_type === 'string' ? s.mime_type : undefined,
                              )
                            }
                          >
                            View ↗
                          </button>
                          <button
                            type="button"
                            className="text-button"
                            style={{ fontSize: 11, padding: 0 }}
                            onClick={() =>
                              void api.downloadDocument(
                                String(s.storage_path),
                                String(s.original_filename || s.title || 'document.pdf'),
                                typeof s.mime_type === 'string' ? s.mime_type : undefined,
                              )
                            }
                          >
                            Download ↓
                          </button>
                        </>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ))}

        {messages.length === 1 && !chatBusy && (
          <div className="chat-quick-prompts">
            {[
              'Who is my class coordinator?',
              'Bonafide procedure details',
              'What forms are available?',
            ].map((sample) => (
              <button
                key={sample}
                type="button"
                className="chat-quick-chip"
                onClick={() => void sendChatMessage(sample)}
              >
                {sample}
              </button>
            ))}
          </div>
        )}

        {chatBusy && (
          <div className="chat-bubble-row assistant">
            <div className="chat-bubble assistant">
              <span className="muted">Thinking…</span>
            </div>
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      <form className="chat-input-bar" onSubmit={ask}>
        <textarea
          id="question"
          rows={1}
          aria-label="Ask Campus Assistant"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={handleChatKeyDown}
          placeholder="Ask about faculty, cabins, procedures..."
          required
        />
        <button
          type="submit"
          className="button button-primary"
          disabled={chatBusy || !question.trim()}
        >
          Send <span>→</span>
        </button>
      </form>
    </section>
  );
}

// --------------------------------------------------------------------
// SECTION A: OVERVIEW PAGE (All roles)
// --------------------------------------------------------------------
function OverviewPage({ user }: { user: User }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const [searchQuery, setSearchQuery] = useState('');
  const [submittedQuery, setSubmittedQuery] = useState('');
  const [searchResults, setSearchResults] = useState<LoadState<RecordItem[]>>({ loading: false, error: '', data: [] });
  const [searchPanelOpen, setSearchPanelOpen] = useState(false);
  const [searchCategory, setSearchCategory] = useState<'all' | 'faculty' | 'procedure' | 'document' | 'student'>('all');
  const [activeResultIndex, setActiveResultIndex] = useState(-1);
  const [selectedProcedure, setSelectedProcedure] = useState<RecordItem | null>(null);
  const {
    selectedFaculty,
    setSelectedFaculty,
    loadingFaculty,
    facultyError,
    openFacultyProfile,
  } = useFacultyProfileModal(user.role === 'faculty');
  const searchSeqRef = useRef(0);
  const debounceTimerRef = useRef<number | null>(null);

  const [chatOpen, setChatOpen] = useState(() => user.role === 'student' && searchParams.get('assistant') === '1');
  const [counts, setCounts] = useState<{
    active_faculty: number;
    active_students: number;
    student_class_code?: string | null;
    active_procedures: number;
    active_documents: number;
  } | null>(null);
  const [error, setError] = useState('');

  const canUseOverviewSearch = user.role === 'student' || user.role === 'faculty';

  const executeSearch = useCallback(async (rawQuery: string) => {
    const trimmed = rawQuery.trim();
    if (!trimmed) {
      searchSeqRef.current += 1;
      setSubmittedQuery('');
      setSearchPanelOpen(false);
      setSearchResults({ loading: false, error: '', data: [] });
      setActiveResultIndex(-1);
      return;
    }

    const reqId = ++searchSeqRef.current;
    setSubmittedQuery(trimmed);
    setSearchPanelOpen(true);
    setSearchResults((prev) => ({ ...prev, loading: true, error: '' }));

    try {
      const val = await api.get<unknown>(`/search?q=${encodeURIComponent(trimmed)}`);
      if (reqId !== searchSeqRef.current) return;
      setSearchResults({ loading: false, error: '', data: recordsFrom(val) });
      setActiveResultIndex(-1);
    } catch (err) {
      if (reqId !== searchSeqRef.current) return;
      setSearchResults({
        loading: false,
        error: err instanceof Error ? err.message : 'Search failed.',
        data: [],
      });
    }
  }, []);

  useEffect(() => {
    if (!canUseOverviewSearch) return;
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }

    const trimmed = searchQuery.trim();
    if (!trimmed) {
      searchSeqRef.current += 1;
      setSubmittedQuery('');
      setSearchResults({ loading: false, error: '', data: [] });
      setSearchCategory('all');
      setActiveResultIndex(-1);
      return;
    }

    if (trimmed.length >= 2) {
      debounceTimerRef.current = window.setTimeout(() => {
        debounceTimerRef.current = null;
        void executeSearch(trimmed);
      }, 220);
    }

    return () => {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
    };
  }, [canUseOverviewSearch, searchQuery, executeSearch]);

  const clearOverviewSearch = useCallback(() => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    searchSeqRef.current += 1;
    setSearchQuery('');
    setSubmittedQuery('');
    setSearchPanelOpen(false);
    setSearchCategory('all');
    setActiveResultIndex(-1);
    setSearchResults({ loading: false, error: '', data: [] });
  }, []);

  const handleSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    void executeSearch(searchQuery);
  };

  const searchCountByType = {
    all: searchResults.data.length,
    faculty: searchResults.data.filter((r) => r.type === 'faculty').length,
    procedure: searchResults.data.filter((r) => r.type === 'procedure').length,
    document: searchResults.data.filter((r) => r.type === 'document').length,
    student: searchResults.data.filter((r) => r.type === 'student').length,
  };

  const filteredSearchResults =
    searchCategory === 'all'
      ? searchResults.data
      : searchResults.data.filter((r) => r.type === searchCategory);

  const triggerSearchResultAction = (r: RecordItem) => {
    if (r.type === 'faculty') {
      void openFacultyProfile(String(r.faculty_id || r.id));
    } else if (r.type === 'procedure') {
      setSelectedProcedure(r);
    } else if (r.type === 'document' && r.storage_path) {
      void api.downloadDocument(
        String(r.storage_path),
        String(r.original_filename || r.title || 'document.pdf'),
        typeof r.mime_type === 'string' ? r.mime_type : undefined,
      );
    }
  };

  const handleSearchKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' && filteredSearchResults.length > 0) {
      e.preventDefault();
      setSearchPanelOpen(true);
      setActiveResultIndex((idx) => (idx + 1) % filteredSearchResults.length);
    } else if (e.key === 'ArrowUp' && filteredSearchResults.length > 0) {
      e.preventDefault();
      setSearchPanelOpen(true);
      setActiveResultIndex((idx) => (idx <= 0 ? filteredSearchResults.length - 1 : idx - 1));
    } else if (e.key === 'Escape') {
      clearOverviewSearch();
    } else if (e.key === 'Enter' && searchPanelOpen && activeResultIndex >= 0 && filteredSearchResults[activeResultIndex]) {
      e.preventDefault();
      triggerSearchResultAction(filteredSearchResults[activeResultIndex]);
    }
  };

  useEffect(() => {
    if (user.role === 'student' && searchParams.get('assistant') === '1') {
      setChatOpen(true);
    }
  }, [searchParams, user.role]);

  const handleChatToggle = (next: boolean) => {
    setChatOpen(next);
    if (!next && searchParams.has('assistant')) {
      const updated = new URLSearchParams(searchParams);
      updated.delete('assistant');
      setSearchParams(updated, { replace: true });
    }
  };

  useEffect(() => {
    let active = true;
    api.get<{
      active_faculty: number;
      active_students: number;
      student_class_code?: string | null;
      active_procedures: number;
      active_documents: number;
    }>('/overview/counts')
      .then((data) => {
        if (active) setCounts(data);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load department counts.');
      });
    return () => { active = false; };
  }, []);

  const firstName = user.display_name?.split(' ')[0] || 'there';
  const isSearchCanvasActive = canUseOverviewSearch && searchPanelOpen;
  const hasActiveSearchContent = Boolean(submittedQuery || searchResults.loading || searchResults.error);

  return (
    <>
      {!isSearchCanvasActive && (
        <PageHeading
          eyebrow="KARE · COMPUTER SCIENCE & ENGINEERING"
          title={`Welcome, ${firstName}.`}
          description="CSE Department centralized information, verified schedules, and official procedures."
        />
      )}

      {canUseOverviewSearch && (
        <div className="dashboard-search-wrap">
          <form className="dashboard-search" onSubmit={handleSearchSubmit}>
            <input
              aria-label="Search departmental information"
              placeholder="Search faculty, in-charges, procedures, or documents..."
              value={searchQuery}
              onChange={(e) => {
                setSearchPanelOpen(true);
                setSearchQuery(e.target.value);
              }}
              onFocus={() => setSearchPanelOpen(true)}
              onClick={() => setSearchPanelOpen(true)}
              onKeyDown={handleSearchKeyDown}
            />
            {(searchQuery || searchPanelOpen) && (
              <button
                type="button"
                className="search-clear-btn"
                aria-label="Clear search"
                onClick={clearOverviewSearch}
              >
                ✕
              </button>
            )}
            <button className="button button-primary" disabled={!searchQuery.trim()}>
              {searchResults.loading ? 'Searching…' : <>Search <span>⌕</span></>}
            </button>
          </form>

          {isSearchCanvasActive && !hasActiveSearchContent && (
            <div className="search-blank-canvas" aria-label="Blank search canvas" />
          )}

          {isSearchCanvasActive && hasActiveSearchContent && (
            <section className="search-engine-panel" aria-label="Search results">
              <div className="search-engine-toolbar">
                <div className="search-filter-chips" role="tablist" aria-label="Filter search results">
                  {(['all', 'faculty', 'procedure', 'document', ...(user.role === 'faculty' ? ['student'] : [])] as const).map((cat) => {
                    const labelMap: Record<string, string> = {
                      all: 'All',
                      faculty: 'Faculty',
                      procedure: 'Procedures',
                      document: 'Documents',
                      student: 'Students',
                    };
                    return (
                      <button
                        key={cat}
                        type="button"
                        role="tab"
                        aria-selected={searchCategory === cat}
                        className={`search-filter-chip ${searchCategory === cat ? 'is-active' : ''}`}
                        onClick={() => {
                          setSearchCategory(cat as typeof searchCategory);
                          setActiveResultIndex(-1);
                        }}
                      >
                        {labelMap[cat]} ({searchCountByType[cat as keyof typeof searchCountByType]})
                      </button>
                    );
                  })}
                </div>
                <button type="button" className="text-button" onClick={clearOverviewSearch}>
                  Clear results ✕
                </button>
              </div>

              {facultyError && (
                <div className="alert alert-error" role="alert" style={{ margin: '10px 14px 0' }}>
                  {facultyError}
                </div>
              )}
              {loadingFaculty && (
                <div style={{ padding: '10px 14px' }}>
                  <LoadingState label="Loading faculty profile and availability…" />
                </div>
              )}

              {searchResults.loading ? (
                <div style={{ padding: 14 }}>
                  <LoadingState label={`Searching CSE records for “${submittedQuery}”…`} />
                </div>
              ) : searchResults.error ? (
                <div style={{ padding: 14 }}>
                  <InlineError message={searchResults.error} />
                </div>
              ) : filteredSearchResults.length === 0 ? (
                <div style={{ padding: 18 }}>
                  <EmptyState
                    title="No verified matches found"
                    message={`No ${searchCategory === 'all' ? '' : `${searchCategory} `}results found for “${submittedQuery}”. Try a faculty name, subject, role, procedure, or document title.`}
                  />
                </div>
              ) : (
                <div className="search-engine-list" role="listbox" aria-label="Matching campus records">
                  {filteredSearchResults.map((r, i) => (
                    <div
                      key={`${String(r.type)}-${String(r.id ?? i)}`}
                      role="option"
                      aria-selected={i === activeResultIndex}
                      className={`search-engine-item ${i === activeResultIndex ? 'is-active' : ''}`}
                      onMouseEnter={() => setActiveResultIndex(i)}
                      onClick={() => triggerSearchResultAction(r)}
                    >
                      <div className="search-engine-item-main">
                        <span className="quick-icon">⌕</span>
                        <div className="search-engine-item-text">
                          <p className="eyebrow" style={{ margin: 0 }}>{String(r.type ?? 'Record').toUpperCase()}</p>
                          <h3>{highlightSearchMatch(recordTitle(r), submittedQuery)}</h3>
                          <p>{highlightSearchMatch(String(r.detail ?? ''), submittedQuery)}</p>
                        </div>
                      </div>
                      <div className="search-engine-actions" onClick={(e) => e.stopPropagation()}>
                        {r.type === 'faculty' && (
                          <button
                            type="button"
                            className="text-button"
                            onClick={() => void openFacultyProfile(String(r.faculty_id || r.id))}
                          >
                            {user.role === 'faculty' ? 'View Profile →' : 'View Profile & Availability →'}
                          </button>
                        )}
                        {r.type === 'procedure' && (
                          <button
                            type="button"
                            className="text-button"
                            onClick={() => setSelectedProcedure(r)}
                          >
                            View Details →
                          </button>
                        )}
                        {r.type === 'document' && r.storage_path ? (
                          <>
                            <button
                              type="button"
                              className="text-button"
                              onClick={() =>
                                void api.openDocument(
                                  String(r.storage_path),
                                  String(r.original_filename || r.title || 'document.pdf'),
                                  typeof r.mime_type === 'string' ? r.mime_type : undefined,
                                )
                              }
                            >
                              View ↗
                            </button>
                            <button
                              type="button"
                              className="text-button"
                              onClick={() =>
                                void api.downloadDocument(
                                  String(r.storage_path),
                                  String(r.original_filename || r.title || 'document.pdf'),
                                  typeof r.mime_type === 'string' ? r.mime_type : undefined,
                                )
                              }
                            >
                              Download ↓
                            </button>
                          </>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
        </div>
      )}

      {!isSearchCanvasActive && (
        <>
          <section className="welcome-card">
            <div>
              <p className="eyebrow">CAMPUS CONNECT · CSE</p>
              <h2>Department information.<br /><em>All in one place.</em></h2>
              <p>Explore verified faculty profiles, departmental procedures, documents, and real-time availability.</p>
              {user.role === 'student' && (
                <button
                  type="button"
                  className="button button-light"
                  onClick={() => handleChatToggle(true)}
                >
                  Ask Campus Assistant <span>→</span>
                </button>
              )}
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
                <MetricCard
                  icon="◉"
                  label="Department staff"
                  count={counts.active_faculty}
                  href={user.role === 'admin' ? '/app/admin-directory?tab=faculty' : user.role === 'hod' ? '/app/in-charges' : undefined}
                />
                <MetricCard
                  icon="🎓"
                  label={
                    user.role === 'student' && counts.student_class_code
                      ? `Enrolled students (${counts.student_class_code})`
                      : 'Enrolled students'
                  }
                  count={counts.active_students}
                  href={user.role === 'admin' ? '/app/admin-directory?tab=students' : user.role === 'hod' ? '/app/staff-students' : undefined}
                />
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
      )}

      {user.role === 'student' && (
        <CampusAssistantWidget
          user={user}
          open={chatOpen}
          onOpenChange={handleChatToggle}
          onOpenProcedure={(proc) => setSelectedProcedure(proc)}
        />
      )}

      <FacultyPublicProfileModal
        faculty={selectedFaculty}
        onClose={() => setSelectedFaculty(null)}
        hideAvailability={user.role === 'faculty'}
      />
      <ProcedureDetailModal procedure={selectedProcedure} onClose={() => setSelectedProcedure(null)} />
    </>
  );
}

function MetricCard({ icon, label, count, href }: { icon: string; label: string; count: number; href?: string }) {
  const content = (
    <>
      <span className="metric-icon">{icon}</span>
      <span className="metric-count">{count}</span>
      <span className="metric-label">{label}</span>
      {href ? <span className="metric-link">Open details <span>↗</span></span> : null}
    </>
  );
  if (!href) {
    return <div className="metric-card">{content}</div>;
  }
  return (
    <Link to={href} className="metric-card">
      {content}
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
        description="Faculty who teach your class, their handling subjects, cabin locations, and official contact details."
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
          message="Once the published timetable for your class is uploaded by the department, your teachers and handling subjects will appear here."
        />
      ) : (
        <div className="record-grid">
          {faculty.map((fac) => (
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
                  <dt>Official Email</dt>
                  <dd>{fac.email && fac.email !== '—' ? <a href={`mailto:${String(fac.email)}`}>{String(fac.email)}</a> : '—'}</dd>
                </div>
                <div>
                  <dt>Official Phone</dt>
                  <dd>{String(fac.phone || '—')}</dd>
                </div>
                <div>
                  <dt>Office Hours</dt>
                  <dd>{String(fac.office_hours || '—')}</dd>
                </div>
              </dl>
            </article>
          ))}
        </div>
      )}
    </>
  );
}

// --------------------------------------------------------------------
// SECTION B3b: STUDENT FACULTY AVAILABILITY (All Faculty + HOD Cabin Status)
// --------------------------------------------------------------------
function StudentFacultyAvailabilityPage() {
  const [state, setState] = useState<LoadState<RecordItem[]>>({ loading: true, error: '', data: [] });
  const [search, setSearch] = useState('');
  const [selectedFacId, setSelectedFacId] = useState<string | null>(null);

  const load = useCallback(async (silent = false) => {
    if (!silent) setState((s) => ({ ...s, loading: true, error: '' }));
    try {
      const res = await api.get<{ faculty: RecordItem[] }>('/student/faculty-availability');
      setState({ loading: false, error: '', data: recordsFrom(res) });
    } catch (err) {
      if (!silent) {
        setState({ loading: false, error: err instanceof Error ? err.message : 'Unable to load faculty availability.', data: [] });
      }
    }
  }, []);

  useEffect(() => {
    void load();
    const channel = supabase
      .channel('student:faculty-availability')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'availability_updates' }, () => {
        void load(true);
      })
      .subscribe();
    const onFocus = () => void load(true);
    window.addEventListener('focus', onFocus);
    return () => {
      window.removeEventListener('focus', onFocus);
      void supabase.removeChannel(channel);
    };
  }, [load]);

  useEffect(() => {
    if (!selectedFacId) return;
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedFacId(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedFacId]);

  const q = search.trim().toLowerCase();
  const filtered = q
    ? state.data.filter((f) => {
        const baseMatch = [f.name, f.designation, f.cabin, f.email, f.phone, f.hod_cabin_status]
          .some((v) => v !== null && v !== undefined && String(v).toLowerCase().includes(q));
        if (baseMatch) return true;
        const fps = Array.isArray(f.free_periods) ? (f.free_periods as RecordItem[]) : [];
        return fps.some((s) => `${s.day} ${s.status} ${s.note || ''}`.toLowerCase().includes(q));
      })
    : state.data;

  const selectedFac = selectedFacId
    ? state.data.find((f) => String(f.id) === selectedFacId) || null
    : null;

  return (
    <>
      <PageHeading
        eyebrow="STUDENT ACADEMICS"
        title="Faculty Availability"
        description="View cabin locations, contact details, free period availability for all CSE faculty, and HOD cabin availability."
        action={<button className="text-button" onClick={() => void load()}>Refresh ↻</button>}
      />

      <div className="dashboard-search" style={{ marginBottom: 16 }}>
        <input
          type="search"
          aria-label="Filter faculty availability"
          placeholder="Search by faculty name, cabin, status (e.g. In cabin, Open), or day..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        {search && (
          <button type="button" className="text-button" onClick={() => setSearch('')}>
            Clear ✕
          </button>
        )}
      </div>

      {state.loading ? (
        <LoadingState label="Loading faculty availability…" />
      ) : state.error ? (
        <InlineError message={state.error} retry={() => void load()} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon="⏱"
          title={q ? 'No matching faculty found' : 'No faculty records available'}
          message={q ? `No faculty matched “${search.trim()}”.` : 'Faculty directory and availability updates will appear here.'}
        />
      ) : (
        <div className="record-grid">
          {filtered.map((fac) => {
            const isHod = Boolean(fac.is_hod);
            const hodStatus = String(fac.hod_cabin_status || 'Not available in cabin');
            const isInCabin = hodStatus === 'In cabin';

            return (
              <article className="record-card" key={String(fac.id)}>
                <div className="record-card-top">
                  <span className="record-avatar">{String(fac.name || 'F').slice(0, 1).toUpperCase()}</span>
                  {isHod ? (
                    <span className="badge badge-accent">Head of Department</span>
                  ) : (
                    <span className="badge">{String(fac.designation || 'Faculty')}</span>
                  )}
                </div>
                <h3>{String(fac.name)}</h3>
                <dl>
                  <div>
                    <dt>Cabin / Office</dt>
                    <dd>{String(fac.cabin || '—')}</dd>
                  </div>
                  <div>
                    <dt>Official Email</dt>
                    <dd>{fac.email && fac.email !== '—' ? <a href={`mailto:${String(fac.email)}`}>{String(fac.email)}</a> : '—'}</dd>
                  </div>
                  <div>
                    <dt>Official Phone</dt>
                    <dd>{String(fac.phone || '—')}</dd>
                  </div>
                  <div>
                    <dt>Office Hours</dt>
                    <dd>{String(fac.office_hours || '—')}</dd>
                  </div>
                </dl>

                {isHod ? (
                  <div style={{ marginTop: 12, paddingTop: 10, borderTop: '1px solid var(--border)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <span className="muted" style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                        Cabin Status
                      </span>
                      <span className={isInCabin ? 'badge-open' : 'badge-neutral'}>
                        {isInCabin ? 'In cabin' : 'Not available in cabin'}
                      </span>
                    </div>
                    {fac.hod_cabin_note ? (
                      <p className="muted" style={{ fontSize: 12, marginTop: 6, marginBottom: 0 }}>
                        Note: {String(fac.hod_cabin_note)}
                      </p>
                    ) : null}
                  </div>
                ) : (
                  <div style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid var(--border)' }}>
                    <button
                      type="button"
                      className="button button-outline"
                      style={{ width: '100%' }}
                      onClick={() => setSelectedFacId(String(fac.id))}
                    >
                      Free Periods &amp; Availability ↗
                    </button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {selectedFac && (
        <div
          className="modal-backdrop"
          onClick={() => setSelectedFacId(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`${String(selectedFac.name)} Free Periods Chart`}
            className="modal-dialog modal-dialog-wide"
            onClick={(e) => e.stopPropagation()}
          >
            {(() => {
              const freePeriods = Array.isArray(selectedFac.free_periods) ? (selectedFac.free_periods as RecordItem[]) : [];
              return (
                <>
                  <div className="section-title-row" style={{ marginBottom: 14 }}>
                    <div>
                      <p className="eyebrow" style={{ margin: 0 }}>FREE PERIODS &amp; AVAILABILITY CHART</p>
                      <h2 style={{ margin: '4px 0 0' }}>{String(selectedFac.name)}</h2>
                      <small className="muted">
                        {String(selectedFac.designation || 'Faculty')} · Cabin {String(selectedFac.cabin || '—')} · Office Hours: {String(selectedFac.office_hours || '—')}
                      </small>
                    </div>
                    <button type="button" className="text-button" onClick={() => setSelectedFacId(null)}>
                      ✕ Close
                    </button>
                  </div>

                  <FreePeriodsTimetableChart freePeriods={freePeriods} />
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
      </article>
    );
  };

  return (
    <>
      <PageHeading
        eyebrow="DEPARTMENT LEADERSHIP"
        title="Faculty In-Charges"
        description="Assigned admission batch coordinators and departmental cell in-charges, with cabin locations and official contact info."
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
function ProcedureDetailModal({
  procedure,
  onClose,
}: {
  procedure: RecordItem | null;
  onClose: () => void;
}) {
  useEffect(() => {
    if (!procedure) return;
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [procedure, onClose]);

  if (!procedure) return null;

  const steps = Array.isArray(procedure.steps) ? (procedure.steps as string[]) : [];
  const docs = Array.isArray(procedure.required_documents) ? (procedure.required_documents as string[]) : [];
  const fac = (Array.isArray(procedure.responsible_faculty)
    ? procedure.responsible_faculty[0]
    : procedure.responsible_faculty) as RecordItem | undefined;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`${String(procedure.title || 'Procedure')} Details`}
        className="modal-dialog"
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ marginBottom: 12 }}>
          <span className="badge" style={{ marginBottom: 6, display: 'inline-block' }}>
            {String(procedure.category || 'Procedure')}
          </span>
          <h2 style={{ margin: '4px 0 0' }}>{String(procedure.title || 'Official Procedure')}</h2>
        </div>

        {procedure.description ? (
          <p className="muted" style={{ fontSize: 13, marginTop: 0 }}>
            {String(procedure.description)}
          </p>
        ) : null}

        {steps.length > 0 ? (
          <div style={{ marginTop: 14 }}>
            <h3 style={{ margin: '0 0 8px', fontSize: 14 }}>Step-by-step instructions</h3>
            <ol className="steps-list">
              {steps.map((st, i) => (
                <li key={i}>{String(st)}</li>
              ))}
            </ol>
          </div>
        ) : (
          <p className="muted" style={{ fontSize: 13, marginTop: 12 }}>
            No individual steps listed. Contact the office below for assistance.
          </p>
        )}

        <div
          style={{
            marginTop: 16,
            padding: '12px 14px',
            borderRadius: 8,
            background: 'var(--bg-secondary)',
            border: '1px solid var(--border)',
          }}
        >
          <p className="eyebrow" style={{ margin: '0 0 4px' }}>WHO TO APPROACH</p>
          {fac ? (
            <>
              <div>
                <b>{String(fac.full_name)}</b>
                {fac.designation ? <span className="muted"> · {String(fac.designation)}</span> : null}
              </div>
              <small className="muted" style={{ display: 'block', marginTop: 2 }}>
                Cabin: {String(fac.cabin || 'Cabin not recorded')}
                {fac.email ? ` · ${String(fac.email)}` : ''}
              </small>
            </>
          ) : (
            <div><b>Department Office</b></div>
          )}
        </div>

        {docs.length > 0 && (
          <div style={{ marginTop: 16 }}>
            <small style={{ fontWeight: 600, color: 'var(--muted)', display: 'block', marginBottom: 6 }}>
              REQUIRED DOCUMENTS
            </small>
            <div className="tags-row">
              {docs.map((doc, idx) => (
                <span key={idx} className="tag-pill">{String(doc)}</span>
              ))}
            </div>
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 18 }}>
          <button type="button" className="button button-outline" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

function useFacultyProfileModal(disableRealtime = false) {
  const [selectedFaculty, setSelectedFaculty] = useState<RecordItem | null>(null);
  const [loadingFaculty, setLoadingFaculty] = useState(false);
  const [facultyError, setFacultyError] = useState('');

  const openFacultyProfile = useCallback(async (facultyId: string, silent = false) => {
    if (!silent) setLoadingFaculty(true);
    setFacultyError('');
    try {
      const res = await api.get<RecordItem>(`/faculty/${facultyId}/public-profile`);
      setSelectedFaculty(res);
    } catch (err) {
      if (!silent) setFacultyError(err instanceof Error ? err.message : 'Unable to load faculty details.');
    } finally {
      if (!silent) setLoadingFaculty(false);
    }
  }, []);

  const selectedFacId =
    !disableRealtime && selectedFaculty && !selectedFaculty.is_hod && selectedFaculty.id
      ? String(selectedFaculty.id)
      : null;

  useEffect(() => {
    if (!selectedFacId) return;
    const channel = supabase
      .channel(`faculty-profile-availability-${selectedFacId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'availability_updates', filter: `faculty_id=eq.${selectedFacId}` },
        () => {
          void openFacultyProfile(selectedFacId, true);
        },
      )
      .subscribe();

    const onFocus = () => void openFacultyProfile(selectedFacId, true);
    window.addEventListener('focus', onFocus);

    return () => {
      window.removeEventListener('focus', onFocus);
      void supabase.removeChannel(channel);
    };
  }, [selectedFacId, openFacultyProfile]);

  return {
    selectedFaculty,
    setSelectedFaculty,
    loadingFaculty,
    facultyError,
    openFacultyProfile,
  };
}

function FreePeriodsTimetableChart({ freePeriods }: { freePeriods: RecordItem[] }) {
  if (freePeriods.length === 0) {
    return (
      <EmptyState
        icon="⏱"
        title="No free periods recorded"
        message="No free timetable slots are currently recorded for this faculty member."
      />
    );
  }

  return (
    <div className="timetable-grid-wrap">
      <table className="timetable-grid-table">
        <thead>
          <tr>
            <th>Day</th>
            {PERIOD_SLOTS.map((slot) => (
              <th key={slot.period}>
                Period {slot.period}
                <small style={{ display: 'block', fontWeight: 400, color: 'var(--muted)' }}>
                  {slot.start}-{slot.end}
                </small>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {SCHEDULE_DAYS.map((dayCfg) => (
            <tr key={dayCfg.day_of_week}>
              <td>{dayCfg.name}</td>
              {PERIOD_SLOTS.map((slot) => {
                const freeSlot = freePeriods.find(
                  (fp) =>
                    (Number(fp.day_of_week) === dayCfg.day_of_week || String(fp.day) === dayCfg.name) &&
                    Number(fp.period) === slot.period,
                );
                if (!freeSlot) {
                  return (
                    <td key={slot.period}>
                      <div className="slot-card" style={{ opacity: 0.55 }}>
                        <span style={{ fontSize: 10, color: 'var(--text-secondary)' }}>In Class</span>
                      </div>
                    </td>
                  );
                }
                const isAvailable = freeSlot.status === 'Open';
                const isBusy = freeSlot.status === 'Busy';
                return (
                  <td key={slot.period}>
                    <div className="slot-card slot-free">
                      <span style={{ fontSize: 10, color: 'var(--text-secondary)' }}>FREE PERIOD</span>
                      <div style={{ marginTop: 4 }}>
                        <span className={isAvailable ? 'badge-open' : isBusy ? 'badge-busy' : 'badge-neutral'}>
                          {String(freeSlot.status)}
                        </span>
                      </div>
                      {freeSlot.note ? (
                        <small style={{ display: 'block', marginTop: 4, color: 'var(--text-secondary)' }}>
                          {String(freeSlot.note)}
                        </small>
                      ) : null}
                    </div>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function FacultyPublicProfileModal({
  faculty,
  onClose,
  hideAvailability = false,
}: {
  faculty: RecordItem | null;
  onClose: () => void;
  hideAvailability?: boolean;
}) {
  useEffect(() => {
    if (!faculty) return;
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [faculty, onClose]);

  if (!faculty) return null;

  const facName = String(faculty.name || faculty.full_name || 'Faculty');
  const facDesignation = String(faculty.designation || 'Faculty');
  const isHod = Boolean(faculty.is_hod);
  const showAvailabilityChart = !isHod && !hideAvailability;
  const facSubject = String(faculty.subject || 'Head of Department');
  const facCabin = String(faculty.cabin || 'Not recorded');
  const facOfficeHours = String(faculty.office_hours || '—');
  const facEmail = String(faculty.email || '—');
  const facPhone = String(faculty.phone || '—');
  const resps = Array.isArray(faculty.responsibilities) ? (faculty.responsibilities as RecordItem[]) : [];
  const freePeriods = Array.isArray(faculty.free_periods) ? (faculty.free_periods as RecordItem[]) : [];

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`${facName} Profile`}
        className={showAvailabilityChart ? 'modal-dialog modal-dialog-wide' : 'modal-dialog'}
        style={showAvailabilityChart ? undefined : { maxWidth: 640 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="section-title-row" style={{ marginBottom: 16 }}>
          <div>
            <p className="eyebrow" style={{ margin: 0 }}>
              {showAvailabilityChart ? 'FREE PERIODS & AVAILABILITY CHART' : 'FACULTY PROFILE'}
            </p>
            <h2 style={{ margin: '4px 0 0 0' }}>{facName}</h2>
            <small className="muted">
              {facDesignation}
              {!isHod ? ` · Cabin ${facCabin} · Office Hours: ${facOfficeHours}` : ''}
            </small>
          </div>
          <button type="button" className="text-button" onClick={onClose}>✕ Close</button>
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
            <dl style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12, marginBottom: 16 }}>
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

            {showAvailabilityChart && (
              <>
                <h4 style={{ margin: '18px 0 10px', fontSize: 14, borderTop: '1px solid var(--border)', paddingTop: 14 }}>
                  Weekly Timetable Free Periods &amp; Availability
                </h4>
                <FreePeriodsTimetableChart freePeriods={freePeriods} />
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function highlightSearchMatch(text: string, query: string): ReactNode {
  const cleanQuery = query.trim();
  if (!cleanQuery || !text) return text;
  const escaped = cleanQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`(${escaped})`, 'ig');
  const parts = text.split(regex);
  if (parts.length <= 1) return text;
  return parts.map((part, idx) =>
    part.toLowerCase() === cleanQuery.toLowerCase()
      ? <mark key={idx} className="search-highlight">{part}</mark>
      : part,
  );
}

function ProceduresPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [items, setItems] = useState<LoadState<RecordItem[]>>({ loading: true, error: '', data: [] });
  const [selectedProcedure, setSelectedProcedure] = useState<RecordItem | null>(null);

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

  const openParam = searchParams.get('open');
  useEffect(() => {
    if (!openParam || items.data.length === 0) return;
    const match = items.data.find((p) => String(p.id) === openParam);
    if (match) {
      setSelectedProcedure(match);
    }
  }, [openParam, items.data]);

  const closeProcedureModal = useCallback(() => {
    setSelectedProcedure(null);
    if (searchParams.has('open')) {
      const next = new URLSearchParams(searchParams);
      next.delete('open');
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  return (
    <>
      <PageHeading
        eyebrow="STUDENT & FACULTY SERVICES"
        title="Official Procedures"
        description="Click any procedure to view step-by-step guidance, who to approach, and required documents."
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
            const fac = (Array.isArray(proc.responsible_faculty)
              ? proc.responsible_faculty[0]
              : proc.responsible_faculty) as RecordItem | undefined;

            return (
              <article
                className="record-card"
                key={String(proc.id)}
                role="button"
                tabIndex={0}
                style={{ cursor: 'pointer' }}
                onClick={() => setSelectedProcedure(proc)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setSelectedProcedure(proc);
                  }
                }}
              >
                <div className="record-card-top">
                  <span className="badge">{String(proc.category)}</span>
                  <span className="record-avatar">✳</span>
                </div>
                <h3>{String(proc.title)}</h3>
                {proc.description ? <p className="muted" style={{ fontSize: 13 }}>{String(proc.description)}</p> : null}

                <dl style={{ marginTop: 12 }}>
                  <div>
                    <dt>Who to approach</dt>
                    <dd>{fac ? `${String(fac.full_name)} (${String(fac.cabin || 'Cabin not recorded')})` : 'Department Office'}</dd>
                  </div>
                  <div>
                    <dt>Overview</dt>
                    <dd>{steps.length} step{steps.length === 1 ? '' : 's'} · {docs.length} required document{docs.length === 1 ? '' : 's'}</dd>
                  </div>
                </dl>
              </article>
            );
          })}
        </div>
      )}

      <ProcedureDetailModal procedure={selectedProcedure} onClose={closeProcedureModal} />
    </>
  );
}

// --------------------------------------------------------------------
// SECTION B5: DOCUMENTS PAGE (Read-only list + direct download)
// --------------------------------------------------------------------
function DocumentsPage({ user }: { user: User }) {
  const [items, setItems] = useState<LoadState<RecordItem[]>>({ loading: true, error: '', data: [] });
  const [notice, setNotice] = useState('');
  const [actionError, setActionError] = useState('');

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
    setActionError('');
    try {
      setNotice('Preparing download…');
      await api.downloadDocument(
        String(doc.storage_path),
        String(doc.original_filename || doc.title || 'document.pdf'),
        typeof doc.mime_type === 'string' ? doc.mime_type : undefined,
      );
      setNotice('');
    } catch (err) {
      setNotice('');
      setActionError(err instanceof Error ? err.message : 'Download failed.');
    }
  };

  const openDoc = async (doc: RecordItem) => {
    if (!doc.storage_path) return;
    setActionError('');
    try {
      setNotice('Opening document…');
      await api.openDocument(
        String(doc.storage_path),
        String(doc.original_filename || doc.title || 'document.pdf'),
        typeof doc.mime_type === 'string' ? doc.mime_type : undefined,
      );
      setNotice('');
    } catch (err) {
      setNotice('');
      setActionError(err instanceof Error ? err.message : 'Unable to open document.');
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
      {actionError && <div className="alert alert-error" role="alert">{actionError}</div>}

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
              <div style={{ display: 'flex', gap: 8, flexShrink: 0 }}>
                <button type="button" className="button button-outline" onClick={() => void openDoc(doc)}>
                  View ↗
                </button>
                <button type="button" className="button button-primary" onClick={() => void download(doc)}>
                  Download ↓
                </button>
              </div>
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

// Shared Change Password section for Student and Faculty Profile pages only
function ChangePasswordSection({ user, onChanged }: { user: User; onChanged?: (changedAt: string) => void }) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  if (user.role !== 'student' && user.role !== 'faculty') return null;

  const submitPasswordChange = async (e: FormEvent) => {
    e.preventDefault();
    setNotice('');
    setError('');

    if (!currentPassword) {
      setError('Current password is required.');
      return;
    }
    if (newPassword.length < 6) {
      setError('New password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('New password and confirmation do not match.');
      return;
    }

    setBusy(true);
    try {
      const res = await api.post<{ ok: boolean; changed_at: string; tracking_warning?: string }>('/auth/change-password', {
        currentPassword,
        newPassword,
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setNotice(
        res.tracking_warning
          ? `Password changed successfully. (${res.tracking_warning})`
          : 'Password changed successfully. Use your new password next time you sign in.',
      );
      onChanged?.(res.changed_at);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to change password.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="record-card" style={{ marginTop: 20 }}>
      <h2>Change Password</h2>
      <p className="muted" style={{ fontSize: 12, marginBottom: 14 }}>
        Update your login password. Requires your current password for verification.
      </p>

      {notice && <div className="notice" role="status">{notice}</div>}
      {error && <div className="alert alert-error" role="alert">{error}</div>}

      <form onSubmit={submitPasswordChange} className="form-grid">
        <label className="field-wide">
          Current password
          <input
            type="password"
            required
            autoComplete="current-password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            placeholder="Enter current password"
          />
        </label>
        <label>
          New password (min 6 characters)
          <input
            type="password"
            required
            minLength={6}
            autoComplete="new-password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="Enter new password"
          />
        </label>
        <label>
          Confirm new password
          <input
            type="password"
            required
            minLength={6}
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="Re-enter new password"
          />
        </label>
        <button className="button button-primary" disabled={busy} style={{ gridColumn: '1 / -1' }}>
          {busy ? 'Updating password…' : 'Update password'}
        </button>
      </form>
    </section>
  );
}

// STUDENT: Own Profile, Class Coordinator, Class Timetable & Password Management
function StudentProfilePage({ user }: { user: User }) {
  const [data, setData] = useState<{
    user: User;
    student: RecordItem | null;
    class_coordinator?: RecordItem | null;
  } | null>(null);
  const [timetable, setTimetable] = useState<{
    class_code: string | null;
    entry_count: number;
    grid: Array<{
      day_of_week: number;
      day_name: string;
      periods: Array<{
        period: number;
        time_range: string;
        slots: Array<{
          id: string;
          course_label: string;
          faculty_name: string;
          room: string | null;
          is_hod: boolean;
        }>;
      }>;
    }>;
  } | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [profileRes, ttRes] = await Promise.allSettled([
        api.get<{
          user: User;
          student: RecordItem | null;
          class_coordinator?: RecordItem | null;
        }>('/student/my-profile'),
        api.get<{
          class_code: string | null;
          entry_count: number;
          grid: Array<{
            day_of_week: number;
            day_name: string;
            periods: Array<{
              period: number;
              time_range: string;
              slots: Array<{
                id: string;
                course_label: string;
                faculty_name: string;
                room: string | null;
                is_hod: boolean;
              }>;
            }>;
          }>;
        }>('/student/my-timetable'),
      ]);

      if (profileRes.status === 'fulfilled') {
        setData(profileRes.value);
      } else {
        setData({ user, student: null, class_coordinator: null });
      }
      if (ttRes.status === 'fulfilled') {
        setTimetable(ttRes.value);
      } else {
        setTimetable(null);
      }
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => { void load(); }, [load]);

  if (loading) return <LoadingState label="Loading your profile…" />;

  const stu = data?.student;
  const coordinator = data?.class_coordinator;
  const profileUser = data?.user || user;
  const batchText = stu?.batch
    ? `${String(stu.batch)} Batch${stu.year_label && stu.year_label !== '—' ? ` · ${String(stu.year_label)}` : ''}`
    : String(stu?.year_label || '—');
  const sectionCode = String(timetable?.class_code || stu?.class_code || stu?.section || '—');

  return (
    <>
      <PageHeading
        eyebrow="STUDENT ACCOUNT"
        title="My Profile"
        description="View your registered personal details, class coordinator contact information, class timetable, and update your account password."
      />

      <div className="faculty-profile-grid">
        <section className="record-card">
          <h2>Student Information</h2>
          <dl>
            <div><dt>Full name</dt><dd>{profileUser.display_name}</dd></div>
            <div><dt>Institutional email</dt><dd>{profileUser.email}</dd></div>
            <div><dt>Register number</dt><dd>{String(stu?.register_number || '—')}</dd></div>
            <div><dt>Class code</dt><dd>{String(stu?.class_code || stu?.section || '—')}</dd></div>
            <div><dt>Batch & year</dt><dd>{batchText}</dd></div>
            <div><dt>Phone number</dt><dd>{String(stu?.phone || '—')}</dd></div>
            <div><dt>Parent / Guardian</dt><dd>{String(stu?.parent_name || '—')}</dd></div>
            <div><dt>Parent phone</dt><dd>{String(stu?.parent_phone || '—')}</dd></div>
            <div><dt>Address</dt><dd>{String(stu?.address || '—')}</dd></div>
            <div>
              <dt>Password status</dt>
              <dd>
                {profileUser.last_password_changed_at
                  ? `Changed by user on ${new Date(profileUser.last_password_changed_at).toLocaleDateString()}`
                  : 'Initial / set by admin'}
              </dd>
            </div>
          </dl>
        </section>

        <div style={{ display: 'grid', gap: 20, alignContent: 'start' }}>
          <section className="record-card">
            <h2>Class Coordinator</h2>
            {coordinator ? (
              <dl>
                <div><dt>Name</dt><dd><b>{String(coordinator.full_name || 'Faculty')}</b></dd></div>
                <div><dt>Designation</dt><dd>{String(coordinator.designation || 'Class Coordinator')}</dd></div>
                <div><dt>Cabin</dt><dd><b>{String(coordinator.cabin || '—')}</b></dd></div>
                <div><dt>Email</dt><dd>{String(coordinator.email || '—')}</dd></div>
                <div><dt>Phone</dt><dd>{String(coordinator.phone || '—')}</dd></div>
                <div><dt>Office hours</dt><dd>{String(coordinator.office_hours || '—')}</dd></div>
              </dl>
            ) : (
              <p className="muted" style={{ margin: 0 }}>
                No class coordinator has been assigned for section {String(stu?.class_code || stu?.section || '—')} yet.
              </p>
            )}
          </section>

          <ChangePasswordSection user={profileUser} onChanged={() => void load()} />
        </div>
      </div>

      <section className="record-card" style={{ marginTop: 24 }}>
        <div className="section-title-row" style={{ marginBottom: 12 }}>
          <div>
            <h2 style={{ margin: 0 }}>My Class Timetable</h2>
            <p className="muted" style={{ fontSize: 13, margin: '4px 0 0' }}>
              Compiled from the published timetable for section <b>{sectionCode}</b>.
            </p>
          </div>
          {sectionCode !== '—' && <span className="badge badge-accent">{sectionCode}</span>}
        </div>

        {!timetable || timetable.entry_count === 0 ? (
          <p className="muted" style={{ margin: 0 }}>
            No published class timetable entries are available for section {sectionCode} yet.
          </p>
        ) : (
          <div className="timetable-grid-wrap">
            <table className="timetable-grid-table">
              <thead>
                <tr>
                  <th>Day</th>
                  {PERIOD_SLOTS.map((slot) => (
                    <th key={slot.period}>
                      Period {slot.period}
                      <small style={{ display: 'block', fontWeight: 400, color: 'var(--muted)' }}>
                        {slot.start}-{slot.end}
                      </small>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {timetable.grid.map((row) => (
                  <tr key={row.day_of_week}>
                    <td>{row.day_name}</td>
                    {row.periods.map((cell) => (
                      <td key={cell.period}>
                        {cell.slots.length === 0 ? (
                          <div className="slot-card slot-free">
                            <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>Free</span>
                          </div>
                        ) : (
                          <div style={{ display: 'grid', gap: 6 }}>
                            {cell.slots.map((slot) => (
                              <div className="slot-card slot-taught" key={slot.id}>
                                <b>{slot.course_label}</b>
                                <span>{slot.faculty_name}</span>
                                {!slot.is_hod && slot.room ? (
                                  <small style={{ display: 'block' }}>Room {slot.room}</small>
                                ) : null}
                              </div>
                            ))}
                          </div>
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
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

      {user.role === 'faculty' && <ChangePasswordSection user={user} />}

      {user.role === 'hod' && (
        <div style={{ marginTop: 28 }}>
          <FacultyTimetablePage user={user} isEmbedded={true} />
        </div>
      )}
    </>
  );
}

// FACULTY: Class Coordinator — Coordinated Section Students & Personal Details Editor
function FacultyClassCoordinatorPage() {
  const [sections, setSections] = useState<RecordItem[]>([]);
  const [students, setStudents] = useState<RecordItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [sectionFilter, setSectionFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [editingStudent, setEditingStudent] = useState<RecordItem | null>(null);
  const [phone, setPhone] = useState('');
  const [parentName, setParentName] = useState('');
  const [parentPhone, setParentPhone] = useState('');
  const [address, setAddress] = useState('');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get<{
        sections: RecordItem[];
        students: RecordItem[];
      }>('/faculty/my-coordinated-students');
      setSections(res.sections || []);
      setStudents(res.students || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load coordinated section students.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (!editingStudent) return;
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) setEditingStudent(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editingStudent, saving]);

  const openEdit = (stu: RecordItem) => {
    setEditingStudent(stu);
    setPhone(String(stu.phone || ''));
    setParentName(String(stu.parent_name || ''));
    setParentPhone(String(stu.parent_phone || ''));
    setAddress(String(stu.address || ''));
    setNotice('');
    setError('');
  };

  const saveEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingStudent?.id) return;
    setSaving(true);
    setNotice('');
    setError('');
    try {
      await api.patch(`/students/${editingStudent.id}`, {
        phone: phone.trim(),
        parent_name: parentName.trim(),
        parent_phone: parentPhone.trim(),
        address: address.trim(),
      });
      setNotice(`Updated contact details for ${String(editingStudent.name || editingStudent.register_number)}.`);
      setEditingStudent(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update student contact details.');
    } finally {
      setSaving(false);
    }
  };

  const q = search.trim().toLowerCase();
  const filtered = students.filter((s) => {
    if (sectionFilter !== 'all' && String(s.class_code || '').toUpperCase() !== sectionFilter) {
      return false;
    }
    if (!q) return true;
    return [s.register_number, s.name, s.phone, s.parent_name, s.parent_phone, s.address, s.class_code]
      .some((v) => v !== null && v !== undefined && String(v).toLowerCase().includes(q));
  });

  return (
    <>
      <PageHeading
        eyebrow="CLASS COORDINATOR"
        title="Coordinated Class Students"
        description="View and update personal and family contact details for students in the section(s) assigned to you."
      />

      {notice && <div className="notice" role="status">{notice}</div>}
      {error && <div className="alert alert-error" role="alert">{error}</div>}

      {loading ? (
        <LoadingState label="Loading your coordinated class students…" />
      ) : sections.length === 0 ? (
        <EmptyState
          icon="▤"
          title="No section assigned yet"
          message="You are not currently assigned as Class Coordinator for any section. Department leadership (HOD or Admin) can assign up to 2 sections under Class Coordinator Details."
        />
      ) : (
        <>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginBottom: 16 }}>
            {sections.map((sec) => (
              <div
                key={String(sec.class_code)}
                style={{
                  padding: '10px 14px',
                  borderRadius: 8,
                  background: 'var(--bg-secondary)',
                  border: '1px solid var(--border)',
                }}
              >
                <span className="badge badge-accent">{String(sec.class_code)}</span>{' '}
                <strong style={{ marginLeft: 6 }}>{String(sec.student_count ?? 0)} students</strong>
                <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>
                  {sec.batch ? `${String(sec.batch)} Batch · ${String(sec.year_label)}` : String(sec.year_label || 'Active section')}
                </div>
              </div>
            ))}
          </div>

          <div className="search-filter-row" style={{ marginBottom: 16, display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <input
              type="search"
              placeholder="Search by register number, name, phone, parent, or address…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{ flex: 1, minWidth: 220 }}
            />
            {sections.length > 1 && (
              <select value={sectionFilter} onChange={(e) => setSectionFilter(e.target.value)}>
                <option value="all">All Coordinated Sections</option>
                {sections.map((sec) => (
                  <option key={String(sec.class_code)} value={String(sec.class_code)}>
                    Section {String(sec.class_code)}
                  </option>
                ))}
              </select>
            )}
          </div>

          {filtered.length === 0 ? (
            <EmptyState
              icon="⌕"
              title="No matching students"
              message={q ? `No students matched “${search.trim()}”.` : 'No students are currently enrolled in your assigned section(s).'}
            />
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Register Number</th>
                    <th>Student Name</th>
                    <th>Section</th>
                    <th>Phone</th>
                    <th>Parent / Guardian</th>
                    <th>Parent Phone</th>
                    <th>Address</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((s) => (
                    <tr key={String(s.id)}>
                      <td><b>{String(s.register_number || s.student_id || '—')}</b></td>
                      <td>{String(s.name || s.display_name || 'Student')}</td>
                      <td><span className="badge">{String(s.class_code || '—')}</span></td>
                      <td>{String(s.phone || '—')}</td>
                      <td>{String(s.parent_name || '—')}</td>
                      <td>{String(s.parent_phone || '—')}</td>
                      <td style={{ maxWidth: 220 }}>{String(s.address || '—')}</td>
                      <td>
                        <button
                          className="button button-outline button-small"
                          onClick={() => openEdit(s)}
                        >
                          Edit Details
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {editingStudent && (
        <div
          className="modal-backdrop"
          onClick={() => {
            if (!saving) setEditingStudent(null);
          }}
        >
          <form
            role="dialog"
            aria-modal="true"
            aria-label="Edit Student Personal Details"
            className="modal-dialog"
            onClick={(e) => e.stopPropagation()}
            onSubmit={saveEdit}
          >
            <div className="section-title-row" style={{ marginBottom: 14 }}>
              <div>
                <p className="eyebrow" style={{ margin: 0 }}>CLASS COORDINATOR · STUDENT CONTACT DETAILS</p>
                <h2 style={{ margin: '4px 0 0' }}>{String(editingStudent.name || editingStudent.register_number)}</h2>
                <small className="muted">
                  Reg: {String(editingStudent.register_number)} · Section {String(editingStudent.class_code)}
                </small>
              </div>
              <button
                type="button"
                className="text-button"
                disabled={saving}
                onClick={() => setEditingStudent(null)}
              >
                Cancel ✕
              </button>
            </div>

            <p className="muted" style={{ fontSize: 12, marginTop: 0, marginBottom: 14 }}>
              Register number, student name, and class code can only be edited by an administrator.
            </p>

            <div className="form-grid">
              <label>
                Student Phone
                <input
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="e.g. +91 9876543210"
                />
              </label>
              <label>
                Parent / Guardian Name
                <input
                  value={parentName}
                  onChange={(e) => setParentName(e.target.value)}
                  placeholder="e.g. Mr. R. Kumar"
                />
              </label>
              <label>
                Parent Phone
                <input
                  value={parentPhone}
                  onChange={(e) => setParentPhone(e.target.value)}
                  placeholder="e.g. +91 9876501234"
                />
              </label>
              <label className="field-wide">
                Home Address
                <textarea
                  rows={3}
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Residential address"
                />
              </label>
            </div>

            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 18 }}>
              <button
                type="button"
                className="button button-outline"
                disabled={saving}
                onClick={() => setEditingStudent(null)}
              >
                Cancel
              </button>
              <button type="submit" className="button button-primary" disabled={saving}>
                {saving ? 'Saving…' : 'Save Contact Details'}
              </button>
            </div>
          </form>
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

  useEffect(() => {
    if (!showCreateForm && !assignTarget) return;
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        setShowCreateForm(false);
        setAssignTarget(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showCreateForm, assignTarget, busy]);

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

  return (
    <>
      <PageHeading
        eyebrow="DEPARTMENT ADMINISTRATION"
        title="Faculty In-Charges"
        description="Assign admission batch coordinators (derived from active class codes) and custom departmental in-charge roles."
        action={
          <button
            className="button button-primary"
            onClick={() => {
              setShowCreateForm(true);
              setAssignTarget(null);
            }}
          >
            + Create Named In-Charge Role
          </button>
        }
      />

      {notice && <div className="notice" role="status">{notice}</div>}
      {error && <div className="alert alert-error" role="alert">{error}</div>}

      {/* FLOATING MODAL 1: CREATE NEW CUSTOM IN-CHARGE ROLE */}
      {showCreateForm && (
        <div
          className="modal-backdrop"
          onClick={() => {
            if (!busy) setShowCreateForm(false);
          }}
        >
          <form
            role="dialog"
            aria-modal="true"
            aria-label="Create Custom Department Role"
            className="modal-dialog"
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleCreateRole}
          >
            <div className="section-title-row" style={{ marginBottom: 14 }}>
              <div>
                <p className="eyebrow" style={{ margin: 0 }}>NEW ACADEMIC IN-CHARGE ROLE</p>
                <h3 style={{ margin: '4px 0 0' }}>Create Custom Department Role</h3>
              </div>
              <button
                type="button"
                className="text-button"
                disabled={busy}
                onClick={() => setShowCreateForm(false)}
              >
                Cancel ✕
              </button>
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

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 18 }}>
              <button
                type="button"
                className="button button-outline"
                disabled={busy}
                onClick={() => setShowCreateForm(false)}
              >
                Cancel
              </button>
              <button className="button button-primary" disabled={busy || !newRoleName.trim()}>
                {busy ? 'Creating…' : 'Create In-Charge Role'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* FLOATING MODAL 2: ASSIGN / REASSIGN BATCH COORDINATOR OR CUSTOM ROLE */}
      {assignTarget && (
        <div
          className="modal-backdrop"
          onClick={() => {
            if (!busy) setAssignTarget(null);
          }}
        >
          <form
            role="dialog"
            aria-modal="true"
            aria-label="Assign or Reassign Faculty"
            className="modal-dialog modal-dialog-sm"
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSaveAssignment}
          >
            <div className="section-title-row" style={{ marginBottom: 12 }}>
              <div>
                <p className="eyebrow" style={{ margin: 0 }}>ASSIGN / REASSIGN FACULTY</p>
                <h3 style={{ margin: '4px 0 0' }}>{assignTarget.role_name}</h3>
              </div>
              <button
                type="button"
                className="text-button"
                disabled={busy}
                onClick={() => setAssignTarget(null)}
              >
                Cancel ✕
              </button>
            </div>

            {assignTarget.current_faculty_name && assignTarget.current_faculty_name !== 'Unassigned' && (
              <div style={{ margin: '0 0 12px', padding: '8px 12px', background: 'var(--bg-secondary)', borderRadius: 6, fontSize: 12, border: '1px solid var(--border)' }}>
                Current: <b>{assignTarget.current_faculty_name}</b>
                <span className="muted" style={{ display: 'block', marginTop: 2 }}>
                  Reassigning logs a history entry automatically.
                </span>
              </div>
            )}

            <label style={{ display: 'block', fontSize: 12 }}>
              Select Faculty Member *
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

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 18 }}>
              <button className="button button-primary" disabled={busy || !selectedFacultyId} style={{ flex: 1 }}>
                {busy ? 'Saving…' : 'Confirm Assignment'}
              </button>
              {assignTarget.responsibility_id && assignTarget.current_faculty_id && (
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
              <button
                type="button"
                className="button button-outline"
                disabled={busy}
                onClick={() => setAssignTarget(null)}
              >
                Cancel
              </button>
            </div>
          </form>
        </div>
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
                          {`${coord && coord.faculty_name !== 'Unassigned' ? 'Change' : 'Assign'} ↗`}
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
                  onClick={() => {
                    setAssignTarget(null);
                    setShowCreateForm(true);
                  }}
                >
                  + Create First Custom Role
                </button>
              </div>
            ) : (
              <div className="record-grid">
                {customRoles.map((r) => {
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
                          {`${r.faculty_name !== 'Unassigned' ? 'Change' : 'Assign'} ↗`}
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
                    </article>
                  );
                })}
              </div>
            )}
          </div>

          {/* SECTION 3: ROLE REASSIGNMENT HISTORY (VISIBLE ONLY TO HOD) */}
          <div style={{ marginTop: 36 }}>
            <div style={{ marginBottom: 12 }}>
              <p className="eyebrow">AUDIT TRAIL</p>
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
// SECTION D5b: CLASS COORDINATOR DETAILS (HOD & Admin)
// --------------------------------------------------------------------
function ClassCoordinatorDetailsPage() {
  const [sections, setSections] = useState<RecordItem[]>([]);
  const [history, setHistory] = useState<RecordItem[]>([]);
  const [facultySections, setFacultySections] = useState<Record<string, string[]>>({});
  const [facultyList, setFacultyList] = useState<RecordItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  // Floating modal for Assign / Reassign (either existing section or new section code)
  const [modalTarget, setModalTarget] = useState<{
    class_code: string;
    isCustomCode: boolean;
    current_faculty_id?: string | null;
    current_faculty_name?: string;
  } | null>(null);
  const [customClassCode, setCustomClassCode] = useState('');
  const [selectedFacultyId, setSelectedFacultyId] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [coordRes, facRes] = await Promise.all([
        api.get<{
          sections: RecordItem[];
          history: RecordItem[];
          faculty_sections: Record<string, string[]>;
        }>('/class-coordinators'),
        api.get<RecordItem[]>('/faculty'),
      ]);
      setSections(coordRes.sections || []);
      setHistory(coordRes.history || []);
      setFacultySections(coordRes.faculty_sections || {});
      setFacultyList(recordsFrom(facRes));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load class coordinator details.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (!modalTarget) return;
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) setModalTarget(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [modalTarget, busy]);

  const activeSectionCode = modalTarget
    ? (modalTarget.isCustomCode ? customClassCode.trim().toUpperCase() : modalTarget.class_code)
    : '';

  const saveAssignment = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeSectionCode || !selectedFacultyId) return;
    setBusy(true);
    setNotice('');
    setError('');
    try {
      await api.post('/class-coordinators/assign', {
        class_code: activeSectionCode,
        faculty_id: selectedFacultyId,
      });
      setNotice(`Assigned class coordinator for section ${activeSectionCode}.`);
      setModalTarget(null);
      setCustomClassCode('');
      setSelectedFacultyId('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to assign class coordinator.');
    } finally {
      setBusy(false);
    }
  };

  const removeAssignment = async (classCode: string) => {
    if (!window.confirm(`Remove the assigned class coordinator for section ${classCode}?`)) return;
    setBusy(true);
    setNotice('');
    setError('');
    try {
      await api.post('/class-coordinators/remove', { class_code: classCode });
      setNotice(`Removed class coordinator for section ${classCode}.`);
      setModalTarget(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to remove class coordinator.');
    } finally {
      setBusy(false);
    }
  };

  const q = search.trim().toLowerCase();
  const filteredSections = q
    ? sections.filter((s) =>
        [s.class_code, s.faculty_name, s.cabin, s.email, s.year_label]
          .some((v) => v !== null && v !== undefined && String(v).toLowerCase().includes(q)),
      )
    : sections;

  return (
    <>
      <PageHeading
        eyebrow="SECTION COORDINATION"
        title="Class Coordinator Details"
        description="Assign up to 2 sections per faculty member and track class coordinator changes across sections."
        action={
          <button
            className="button button-primary"
            onClick={() => {
              setModalTarget({ class_code: '', isCustomCode: true, current_faculty_id: null, current_faculty_name: 'Unassigned' });
              setCustomClassCode('');
              setSelectedFacultyId('');
            }}
          >
            + Assign Section Coordinator
          </button>
        }
      />

      {notice && <div className="notice" role="status">{notice}</div>}
      {error && <div className="alert alert-error" role="alert">{error}</div>}

      <div style={{ marginBottom: 18, padding: '10px 14px', borderRadius: 8, background: 'var(--bg-secondary)', border: '1px solid var(--border)', fontSize: 13 }}>
        <b>How student mapping works:</b> Every student belongs to a section via their <code>class_code</code> (e.g. <code>24S01</code>). Assigning a faculty member to a section here automatically links all students in that section to that coordinator and displays the coordinator&apos;s name, cabin, and contact details on each student&apos;s profile. Each faculty member can coordinate up to <b>2 sections</b>.
      </div>

      {modalTarget && (
        <div
          className="modal-backdrop"
          onClick={() => {
            if (!busy) setModalTarget(null);
          }}
        >
          <form
            role="dialog"
            aria-modal="true"
            aria-label="Assign Class Coordinator"
            className="modal-dialog modal-dialog-sm"
            onClick={(e) => e.stopPropagation()}
            onSubmit={saveAssignment}
          >
            <div className="section-title-row" style={{ marginBottom: 12 }}>
              <div>
                <p className="eyebrow" style={{ margin: 0 }}>SECTION CLASS COORDINATOR</p>
                <h3 style={{ margin: '4px 0 0' }}>
                  {modalTarget.isCustomCode ? 'Assign Section Coordinator' : `Section ${modalTarget.class_code}`}
                </h3>
              </div>
              <button
                type="button"
                className="text-button"
                disabled={busy}
                onClick={() => setModalTarget(null)}
              >
                Cancel ✕
              </button>
            </div>

            {modalTarget.current_faculty_name && modalTarget.current_faculty_name !== 'Unassigned' && (
              <div style={{ margin: '0 0 12px', padding: '8px 12px', background: 'var(--bg-secondary)', borderRadius: 6, fontSize: 12, border: '1px solid var(--border)' }}>
                Current Coordinator: <b>{modalTarget.current_faculty_name}</b>
                <span className="muted" style={{ display: 'block', marginTop: 2 }}>
                  Changing coordinator automatically logs a history entry below.
                </span>
              </div>
            )}

            <div style={{ display: 'grid', gap: 12 }}>
              {modalTarget.isCustomCode && (
                <label style={{ display: 'block', fontSize: 12 }}>
                  Section Class Code *
                  <input
                    required
                    placeholder="e.g. 24S01"
                    value={customClassCode}
                    onChange={(e) => setCustomClassCode(e.target.value)}
                    style={{ width: '100%', marginTop: 6 }}
                  />
                </label>
              )}

              <label style={{ display: 'block', fontSize: 12 }}>
                Select Faculty Member (max 2 sections) *
                <select
                  required
                  value={selectedFacultyId}
                  onChange={(e) => setSelectedFacultyId(e.target.value)}
                  style={{ width: '100%', marginTop: 6 }}
                >
                  <option value="">Choose active faculty…</option>
                  {facultyList.map((f) => {
                    const fid = String(f.id);
                    const assignedList = facultySections[fid] || [];
                    const otherCount = assignedList.filter((code) => code !== activeSectionCode).length;
                    const atLimit = otherCount >= 2;
                    return (
                      <option key={fid} value={fid} disabled={atLimit}>
                        {String(f.full_name)} · Cabin {String(f.cabin || '—')} ({otherCount}/2 sections{atLimit ? ' — Max reached' : ''})
                      </option>
                    );
                  })}
                </select>
              </label>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 18 }}>
              <button className="button button-primary" disabled={busy || !activeSectionCode || !selectedFacultyId} style={{ flex: 1 }}>
                {busy ? 'Saving…' : 'Confirm Assignment'}
              </button>
              {!modalTarget.isCustomCode && modalTarget.current_faculty_id && (
                <button
                  type="button"
                  className="button button-outline"
                  style={{ color: 'var(--error-text)', borderColor: 'var(--error-border)' }}
                  disabled={busy}
                  onClick={() => void removeAssignment(modalTarget.class_code)}
                >
                  Remove
                </button>
              )}
              <button
                type="button"
                className="button button-outline"
                disabled={busy}
                onClick={() => setModalTarget(null)}
              >
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}

      {loading ? (
        <LoadingState label="Loading section class coordinators…" />
      ) : (
        <>
          <div className="search-filter-row" style={{ marginBottom: 16 }}>
            <input
              type="search"
              placeholder="Filter sections by class code, faculty name, or cabin…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          {filteredSections.length === 0 ? (
            <EmptyState
              icon="▤"
              title="No active sections found"
              message="Import student records, upload a timetable, or click + Assign Section Coordinator to map a section."
            />
          ) : (
            <div className="record-grid">
              {filteredSections.map((sec) => {
                const code = String(sec.class_code);
                const isAssigned = Boolean(sec.faculty_id && sec.faculty_name !== 'Unassigned');
                return (
                  <article className="record-card" key={code}>
                    <div className="record-card-top">
                      <span className="badge badge-accent">
                        {code}{sec.batch ? ` · ${String(sec.batch)} Batch (${String(sec.year_label)})` : ''}
                      </span>
                      <span className="record-avatar">
                        {isAssigned ? String(sec.faculty_name).slice(0, 1).toUpperCase() : '?'}
                      </span>
                    </div>
                    <h3>{isAssigned ? String(sec.faculty_name) : 'Unassigned'}</h3>
                    <p className="muted" style={{ fontSize: 12 }}>
                      {String(sec.student_count ?? 0)} student(s) in section {code}
                    </p>

                    <dl>
                      <div><dt>Cabin</dt><dd>{String(sec.cabin || '—')}</dd></div>
                      <div><dt>Email</dt><dd>{String(sec.email || '—')}</dd></div>
                      <div><dt>Phone</dt><dd>{String(sec.phone || '—')}</dd></div>
                      <div><dt>Office hours</dt><dd>{String(sec.office_hours || '—')}</dd></div>
                    </dl>

                    <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
                      <button
                        className="button button-outline"
                        style={{ flex: 1 }}
                        onClick={() => {
                          setModalTarget({
                            class_code: code,
                            isCustomCode: false,
                            current_faculty_id: sec.faculty_id ? String(sec.faculty_id) : null,
                            current_faculty_name: String(sec.faculty_name || 'Unassigned'),
                          });
                          setSelectedFacultyId(sec.faculty_id ? String(sec.faculty_id) : '');
                        }}
                      >
                        {`${isAssigned ? 'Change' : 'Assign'} ↗`}
                      </button>
                      {isAssigned && (
                        <button
                          className="button button-outline"
                          style={{ padding: '6px 10px', color: 'var(--error-text)', borderColor: 'var(--error-border)' }}
                          title="Remove class coordinator"
                          onClick={() => void removeAssignment(code)}
                        >
                          ✕
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {/* CLASS COORDINATOR REASSIGNMENT HISTORY (HOD & ADMIN) */}
          <div style={{ marginTop: 36 }}>
            <div style={{ marginBottom: 12 }}>
              <p className="eyebrow">AUDIT TRAIL</p>
              <h2 style={{ margin: 0 }}>Class Coordinator Change History</h2>
              <p className="muted" style={{ fontSize: 13, margin: '2px 0 0' }}>
                Tracks every class coordinator assignment, change, and removal per section.
              </p>
            </div>

            {history.length === 0 ? (
              <div className="upload-panel" style={{ padding: '16px 20px' }}>
                <p className="muted" style={{ margin: 0 }}>
                  No class coordinator changes recorded yet. History is automatically logged whenever a section&apos;s coordinator is assigned or changed.
                </p>
              </div>
            ) : (
              <div className="timetable-grid-wrap">
                <table className="timetable-grid-table">
                  <thead>
                    <tr>
                      <th>Date &amp; Time</th>
                      <th>Section</th>
                      <th>Previous Coordinator</th>
                      <th>New Coordinator</th>
                      <th>Changed By</th>
                    </tr>
                  </thead>
                  <tbody>
                    {history.map((h) => (
                      <tr key={String(h.id)}>
                        <td style={{ fontSize: 12 }}>
                          {new Date(String(h.changed_at)).toLocaleDateString()} {new Date(String(h.changed_at)).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </td>
                        <td><span className="badge">{String(h.class_code)}</span></td>
                        <td style={{ color: 'var(--text-secondary)' }}>{String(h.old_faculty_name)}</td>
                        <td style={{ color: 'var(--primary-blue)', fontWeight: 600 }}>{String(h.new_faculty_name)}</td>
                        <td style={{ fontSize: 12 }}>{String(h.changed_by_name || 'Leadership')}</td>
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
  const [actionError, setActionError] = useState('');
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

  // View & Edit Procedure modal state
  const [viewingProc, setViewingProc] = useState<RecordItem | null>(null);
  const [editingProc, setEditingProc] = useState<RecordItem | null>(null);
  const [epTitle, setEpTitle] = useState('');
  const [epCategory, setEpCategory] = useState('Certificate');
  const [epDesc, setEpDesc] = useState('');
  const [epSteps, setEpSteps] = useState('');
  const [epDocs, setEpDocs] = useState('');
  const [epFacId, setEpFacId] = useState('');

  // Edit Document modal state
  const [editingDoc, setEditingDoc] = useState<RecordItem | null>(null);
  const [edTitle, setEdTitle] = useState('');
  const [edCategory, setEdCategory] = useState('Regulations');
  const [edDesc, setEdDesc] = useState('');
  const [edFile, setEdFile] = useState<File | null>(null);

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

  useEffect(() => {
    if (!editingProc && !editingDoc) return;
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        setEditingProc(null);
        setEditingDoc(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editingProc, editingDoc, busy]);

  const createProcedure = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setNotice('');
    setActionError('');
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
      setActionError(err instanceof Error ? err.message : 'Unable to create procedure.');
    } finally {
      setBusy(false);
    }
  };

  const openEditProcedure = (proc: RecordItem) => {
    setActionError('');
    setNotice('');
    setEditingDoc(null);
    setEditingProc(proc);
    setEpTitle(String(proc.title || ''));
    setEpCategory(String(proc.category || 'Certificate'));
    setEpDesc(String(proc.description || ''));
    setEpSteps(Array.isArray(proc.steps) ? (proc.steps as unknown[]).map(String).join('\n') : '');
    setEpDocs(Array.isArray(proc.required_documents) ? (proc.required_documents as unknown[]).map(String).join(', ') : '');
    setEpFacId(proc.responsible_faculty_id ? String(proc.responsible_faculty_id) : '');
  };

  const saveEditProcedure = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingProc?.id) return;
    setBusy(true);
    setNotice('');
    setActionError('');
    try {
      const stepsArr = epSteps.split('\n').map((s) => s.trim()).filter(Boolean);
      const docsArr = epDocs.split(',').map((d) => d.trim()).filter(Boolean);
      await api.patch(`/procedures/${editingProc.id}`, {
        title: epTitle,
        category: epCategory,
        description: epDesc,
        steps: stepsArr,
        required_documents: docsArr,
        responsible_faculty_id: epFacId || undefined,
      });
      setNotice('Procedure updated successfully.');
      setEditingProc(null);
      await load();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to update procedure.');
    } finally {
      setBusy(false);
    }
  };

  const createDocument = async (e: FormEvent) => {
    e.preventDefault();
    if (!dFile) return;
    setBusy(true);
    setNotice('');
    setActionError('');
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
      setActionError(err instanceof Error ? err.message : 'Unable to upload document.');
    } finally {
      setBusy(false);
    }
  };

  const openEditDocument = (doc: RecordItem) => {
    setActionError('');
    setNotice('');
    setEditingProc(null);
    setEditingDoc(doc);
    setEdTitle(String(doc.title || ''));
    setEdCategory(String(doc.category || 'Regulations'));
    setEdDesc(String(doc.description || ''));
    setEdFile(null);
  };

  const saveEditDocument = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingDoc?.id) return;
    setBusy(true);
    setNotice('');
    setActionError('');
    try {
      if (edFile) {
        const form = new FormData();
        form.append('title', edTitle);
        form.append('category', edCategory);
        form.append('description', edDesc);
        form.append('file', edFile);
        await api.patch(`/documents/${editingDoc.id}`, form);
      } else {
        await api.patch(`/documents/${editingDoc.id}`, {
          title: edTitle,
          category: edCategory,
          description: edDesc,
        });
      }
      setNotice('Document updated successfully.');
      setEditingDoc(null);
      setEdFile(null);
      await load();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to update document.');
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadDoc = async (doc: RecordItem) => {
    if (!doc.storage_path) return;
    setActionError('');
    setNotice('Preparing download…');
    try {
      await api.downloadDocument(
        String(doc.storage_path),
        String(doc.original_filename || doc.title || 'document.pdf'),
        typeof doc.mime_type === 'string' ? doc.mime_type : undefined,
      );
      setNotice('');
    } catch (err) {
      setNotice('');
      setActionError(err instanceof Error ? err.message : 'Download failed.');
    }
  };

  const handleOpenDoc = async (doc: RecordItem) => {
    if (!doc.storage_path) return;
    setActionError('');
    setNotice('Opening document…');
    try {
      await api.openDocument(
        String(doc.storage_path),
        String(doc.original_filename || doc.title || 'document.pdf'),
        typeof doc.mime_type === 'string' ? doc.mime_type : undefined,
      );
      setNotice('');
    } catch (err) {
      setNotice('');
      setActionError(err instanceof Error ? err.message : 'Unable to open document.');
    }
  };

  const deleteProcedure = async (proc: RecordItem) => {
    if (!proc.id) return;
    if (!window.confirm(`Delete procedure "${recordTitle(proc)}"? This cannot be undone.`)) return;
    setBusy(true);
    setActionError('');
    setNotice('');
    try {
      await api.delete(`/procedures/${proc.id}`);
      setNotice('Procedure deleted.');
      await load();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to delete procedure.');
    } finally {
      setBusy(false);
    }
  };

  const deleteDocument = async (doc: RecordItem) => {
    if (!doc.id) return;
    if (!window.confirm(`Delete document "${recordTitle(doc)}"? This cannot be undone.`)) return;
    setBusy(true);
    setActionError('');
    setNotice('');
    try {
      await api.delete(`/documents/${doc.id}`);
      setNotice('Document deleted.');
      await load();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to delete document.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeading
        eyebrow="RESOURCE MANAGEMENT"
        title="Procedures & Documents Management"
        description="Publish, edit, or delete official departmental procedures and documents."
      />

      {notice && <div className="notice" role="status">{notice}</div>}
      {actionError && <div className="alert alert-error" role="alert">{actionError}</div>}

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
                <div style={{ display: 'flex', gap: 8, flexShrink: 0, alignItems: 'center' }}>
                  <button type="button" className="button button-outline" onClick={() => setViewingProc(p)}>
                    View ↗
                  </button>
                  <button type="button" className="button button-outline" disabled={busy} onClick={() => openEditProcedure(p)}>
                    Edit
                  </button>
                  <button type="button" className="text-button danger-text" disabled={busy} onClick={() => void deleteProcedure(p)}>
                    Delete
                  </button>
                </div>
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
                <div style={{ display: 'flex', gap: 8, flexShrink: 0, alignItems: 'center' }}>
                  <button type="button" className="button button-outline" onClick={() => void handleOpenDoc(d)}>
                    View ↗
                  </button>
                  <button type="button" className="button button-outline" onClick={() => void handleDownloadDoc(d)}>
                    Download ↓
                  </button>
                  <button type="button" className="button button-outline" disabled={busy} onClick={() => openEditDocument(d)}>
                    Edit
                  </button>
                  <button type="button" className="text-button danger-text" disabled={busy} onClick={() => void deleteDocument(d)}>
                    Delete
                  </button>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      {editingProc && (
        <div
          className="modal-backdrop"
          onClick={() => {
            if (!busy) setEditingProc(null);
          }}
        >
          <form
            role="dialog"
            aria-modal="true"
            aria-label="Edit Procedure"
            className="modal-dialog"
            onClick={(e) => e.stopPropagation()}
            onSubmit={saveEditProcedure}
          >
            <div className="section-title-row" style={{ marginBottom: 14 }}>
              <div>
                <p className="eyebrow" style={{ margin: 0 }}>EDIT PROCEDURE</p>
                <h3 style={{ margin: '4px 0 0' }}>{recordTitle(editingProc)}</h3>
              </div>
              <button type="button" className="text-button" disabled={busy} onClick={() => setEditingProc(null)}>
                Cancel ✕
              </button>
            </div>
            <div className="form-grid">
              <label>
                Procedure Title
                <input required value={epTitle} onChange={(e) => setEpTitle(e.target.value)} />
              </label>
              <label>
                Category
                <select value={epCategory} onChange={(e) => setEpCategory(e.target.value)}>
                  <option value="Certificate">Certificate</option>
                  <option value="Permission">Permission / OD</option>
                  <option value="Leave">Leave Request</option>
                  <option value="Exam">Examination</option>
                  <option value="General">General</option>
                </select>
              </label>
              <label className="field-wide">
                Description
                <input value={epDesc} onChange={(e) => setEpDesc(e.target.value)} />
              </label>
              <label className="field-wide">
                Steps (One per line)
                <textarea rows={3} value={epSteps} onChange={(e) => setEpSteps(e.target.value)} />
              </label>
              <label>
                Required Documents (comma separated)
                <input value={epDocs} onChange={(e) => setEpDocs(e.target.value)} />
              </label>
              <label>
                Who to approach (Faculty in charge)
                <select value={epFacId} onChange={(e) => setEpFacId(e.target.value)}>
                  <option value="">Department Office (Default)</option>
                  {facultyList.map((f) => (
                    <option key={String(f.id)} value={String(f.id)}>
                      {String(f.full_name)} ({String(f.cabin || 'Cabin —')})
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 18 }}>
              <button type="button" className="button button-outline" disabled={busy} onClick={() => setEditingProc(null)}>
                Cancel
              </button>
              <button className="button button-primary" disabled={busy}>
                {busy ? 'Saving…' : 'Save Procedure'}
              </button>
            </div>
          </form>
        </div>
      )}

      {editingDoc && (
        <div
          className="modal-backdrop"
          onClick={() => {
            if (!busy) setEditingDoc(null);
          }}
        >
          <form
            role="dialog"
            aria-modal="true"
            aria-label="Edit Document"
            className="modal-dialog"
            onClick={(e) => e.stopPropagation()}
            onSubmit={saveEditDocument}
          >
            <div className="section-title-row" style={{ marginBottom: 14 }}>
              <div>
                <p className="eyebrow" style={{ margin: 0 }}>EDIT DOCUMENT</p>
                <h3 style={{ margin: '4px 0 0' }}>{recordTitle(editingDoc)}</h3>
              </div>
              <button type="button" className="text-button" disabled={busy} onClick={() => setEditingDoc(null)}>
                Cancel ✕
              </button>
            </div>
            <div className="form-grid">
              <label>
                Document Title
                <input required value={edTitle} onChange={(e) => setEdTitle(e.target.value)} />
              </label>
              <label>
                Category
                <select value={edCategory} onChange={(e) => setEdCategory(e.target.value)}>
                  <option value="Regulations">Regulations</option>
                  <option value="Syllabus">Syllabus</option>
                  <option value="Calendar">Academic Calendar</option>
                  <option value="Form">Official Form</option>
                  <option value="General">General</option>
                </select>
              </label>
              <label className="field-wide">
                Description
                <input value={edDesc} onChange={(e) => setEdDesc(e.target.value)} />
              </label>
              <label className="field-wide">
                Replace PDF Document (optional — current: {String(editingDoc.original_filename || 'stored PDF')})
                <input type="file" accept=".pdf,application/pdf" onChange={(e) => setEdFile(e.target.files?.[0] || null)} />
              </label>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 18 }}>
              <button type="button" className="button button-outline" disabled={busy} onClick={() => setEditingDoc(null)}>
                Cancel
              </button>
              <button className="button button-primary" disabled={busy}>
                {busy ? 'Saving…' : 'Save Document'}
              </button>
            </div>
          </form>
        </div>
      )}

      <ProcedureDetailModal procedure={viewingProc} onClose={() => setViewingProc(null)} />
    </>
  );
}

// --------------------------------------------------------------------
// SECTION E1: ADMIN DIRECTORY PAGE
// --------------------------------------------------------------------
function AdminDirectoryPage() {
  const [searchParams] = useSearchParams();
  const initialTab = searchParams.get('tab') === 'students' ? 'students' : 'faculty';
  const [tab, setTab] = useState<'faculty' | 'students'>(initialTab);
  const [faculty, setFaculty] = useState<RecordItem[]>([]);
  const [students, setStudents] = useState<RecordItem[]>([]);

  useEffect(() => {
    const paramTab = searchParams.get('tab');
    if (paramTab === 'students' || paramTab === 'faculty') {
      setTab(paramTab);
    }
  }, [searchParams]);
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

  // Single add state - Faculty / Staff / Admin
  const [facRole, setFacRole] = useState<'faculty' | 'hod' | 'admin'>('faculty');
  const [facId, setFacId] = useState('');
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
  const [stuPhone, setStuPhone] = useState('');
  const [stuParentName, setStuParentName] = useState('');
  const [stuParentPhone, setStuParentPhone] = useState('');
  const [stuAddress, setStuAddress] = useState('');

  // Edit Faculty state
  const [editingFaculty, setEditingFaculty] = useState<RecordItem | null>(null);
  const [editName, setEditName] = useState('');
  const [editDesignation, setEditDesignation] = useState('');
  const [editCabin, setEditCabin] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editOfficeHours, setEditOfficeHours] = useState('');
  const [editBusy, setEditBusy] = useState(false);

  // Edit Student state
  const [editingStudent, setEditingStudent] = useState<RecordItem | null>(null);
  const [editStuRegNo, setEditStuRegNo] = useState('');
  const [editStuName, setEditStuName] = useState('');
  const [editStuClassCode, setEditStuClassCode] = useState('');
  const [editStuPhone, setEditStuPhone] = useState('');
  const [editStuParentName, setEditStuParentName] = useState('');
  const [editStuParentPhone, setEditStuParentPhone] = useState('');
  const [editStuAddress, setEditStuAddress] = useState('');
  const [editStuBusy, setEditStuBusy] = useState(false);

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

      // Strict schema validation on CSV/Excel header columns before row parsing
      const headerKeys = new Set(
        Object.keys(rawRows[0]).map((k) => k.toLowerCase().trim().replace(/[^a-z0-9_]/g, '_')),
      );

      if (tab === 'faculty') {
        const hasFacCodeCol = ['faculty_id', 'faculty_code', 'staff_id', 'id'].some((k) => headerKeys.has(k));
        const hasFacIdCol = ['alias_or_email', 'alias', 'faculty_alias', 'email', 'official_email'].some((k) => headerKeys.has(k));
        const hasFacNameCol = ['display_name', 'name', 'full_name', 'faculty_name', 'staff_name'].some((k) => headerKeys.has(k));
        const hasStudentOnlyCols = ['register_number', 'reg_no', 'reg_number', 'roll_number', 'roll_no'].some((k) => headerKeys.has(k));
        if (hasStudentOnlyCols) {
          setError('Schema mismatch: this file looks like a Student CSV (contains register_number/roll_no). Switch to Student Directory or upload a Faculty CSV with: faculty_id, alias_or_email, display_name, designation, cabin, phone, office_hours.');
          setPreviewRows([]);
          return;
        }
        if (!hasFacCodeCol || !hasFacIdCol || !hasFacNameCol) {
          setError(
            `Invalid Faculty CSV schema. Expected columns: faculty_id, alias_or_email (or email/alias), and display_name (or name). Found: ${Array.from(headerKeys).join(', ') || 'none'}.`,
          );
          setPreviewRows([]);
          return;
        }
      } else {
        const hasRegCol = ['register_number', 'reg_no', 'reg_number', 'student_id', 'roll_number', 'roll_no'].some((k) => headerKeys.has(k));
        const hasStuNameCol = ['name', 'student_name', 'display_name', 'full_name'].some((k) => headerKeys.has(k));
        const hasClassCol = ['class_code', 'class', 'section', 'sec'].some((k) => headerKeys.has(k));
        const hasFacultyOnlyCols = ['alias_or_email', 'faculty_alias', 'cabin', 'office_hours'].some((k) => headerKeys.has(k));
        if (hasFacultyOnlyCols) {
          setError('Schema mismatch: this file looks like a Faculty CSV (contains alias_or_email/cabin/office_hours). Switch to Faculty Directory or upload a Student CSV with: register_number, name, class_code.');
          setPreviewRows([]);
          return;
        }
        if (!hasRegCol || !hasStuNameCol || !hasClassCol) {
          setError(
            `Invalid Student CSV schema. Required columns: register_number, name, class_code. Found: ${Array.from(headerKeys).join(', ') || 'none'}.`,
          );
          setPreviewRows([]);
          return;
        }
      }

      const parsedList: Array<{ rowNum: number; data: Record<string, any>; errors: string[]; isValid: boolean }> = [];
      const seenUnique = new Set<string>();
      const seenFacIds = new Set<string>();

      if (tab === 'faculty') {
        rawRows.forEach((r, idx) => {
          const rowNum = idx + 2;
          const norm: Record<string, string> = {};
          Object.entries(r).forEach(([k, v]) => {
            const cleanKey = k.toLowerCase().trim().replace(/[^a-z0-9_]/g, '_');
            norm[cleanKey] = String(v ?? '').trim();
          });

          const facultyId = (norm['faculty_id'] || norm['faculty_code'] || norm['staff_id'] || norm['id'] || '').trim();
          const aliasOrEmail = (norm['alias_or_email'] || norm['alias'] || norm['faculty_alias'] || norm['email'] || norm['official_email'] || '').trim().toLowerCase();
          const displayName = norm['display_name'] || norm['name'] || norm['full_name'] || norm['faculty_name'] || norm['staff_name'] || '';
          const designation = norm['designation'] || norm['title'] || norm['role'] || 'Faculty';
          const cabin = norm['cabin'] || norm['office'] || norm['room'] || norm['cabin_number'] || '';
          const phone = norm['phone'] || norm['mobile'] || norm['contact'] || '';
          const officeHours = norm['office_hours'] || norm['visiting_hours'] || '';

          const errors: string[] = [];
          if (!facultyId) {
            errors.push('Missing faculty_id');
          } else {
            if (/\s/.test(facultyId) || !/^[A-Za-z0-9_-]+$/.test(facultyId)) {
              errors.push('faculty_id cannot contain spaces or special characters');
            }
            if (facultyId.length < 6) {
              errors.push('faculty_id must be at least 6 characters (used as initial password)');
            }
            const facIdKey = facultyId.toLowerCase();
            if (seenFacIds.has(facIdKey)) {
              errors.push(`Duplicate faculty_id in file: ${facultyId}`);
            } else {
              seenFacIds.add(facIdKey);
            }
          }
          if (!aliasOrEmail) {
            errors.push('Missing alias or email');
          } else if (/\s/.test(aliasOrEmail)) {
            errors.push('Alias/email cannot contain spaces');
          } else if (aliasOrEmail.includes('@')) {
            if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(aliasOrEmail)) errors.push('Invalid email format');
          } else if (!/^[a-z0-9._-]+$/i.test(aliasOrEmail)) {
            errors.push('Alias may only use letters, digits, dots, underscores, or hyphens');
          }
          if (!displayName) errors.push('Missing display name');

          const resolvedEmail = aliasOrEmail.includes('@') ? aliasOrEmail : (aliasOrEmail ? `${aliasOrEmail}@kare.ac.in` : '');
          if (resolvedEmail) {
            if (seenUnique.has(resolvedEmail)) {
              errors.push(`Duplicate alias/email in file: ${aliasOrEmail}`);
            } else {
              seenUnique.add(resolvedEmail);
            }
          }

          parsedList.push({
            rowNum,
            data: { faculty_id: facultyId, alias_or_email: aliasOrEmail, display_name: displayName, designation, cabin, phone, office_hours: officeHours },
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
          const classCode = (norm['class_code'] || norm['class'] || norm['section'] || norm['sec'] || '').toUpperCase();
          const suppliedEmail = (norm['email'] || norm['student_email'] || norm['mail'] || '').trim().toLowerCase();
          const phone = norm['phone'] || norm['student_phone'] || norm['mobile'] || norm['contact'] || '';
          const parentName = norm['parent_name'] || norm['guardian_name'] || norm['father_name'] || norm['parent'] || '';
          const parentPhone = norm['parent_phone'] || norm['parent_mobile'] || norm['parent_contact'] || norm['guardian_phone'] || '';
          const address = norm['address'] || norm['home_address'] || norm['residential_address'] || '';
          const batch = extractBatchFromClassCode(classCode);
          const graduated = batch ? isBatchGraduated(batch) : false;
          const derivedYear = batch ? calculateYearFromBatch(batch) : null;
          const yearNum = graduated ? null : derivedYear;

          const errors: string[] = [];
          if (!regNo) {
            errors.push('Missing register_number');
          } else {
            if (/\s/.test(regNo) || !/^[A-Za-z0-9_-]+$/.test(regNo)) {
              errors.push('register_number cannot contain spaces or special characters');
            }
            if (regNo.length < 6) {
              errors.push('register_number must be at least 6 characters (used as initial password)');
            }
          }
          if (!name) errors.push('Missing student name');
          if (!classCode) {
            errors.push('Missing class_code');
          } else if (!/^[0-9]{2}[A-Za-z0-9]+$/.test(classCode)) {
            errors.push('Invalid class_code format (expected batch prefix e.g. 24S01)');
          } else if (!graduated && (yearNum === null || yearNum < 1)) {
            errors.push('Cannot derive batch/year from class_code (expected e.g. 24S01)');
          }

          const expectedEmail = regNo ? `${regNo.toLowerCase()}@kare.ac.in` : '';
          if (suppliedEmail && expectedEmail && suppliedEmail !== expectedEmail) {
            errors.push(`Email "${suppliedEmail}" does not match ${expectedEmail}`);
          }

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
              email: expectedEmail,
              phone,
              parent_name: parentName,
              parent_phone: parentPhone,
              address,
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
        skippedCount?: number;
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
            ? `Successfully imported ${res.count} faculty record(s) with confirmed logins.`
            : `Successfully imported ${res.count} student record(s) (email: {reg}@kare.ac.in, initial password: {reg}).`,
        );
        setPreviewRows([]);
        setBulkFile(null);
        setPanelMode('none');
      } else if (res.count > 0) {
        setNotice(
          `Created ${res.count} new account(s). ${res.skippedCount ? `${res.skippedCount} already-existing account(s) ignored.` : `${rowErrors.length} row(s) skipped/errored.`}`,
        );
        setPreviewRows([]);
        setBulkFile(null);
        setPanelMode('none');
        if (res.auth_warning) setError(res.auth_warning);
      } else if (res.skippedCount && res.skippedCount > 0 && !res.auth_warning) {
        setNotice(`0 new accounts created — all ${res.skippedCount} row(s) already existed and were ignored.`);
      } else {
        setError(res.auth_warning || 'No records were imported. Check the row details below.');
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
    setNotice('');
    setError('');
    setBulkRowErrors([]);
    setCreatedCredentials([]);
    const normalizedAliasOrEmail = facAliasOrEmail.trim().toLowerCase();
    const normalizedFacId = facId.trim();
    if (facRole !== 'admin') {
      if (!normalizedFacId || /\s/.test(normalizedFacId) || !/^[A-Za-z0-9_-]+$/.test(normalizedFacId)) {
        setError('Faculty ID is required and cannot contain spaces or special characters.');
        return;
      }
      if (normalizedFacId.length < 6) {
        setError('Faculty ID must be at least 6 characters (used as initial password).');
        return;
      }
    }
    setSingleBusy(true);
    try {
      const res = await api.post<{ credentials?: Array<{ email: string; password: string; role: string }>; auth_warning?: string }>('/faculty', {
        faculty_id: facRole === 'admin' ? undefined : normalizedFacId,
        alias_or_email: normalizedAliasOrEmail,
        display_name: facName.trim(),
        role: facRole,
        designation: facRole === 'admin' ? 'Administrator' : (facDesignation.trim() || (facRole === 'hod' ? 'Head of Department' : 'Faculty')),
        cabin: facRole === 'admin' ? '' : facCabin.trim(),
        phone: facRole === 'admin' ? '' : facPhone.trim(),
        office_hours: facRole === 'admin' ? '' : facOfficeHours.trim(),
      });
      if (res.credentials?.length) setCreatedCredentials(res.credentials);
      if (res.auth_warning || !res.credentials?.length) {
        setError(res.auth_warning || 'Auth login was not provisioned for this account.');
        return;
      }
      setNotice(`${facRole === 'admin' ? 'Administrator' : facRole === 'hod' ? 'HOD' : 'Faculty'} account "${facName.trim()}" and confirmed login provisioned.`);
      setFacRole('faculty'); setFacId(''); setFacAliasOrEmail(''); setFacName(''); setFacDesignation(''); setFacCabin(''); setFacPhone(''); setFacOfficeHours('');
      setPanelMode('none');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create account.');
    } finally {
      setSingleBusy(false);
    }
  };

  const submitSingleStudent = async (e: FormEvent) => {
    e.preventDefault();
    setNotice('');
    setError('');
    setBulkRowErrors([]);
    setCreatedCredentials([]);
    const normalizedRegNo = stuRegNo.trim();
    const normalizedClassCode = stuClassCode.trim().toUpperCase();
    if (!normalizedRegNo || /\s/.test(normalizedRegNo) || normalizedRegNo.length < 6) {
      setError('Register number must be at least 6 characters with no spaces (used as initial password).');
      return;
    }
    if (!/^[0-9]{2}[A-Za-z0-9]+$/.test(normalizedClassCode)) {
      setError('Class code must start with a 2-digit admission batch (e.g. 24S01).');
      return;
    }
    setSingleBusy(true);
    try {
      const batch = extractBatchFromClassCode(normalizedClassCode);
      const graduated = batch ? isBatchGraduated(batch) : false;
      const calculatedYear = graduated ? null : (batch ? calculateYearFromBatch(batch) : (parseInt(stuYear, 10) || 1));
      const res = await api.post<{ credentials?: Array<{ email: string; password: string; role: string }>; auth_warning?: string }>('/students', {
        register_number: normalizedRegNo,
        name: stuName.trim(),
        class_code: normalizedClassCode,
        year: calculatedYear ?? undefined,
        phone: stuPhone.trim() || undefined,
        parent_name: stuParentName.trim() || undefined,
        parent_phone: stuParentPhone.trim() || undefined,
        address: stuAddress.trim() || undefined,
      });
      if (res.credentials?.length) setCreatedCredentials(res.credentials);
      if (res.auth_warning || !res.credentials?.length) {
        setError(res.auth_warning || 'Auth login was not provisioned for this student record.');
        return;
      }
      setNotice(`Student "${stuName.trim()}" (${normalizedRegNo.toLowerCase()}@kare.ac.in) created with confirmed login.`);
      setStuRegNo(''); setStuName(''); setStuClassCode(''); setStuYear('3');
      setStuPhone(''); setStuParentName(''); setStuParentPhone(''); setStuAddress('');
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

  const openStudentEdit = (s: RecordItem) => {
    setEditingStudent(s);
    setEditStuRegNo(String(s.register_number || s.student_id || ''));
    setEditStuName(String(s.name || s.display_name || ''));
    setEditStuClassCode(String(s.class_code || s.section || ''));
    setEditStuPhone(String(s.phone || ''));
    setEditStuParentName(String(s.parent_name || ''));
    setEditStuParentPhone(String(s.parent_phone || ''));
    setEditStuAddress(String(s.address || ''));
  };

  const saveStudentEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingStudent?.id) return;
    setEditStuBusy(true);
    setNotice('');
    setError('');
    try {
      await api.patch(`/students/${editingStudent.id}`, {
        register_number: editStuRegNo.trim(),
        name: editStuName.trim(),
        class_code: editStuClassCode.trim().toUpperCase(),
        phone: editStuPhone.trim(),
        parent_name: editStuParentName.trim(),
        parent_phone: editStuParentPhone.trim(),
        address: editStuAddress.trim(),
      });
      setNotice(`Updated details for student "${editStuName.trim()}".`);
      setEditingStudent(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update student details.');
    } finally {
      setEditStuBusy(false);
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
        [s.name, s.display_name, s.register_number, s.student_id, s.email, s.class_code, s.section, s.phone, s.parent_name, s.parent_phone, s.address]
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
              {panelMode === 'bulk' ? '✕ Close Import' : 'Upload CSV/Excel'}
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
            <strong>Skipped / Already-Existing & Row Errors ({bulkRowErrors.length})</strong>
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
            <div style={{ display: 'flex', gap: 10 }}>
              <button
                type="button"
                className="text-button"
                onClick={() => {
                  const csv = ['email,role,initial_password', ...createdCredentials.map((c) => `"${c.email}","${c.role}","${c.password.replace(/"/g, '""')}"`)].join('\n');
                  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = 'campus-connect-credentials.csv';
                  a.click();
                  URL.revokeObjectURL(url);
                }}
              >
                Download CSV ↓
              </button>
              <button type="button" className="text-button" onClick={() => setCreatedCredentials([])}>Dismiss ✕</button>
            </div>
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
                ? 'Expected columns: faculty_id, alias_or_email, display_name, designation, cabin, phone, office_hours (initial password = faculty_id, min 6 chars).'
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
                          <th>Faculty ID</th>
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
                          <th>Phone</th>
                          <th>Parent / Phone</th>
                          <th>Address</th>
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
                            <td><b>{r.data.faculty_id || '—'}</b></td>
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
                            <td>{r.data.phone || '—'}</td>
                            <td>{r.data.parent_name || r.data.parent_phone ? `${r.data.parent_name || '—'}${r.data.parent_phone ? ` (${r.data.parent_phone})` : ''}` : '—'}</td>
                            <td>{r.data.address || '—'}</td>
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
            <h2>Add Single {tab === 'faculty' ? 'Staff / Authorized Account' : 'Student'}</h2>
            <p className="muted">Automatically generates confirmed @kare.ac.in login credentials.</p>
          </div>

          {tab === 'faculty' ? (
            <form onSubmit={submitSingleFaculty} className="form-grid">
              <label>
                Account Role *
                <select value={facRole} onChange={(e) => setFacRole(e.target.value as 'faculty' | 'hod' | 'admin')}>
                  <option value="faculty">Faculty</option>
                  <option value="hod">HOD / Department Head</option>
                  <option value="admin">Administrator</option>
                </select>
              </label>
              {facRole !== 'admin' && (
                <label>
                  Faculty ID (min 6 chars, also initial password) *
                  <input
                    required
                    minLength={6}
                    placeholder="e.g. FAC_101"
                    value={facId}
                    onChange={(e) => setFacId(e.target.value)}
                    onBlur={(e) => setFacId(e.target.value.trim())}
                  />
                </label>
              )}
              <label>
                Alias or Email *
                <input
                  required
                  placeholder={facRole === 'admin' ? 'e.g. admin2 or admin2@kare.ac.in' : 'e.g. faculty1 or faculty1@kare.ac.in'}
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
              {facRole !== 'admin' && (
                <>
                  <label>
                    Designation
                    <input
                      placeholder={facRole === 'hod' ? 'Head of Department' : 'e.g. Assistant Professor'}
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
                </>
              )}
              <div style={{ gridColumn: '1 / -1', background: 'var(--bg-secondary)', padding: '10px 14px', borderRadius: 6, fontSize: 13, border: '1px solid var(--border)' }}>
                <b>Auto-Generated Credentials:</b>
                <div style={{ marginTop: 4 }}>
                  Email:{' '}
                  <code>
                    {facAliasOrEmail.trim()
                      ? (facAliasOrEmail.trim().includes('@')
                        ? facAliasOrEmail.trim().toLowerCase()
                        : `${facAliasOrEmail.trim().toLowerCase()}@kare.ac.in`)
                      : '—'}
                  </code>
                </div>
                <div>
                  Initial Password:{' '}
                  <code>
                    {facRole === 'admin'
                      ? 'Auto-generated secure password (shown after creation)'
                      : (facId.trim() || 'Enter Faculty ID (min 6 chars)')}
                  </code>
                </div>
              </div>
              <div style={{ gridColumn: '1 / -1', marginTop: 10 }}>
                <button className="button button-primary" disabled={singleBusy}>
                  {singleBusy ? 'Saving…' : 'Create Account & Save Record'}
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={submitSingleStudent} className="form-grid">
              <label>
                Register Number (Roll Number, min 6 chars) *
                <input
                  required
                  minLength={6}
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
              <label>
                Student Phone
                <input
                  placeholder="e.g. +91 9876543210"
                  value={stuPhone}
                  onChange={(e) => setStuPhone(e.target.value)}
                />
              </label>
              <label>
                Parent / Guardian Name
                <input
                  placeholder="e.g. Mr. R. Kumar"
                  value={stuParentName}
                  onChange={(e) => setStuParentName(e.target.value)}
                />
              </label>
              <label>
                Parent Phone
                <input
                  placeholder="e.g. +91 9876501234"
                  value={stuParentPhone}
                  onChange={(e) => setStuParentPhone(e.target.value)}
                />
              </label>
              <label className="field-wide">
                Home Address
                <input
                  placeholder="Residential address"
                  value={stuAddress}
                  onChange={(e) => setStuAddress(e.target.value)}
                />
              </label>
              <div style={{ gridColumn: '1 / -1', background: 'var(--bg-secondary)', padding: '10px 14px', borderRadius: 6, fontSize: 13, border: '1px solid var(--border)' }}>
                <b>Auto-Generated Credentials:</b>
                <div style={{ marginTop: 4 }}>Email: <code>{stuRegNo.trim() ? `${stuRegNo.trim().toLowerCase()}@kare.ac.in` : '—'}</code></div>
                <div>Initial Password: <code>{stuRegNo.trim() ? stuRegNo.trim() : '—'}</code></div>
              </div>
              <div style={{ gridColumn: '1 / -1', marginTop: 10 }}>
                <button className="button button-primary" disabled={singleBusy}>
                  {singleBusy ? 'Saving…' : 'Create Account & Save Student Record'}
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
                  Edit Cabin & Details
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
                  <th>Phone</th>
                  <th>Parent & Contact</th>
                  <th>Address</th>
                  <th>Status</th>
                  <th>Actions</th>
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
                    <td>{String(s.phone || '—')}</td>
                    <td>
                      {s.parent_name || s.parent_phone
                        ? `${String(s.parent_name || '—')}${s.parent_phone ? ` (${String(s.parent_phone)})` : ''}`
                        : '—'}
                    </td>
                    <td style={{ maxWidth: 180 }}>{String(s.address || '—')}</td>
                    <td>
                      {s.is_graduated ? (
                        <span className="badge badge-neutral">Graduated</span>
                      ) : (
                        <span className="badge" style={{ background: 'var(--cyan-tint)', color: 'var(--secondary-blue)' }}>Active</span>
                      )}
                    </td>
                    <td>
                      <button
                        className="button button-outline button-small"
                        onClick={() => openStudentEdit(s)}
                      >
                        Edit Details
                      </button>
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

      {/* STUDENT EDIT MODAL (ADMIN: IDENTITY + PERSONAL DETAILS) */}
      {editingStudent && (
        <div
          className="modal-backdrop"
          onClick={() => {
            if (!editStuBusy) setEditingStudent(null);
          }}
        >
          <form
            role="dialog"
            aria-modal="true"
            aria-label="Edit Student Details"
            className="modal-dialog"
            onClick={(e) => e.stopPropagation()}
            onSubmit={saveStudentEdit}
          >
            <div className="section-title-row" style={{ marginBottom: 16 }}>
              <div>
                <p className="eyebrow" style={{ margin: 0 }}>EDIT STUDENT DETAILS</p>
                <h2 style={{ margin: '4px 0 0 0' }}>{String(editingStudent.name || editingStudent.register_number)}</h2>
                <small className="muted">{String(editingStudent.email || '')}</small>
              </div>
              <button type="button" className="text-button" disabled={editStuBusy} onClick={() => setEditingStudent(null)}>
                ✕ Close
              </button>
            </div>

            <div className="form-grid">
              <label>
                Register Number *
                <input
                  required
                  minLength={6}
                  value={editStuRegNo}
                  onChange={(e) => setEditStuRegNo(e.target.value)}
                />
              </label>
              <label>
                Student Name *
                <input
                  required
                  value={editStuName}
                  onChange={(e) => setEditStuName(e.target.value)}
                />
              </label>
              <label>
                Class Code *
                <input
                  required
                  value={editStuClassCode}
                  onChange={(e) => setEditStuClassCode(e.target.value)}
                  placeholder="e.g. 24S01"
                />
              </label>
              <label>
                Student Phone
                <input
                  value={editStuPhone}
                  onChange={(e) => setEditStuPhone(e.target.value)}
                  placeholder="e.g. +91 9876543210"
                />
              </label>
              <label>
                Parent / Guardian Name
                <input
                  value={editStuParentName}
                  onChange={(e) => setEditStuParentName(e.target.value)}
                  placeholder="e.g. Mr. R. Kumar"
                />
              </label>
              <label>
                Parent Phone
                <input
                  value={editStuParentPhone}
                  onChange={(e) => setEditStuParentPhone(e.target.value)}
                  placeholder="e.g. +91 9876501234"
                />
              </label>
              <label className="field-wide">
                Home Address
                <textarea
                  rows={3}
                  value={editStuAddress}
                  onChange={(e) => setEditStuAddress(e.target.value)}
                  placeholder="Residential address"
                />
              </label>
            </div>

            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 18 }}>
              <button type="button" className="button button-outline" disabled={editStuBusy} onClick={() => setEditingStudent(null)}>
                Cancel
              </button>
              <button type="submit" className="button button-primary" disabled={editStuBusy}>
                {editStuBusy ? 'Saving…' : 'Save Student Details'}
              </button>
            </div>
          </form>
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
  const [lastUploadedId, setLastUploadedId] = useState('');
  const [error, setError] = useState('');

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
    setLastUploadedId('');
    setError('');
    try {
      const form = new FormData();
      form.append('file', file);
      const uploaded = await api.post<RecordItem>('/timetables/upload', form);
      const msgText =
        typeof uploaded?.processing_message === 'string' && uploaded.processing_message
          ? uploaded.processing_message
          : 'Timetable PDF uploaded.';
      setMessage(`${msgText} Open Review & Publish to make it live for faculty and students.`);
      setLastUploadedId(uploaded?.id ? String(uploaded.id) : '');
      setFile(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to upload timetable.');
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

      {message && (
        <div className="notice" role="status" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <span>{message}</span>
          {lastUploadedId && (
            <Link className="button button-primary" to={`/app/timetable/${lastUploadedId}`}>
              Review &amp; Publish →
            </Link>
          )}
        </div>
      )}
      {error && <div className="alert alert-error" role="alert">{error}</div>}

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
  const [selectedFacultyKey, setSelectedFacultyKey] = useState<string>('');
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

  const facultyGroups = (() => {
    const groups = new Map<string, { key: string; label: string; count: number }>();
    entries.forEach((e) => {
      const key = String(e.faculty_id || e.faculty_alias || e.faculty_name || 'unknown');
      const namePart = String(e.faculty_name || e.faculty_alias || e.faculty_id || 'Faculty');
      const codePart = e.faculty_code ? ` (${String(e.faculty_code)})` : e.faculty_alias ? ` (${String(e.faculty_alias)})` : '';
      const existing = groups.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        groups.set(key, { key, label: `${namePart}${codePart}`, count: 1 });
      }
    });
    return Array.from(groups.values()).sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
  })();

  useEffect(() => {
    if (facultyGroups.length === 0) {
      if (selectedFacultyKey) setSelectedFacultyKey('');
      return;
    }
    if (!facultyGroups.some((g) => g.key === selectedFacultyKey)) {
      setSelectedFacultyKey(facultyGroups[0].key);
    }
  }, [facultyGroups, selectedFacultyKey]);

  const activeGroupIdx = Math.max(0, facultyGroups.findIndex((g) => g.key === selectedFacultyKey));
  const activeFacultyKey = facultyGroups[activeGroupIdx]?.key || '';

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
        description="Verify extracted weekly timetable charts per faculty before publishing."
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
            <>
              <div className="upload-panel" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 16 }}>
                <div style={{ flex: '1 1 260px' }}>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 600 }}>
                    Faculty Timetable ({facultyGroups.length} faculty · {entries.length} total periods)
                    <select
                      aria-label="Select faculty timetable"
                      value={activeFacultyKey}
                      onChange={(e) => setSelectedFacultyKey(e.target.value)}
                      style={{ width: '100%', marginTop: 6 }}
                    >
                      {facultyGroups.map((g) => (
                        <option key={g.key} value={g.key}>
                          {g.label} — {g.count} periods
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <button
                    type="button"
                    className="button button-outline"
                    disabled={activeGroupIdx <= 0}
                    onClick={() => facultyGroups[activeGroupIdx - 1] && setSelectedFacultyKey(facultyGroups[activeGroupIdx - 1].key)}
                  >
                    ← Prev Faculty
                  </button>
                  <span className="muted" style={{ fontSize: 12 }}>
                    {activeGroupIdx + 1} / {facultyGroups.length}
                  </span>
                  <button
                    type="button"
                    className="button button-outline"
                    disabled={activeGroupIdx >= facultyGroups.length - 1}
                    onClick={() => facultyGroups[activeGroupIdx + 1] && setSelectedFacultyKey(facultyGroups[activeGroupIdx + 1].key)}
                  >
                    Next Faculty →
                  </button>
                </div>
              </div>

              <div className="timetable-grid-wrap">
                <table className="timetable-grid-table">
                  <thead>
                    <tr>
                      <th>Day</th>
                      {PERIOD_SLOTS.map((slot) => (
                        <th key={slot.period}>
                          Period {slot.period}
                          <small style={{ display: 'block', fontWeight: 400, color: 'var(--muted)' }}>
                            {slot.start}-{slot.end}
                          </small>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {SCHEDULE_DAYS.map((dayCfg) => (
                      <tr key={dayCfg.day_of_week}>
                        <td>{dayCfg.name}</td>
                        {PERIOD_SLOTS.map((slot) => {
                          const cellItems = entries
                            .map((entry, entryIndex) => ({ entry, entryIndex }))
                            .filter(({ entry }) => {
                              const eKey = String(entry.faculty_id || entry.faculty_alias || entry.faculty_name || 'unknown');
                              return (
                                eKey === activeFacultyKey &&
                                Number(entry.day_of_week) === dayCfg.day_of_week &&
                                Number(entry.period_number) === slot.period
                              );
                            });

                          if (cellItems.length === 0) {
                            return (
                              <td key={slot.period}>
                                <div className="slot-card slot-free">
                                  <span style={{ fontSize: 10, color: 'var(--text-secondary)' }}>FREE</span>
                                </div>
                              </td>
                            );
                          }

                          return (
                            <td key={slot.period}>
                              <div style={{ display: 'grid', gap: 6 }}>
                                {cellItems.map(({ entry, entryIndex }) => (
                                  <div className="slot-card slot-taught" key={String(entry.id ?? entryIndex)} style={{ display: 'grid', gap: 4 }}>
                                    {canPublish && item.data?.status === 'review' ? (
                                      <>
                                        <input
                                          aria-label={`course_label ${dayCfg.name} period ${slot.period}`}
                                          value={String(entry.course_label ?? '')}
                                          placeholder="Course"
                                          style={{ fontSize: 11, padding: '3px 6px' }}
                                          onChange={(e) => editEntry(entryIndex, 'course_label', e.target.value)}
                                        />
                                        <input
                                          aria-label={`class_name ${dayCfg.name} period ${slot.period}`}
                                          value={String(entry.class_name ?? '')}
                                          placeholder="Class"
                                          style={{ fontSize: 11, padding: '3px 6px' }}
                                          onChange={(e) => editEntry(entryIndex, 'class_name', e.target.value)}
                                        />
                                        <input
                                          aria-label={`room_number ${dayCfg.name} period ${slot.period}`}
                                          value={String(entry.room_number ?? '')}
                                          placeholder="Room"
                                          style={{ fontSize: 11, padding: '3px 6px' }}
                                          onChange={(e) => editEntry(entryIndex, 'room_number', e.target.value)}
                                        />
                                      </>
                                    ) : (
                                      <>
                                        <b>{displayValue(entry.course_label)}</b>
                                        <span>{displayValue(entry.class_name)}</span>
                                        <small style={{ display: 'block' }}>Room {displayValue(entry.room_number)}</small>
                                      </>
                                    )}
                                  </div>
                                ))}
                              </div>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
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

  // Selected faculty / procedure for detailed floating modal view
  const {
    selectedFaculty,
    setSelectedFaculty,
    loadingFaculty,
    facultyError,
    openFacultyProfile,
  } = useFacultyProfileModal(user.role === 'faculty');
  const [selectedProcedure, setSelectedProcedure] = useState<RecordItem | null>(null);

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

  return (
    <>
      <PageHeading
        eyebrow="CSE KNOWLEDGE"
        title="Department Search"
        description="Search verified faculty by name or role (e.g. non-cgpa coordinator), procedures, and official documents."
        action={
          <Link to="/app" className="button button-outline">
            ← Back to Overview
          </Link>
        }
      />

      {facultyError && <div className="alert alert-error" role="alert">{facultyError}</div>}
      {loadingFaculty && <LoadingState label="Loading faculty profile and availability…" />}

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
                      {user.role === 'faculty' ? 'View Profile →' : 'View Profile & Availability →'}
                    </button>
                  )}
                  {r.type === 'procedure' && (
                    <button
                      className="text-button"
                      style={{ marginTop: 8, display: 'inline-block' }}
                      onClick={() => setSelectedProcedure(r)}
                    >
                      View Procedure Details →
                    </button>
                  )}
                  {r.storage_path ? (
                    <button
                      className="text-button"
                      onClick={() =>
                        void api.downloadDocument(
                          String(r.storage_path),
                          String(r.original_filename || r.title || 'document.pdf'),
                          typeof r.mime_type === 'string' ? r.mime_type : undefined,
                        )
                      }
                    >
                      Download document ↓
                    </button>
                  ) : null}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      <FacultyPublicProfileModal
        faculty={selectedFaculty}
        onClose={() => setSelectedFaculty(null)}
        hideAvailability={user.role === 'faculty'}
      />
      <ProcedureDetailModal procedure={selectedProcedure} onClose={() => setSelectedProcedure(null)} />
    </>
  );
}

// --------------------------------------------------------------------
// SECTION E2: ADMIN PAGE (USER ACCOUNTS)
// --------------------------------------------------------------------
function AdminPage({ currentUserId }: { currentUserId?: string }) {
  const [users, setUsers] = useState<RecordItem[]>([]);
  const [facultyRecords, setFacultyRecords] = useState<RecordItem[]>([]);
  const [studentRecords, setStudentRecords] = useState<RecordItem[]>([]);
  const [adminSearch, setAdminSearch] = useState('');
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

  const toggleUser = async (record: RecordItem) => {
    if (!record.id) return;
    const active = record.is_active !== true;
    if (!active && !window.confirm(`Deactivate ${recordTitle(record)}?`)) return;
    setBusy(true);
    setNotice('');
    setError('');
    try {
      await api.patch(`/users/${record.id}/active?active=${active}`, {});
      setNotice(`Account ${active ? 'activated' : 'deactivated'} for ${recordTitle(record)}.`);
      setSelectedUserIds((prev) => prev.filter((id) => id !== String(record.id)));
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update user.');
    } finally {
      setBusy(false);
    }
  };

  const deleteSingleUser = async (record: RecordItem) => {
    if (!record.id) return;
    if (!window.confirm(`Permanently delete ${recordTitle(record)} (${String(record.email || '')})? This removes their login and directory profile.`)) return;
    setBusy(true);
    setNotice('');
    setError('');
    try {
      const res = await api.delete<{ deleted?: boolean; warning?: string }>(`/users/${record.id}`);
      setNotice(res?.warning ? `Deleted ${recordTitle(record)}. ${res.warning}` : `Deleted account for ${recordTitle(record)}.`);
      setSelectedUserIds((prev) => prev.filter((id) => id !== String(record.id)));
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete account.');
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

  const deleteSelected = async () => {
    if (selectedUserIds.length === 0) return;
    if (!window.confirm(`Permanently delete ${selectedUserIds.length} selected account(s)? This removes their logins and directory profiles.`)) return;
    setBusy(true);
    setNotice('');
    setError('');
    try {
      const res = await api.post<{ count: number; warning?: string }>('/users/bulk-delete', { user_ids: selectedUserIds });
      setNotice(res?.warning ? `Deleted ${res.count} account(s). ${res.warning}` : `Deleted ${res.count} selected account(s).`);
      setSelectedUserIds([]);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete selected accounts.');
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
        description="Manage registered accounts, reset passwords, and activate or deactivate user access."
      />

      {notice && <div className="notice" role="status">{notice}</div>}
      {error && <div className="alert alert-error" role="alert">{error}</div>}

      <section className="section-block">
        <div className="section-title-row">
          <div>
            <p className="eyebrow">USER ACCOUNTS</p>
            <h2>
              Registered accounts ({qLower ? `${filteredUsers.length} of ${users.length}` : users.length})
            </h2>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            {selectedUserIds.length > 0 && (
              <>
                <button
                  type="button"
                  className="button button-outline"
                  style={{ color: 'var(--error-text)', borderColor: 'var(--error-border)' }}
                  disabled={busy}
                  onClick={() => void deactivateSelected()}
                >
                  Deactivate selected ({selectedUserIds.length})
                </button>
                <button
                  type="button"
                  className="button button-outline"
                  style={{ color: 'var(--error-text)', borderColor: 'var(--error-border)' }}
                  disabled={busy}
                  onClick={() => void deleteSelected()}
                >
                  Delete selected ({selectedUserIds.length})
                </button>
              </>
            )}
            <button type="button" className="text-button" disabled={busy} onClick={() => void load()}>Refresh ↻</button>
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
              const selectableVisibleIds = filteredUsers
                .filter(({ user: u }) => u.id && String(u.id) !== currentUserId)
                .map(({ user: u }) => String(u.id));
              const allVisibleSelected =
                selectableVisibleIds.length > 0 && selectableVisibleIds.every((id) => selectedUserIds.includes(id));
              return (
                <div className="document-row" style={{ background: 'var(--bg-secondary)', padding: '8px 16px', justifyContent: 'space-between' }}>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, margin: 0, cursor: 'pointer', fontSize: 12 }}>
                    <input
                      type="checkbox"
                      style={{ width: 15, height: 15 }}
                      checked={allVisibleSelected}
                      disabled={selectableVisibleIds.length === 0}
                      onChange={(e) => {
                        if (e.target.checked) {
                          setSelectedUserIds((prev) => Array.from(new Set([...prev, ...selectableVisibleIds])));
                        } else {
                          setSelectedUserIds((prev) => prev.filter((id) => !selectableVisibleIds.includes(id)));
                        }
                      }}
                    />
                    Select all ({selectableVisibleIds.length})
                  </label>
                  <span className="muted" style={{ fontSize: 11 }}>{selectedUserIds.length} selected</span>
                </div>
              );
            })()}
            {filteredUsers.map(({ user: u, linkedFac, linkedStu }) => {
              const uid = String(u.id || '');
              const isSelf = Boolean(currentUserId && uid === currentUserId);
              const isChecked = uid !== '' && selectedUserIds.includes(uid);
              const extraParts: string[] = [];
              if (linkedStu?.register_number) extraParts.push(`Reg: ${String(linkedStu.register_number)}`);
              if (linkedStu?.class_code && linkedStu.class_code !== '—') extraParts.push(`Class ${String(linkedStu.class_code)}`);
              if (linkedFac?.faculty_id) extraParts.push(String(linkedFac.faculty_id));
              if (linkedFac?.cabin) extraParts.push(`Cabin ${String(linkedFac.cabin)}`);
              const passwordStatusLabel = u.last_password_changed_at
                ? `Changed by user on ${new Date(String(u.last_password_changed_at)).toLocaleDateString()}`
                : 'Password set by admin';
              return (
                <article className="document-row" key={uid}>
                  <input
                    type="checkbox"
                    aria-label={`Select ${recordTitle(u)}`}
                    style={{ width: 15, height: 15, flexShrink: 0, cursor: !isSelf && uid ? 'pointer' : 'not-allowed' }}
                    checked={isChecked}
                    disabled={isSelf || !uid}
                    onChange={(e) => {
                      if (!uid || isSelf) return;
                      setSelectedUserIds((prev) =>
                        e.target.checked ? [...prev, uid] : prev.filter((id) => id !== uid),
                      );
                    }}
                  />
                  <span className="document-icon">◉</span>
                  <div className="document-copy">
                    <h3>
                      {recordTitle(u)} <span className="badge">{String(u.role)}</span>{' '}
                      <span className={u.last_password_changed_at ? 'badge badge-accent' : 'badge badge-muted'}>
                        {passwordStatusLabel}
                      </span>
                    </h3>
                    <p>
                      {String(u.email)}
                      {extraParts.length > 0 ? ` · ${extraParts.join(' · ')}` : ''}
                      {' · '}
                      {u.is_active ? 'Active' : 'Inactive'}
                    </p>
                  </div>
                  <div style={{ display: 'flex', gap: 8, flexShrink: 0, flexWrap: 'wrap' }}>
                    <button type="button" className="button button-outline" disabled={busy} onClick={() => void resetUserPassword(u)}>
                      Reset password
                    </button>
                    <button
                      type="button"
                      className="button button-outline"
                      disabled={busy || isSelf}
                      title={isSelf ? 'You cannot deactivate your own account' : undefined}
                      onClick={() => void toggleUser(u)}
                    >
                      {u.is_active ? 'Deactivate' : 'Activate'}
                    </button>
                    <button
                      type="button"
                      className="button button-outline"
                      style={!isSelf ? { color: 'var(--error-text)', borderColor: 'var(--error-border)' } : undefined}
                      disabled={busy || isSelf}
                      title={isSelf ? 'You cannot delete your own account' : undefined}
                      onClick={() => void deleteSingleUser(u)}
                    >
                      Delete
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
