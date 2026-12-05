import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ArrowDownRight, ArrowRight, Bell, Boxes, ChevronDown, ChevronLeft, ChevronRight, CircleHelp, Command, LayoutDashboard,
  LogOut, Moon, Package, PanelLeft, ReceiptText, Search, Settings2, ShieldCheck, ShoppingBag, ShoppingCart, Sparkles,
  Sun, Truck, Users, Wallet, ChartNoAxesCombined, KeyRound, TriangleAlert, type LucideIcon,
} from 'lucide-react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { api, message, useQuery } from '../api';
import { roleNames, type Role } from '../../shared/business';
import { useWorkspace } from '../context';
import { Brand } from './AuthScreen';
import { AsyncForm, Badge, Button, Empty, Field, IconButton, Modal, field, matches, periodRange } from './ui';

type Nav = { title: string; url: string; icon: LucideIcon; roles?: Role[] };
const managers: Role[] = ['ADMIN', 'MANAGER'];
const admins: Role[] = ['ADMIN'];
export const navigation: { title: string; items: Nav[] }[] = [
  { title: 'Workspace', items: [
    { title: 'Overview', url: '/overview', icon: LayoutDashboard, roles: managers },
    { title: 'Point of Sale', url: '/pos', icon: ShoppingCart, roles: ['ADMIN', 'CASHIER'] },
    { title: 'Sales', url: '/sales', icon: ReceiptText },
  ] },
  { title: 'Operations', items: [
    { title: 'Inventory', url: '/inventory', icon: Boxes, roles: managers },
    { title: 'Products', url: '/products', icon: Package, roles: managers },
    { title: 'Purchases', url: '/purchases', icon: ShoppingBag, roles: managers },
    { title: 'Customers', url: '/customers', icon: Users, roles: managers },
    { title: 'Suppliers', url: '/suppliers', icon: Truck, roles: managers },
    { title: 'Expenses', url: '/expenses', icon: Wallet, roles: managers },
  ] },
  { title: 'Intelligence', items: [
    { title: 'Reports', url: '/reports', icon: ChartNoAxesCombined, roles: managers },
    { title: 'AI Assistant', url: '/assistant', icon: Sparkles, roles: admins },
  ] },
  { title: 'Administration', items: [
    { title: 'Users and Roles', url: '/users', icon: ShieldCheck, roles: admins },
    { title: 'Settings', url: '/settings', icon: Settings2, roles: admins },
  ] },
];

export const allowed = (item: Nav, role: Role) => !item.roles || item.roles.includes(role);
export function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0]?.toUpperCase()).join('');
}

function Notifications({ close }: { close: () => void }) {
  const query = useQuery('dashboard:read', periodRange('Today'));
  const navigate = useNavigate();
  return <div className="popover notification-popover"><div className="popover-title"><h3>Notifications</h3>{query.data && <Badge tone="indigo">{query.data.lowCount} stock alerts</Badge>}</div>
    {query.error && <p className="popover-message">{query.error}</p>}
    {query.loading && !query.data && <p className="popover-message">Checking stock…</p>}
    {query.data?.low.length === 0 && <Empty title="You’re up to date" />}
    {query.data?.low.map(item => <button key={item.id} className="notification-item" onClick={() => { navigate('/inventory?search=' + encodeURIComponent(item.sku)); close(); }}><span className="notice-icon"><TriangleAlert size={16} /></span><span><strong>{item.name}</strong><small>{item.stock} remaining · Reorder at {item.reorderLevel}</small></span><ChevronRight size={16} /></button>)}
  </div>;
}

function GlobalSearch({ close }: { close: () => void }) {
  const { user } = useWorkspace();
  const navigate = useNavigate();
  const [input, setInput] = useState('');
  const catalog = useQuery('catalog:products', {});
  const matchesNav = navigation.flatMap(group => group.items).filter(item => allowed(item, user.roleCode) && matches(input, item.title));
  const matchesProduct = input.trim() ? catalog.data?.filter(product => matches(input, product.name, product.sku, product.barcode)).slice(0, 6) ?? [] : [];
  function go(url: string) { navigate(url); close(); }
  return <Modal title="Search workspace" close={close}>
    <div className="global-search-modal"><label className="search-box"><Search size={18} /><input autoFocus aria-label="Search workspace" value={input} onChange={event => setInput(event.target.value)} placeholder="Find a page, product, or SKU" onKeyDown={event => {
      if (event.key === 'Enter' && matchesNav[0]) go(matchesNav[0].url);
      else if (event.key === 'Enter' && matchesProduct[0]) go((user.roleCode === 'CASHIER' ? '/pos' : '/inventory') + '?search=' + encodeURIComponent(matchesProduct[0].sku));
    }} /></label>
    {matchesNav.slice(0, 7).map(item => <button key={item.url} className="search-result" onClick={() => go(item.url)}><item.icon size={17} /><span>{item.title}</span><ArrowRight size={15} /></button>)}
    {matchesProduct.map(product => <button key={product.id} className="search-result" onClick={() => go((user.roleCode === 'CASHIER' ? '/pos' : '/inventory') + '?search=' + encodeURIComponent(product.sku))}><Package size={17} /><span>{product.name}<small>{product.sku}</small></span><ArrowRight size={15} /></button>)}
    {matchesNav.length === 0 && matchesProduct.length === 0 && <Empty title="No matching pages or products" />}
    </div>
  </Modal>;
}

export function Shell({ children, signOut, theme }: { children: ReactNode; signOut: () => void; theme: string }) {
  const { user, config, setTheme, notify } = useWorkspace();
  const location = useLocation();
  const [collapsed, setCollapsed] = useState(false);
  const [popup, setPopup] = useState<'profile' | 'notifications'>();
  const [modal, setModal] = useState<'search' | 'password' | 'help'>();
  const disclosure = useRef<HTMLDivElement>(null);
  const currentGroup = navigation.find(group => group.items.some(item => location.pathname.startsWith(item.url)));
  const currentItem = currentGroup?.items.find(item => location.pathname.startsWith(item.url));
  const visibleGroups = navigation.map(group => ({ ...group, items: group.items.filter(item => allowed(item, user.roleCode)) })).filter(group => group.items.length);

  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); setModal(current => current === 'search' ? undefined : 'search'); }
      if (event.key === 'Escape') setPopup(undefined);
    }
    function dismiss(event: MouseEvent) { if (!disclosure.current?.contains(event.target as Node)) setPopup(undefined); }
    window.addEventListener('keydown', shortcut);
    window.addEventListener('mousedown', dismiss);
    return () => { window.removeEventListener('keydown', shortcut); window.removeEventListener('mousedown', dismiss); };
  }, []);

  return <div className={'workspace' + (collapsed ? ' sidebar-collapsed' : '')}>
    <aside className="sidebar"><div className="sidebar-top"><Brand expanded={!collapsed} /><IconButton label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} onClick={() => setCollapsed(!collapsed)}>{collapsed ? <PanelLeft size={17} /> : <ChevronLeft size={17} />}</IconButton></div>
      <nav aria-label="Main navigation" className="sidebar-nav">{visibleGroups.map(group => <div className="nav-group" key={group.title}><div className="nav-label">{group.title}</div>{group.items.map(item => <NavLink key={item.url} to={item.url} title={collapsed ? item.title : undefined}><item.icon size={18} strokeWidth={1.8} /><span>{item.title}</span></NavLink>)}</div>)}</nav>
      <div className="sidebar-footer"><button className="nav-help" onClick={() => setModal('help')}><CircleHelp size={18} /><span>Help & shortcuts</span></button><div className="store-summary"><span className="store-icon">{initials(config.business)}</span><span><strong>{config.business}</strong><small>{config.demo ? 'Demo workspace' : 'Local workspace'}</small></span></div></div>
    </aside>
    <div className="workspace-main"><header className="topbar"><div className="breadcrumbs"><span>{currentGroup?.title ?? 'Workspace'}</span><ChevronRight size={14} /><strong>{currentItem?.title ?? 'Overview'}</strong></div>
      <div className="topbar-right" ref={disclosure}>
        <button className="global-search-button" onClick={() => { setModal('search'); setPopup(undefined); }}><Search size={17} /><span>Search anything…</span><kbd><Command size={12} /> K</kbd></button>
        {user.roleCode !== 'CASHIER' && <div className="popover-anchor"><IconButton label="Notifications" aria-expanded={popup === 'notifications'} onClick={() => setPopup(popup === 'notifications' ? undefined : 'notifications')}><Bell size={20} strokeWidth={1.8} /></IconButton>{popup === 'notifications' && <Notifications close={() => setPopup(undefined)} />}</div>}
        <div className="header-divider" />
        <div className="popover-anchor"><button className="profile-button" aria-label="Profile menu" aria-expanded={popup === 'profile'} onClick={() => setPopup(popup === 'profile' ? undefined : 'profile')}><span className="avatar">{initials(user.name)}</span><span className="profile-name"><strong>{user.name}</strong><small>{roleNames[user.roleCode]}</small></span><ChevronDown size={15} /></button>
        {popup === 'profile' && <div className="popover profile-popover"><div className="profile-email">{user.email}</div><button onClick={() => { setPopup(undefined); setModal('password'); }}><KeyRound size={16} /> Change password</button><button onClick={() => {
          const next = theme === 'dark' ? 'light' : 'dark'; setPopup(undefined);
          void api('app:theme', { theme: next }).then(() => setTheme(next), error => notify(message(error), true));
        }}>{theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />} {theme === 'dark' ? 'Use light theme' : 'Use dark theme'}</button><button onClick={signOut}><LogOut size={16} /> Sign out</button></div>}
        </div>
      </div>
    </header><main className="main-content" id="main-content" key={location.pathname}>{children}</main></div>
    {modal === 'search' && <GlobalSearch close={() => setModal(undefined)} />}
    {modal === 'password' && <Modal title="Change password" close={() => setModal(undefined)}><AsyncForm close={() => setModal(undefined)} submit={async values => {
      await api('auth:password', { current: field(values, 'current'), password: field(values, 'password') }); notify('Password updated.');
    }}><div className="form-grid"><Field label="Current password" wide><input type="password" name="current" autoComplete="current-password" required /></Field><Field label="New password" wide><input type="password" autoComplete="new-password" name="password" minLength={10} required /></Field></div></AsyncForm></Modal>}
    {modal === 'help' && <Modal title="Help & shortcuts" close={() => setModal(undefined)}><div className="modal-body help-list"><p><kbd>Ctrl</kbd> + <kbd>K</kbd> <span>Open workspace search</span></p><p><kbd>Esc</kbd> <span>Close an open dialog</span></p><p><ArrowDownRight size={16} /><span>In Point of Sale, focus the barcode field and scan or type a barcode, then press Enter.</span></p>{config.demo && <Badge tone="indigo">Demonstration data</Badge>}</div><div className="modal-footer"><Button onClick={() => setModal(undefined)}>Done</Button></div></Modal>}
  </div>;
}
