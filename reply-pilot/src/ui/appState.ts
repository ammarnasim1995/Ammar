import type { Session } from '../core/auth';
import { LocalStorageBackend } from '../core/store';
import { bootstrap } from '../demo/seed';

/** Single in-browser app instance. Data persists in localStorage, one key per workspace. */
export const app = bootstrap(new LocalStorageBackend());
export const service = app.service;

export interface ViewProps {
  session: Session;
  refresh: () => void;
  version: number;
  notify: (msg: string, kind?: 'ok' | 'error') => void;
  openConversation?: (id: string) => void;
}
