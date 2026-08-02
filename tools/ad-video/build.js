// 유튜브 광고 영상 빌드 — 대본(scenes.json) → 음성 → 화면 녹화 → 합성.
// 사용:
//   node tools/ad-video/build.js                       전체 실행 (기본 변형 모두)
//   node tools/ad-video/build.js --only tts            음성만 (목소리·속도 고를 때)
//   node tools/ad-video/build.js --only record         녹화만 (타임라인 갱신)
//   node tools/ad-video/build.js --only compose        합성만 (자막·BGM 손볼 때, 재촬영 없음)
//   node tools/ad-video/build.js --variant shorts-9x16 특정 변형만
//   node tools/ad-video/build.js --provider sapi       오프라인 폴백 음성
//   node tools/ad-video/build.js --headed              브라우저를 띄워 놓고 촬영 (디버깅)
import fs from 'node:fs';
import path from 'node:path';
import { composeVariant } from './lib/compose.js';
import { recordTake } from './lib/record.js';
import { synthesizeScenes } from './lib/tts.js';
import { AD_DIR, OUT_DIR, ensureDir, parseArgs, readJson, secs } from './lib/util.js';

const args = parseArgs();
const only = args.only ?? 'all';
const configFile = path.resolve(args.scenes ?? path.join(AD_DIR, 'scenes.json'));
const config = readJson(configFile);

const baseUrl = (args['base-url'] ?? config.baseUrl).replace(/\/$/, '');
const voice = { ...config.voice, ...(args.provider ? { provider: args.provider } : {}) };
const render = config.render ?? {};
const outDir = ensureDir(args.out ? path.resolve(args.out) : OUT_DIR);

const variants = config.variants.filter((v) => !args.variant || v.id === args.variant);
if (!variants.length) throw new Error(`변형을 찾지 못했습니다: ${args.variant}`);

const step = (n, title) => process.stdout.write(`\n[${n}] ${title}\n`);

// ── 1. 음성 ───────────────────────────────────────────────────────────────────
step(1, `TTS (${voice.provider} / ${voice.voice})`);
const scenes = await synthesizeScenes(config.scenes, voice, outDir, { force: Boolean(args.force) });
for (const s of scenes) {
  process.stdout.write(`  · ${s.id.padEnd(6)} ${secs(s.audioDuration).padStart(7)}${s.cached ? '  (캐시)' : ''}  ${s.narration}\n`);
}
// 엔드카드는 촬영 대상이 아니라 합성 단계에서 만드는 화면이라 음성만 따로 만든다.
let endCard = render.endCard ?? null;
if (endCard?.narration) {
  const [spoken] = await synthesizeScenes([{ id: 'endcard', narration: endCard.narration }], voice, outDir, {
    force: Boolean(args.force),
  });
  endCard = {
    ...endCard,
    audioFile: spoken.audioFile,
    duration: Math.max(endCard.duration ?? 0, spoken.audioDuration + 0.8),
  };
  process.stdout.write(`  · 엔드카드 ${secs(endCard.duration).padStart(7)}  ${endCard.narration}\n`);
}

// 모션 구간도 대사가 있으면 미리 만들어 두고, 그 길이만큼 구간을 늘린다.
for (const clip of render.motion?.clips ?? []) {
  if (!clip.narration) continue;
  const [spoken] = await synthesizeScenes([{ id: `motion-${clip.id}`, narration: clip.narration }], voice, outDir, {
    force: Boolean(args.force),
  });
  clip.audioFile = spoken.audioFile;
  clip.duration = Math.max(clip.duration ?? 0, spoken.audioDuration + 0.5);
  process.stdout.write(`  · 모션 ${clip.id.padEnd(8)} ${secs(clip.duration).padStart(7)}  ${clip.narration}\n`);
}

const narrationTotal =
  scenes.reduce((sum, s) => sum + s.audioDuration + (s.hold ?? 0.6), 0) +
  (render.motion?.clips ?? []).reduce((sum, c) => sum + (c.duration ?? 0), 0) +
  (endCard?.duration ?? 0);
process.stdout.write(`  합계 ${secs(narrationTotal)} (hold·엔드카드 포함)\n`);
if (only === 'tts') process.exit(0);

// ── 2. 녹화 ───────────────────────────────────────────────────────────────────
const timelineFile = path.join(outDir, 'timeline.json');
let take;
if (only === 'compose') {
  if (!fs.existsSync(timelineFile)) {
    throw new Error('timeline.json이 없습니다. --only record 를 먼저 실행하세요.');
  }
  take = readJson(timelineFile);
  step(2, '녹화 건너뜀 — 기존 take.webm 사용');
} else {
  step(2, `녹화 (${baseUrl} · ${config.capture.width}×${config.capture.height})`);
  take = await recordTake(scenes, { ...config.capture, storageState: config.capture.storageState ? path.resolve(AD_DIR, config.capture.storageState) : '' }, outDir, {
    headed: Boolean(args.headed),
    baseUrl,
  });
  process.stdout.write(`  리드인 ${secs(take.leadIn)} · 본편 ${secs(take.scenes.at(-1).end)}\n`);
}
if (only === 'record') process.exit(0);

// ── 3. 합성 ───────────────────────────────────────────────────────────────────
step(3, `합성 (${variants.length}개 변형)`);
for (const variant of variants) {
  const result = await composeVariant({ variant, take, scenes, endCard, config: render, outDir });
  process.stdout.write(
    `  ✓ ${path.relative(process.cwd(), result.file)}  ${secs(result.duration)}  ${variant.label ?? ''}\n`
  );
}
process.stdout.write(`\n완료 — ${path.relative(process.cwd(), outDir)}\n`);
