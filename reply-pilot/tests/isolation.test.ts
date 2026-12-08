import { describe, expect, it } from 'vitest';
import { AuthorizationError, type Session } from '../src/core/auth';
import { setup } from './helpers';
import { BUSINESS_WS, DEMO_USER, PERSONAL_WS, OTHER_USER } from '../src/demo/seed';

describe('workspace isolation', () => {
  it('business workspace cannot see personal contacts, conversations or messages', async () => {
    const { service, personal, business } = setup();
    await service.receiveMessage(personal, { handle: 'sim:leo', text: 'Hello!' });

    const bizContacts = service.listContacts(business).map((c) => c.name);
    expect(bizContacts).toEqual(['Customer: Ola N.']);
    expect(service.listConversations(business)).toEqual([]);
    expect(service.search(business, 'Hello')).toEqual([]);
    expect(service.search(personal, 'Hello')).toHaveLength(1);
  });

  it('personal-only operations reject a business session and log the denial', () => {
    const { service, business } = setup();
    expect(() => service.getProfile(business)).toThrow(AuthorizationError);
    expect(service.auditLog(business).some((a) => a.action === 'access_denied')).toBe(true);
  });

  it('business knowledge is not readable from the personal workspace', () => {
    const { service, personal, business } = setup();
    expect(service.getBusinessKnowledge(business).catalogue).toHaveLength(1);
    expect(() => service.getBusinessKnowledge(personal)).toThrow(AuthorizationError);
  });

  it('ids from another workspace are not found (no cross-workspace lookups)', async () => {
    const { service, personal, business } = setup();
    const { draft, message } = await service.receiveMessage(personal, { handle: 'sim:leo', text: 'Hello!' });
    expect(() => service.getMessages(business, message.conversationId)).toThrow(AuthorizationError);
    await expect(service.approveDraft(business, draft!.id)).rejects.toThrow(AuthorizationError);
    const leo = service.listContacts(personal).find((c) => c.handle === 'sim:leo')!;
    expect(() => service.updateContact(business, leo.id, { contextNotes: 'x' })).toThrow(AuthorizationError);
  });

  it('AI context for a personal conversation contains only that workspace’s data', async () => {
    const { service, personal } = setup();
    const { message } = await service.receiveMessage(personal, { handle: 'sim:leo', text: 'What time works?' });
    const ctx = service.buildReplyContext(personal, message.conversationId);
    const blob = JSON.stringify(ctx);
    expect(blob).not.toContain('Chocolate cake');
    expect(blob).not.toContain('Ola');
    expect(ctx.contact.workspaceId).toBe(PERSONAL_WS);
  });

  it('building AI context from a business session is refused', async () => {
    const { service, personal, business } = setup();
    const { message } = await service.receiveMessage(personal, { handle: 'sim:leo', text: 'Hi' });
    expect(() => service.buildReplyContext(business, message.conversationId)).toThrow(AuthorizationError);
  });

  it('another user cannot read this user’s personal workspace', async () => {
    const { service, personal, other } = setup();
    await service.receiveMessage(personal, { handle: 'sim:leo', text: 'secret plans' });
    expect(service.search(other, 'secret')).toEqual([]);
    expect(service.listContacts(other)).toEqual([]);
  });
});

describe('authorization', () => {
  it('refuses sign-in to a workspace the user is not a member of', () => {
    const { auth } = setup();
    expect(() => auth.signIn(OTHER_USER.id, PERSONAL_WS)).toThrow(AuthorizationError);
  });

  it('rejects forged sessions', () => {
    const { service } = setup();
    const forged = { userId: DEMO_USER.id, workspaceId: PERSONAL_WS, workspaceType: 'personal', issuedAt: '', token: 'fake' } as Session;
    expect(() => service.listContacts(forged)).toThrow(AuthorizationError);
  });

  it('rejects a session whose workspace type was tampered with', () => {
    const { service, business } = setup();
    const tampered = { ...business, workspaceType: 'personal' } as Session;
    expect(() => service.getProfile(tampered)).toThrow(AuthorizationError);
  });

  it('rejects sessions after sign-out', () => {
    const { service, auth } = setup();
    const s = auth.signIn(DEMO_USER.id, BUSINESS_WS);
    auth.signOut(s);
    expect(() => service.listContacts(s)).toThrow(AuthorizationError);
  });

  it('removing a member revokes access on the next call', () => {
    const { service, store, personal } = setup();
    store.getWorkspace(PERSONAL_WS)!.memberIds = [];
    expect(() => service.listContacts(personal)).toThrow(AuthorizationError);
  });
});
