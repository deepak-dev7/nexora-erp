import { lazy, Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { api, message, type Data } from './api';
import { WorkspaceContext } from './context';
import { AuthScreen, Brand } from './components/AuthScreen';
import { Shell, allowed, navigation } from './components/Shell';
import { ErrorState, Loading, Toast } from './components/ui';

const Overview = lazy(() => import('./pages/Overview'));
const POS = lazy(() => import('./pages/POS'));
const Sales = lazy(() => import('./pages/Sales'));
const Inventory = lazy(() => import('./pages/Inventory'));
const Contacts = lazy(() => import('./pages/Contacts'));
const Purchases = lazy(() => import('./pages/Purchases'));
const Expenses = lazy(() => import('./pages/Finance').then(module => ({ default: module.Expenses })));
const Reports = lazy(() => import('./pages/Finance').then(module => ({ default: module.Reports })));
const Users = lazy(() => import('./pages/Admin').then(module => ({ default: module.Users })));
const Settings = lazy(() => import('./pages/Admin').then(module => ({ default: module.Settings })));
const Intelligence = lazy(() => import('./pages/Intelligence'));

type Status = Data<'auth:status'>;
type Config = Data<'app:reference'>;
const entry = (status?: Status) => status?.user?.roleCode === 'CASHIER' ? '/pos' : '/overview';

export function App() {
  const navigate = useNavigate();
  const [status, setStatus] = useState<Status>();
  const [config, setConfig] = useState<Config>();
  const [theme, setTheme] = useState('light');
  const [error, setError] = useState('');
  const [toast, setToast] = useState<{ message: string; error?: boolean }>();
  const toastTimer = useRef<number>(undefined);

  const notify = useCallback((text: string, error = false) => {
    window.clearTimeout(toastTimer.current);
    setToast({ message: text, error });
    toastTimer.current = window.setTimeout(() => setToast(undefined), 4800);
  }, []);

  async function bootstrap() {
    setError('');
    try { const next = await api('auth:status', {}); setStatus(next); setTheme(next.theme); }
    catch (err) { setError(message(err)); }
  }
  useEffect(() => { void bootstrap(); return () => window.clearTimeout(toastTimer.current); }, []);
  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);
  useEffect(() => {
    if (!status?.user || status.user.mustChange) return;
    let active = true;
    void api('app:reference', {}).then(value => { if (active) setConfig(value); }, err => { if (active) setError(message(err)); });
    return () => { active = false; };
  }, [status]);

  async function refresh() {
    const next = await api('app:reference', {});
    setConfig(next);
  }
  function accept(next: Status) {
    setConfig(undefined); setStatus(next); setTheme(next.theme); setError('');
    navigate(entry(next), { replace: true });
  }
  async function signOut() {
    try { await api('auth:logout', {}); setToast(undefined); accept(await api('auth:status', {})); }
    catch (err) { notify(message(err), true); }
  }
  if (error) return <main className="loading-screen"><Brand /><ErrorState error={error} retry={() => void bootstrap()} /></main>;
  if (!status) return <main className="loading-screen"><Brand /><Loading /></main>;
  if (!status.user || status.user.mustChange) return <AuthScreen key={status.user?.id ?? 'login'} status={status} onSuccess={accept} />;
  if (!config) return <main className="loading-screen"><Brand /><Loading /></main>;
  const user = status.user;
  function access(url: string, page: ReactNode) {
    const item = navigation.flatMap(group => group.items).find(item => item.url === url);
    return item && allowed(item, user.roleCode) ? page : <Navigate to={entry(status)} replace />;
  }

  return <WorkspaceContext.Provider value={{ user, config, refresh, notify, setTheme }}>
    <Shell signOut={() => void signOut()} theme={theme}><Suspense fallback={<Loading />}><Routes>
      <Route path="/overview" element={access('/overview', <Overview />)} />
      <Route path="/pos" element={access('/pos', <POS />)} />
      <Route path="/sales/:id?" element={access('/sales', <Sales />)} />
      <Route path="/inventory" element={access('/inventory', <Inventory />)} />
      <Route path="/products" element={access('/products', <Inventory productsPage />)} />
      <Route path="/purchases/:id?" element={access('/purchases', <Purchases />)} />
      <Route path="/customers/:id?" element={access('/customers', <Contacts />)} />
      <Route path="/suppliers/:id?" element={access('/suppliers', <Contacts supplier />)} />
      <Route path="/expenses" element={access('/expenses', <Expenses />)} />
      <Route path="/reports" element={access('/reports', <Reports />)} />
      <Route path="/assistant" element={access('/assistant', <Intelligence />)} />
      <Route path="/users" element={access('/users', <Users />)} />
      <Route path="/settings" element={access('/settings', <Settings />)} />
      <Route path="*" element={<Navigate to={entry(status)} replace />} />
    </Routes></Suspense></Shell>
    {toast && <Toast value={toast} dismiss={() => setToast(undefined)} />}
  </WorkspaceContext.Provider>;
}
