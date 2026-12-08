import { bootstrap, BUSINESS_WS, DEMO_USER, OTHER_PERSONAL_WS, OTHER_USER, PERSONAL_WS } from '../src/demo/seed';

export function setup() {
  const app = bootstrap();
  const personal = app.auth.signIn(DEMO_USER.id, PERSONAL_WS);
  const business = app.auth.signIn(DEMO_USER.id, BUSINESS_WS);
  const other = app.auth.signIn(OTHER_USER.id, OTHER_PERSONAL_WS);
  const contact = (handle: string) => app.service.listContacts(personal).find((c) => c.handle === handle)!;
  return { ...app, personal, business, other, contact };
}

export const CONFIRM = 'I understand ReplyPilot may send replies for me';
