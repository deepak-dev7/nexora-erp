import { useCallback, useEffect, useState } from 'react';
import type { Channel, Input, Result } from '../shared/contracts';
import type { Output } from '../electron/ipc/routes';

declare global {
  interface Window {
    nexora: { invoke<C extends Channel>(channel: C, input: Input<C>): Promise<Result<Output<C>>> };
  }
}

export type Data<C extends Channel> = Output<C>;

export async function api<C extends Channel>(channel: C, input: NoInfer<Input<C>>): Promise<Output<C>> {
  if (!window.nexora) throw new Error('Open NEXORA in the Electron desktop application.');
  const result = await window.nexora.invoke(channel, input);
  if (!result.ok) throw new Error(result.error);
  return result.data;
}

export function message(error: unknown) {
  return error instanceof Error ? error.message : 'The operation could not be completed.';
}

type Query<C extends Channel> = { data: Data<C> | undefined; error: string; loading: boolean; refresh: () => void };

export function useQuery<C extends Channel>(channel: C, input: NoInfer<Input<C>>): Query<C> {
  const key = JSON.stringify(input);
  const [version, setVersion] = useState(0);
  const [state, setState] = useState<{ data: Data<C> | undefined; error: string; loading: boolean }>({ data: undefined, error: '', loading: true });
  const refresh = useCallback(() => setVersion(current => current + 1), []);
  useEffect(() => {
    let active = true;
    setState(current => ({ ...current, loading: true, error: '' }));
    void api(channel, JSON.parse(key) as Input<C>).then(
      data => { if (active) setState({ data, error: '', loading: false }); },
      error => { if (active) setState({ data: undefined, error: message(error), loading: false }); },
    );
    return () => { active = false; };
  }, [channel, key, version]);
  return { ...state, refresh };
}
