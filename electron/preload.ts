import { contextBridge, ipcRenderer } from 'electron';
import type { Channel, Input } from '../shared/contracts';

const channels: ReadonlySet<Channel> = new Set([
  'auth:status', 'auth:setup', 'auth:login', 'auth:logout', 'auth:password',
  'app:reference', 'app:theme', 'dashboard:read',
  'catalog:products', 'catalog:save', 'catalog:archive', 'catalog:category', 'catalog:stock', 'catalog:movements',
  'customers:list', 'customers:save', 'customers:archive', 'customers:detail',
  'suppliers:list', 'suppliers:save', 'suppliers:archive', 'suppliers:detail',
  'sales:checkout', 'sales:list', 'sales:detail', 'sales:invoice', 'sales:export', 'sales:cancel',
  'purchases:list', 'purchases:create', 'purchases:receive', 'expenses:list', 'expenses:create',
  'reports:read', 'reports:export', 'users:list', 'users:save', 'users:archive',
  'settings:read', 'settings:save', 'settings:backup', 'audit:list', 'ai:sessions', 'ai:history', 'ai:ask',
]);

contextBridge.exposeInMainWorld('nexora', {
  invoke: <C extends Channel>(channel: C, input: Input<C>) => {
    if (!channels.has(channel)) return Promise.resolve({ ok: false, error: 'This action is unavailable.' });
    return ipcRenderer.invoke(channel, input);
  },
});
