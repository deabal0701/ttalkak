import 'dotenv/config';
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { loadConfig } from '../src/config/index.js';
import { buildApp } from '../src/app.js';
import { generateShareToken } from '../src/services/share.js';

describe('공유 토큰', () => {
  it('22자 base62이고 매번 다르다 (§14 추측 불가)', () => {
    const tokens = new Set(Array.from({ length: 200 }, generateShareToken));
    expect(tokens.size).toBe(200);
    for (const t of tokens) {
      expect(t).toHaveLength(22);
      expect(t).toMatch(/^[A-Za-z0-9]{22}$/);
    }
  });
});

describe('공유 API', () => {
  let app;
  let user;
  let sid;
  let deckId;
  const email = `test-share-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@test.local`;
  let lastLink = null;
  const auth = () => ({ cookies: { ttalkak_sid: sid } });

  const doc = () => ({
    version: 1,
    templateId: 'biz-report-navy',
    locale: 'ko',
    slides: [
      {
        layout: 'title-cover',
        blocks: [
          { type: 'heading', text: '공유 테스트' },
          { type: 'subheading', text: '부제' },
        ],
        notes: '',
      },
    ],
  });

  beforeAll(async () => {
    app = await buildApp(
      loadConfig({ ...process.env, NODE_ENV: 'test', QUEUE_MODE: 'inline', AI_MODE: 'mock' }),
      { mailer: { async sendMagicLink(_to, link) { lastLink = link; } } }
    );
    await app.inject({ method: 'POST', url: '/api/auth/magic-link', payload: { email } });
    const token = new URL(lastLink).searchParams.get('token');
    const verify = await app.inject({ method: 'POST', url: '/api/auth/verify', payload: { token } });
    const cookie = [].concat(verify.headers['set-cookie']).find((c) => c.startsWith('ttalkak_sid='));
    sid = decodeURIComponent(cookie.split(';')[0].split('=').slice(1).join('='));
    user = await app.prisma.user.findUnique({ where: { email } });
  });

  beforeEach(async () => {
    await app.prisma.shareLink.deleteMany({ where: { deck: { userId: user.id } } });
    await app.prisma.deck.deleteMany({ where: { userId: user.id } });
    const deck = await app.prisma.deck.create({
      data: {
        userId: user.id,
        title: '공유 테스트 덱',
        templateId: 'biz-report-navy',
        doc: doc(),
        status: 'ready',
      },
    });
    deckId = deck.id;
  });

  afterAll(async () => {
    if (user) {
      await app.prisma.shareLink.deleteMany({ where: { deck: { userId: user.id } } });
      await app.prisma.deck.deleteMany({ where: { userId: user.id } });
      await app.prisma.creditLedger.deleteMany({ where: { userId: user.id } });
      await app.prisma.user.delete({ where: { id: user.id } });
    }
    await app.close();
  });

  async function createLink(payload = {}) {
    const res = await app.inject({
      method: 'POST',
      url: `/api/decks/${deckId}/share`,
      ...auth(),
      payload,
    });
    expect(res.statusCode).toBe(200);
    return res.json().data;
  }

  it('공개 링크를 만들고 인증 없이 열람할 수 있다', async () => {
    const link = await createLink({ visibility: 'public' });
    expect(link.url).toContain(`/s/${link.token}`);

    const view = await app.inject({ method: 'GET', url: `/api/share/${link.token}` });
    expect(view.statusCode).toBe(200);
    const { locked, deck } = view.json().data;
    expect(locked).toBe(false);
    expect(deck.title).toBe('공유 테스트 덱');
    expect(deck.doc.slides).toHaveLength(1);
  });

  it('공개 뷰에는 소유자·내부 정보가 없다', async () => {
    const link = await createLink({ visibility: 'public' });
    const view = await app.inject({ method: 'GET', url: `/api/share/${link.token}` });
    const { deck } = view.json().data;
    expect(deck).not.toHaveProperty('userId');
    expect(deck).not.toHaveProperty('id');
    expect(deck).not.toHaveProperty('version');
  });

  it('비밀번호 링크는 잠겨 있고, 맞는 비밀번호로만 열린다', async () => {
    const link = await createLink({ visibility: 'password', password: 'secret1234' });

    const locked = await app.inject({ method: 'GET', url: `/api/share/${link.token}` });
    expect(locked.statusCode).toBe(401);
    expect(locked.json().data.locked).toBe(true);

    const wrong = await app.inject({
      method: 'POST',
      url: `/api/share/${link.token}/unlock`,
      payload: { password: 'wrong-password' },
    });
    expect(wrong.statusCode).toBe(401);
    expect(wrong.json().error.code).toBe('INVALID_PASSWORD');

    const ok = await app.inject({
      method: 'POST',
      url: `/api/share/${link.token}/unlock`,
      payload: { password: 'secret1234' },
    });
    expect(ok.statusCode).toBe(200);
    const ticketCookie = []
      .concat(ok.headers['set-cookie'])
      .find((c) => c.startsWith('ttalkak_share='));
    const ticket = decodeURIComponent(ticketCookie.split(';')[0].split('=').slice(1).join('='));

    const view = await app.inject({
      method: 'GET',
      url: `/api/share/${link.token}`,
      cookies: { ttalkak_share: ticket },
    });
    expect(view.statusCode).toBe(200);
    expect(view.json().data.deck.title).toBe('공유 테스트 덱');
  }, 20000);

  it('비밀번호 없이 password 모드를 만들 수 없다', async () => {
    const res = await app.inject({
      method: 'POST',
      url: `/api/decks/${deckId}/share`,
      ...auth(),
      payload: { visibility: 'password' },
    });
    expect(res.statusCode).toBe(400);
  });

  it('만료된 링크는 410', async () => {
    const link = await createLink({ visibility: 'public' });
    await app.prisma.shareLink.updateMany({
      where: { token: link.token },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    const res = await app.inject({ method: 'GET', url: `/api/share/${link.token}` });
    expect(res.statusCode).toBe(410);
    expect(res.json().error.code).toBe('SHARE_EXPIRED');
  });

  it('해제하면 링크가 죽는다', async () => {
    const link = await createLink({ visibility: 'public' });
    await app.inject({ method: 'DELETE', url: `/api/decks/${deckId}/share`, ...auth() });
    const res = await app.inject({ method: 'GET', url: `/api/share/${link.token}` });
    expect(res.statusCode).toBe(404);
  });

  it('삭제된 덱·생성 중 덱은 공유 열람 불가', async () => {
    const link = await createLink({ visibility: 'public' });
    await app.prisma.deck.update({ where: { id: deckId }, data: { status: 'generating' } });
    expect((await app.inject({ method: 'GET', url: `/api/share/${link.token}` })).statusCode).toBe(404);

    await app.prisma.deck.update({
      where: { id: deckId },
      data: { status: 'ready', deletedAt: new Date() },
    });
    expect((await app.inject({ method: 'GET', url: `/api/share/${link.token}` })).statusCode).toBe(404);
  });

  it('공유 링크로는 편집 API에 접근할 수 없다 (읽기 전용 §14)', async () => {
    await createLink({ visibility: 'public' });
    // 세션 없이 편집 시도
    const patch = await app.inject({
      method: 'PATCH',
      url: `/api/decks/${deckId}`,
      payload: { title: '침입' },
    });
    expect(patch.statusCode).toBe(401);

    const del = await app.inject({ method: 'DELETE', url: `/api/decks/${deckId}` });
    expect(del.statusCode).toBe(401);

    const ai = await app.inject({
      method: 'POST',
      url: '/api/ai/edit-block',
      payload: { deckId, slideIndex: 0, blockIndex: 0, action: 'shorten' },
    });
    expect(ai.statusCode).toBe(401);
  });

  it('없는 토큰은 404, 남의 덱 공유 설정은 403', async () => {
    expect(
      (await app.inject({ method: 'GET', url: '/api/share/zzzzzzzzzzzzzzzzzzzzzz' })).statusCode
    ).toBe(404);

    const other = await app.prisma.user.create({
      data: { email: `other-share-${Date.now()}@test.local`, authProvider: 'email' },
    });
    const otherDeck = await app.prisma.deck.create({
      data: {
        userId: other.id,
        title: '남의 덱',
        templateId: 'biz-report-navy',
        doc: doc(),
        status: 'ready',
      },
    });
    const res = await app.inject({
      method: 'POST',
      url: `/api/decks/${otherDeck.id}/share`,
      ...auth(),
      payload: { visibility: 'public' },
    });
    expect(res.statusCode).toBe(403);

    await app.prisma.deck.delete({ where: { id: otherDeck.id } });
    await app.prisma.user.delete({ where: { id: other.id } });
  });

  it('재발급해도 덱당 링크는 하나만 유지된다', async () => {
    const first = await createLink({ visibility: 'public' });
    const second = await createLink({ visibility: 'public', expiresInDays: 7 });
    expect(second.token).toBe(first.token); // 같은 링크를 갱신
    const count = await app.prisma.shareLink.count({ where: { deckId } });
    expect(count).toBe(1);
  });
});
