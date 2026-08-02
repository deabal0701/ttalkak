import fs from 'node:fs';
import path from 'node:path';
import Fastify from 'fastify';
import fastifyStatic from '@fastify/static';
import fastifyMultipart from '@fastify/multipart';
import { healthzRoutes } from './api/healthz.js';
import { authRoutes } from './api/auth.js';
import { templateRoutes } from './api/templates.js';
import { outlineRoutes } from './api/outlines.js';
import { generationRoutes } from './api/generations.js';
import { deckRoutes } from './api/decks.js';
import { assetRoutes } from './api/assets.js';
import { aiRoutes } from './api/ai.js';
import { exportRoutes } from './api/exports.js';
import { shareRoutes } from './api/share.js';
import { documentRoutes } from './api/documents.js';
import { billingRoutes } from './api/billing.js';
import { webhookRoutes } from './api/webhooks.js';
import { adminRoutes } from './api/admin.js';
import { authPlugin } from './plugins/auth.js';
import { loadTemplateRegistry } from './templates/registry.js';
import { createPrisma } from './lib/prisma.js';
import { createKv } from './lib/kv.js';
import { createMailer } from './lib/mailer.js';
import { createRateLimiter, closeRateLimitRedis } from './lib/rate-limit.js';
import { createLlmService } from './lib/llm.js';
import { createQueue, createProgressBus } from './lib/queue.js';
import { createCreditService } from './services/credits.js';
import { createAuthService } from './services/auth.js';
import { createOauthService } from './services/oauth.js';
import { createUserService } from './services/users.js';
import { createGenerationService } from './services/generation.js';
import { createOutlineGenerator } from './generation/outline.js';
import { createComposer } from './generation/compose.js';
import { createAssetMatcher } from './generation/match-assets.js';
import { createPexels } from './lib/pexels.js';
import { createBlockEditor } from './generation/edit.js';
import { createSlideRegenerator } from './generation/regenerate.js';
import { createWebRenderer } from './generation/render-web.js';
import { createExportService } from './services/export.js';
import { createShareService } from './services/share.js';
import { createDocumentService } from './services/documents.js';
import { createPlanService } from './services/plans.js';
import { createAdminService } from './services/admin.js';
import { createMaintenanceJobs } from './jobs/maintenance.js';
import { createDailyReport } from './jobs/report.js';
import { createScheduler } from './jobs/scheduler.js';
import {
  createAuditLog,
  createErrorReporter,
  createAnalytics,
  createNotifier,
} from './lib/observability.js';
import { createBillingService } from './services/billing.js';
import { createTossClient } from './lib/toss.js';
import { createSourceSummarizer } from './generation/summarize.js';

export async function buildApp(config, { prisma, mailer } = {}) {
  const app = Fastify({
    logger:
      config.NODE_ENV === 'development'
        ? { transport: { target: 'pino-pretty', options: { translateTime: 'SYS:HH:MM:ss' } } }
        : config.NODE_ENV === 'production',
    trustProxy: true, // Nginx 뒤에서 클라이언트 IP 보존 (rate limit 키)
  });

  // ---- 인프라 ----
  app.decorate('config', config);
  // ---- 관측성 (§15.4) — 키가 없으면 no-op 어댑터 ----
  app.decorate('audit', createAuditLog(app.log));
  app.decorate('errorReporter', createErrorReporter(config, app.log));
  app.decorate('analytics', createAnalytics(config, app.log));
  const notifier = createNotifier(config, app.log);
  app.decorate('notifier', notifier);
  app.decorate('prisma', prisma ?? createPrisma(config.DATABASE_URL));
  app.decorate('kv', createKv(config));
  // 잘못된 정의는 여기서 기동 실패. dataDir은 운영자 노출 토글(§12.9)을 영속화할 위치.
  app.decorate('templates', loadTemplateRegistry(undefined, { dataDir: config.DATA_DIR }));
  app.decorate('rateLimiters', {
    magicLink: createRateLimiter(config, { keyPrefix: 'rl:ml', points: 5, duration: 60 * 15 }),
    // 생성류 유저당 분당 10회 / 비회원 아웃라인 IP당 일 3회 (설계서 §10.2)
    generation: createRateLimiter(config, { keyPrefix: 'rl:gen', points: 10, duration: 60 }),
    guestOutline: createRateLimiter(config, {
      keyPrefix: 'rl:guest-outline',
      points: 3,
      duration: 60 * 60 * 24,
    }),
    // 공유 링크 비밀번호 무차별 대입 방지
    shareUnlock: createRateLimiter(config, { keyPrefix: 'rl:share', points: 10, duration: 60 * 10 }),
    // 참고자료 수집은 Sonnet 장문 호출을 유발한다 — 시간당 20회로 원가를 묶는다
    documentIngest: createRateLimiter(config, {
      keyPrefix: 'rl:doc',
      points: 20,
      duration: 60 * 60,
    }),
  });

  // ---- 서비스 ----
  const credits = createCreditService(app.prisma);
  app.decorate('credits', credits);
  app.decorate(
    'authService',
    createAuthService({
      prisma: app.prisma,
      kv: app.kv,
      mailer: mailer ?? createMailer(config, app.log),
      credits,
      config,
      logger: app.log,
    })
  );
  app.decorate('oauthService', createOauthService(config));
  app.decorate(
    'adminService',
    createAdminService({ prisma: app.prisma, credits, logger: app.log, audit: app.audit })
  );
  const plans = createPlanService({ prisma: app.prisma });
  app.decorate('planService', plans);
  // ---- 결제 (§11) — userService(탈퇴)가 구독 해지를 호출하므로 먼저 만든다 ----
  const toss = createTossClient(config, app.log);
  app.decorate('toss', toss);
  const billing = createBillingService({
    prisma: app.prisma,
    credits,
    toss,
    config,
    logger: app.log,
    audit: app.audit,
  });
  app.decorate('billingService', billing);
  app.decorate(
    'userService',
    createUserService({ prisma: app.prisma, credits, plans, billing, logger: app.log })
  );

  // ---- 생성 파이프라인 ----
  // 데코레이터 이름은 'claude'를 유지한다(전 서비스가 { claude } 파라미터로 주입받는 기존 계약).
  // 실제 제공자는 LLM_PROVIDER가 결정한다 — lib/llm.js.
  const claude = createLlmService(config, app.log);
  if (config.AI_MODE === 'live') app.log.info({ provider: config.LLM_PROVIDER }, 'LLM 제공자');
  app.decorate('claude', claude);
  app.decorate('generateOutline', createOutlineGenerator({ claude, logger: app.log }));
  const composeDeck = createComposer({ claude, logger: app.log });
  const progress = createProgressBus();
  app.decorate('progress', progress);

  const pexels = createPexels({ config, prisma: app.prisma, logger: app.log });
  if (pexels) app.log.info({ mode: pexels.mode }, 'Pexels 사진 소스 활성');
  const matchAssets = createAssetMatcher({ prisma: app.prisma, logger: app.log, pexels });
  app.decorate('matchAssets', matchAssets);
  app.decorate('editBlock', createBlockEditor({ claude, logger: app.log }));
  app.decorate(
    'documentService',
    createDocumentService({
      prisma: app.prisma,
      config,
      summarizeSource: createSourceSummarizer({ claude, logger: app.log }),
      logger: app.log,
    })
  );
  app.decorate('regenerateSlide', createSlideRegenerator({ claude, logger: app.log }));

  const generationService = createGenerationService({
    prisma: app.prisma,
    credits,
    templates: app.templates,
    composeDeck,
    progress,
    logger: app.log,
    matchAssets,
  });
  app.decorate('generationService', generationService);
  app.decorate(
    'generationQueue',
    createQueue({
      name: 'generation',
      handler: generationService.runJob,
      config,
      logger: app.log,
    })
  );

  // ---- 내보내기 (§13) ----
  const webRenderer = createWebRenderer({ config, logger: app.log });
  app.decorate('webRenderer', webRenderer);
  const exportService = createExportService({
    prisma: app.prisma,
    kv: app.kv,
    config,
    webRenderer,
    templates: app.templates,
    logger: app.log,
  });
  app.decorate('exportService', exportService);
  app.decorate('shareService', createShareService({ prisma: app.prisma, kv: app.kv }));
  app.decorate(
    'exportQueue',
    createQueue({
      name: 'export',
      handler: exportService.runExportJob,
      concurrency: 2, // PDF 렌더는 메모리를 쓰므로 낮게 (§13.2)
      config,
      logger: app.log,
    })
  );

  // ---- 스케줄러 (§11.3 · §15.4) — 크론 등록은 server.js가 기동 후 호출한다 ----
  const maintenance = createMaintenanceJobs({
    prisma: app.prisma,
    credits,
    config,
    toss,
    logger: app.log,
  });
  app.decorate('maintenance', maintenance);
  app.decorate('dailyReport', createDailyReport({ prisma: app.prisma, notifier, logger: app.log }));
  app.decorate(
    'scheduler',
    createScheduler({
      jobs: {
        renewSubscriptions: (opts) => billing.runRenewalBatch(opts),
        reconcilePayments: maintenance.reconcilePayments,
        expireCredits: maintenance.expireCredits,
        purgeExports: maintenance.purgeExports,
        purgeUploads: maintenance.purgeUploads,
        purgeWithdrawnUsers: maintenance.purgeWithdrawnUsers,
        dailyReport: (opts) => app.dailyReport(opts),
      },
      config,
      logger: app.log,
    })
  );

  app.addHook('onClose', async () => {
    app.scheduler.stop();
    await app.exportQueue.close();
    await webRenderer.close();
    await app.generationQueue.close();
    await app.kv.close();
    await closeRateLimitRedis();
    await app.errorReporter.close();
    await app.prisma.$disconnect();
  });

  // ---- 플러그인·라우트 ----
  await app.register(authPlugin);
  await app.register(fastifyMultipart, { limits: { fileSize: 20 * 1024 * 1024, files: 1 } });

  // 개발 편의 정적 서빙 — 운영은 Nginx가 /library·/uploads를 직접 서빙한다 (설계서 §15).
  // 프리픽스가 /assets가 아닌 이유: Vite 빌드 산출물(dist/assets)과 충돌하기 때문.
  if (config.NODE_ENV !== 'production') {
    const libraryDir = path.join(config.DATA_DIR, 'library');
    const uploadsDir = path.join(config.DATA_DIR, 'uploads');
    fs.mkdirSync(libraryDir, { recursive: true });
    fs.mkdirSync(uploadsDir, { recursive: true });
    await app.register(fastifyStatic, {
      root: libraryDir,
      prefix: '/library/',
      decorateReply: false,
    });
    await app.register(fastifyStatic, {
      root: uploadsDir,
      prefix: '/uploads/',
      decorateReply: false,
    });
  }

  app.register(healthzRoutes);
  app.register(authRoutes);
  app.register(templateRoutes);
  app.register(outlineRoutes);
  app.register(generationRoutes);
  app.register(deckRoutes);
  app.register(assetRoutes);
  app.register(aiRoutes);
  app.register(exportRoutes);
  app.register(shareRoutes);
  app.register(documentRoutes);
  app.register(billingRoutes);
  app.register(webhookRoutes);
  app.register(adminRoutes);

  // 공통 에러 봉투 (설계서 §10) — code는 클라이언트 분기용 상수
  app.setErrorHandler((err, req, reply) => {
    const status = err.statusCode ?? 500;
    if (status >= 500) {
      req.log.error(err);
      // 5xx만 보고한다 — 400대는 사용자 입력 문제라 노이즈가 된다 (§15.4)
      app.errorReporter.capture(err, { url: req.url, method: req.method, userId: req.user?.id });
    }
    else req.log.info({ code: err.code, msg: err.message });
    reply.status(status).send({
      error: {
        code: err.code && typeof err.code === 'string' ? err.code : 'INTERNAL_ERROR',
        message: status >= 500 ? '서버 오류가 발생했습니다' : err.message,
      },
    });
  });

  app.setNotFoundHandler((req, reply) => {
    reply.status(404).send({ error: { code: 'NOT_FOUND', message: '리소스를 찾을 수 없습니다' } });
  });

  return app;
}
