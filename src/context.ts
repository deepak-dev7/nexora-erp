import { createContext, useContext } from 'react';
import type { Data } from './api';

type Status = Data<'auth:status'>;
export type User = NonNullable<Status['user']>;
export type Workspace = {
  user: User;
  config: Data<'app:reference'>;
  refresh: () => Promise<void>;
  notify: (message: string, error?: boolean) => void;
  setTheme: (theme: string) => void;
};
export const WorkspaceContext = createContext<Workspace | undefined>(undefined);
export function useWorkspace() {
  const value = useContext(WorkspaceContext);
  if (!value) throw new Error('The workspace is unavailable.');
  return value;
}
