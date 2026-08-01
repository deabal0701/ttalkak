import 'dotenv/config';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { loadConfig } from '../src/config/index.js';
import { buildApp } from '../src/app.js';

// 덱 CRUD·낙관적 잠금 (설계서 §10.1·§12.3)

describe('덱 API', () => {
  let app;
  let user;
  let sid;
  let deckId;
  const email = `test-decks-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@test.local`;
  let lastLink = null;

  const doc = (slides = 2) => ({
    version: 1,
    templateId: 'biz-report-navy',
    locale: 'ko',
    slides: Array.from({ length: slides }, (_, i) => ({
      layout: 'title-cover',
      blocks: [
        { type: 'heading', text: `슬라이드 ${i + 1}` },
        { type: 'subheading', text: '부제' },
      ],
      notes: '',
    })),
  });

  const auth = () => ({ cookies: { ttalkak_sid: sid } });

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

    const deck = await app.prisma.deck.create({
      data: {
        userId: user.id,
        title: '테스트 덱',
        templateId: 'biz-report-navy',
        doc: doc(2),
        status: 'ready',
      },
    });
    deckId = deck.id;
  });

  afterAll(async () => {
    if (user) {
      await app.prisma.deck.deleteMany({ where: { userId: user.id } });
      await app.prisma.creditLedger.deleteMany({ where: { userId: user.id } });
      await app.prisma.user.delete({ where: { id: user.id } });
    }
    await app.close();
  });

  it('목록은 요약과 커서를 반환한다', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/decks', ...auth() });
    expect(res.statusCode).toBe(200);
    const { decks, nextCursor } = res.json().data;
    expect(decks[0]).toMatchObject({ id: deckId, title: '테스트 덱', slideCount: 2, status: 'ready' });
    expect(nextCursor).toBeNull();
  });

  it('검색어로 거른다', async () => {
    const hit = await app.inject({ method: 'GET', url: '/api/decks?q=테스트', ...auth() });
    expect(hit.json().data.decks).toHaveLength(1);
    const miss = await app.inject({ method: 'GET', url: '/api/decks?q=존재하지않는제목', ...auth() });
    expect(miss.json().data.decks).toHaveLength(0);
  });

  it('저장하면 version이 오른다', async () => {
    const res = await app.inject({
      method: 'PATCH',
      url: `/api/decks/${deckId}`,
      ...auth(),
      headers: { 'if-match': '1' },
      payload: { title: '수정된 제목', doc: doc(3) },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().data.version).toBe(2);

    const after = await app.inject({ method: 'GET', url: `/api/decks/${deckId}`, ...auth() });
    expect(after.json().data.title).toBe('수정된 제목');
    expect(after.json().data.doc.slides).toHaveLength(3);
  });

  it('오래된 version으로 저장하면 409 (다중 탭 충돌)', async () => {
    const res = await app.inject({
      method: 'PATCH',
      url: `/api/decks/${deckId}`,
      ...auth(),
      headers: { 'if-match': '1' }, // 현재는 2
      payload: { title: '경합' },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe('DECK_VERSION_CONFLICT');
  });

  it('동시 저장은 한쪽만 성공한다 (원자적 CAS)', async () => {
    const current = (await app.inject({ method: 'GET', url: `/api/decks/${deckId}`, ...auth() })).json()
      .data.version;
    const results = await Promise.all(
      ['A', 'B'].map((tag) =>
        app.inject({
          method: 'PATCH',
          url: `/api/decks/${deckId}`,
          ...auth(),
          headers: { 'if-match': String(current) },
          payload: { title: `동시 ${tag}` },
        })
      )
    );
    const codes = results.map((r) => r.statusCode).sort();
    expect(codes).toEqual([200, 409]);
  });

  it('템플릿 전환은 블록을 보존하고 미구현 레이아웃만 폴백한다', async () => {
    const before = (await app.inject({ method: 'GET', url: `/api/decks/${deckId}`, ...auth() })).json()
      .data.doc;
    const res = await app.inject({
      method: 'POST',
      url: `/api/decks/${deckId}/change-template`,
      ...auth(),
      payload: { templateId: 'ir-deep-black' },
    });
    expect(res.statusCode).toBe(200);

    const after = (await app.inject({ method: 'GET', url: `/api/decks/${deckId}`, ...auth() })).json()
      .data;
    expect(after.templateId).toBe('ir-deep-black');
    expect(after.doc.slides).toHaveLength(before.slides.length);
    expect(after.doc.slides[0].blocks).toEqual(before.slides[0].blocks); // 블록 데이터 불변
  });

  it('없는 템플릿으로 전환하면 404', async () => {
    const res = await app.inject({
      method: 'POST',
      url: `/api/decks/${deckId}/change-template`,
      ...auth(),
      payload: { templateId: 'no-such' },
    });
    expect(res.statusCode).toBe(404);
  });

  it('복제는 새 덱을 만든다', async () => {
    const res = await app.inject({ method: 'POST', url: `/api/decks/${deckId}/duplicate`, ...auth() });
    expect(res.statusCode).toBe(200);
    const copy = await app.inject({
      method: 'GET',
      url: `/api/decks/${res.json().data.id}`,
      ...auth(),
    });
    expect(copy.json().data.title).toContain('복사본');
  });

  it('소프트 삭제 후 목록에서 빠지고, 복원하면 돌아온다', async () => {
    await app.inject({ method: 'DELETE', url: `/api/decks/${deckId}`, ...auth() });
    let list = (await app.inject({ method: 'GET', url: '/api/decks', ...auth() })).json().data.decks;
    expect(list.some((d) => d.id === deckId)).toBe(false);

    const restore = await app.inject({ method: 'POST', url: `/api/decks/${deckId}/restore`, ...auth() });
    expect(restore.statusCode).toBe(200);
    list = (await app.inject({ method: 'GET', url: '/api/decks', ...auth() })).json().data.decks;
    expect(list.some((d) => d.id === deckId)).toBe(true);
  });

  it('stats는 Free 플랜 한도를 알려준다', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/decks/stats', ...auth() });
    expect(res.statusCode).toBe(200);
    expect(res.json().data).toMatchObject({ plan: 'free', limit: 3 });
    expect(res.json().data.count).toBeGreaterThan(0);
  });

  it('남의 덱은 403, 없는 덱은 404, 잘못된 id도 404', async () => {
    const other = await app.prisma.user.create({
      data: { email: `other-${Date.now()}@test.local`, authProvider: 'email' },
    });
    const otherDeck = await app.prisma.deck.create({
      data: {
        userId: other.id,
        title: '남의 덱',
        templateId: 'biz-report-navy',
        doc: doc(1),
        status: 'ready',
      },
    });

    const forbidden = await app.inject({ method: 'GET', url: `/api/decks/${otherDeck.id}`, ...auth() });
    expect(forbidden.statusCode).toBe(403);

    const notFound = await app.inject({
      method: 'GET',
      url: '/api/decks/00000000-0000-4000-8000-000000000000',
      ...auth(),
    });
    expect(notFound.statusCode).toBe(404);

    const malformed = await app.inject({ method: 'GET', url: '/api/decks/not-a-uuid', ...auth() });
    expect(malformed.statusCode).toBe(404);

    await app.prisma.deck.delete({ where: { id: otherDeck.id } });
    await app.prisma.user.delete({ where: { id: other.id } });
  });

  it('비로그인은 401', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/decks' });
    expect(res.statusCode).toBe(401);
  });
});
