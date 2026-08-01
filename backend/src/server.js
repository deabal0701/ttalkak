import { getConfig } from './config/index.js';
import { buildApp } from './app.js';

const config = getConfig();
const app = await buildApp(config);

try {
  await app.listen({ port: config.PORT, host: '0.0.0.0' });
} catch (err) {
  app.log.error(err);
  process.exit(1);
}

// 크론 등록 + 기동 시 보충 실행 (§11.3) — listen 뒤에 붙여 헬스체크가 먼저 살아나게 한다.
await app.scheduler.start();

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, async () => {
    await app.close();
    process.exit(0);
  });
}
