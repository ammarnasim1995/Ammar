/**
 * Workspace-partitioned data store.
 *
 * Data layer isolation: each workspace has its own partition object, and every
 * accessor requires a WorkspaceScope. There is no method that lists records
 * across partitions, so a query can never return another workspace's rows.
 *
 * Persistence is pluggable (`StorageBackend`): memory for tests, localStorage
 * for the browser demo (one key per workspace). A server build would map each
 * partition to a row-level-secured table keyed by workspace_id.
 */
import type { WorkspaceScope } from './auth';
import { AuthorizationError } from './auth';
import type {
  AuditEntry,
  AutomationSettings,
  Contact,
  Conversation,
  Draft,
  Message,
  PersonalProfile,
  Template,
  User,
  Workspace,
} from './types';

export interface Partition {
  profile?: PersonalProfile;
  settings?: AutomationSettings;
  contacts: Record<string, Contact>;
  conversations: Record<string, Conversation>;
  messages: Record<string, Message>;
  drafts: Record<string, Draft>;
  audit: AuditEntry[];
  templates?: Template[];
  /** Business-only reference data (catalogue, FAQs). Kept here to prove isolation. */
  businessKnowledge?: { faqs: { q: string; a: string }[]; catalogue: { item: string; price: string }[] };
}

export interface StorageBackend {
  load(key: string): string | null;
  save(key: string, value: string): void;
  remove(key: string): void;
}

export class MemoryBackend implements StorageBackend {
  private data = new Map<string, string>();
  load(key: string) {
    return this.data.get(key) ?? null;
  }
  save(key: string, value: string) {
    this.data.set(key, value);
  }
  remove(key: string) {
    this.data.delete(key);
  }
}

export class LocalStorageBackend implements StorageBackend {
  constructor(private prefix = 'replypilot:') {}
  load(key: string) {
    return globalThis.localStorage?.getItem(this.prefix + key) ?? null;
  }
  save(key: string, value: string) {
    globalThis.localStorage?.setItem(this.prefix + key, value);
  }
  remove(key: string) {
    globalThis.localStorage?.removeItem(this.prefix + key);
  }
}

const emptyPartition = (): Partition => ({
  contacts: {},
  conversations: {},
  messages: {},
  drafts: {},
  audit: [],
});

export class DataStore {
  private users = new Map<string, User>();
  private workspaces = new Map<string, Workspace>();
  private partitions = new Map<string, Partition>();

  constructor(private backend: StorageBackend = new MemoryBackend()) {
    const dir = backend.load('directory');
    if (dir) {
      const parsed = JSON.parse(dir) as { users: User[]; workspaces: Workspace[] };
      parsed.users.forEach((u) => this.users.set(u.id, u));
      parsed.workspaces.forEach((w) => this.workspaces.set(w.id, w));
    }
  }

  // --- Directory (not workspace data; used by AuthService) -------------------
  getUser(id: string) {
    return this.users.get(id);
  }
  getWorkspace(id: string) {
    return this.workspaces.get(id);
  }
  addUser(user: User) {
    this.users.set(user.id, user);
    this.persistDirectory();
  }
  addWorkspace(ws: Workspace) {
    this.workspaces.set(ws.id, ws);
    this.persistDirectory();
  }
  /** Workspaces the given user belongs to (for the workspace switcher). */
  workspacesFor(userId: string): Workspace[] {
    return [...this.workspaces.values()].filter((w) => w.memberIds.includes(userId));
  }
  isEmpty() {
    return this.users.size === 0;
  }

  // --- Scoped partition access ----------------------------------------------
  /**
   * The only way to reach workspace data. Requires a scope minted by AuthService.
   */
  partition(scope: WorkspaceScope): Partition {
    if (!scope || !this.workspaces.has(scope.workspaceId)) {
      throw new AuthorizationError('Invalid scope');
    }
    let p = this.partitions.get(scope.workspaceId);
    if (!p) {
      const raw = this.backend.load(`ws:${scope.workspaceId}`);
      p = raw ? (JSON.parse(raw) as Partition) : emptyPartition();
      this.partitions.set(scope.workspaceId, p);
    }
    return p;
  }

  commit(scope: WorkspaceScope) {
    const p = this.partition(scope);
    this.backend.save(`ws:${scope.workspaceId}`, JSON.stringify(p));
  }

  /** Delete every record in the workspace (retention/"delete my data" control). */
  wipe(scope: WorkspaceScope) {
    this.partitions.set(scope.workspaceId, emptyPartition());
    this.backend.remove(`ws:${scope.workspaceId}`);
  }

  private persistDirectory() {
    this.backend.save(
      'directory',
      JSON.stringify({ users: [...this.users.values()], workspaces: [...this.workspaces.values()] }),
    );
  }
}
