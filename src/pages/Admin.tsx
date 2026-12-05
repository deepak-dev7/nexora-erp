import { useState, type FormEvent } from 'react';
import { Archive, DatabaseBackup, KeyRound, Pencil, Plus, RotateCcw, ShieldCheck } from 'lucide-react';
import { currencies, roleNames, roles, type Role } from '../../shared/business';
import { toMinor } from '../../shared/format';
import { api, message, useQuery, type Data } from '../api';
import { useWorkspace } from '../context';
import { initials } from '../components/Shell';
import { AsyncForm, Badge, Button, Confirmation, ErrorState, Field, IconButton, Loading, Modal, Option, PageHeader, Panel, SearchBox, Table, dateLabel, field, matches, timeLabel } from '../components/ui';

type Account = Data<'users:list'>[number];
export function Users() {
  const { user, notify } = useWorkspace();
  const query = useQuery('users:list', {});
  const [search, setSearch] = useState('');
  const [modal, setModal] = useState<{ account?: Account }>();
  const [archive, setArchive] = useState<Account>();
  const accounts = query.data?.filter(account => matches(search, account.name, account.email, roleNames[account.roleCode as Role])) ?? [];
  return <>
    <PageHeader title="Users and Roles" description="Manage local accounts and workspace permissions." actions={<Button variant="primary" onClick={() => setModal({})}><Plus size={17} /> Add user</Button>} />
    <Panel><div className="table-toolbar"><SearchBox value={search} onChange={setSearch} label="Search users" placeholder="Search by name, email, or role…" /><span className="table-count">{accounts.length} users</span></div>
      {query.error && <ErrorState error={query.error} retry={query.refresh} />}{query.loading && !query.data && <Loading />}
      {query.data && <Table headers={['User', 'Role', 'Status', 'Created', '']} rows={accounts.map(account => ({ key: account.id, cells: [
        <div className="person-cell"><span className="avatar">{initials(account.name)}</span><div className="stack"><strong>{account.name}</strong><small>{account.email}</small></div></div>,
        <Badge tone="indigo">{roleNames[account.roleCode as Role]}</Badge>, account.archivedAt ? <Badge>Archived</Badge> : account.demo ? <Badge tone="indigo">Demo account</Badge> : account.mustChange ? <Badge tone="warning">Password change due</Badge> : <Badge tone="success">Active</Badge>, dateLabel(account.createdAt),
        <div className="row-actions"><IconButton label={'Edit ' + account.name} onClick={() => setModal({ account })}><Pencil size={16} /></IconButton>{account.id !== user.id && <IconButton label={(account.archivedAt ? 'Restore ' : 'Archive ') + account.name} onClick={() => setArchive(account)}>{account.archivedAt ? <RotateCcw size={16} /> : <Archive size={16} />}</IconButton>}</div>,
      ] }))} />}
    </Panel>
    <Panel title="Role permissions"><div className="role-grid"><div><ShieldCheck size={20} /><strong>Administrator</strong><p>Full access to operations, system settings, accounts, and NEXORA Intelligence.</p></div><div><ShieldCheck size={20} /><strong>Manager</strong><p>Manage products, inventory, purchases, customers, suppliers, expenses, and reports.</p></div><div><ShieldCheck size={20} /><strong>Cashier</strong><p>Record sales in POS, add customers during checkout, and open their own receipts.</p></div></div></Panel>
    {modal && <Modal title={modal.account ? 'Edit user' : 'Add user'} close={() => setModal(undefined)}><AsyncForm close={() => setModal(undefined)} label={modal.account ? 'Save changes' : 'Create user'} submit={async values => {
      const self = modal.account?.id === user.id;
      await api('users:save', { id: modal.account?.id, name: field(values, 'name'), email: field(values, 'email'), roleCode: self ? 'ADMIN' : field(values, 'role') as Role, password: field(values, 'password') || undefined });
      query.refresh(); notify(modal.account ? 'User updated.' : 'User created. They must change their temporary password.');
    }}><div className="form-grid">
      <Field label="Full name" wide><input name="name" defaultValue={modal.account?.name} maxLength={120} required autoFocus /></Field>
      <Field label="Email" wide><input type="email" name="email" defaultValue={modal.account?.email} maxLength={160} required /></Field>
      <Field label="Role" wide><Option name="role" defaultValue={modal.account?.roleCode ?? 'CASHIER'} disabled={modal.account?.id === user.id}>{roles.map(role => <option key={role} value={role}>{roleNames[role]}</option>)}</Option></Field>
      {modal.account?.id !== user.id && <Field label={modal.account ? 'Reset temporary password (optional)' : 'Temporary password'} wide><input name="password" type="password" autoComplete="new-password" minLength={10} maxLength={72} required={!modal.account} /></Field>}
    </div></AsyncForm></Modal>}
    {archive && <Confirmation title={(archive.archivedAt ? 'Restore ' : 'Archive ') + archive.name + '?'} description={archive.archivedAt ? 'Restore access to this account.' : 'Disable sign-in while keeping the account’s business activity.'} action={async () => {
      await api('users:archive', { id: archive.id, archived: !archive.archivedAt }); query.refresh(); notify(archive.archivedAt ? 'User restored.' : 'User archived.');
    }} close={() => setArchive(undefined)} danger={!archive.archivedAt} />}
  </>;
}

function Audit() {
  const query = useQuery('audit:list', {});
  return <Panel title="Recent audit log" subtitle="Up to 150 of the latest recorded business events.">
    {query.error && <ErrorState error={query.error} retry={query.refresh} />}{query.loading && <Loading />}
    {query.data && <Table headers={['Event', 'Entity', 'User', 'Time', 'Details']} rows={query.data.map(item => ({ key: item.id, cells: [item.action, item.entity, item.user.name, timeLabel(item.createdAt), item.details || '—'] }))} />}
  </Panel>;
}

export function Settings() {
  const query = useQuery('settings:read', {});
  const { refresh, notify, setTheme } = useWorkspace();
  const [tab, setTab] = useState<'general' | 'data'>('general');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [keyToken, setKeyToken] = useState(0);
  const settings = query.data;

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setError('');
    const values = new FormData(event.currentTarget);
    try {
      const updated = await api('settings:save', { business: field(values, 'business'), address: field(values, 'address'), contact: field(values, 'contact'), currency: field(values, 'currency') as typeof currencies[number],
        taxBps: toMinor(field(values, 'tax')), prefix: field(values, 'prefix').toUpperCase(), theme: field(values, 'theme') as 'light' | 'dark',
        aiEndpoint: field(values, 'endpoint'), aiModel: field(values, 'model'), aiKey: field(values, 'key') || undefined, clearKey: values.has('clear') });
      setTheme(updated.theme); setKeyToken(value => value + 1); query.refresh(); await refresh(); notify('Settings saved.');
    } catch (err) { setError(message(err)); }
    finally { setBusy(false); }
  }
  async function backup() {
    setBusy(true);
    try { if (await api('settings:backup', {})) notify('Database backup saved.'); }
    catch (err) { notify(message(err), true); }
    finally { setBusy(false); }
  }
  return <>
    <PageHeader title="Settings" description="Configure your business, appearance, AI provider, and local data." />
    <div className="page-tabs"><Button variant={tab === 'general' ? 'primary' : 'secondary'} onClick={() => setTab('general')}>Preferences</Button><Button variant={tab === 'data' ? 'primary' : 'secondary'} onClick={() => setTab('data')}>Data and audit</Button></div>
    {tab === 'data' ? <><Panel title="Database backup" subtitle="Export a consistent SQLite snapshot of the current workspace." actions={<Button onClick={() => void backup()} disabled={busy}><DatabaseBackup size={17} /> Back up database</Button>}><p className="panel-note">The backup includes business records, local accounts, and conversation history. The AI key is stored separately.</p></Panel><Audit /></> : <>
      {query.error && <ErrorState error={query.error} retry={query.refresh} />}{query.loading && !settings && <Loading />}
      {settings && <form className="settings-form" onSubmit={save}>
        <Panel title="Business information" subtitle="These details are used on new invoices."><div className="panel-form form-grid">
          <Field label="Business name"><input name="business" defaultValue={settings.business} required maxLength={120} /></Field>
          <Field label="Contact information"><input name="contact" defaultValue={settings.contact} maxLength={120} /></Field>
          <Field label="Business address" wide><textarea name="address" defaultValue={settings.address} maxLength={600} rows={3} /></Field>
          <Field label="Currency"><Option name="currency" defaultValue={settings.currency}>{currencies.map(item => <option key={item}>{item}</option>)}</Option></Field>
          <Field label="Tax percentage"><input name="tax" type="number" min="0" max="100" step="0.01" defaultValue={(settings.taxBps / 100).toFixed(2)} required /></Field>
          <Field label="Invoice prefix"><input name="prefix" defaultValue={settings.prefix} maxLength={10} pattern="[A-Za-z0-9]+" required /></Field>
          <Field label="Appearance"><Option name="theme" defaultValue={settings.theme}><option value="light">Light</option><option value="dark">Dark</option></Option></Field>
        </div></Panel>
        <Panel title="NEXORA Intelligence" subtitle="Connect an OpenAI-compatible Chat Completions provider." actions={<Badge tone={settings.aiConfigured ? 'success' : 'indigo'}>{settings.aiConfigured ? 'API key configured' : 'Offline analytics'}</Badge>}>
          <div className="panel-form form-grid"><Field label="API base URL" wide><input name="endpoint" type="url" defaultValue={settings.aiEndpoint} maxLength={300} required /></Field>
            <Field label="Model"><input name="model" defaultValue={settings.aiModel} maxLength={120} required /></Field>
            <Field label="API key"><input key={keyToken} name="key" type="password" autoComplete="off" spellCheck={false} placeholder={settings.aiConfigured ? 'Leave blank to keep existing key' : 'Enter provider key'} maxLength={512} /></Field>
            <p className="panel-note field-wide"><KeyRound size={16} /> Keys are encrypted using the operating system’s secure storage.</p>
            {settings.aiConfigured && <label className="checkbox-line field-wide" key={'clear-' + keyToken}><input type="checkbox" name="clear" /> Remove saved API key</label>}
          </div>
        </Panel>
        {error && <ErrorState error={error} />}<div><Button type="submit" variant="primary" disabled={busy}>{busy ? 'Saving…' : 'Save settings'}</Button></div>
      </form>}
    </>}
  </>;
}
