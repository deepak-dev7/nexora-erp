import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { ArrowRight, Box, Eye, EyeOff, LayoutDashboard, LockKeyhole, ShieldCheck, ShoppingCart, Users } from 'lucide-react';
import { api, message, type Data } from '../api';
import { Button, ErrorState, Field, IconButton } from './ui';

export function Brand({ expanded = true }: { expanded?: boolean }) {
  return <div className="brand"><span className="brand-mark"><Box size={22} strokeWidth={2.1} aria-hidden /></span>{expanded && <span>NEXORA <b>ERP</b></span>}</div>;
}

type Status = Data<'auth:status'>;
type Values = { name: string; email: string; current: string; password: string };

export function AuthScreen({ status, onSuccess }: { status: Status; onSuccess: (status: Status) => void }) {
  const { register, handleSubmit } = useForm<Values>();
  const [busy, setBusy] = useState(false);
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState('');
  const change = Boolean(status.user?.mustChange);
  const setup = status.needsSetup;

  async function perform(values: Values) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const next = setup ? await api('auth:setup', { name: values.name, email: values.email, password: values.password })
        : change ? await api('auth:password', { current: values.current, password: values.password })
          : await api('auth:login', { email: values.email, password: values.password });
      onSuccess(next);
    } catch (err) { setError(message(err)); }
    finally { setBusy(false); }
  }

  return <main className="auth-layout">
    <section className="auth-aside"><Brand /><div className="auth-story"><span className="auth-brand-icon"><Box size={43} strokeWidth={1.25} /></span><h1>Intelligence<br />Meets Business.</h1><p>Manage sales, stock, and operations from one desktop workspace.</p></div><span className="auth-aside-footer"><ShieldCheck size={17} /> Data stays on this device</span></section>
    <section className="auth-main"><div className="auth-card">
      <span className="auth-lock"><LockKeyhole size={23} /></span>
      <h2>{setup ? 'Set up your workspace' : change ? 'Update your password' : 'Welcome back'}</h2>
      <p>{setup ? 'Create the first administrator account for this device.' : change ? 'Choose a password for your account to continue.' : 'Sign in to your NEXORA workspace.'}</p>
      <form className="auth-form" onSubmit={handleSubmit(perform)}>
        {setup && <Field label="Full name"><input autoFocus autoComplete="name" placeholder="Your name" required {...register('name')} /></Field>}
        {change ? <Field label="Temporary password"><input autoFocus type="password" autoComplete="current-password" required {...register('current')} /></Field>
          : <Field label="Email address"><input autoFocus={!setup} type="email" autoComplete="username" placeholder="you@company.com" required {...register('email')} /></Field>}
        <Field label={setup || change ? 'New password' : 'Password'}><div className="password-field"><input type={visible ? 'text' : 'password'} placeholder={setup || change ? 'At least 10 characters' : 'Enter your password'} minLength={setup || change ? 10 : 1} maxLength={72} autoComplete={setup || change ? 'new-password' : 'current-password'} required {...register('password')} /><IconButton label={visible ? 'Hide password' : 'Show password'} onClick={() => setVisible(!visible)}>{visible ? <EyeOff size={18} /> : <Eye size={18} />}</IconButton></div></Field>
        {error && <ErrorState error={error} />}
        <Button variant="primary" type="submit" disabled={busy}>{busy ? 'Please wait…' : setup ? 'Create workspace' : change ? 'Save password' : 'Sign in'}<ArrowRight size={17} /></Button>
        {change && <Button variant="ghost" onClick={async () => { await api('auth:logout', {}); onSuccess(await api('auth:status', {})); }}>Back to sign in</Button>}
      </form>
      {status.demo && !change && !setup && <div className="demo-picker"><div>Try a demo account</div><div className="demo-buttons">
        {[{ label: 'Admin', email: 'admin', icon: LayoutDashboard }, { label: 'Manager', email: 'manager', icon: Users }, { label: 'Cashier', email: 'cashier', icon: ShoppingCart }].map(({ label, email, icon: Icon }) => <Button key={email} disabled={busy} onClick={() => void perform({ name: '', current: '', email: email + '@nexora.example', password: 'NexoraDemo!2026' })}><Icon size={16} />{label}</Button>)}
      </div></div>}
    </div><footer>NEXORA ERP <span>© {new Date().getFullYear()} Deepak S.</span></footer></section>
  </main>;
}
