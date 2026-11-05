with open('frontend/src/App.tsx', 'r', encoding='utf-8') as f:
    text = f.read()

# Normalize CRLF to LF for reliable replacements
text = text.replace('\r\n', '\n')

# 1. Remove DemoLogin type
text = text.replace("type DemoLogin = { role: User['role']; label: string };\n", "")

# 2. Remove demoLogin in App()
old_demo = """  const demoLogin = async (role: User['role']) => {
    setAuthError('');
    try {
      const current = await api.post<User>(`/auth/demo-login/${role}`);
      setUser(current);
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : 'Unable to open the demo account.');
    }
  };

"""
text = text.replace(old_demo, "")

# 3. Update LoginPage route
text = text.replace("onLogin={login} onDemoLogin={demoLogin}", "onLogin={login}")

# 4. Update LoginPage definition
old_login_def = """function LoginPage({ onLogin, onDemoLogin, error }: {
  onLogin: (email: string, password: string) => Promise<void>;
  onDemoLogin: (role: User['role']) => Promise<void>;
  error: string;
}) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [demoLogins, setDemoLogins] = useState<DemoLogin[]>([]);
  const [demoError, setDemoError] = useState('');
  useEffect(() => {
    let active = true;
    api.get<DemoLogin[]>('/auth/demo-logins')
      .then((logins) => { if (active) setDemoLogins(logins); })
      .catch((requestError: unknown) => {
        if (active && (!(requestError instanceof ApiError) || requestError.status !== 404)) {
          setDemoError(requestError instanceof Error ? requestError.message : 'Demo logins are unavailable.');
        }
      });
    return () => { active = false; };
  }, []);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    await onLogin(email, password);
    setBusy(false);
  };
  const submitDemo = async (role: User['role']) => {
    setBusy(true);
    await onDemoLogin(role);
    setBusy(false);
  };"""

new_login_def = """function LoginPage({ onLogin, error }: {
  onLogin: (email: string, password: string) => Promise<void>;
  error: string;
}) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    await onLogin(email, password);
    setBusy(false);
  };"""
text = text.replace(old_login_def, new_login_def)

# 5. Remove demo login panel JSX in LoginPage
old_panel = """          {demoError && <div className="alert alert-error" role="alert">{demoError}</div>}
          {demoLogins.length > 0 && <section className="demo-login-panel" aria-label="Development demo logins">
            <p className="eyebrow">LOCAL DEVELOPMENT DEMO</p>
            <p className="muted">Open a temporary demo role without a password. These accounts contain no real campus data.</p>
            <div className="demo-login-buttons">
              {demoLogins.map((demo) => <button key={demo.role} type="button" className="button button-outline" disabled={busy} onClick={() => void submitDemo(demo.role)}>
                {busy ? 'Opening…' : `Continue as ${demo.label}`}
              </button>)}
            </div>
          </section>}"""

text = text.replace(old_panel, "")

with open('frontend/src/App.tsx', 'w', encoding='utf-8') as f:
    f.write(text)

print("App.tsx updated successfully without demo logins.")
