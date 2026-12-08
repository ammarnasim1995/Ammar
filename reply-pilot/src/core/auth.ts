/**
 * Authentication and authorization.
 *
 * A `Session` is issued only after checking that the user is a member of the
 * requested workspace. Every protected service method takes a Session and calls
 * `authorize()` before touching data. The returned `WorkspaceScope` is the only
 * key the data store accepts, so a caller cannot read another workspace's data
 * without first passing the membership check.
 *
 * In this local build the "identity provider" is the in-memory user directory.
 * A real deployment replaces `AuthService.signIn` with an OIDC/session check on
 * the server; the scope rules below stay the same.
 */
import type { User, Workspace, WorkspaceType } from './types';

export class AuthorizationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AuthorizationError';
  }
}

declare const scopeBrand: unique symbol;

/** Opaque proof that the membership check passed. Only auth.ts can mint one. */
export interface WorkspaceScope {
  readonly workspaceId: string;
  readonly workspaceType: WorkspaceType;
  readonly userId: string;
  readonly [scopeBrand]: true;
}

export interface Session {
  readonly userId: string;
  readonly workspaceId: string;
  readonly workspaceType: WorkspaceType;
  readonly issuedAt: string;
  /** Internal token so sessions cannot be forged with a plain object literal. */
  readonly token: string;
}

export interface Directory {
  getUser(id: string): User | undefined;
  getWorkspace(id: string): Workspace | undefined;
}

const issuedTokens = new WeakMap<object, Set<string>>();

export class AuthService {
  private tokens = new Set<string>();

  constructor(private directory: Directory) {
    issuedTokens.set(this, this.tokens);
  }

  signIn(userId: string, workspaceId: string): Session {
    const user = this.directory.getUser(userId);
    if (!user) throw new AuthorizationError('Unknown user');
    const ws = this.directory.getWorkspace(workspaceId);
    if (!ws) throw new AuthorizationError('Unknown workspace');
    if (!ws.memberIds.includes(userId)) {
      throw new AuthorizationError('User is not a member of this workspace');
    }
    const token = `${userId}:${workspaceId}:${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
    this.tokens.add(token);
    return Object.freeze({
      userId,
      workspaceId,
      workspaceType: ws.type,
      issuedAt: new Date().toISOString(),
      token,
    });
  }

  signOut(session: Session): void {
    this.tokens.delete(session.token);
  }

  /**
   * Validate the session and return a scope for the store.
   * `requiredType` lets personal-only operations reject business sessions.
   */
  authorize(session: Session, requiredType?: WorkspaceType): WorkspaceScope {
    if (!session || !this.tokens.has(session.token)) {
      throw new AuthorizationError('Invalid or expired session');
    }
    const ws = this.directory.getWorkspace(session.workspaceId);
    if (!ws || !ws.memberIds.includes(session.userId)) {
      throw new AuthorizationError('Session no longer has access to this workspace');
    }
    if (ws.type !== session.workspaceType) {
      throw new AuthorizationError('Workspace type mismatch');
    }
    if (requiredType && ws.type !== requiredType) {
      throw new AuthorizationError(`This operation requires a ${requiredType} workspace`);
    }
    return { workspaceId: ws.id, workspaceType: ws.type, userId: session.userId } as WorkspaceScope;
  }
}
