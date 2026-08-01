// ffmpeg 합성 — 통짜 녹화본을 씬 단위로 잘라 이어 붙이고, 내레이션·BGM·자막을 얹는다.
//
// 변형(variant)마다 씬을 골라 쓸 수 있으므로 한 번 촬영으로 30초/15초/숏츠 버전이 모두 나온다.
// 오디오는 씬 길이에 맞춰 무음을 덧댄(apad) 뒤 이어 붙이므로 영상과 프레임 단위로 맞는다.
import fs from 'node:fs';
import path from 'node:path';
import { ensureDir, mediaDuration, run } from './util.js';
import { writeAss, writeSrt } from './srt.js';

function subtitleStyle(width, height, config, variant) {
  // 글자 크기는 짧은 변 기준 — 세로 영상에서 높이에 비례시키면 폭을 넘어간다.
  const scale = variant.subtitleScale ?? config.subtitleScale ?? 0.05;
  const size = Math.round(Math.min(width, height) * scale);
  const marginH = Math.round(width * 0.06);
  return {
    font: String(config.subtitleFont ?? 'Malgun Gothic').replace(/[,\n]/g, ''),
    size,
    bold: config.subtitleBold ?? true,
    boxColour: config.subtitleBoxColour ?? '&H8C1A1005', // 반투명 남색 박스 (AABBGGRR)
    pad: Math.round(height * 0.008),
    marginH,
    marginV: Math.round(height * (variant.subtitleMargin ?? config.subtitleMargin ?? 0.07)),
    maxUnits: Math.floor((width - marginH * 2) / (size * 0.98)),
  };
}

// 씬 오디오를 각자 목표 길이만큼 무음으로 늘린 뒤 하나로 이어 붙인다.
async function buildNarration(segments, file) {
  const inputs = segments.flatMap((s) => ['-i', s.audioFile]);
  const chains = segments.map(
    (s, i) =>
      `[${i}:a]aresample=48000,apad,atrim=0:${s.duration.toFixed(3)},asetpts=N/SR/TB[a${i}]`
  );
  const filter = [
    ...chains,
    `${segments.map((_, i) => `[a${i}]`).join('')}concat=n=${segments.length}:v=0:a=1[out]`,
  ].join(';');

  await run('ffmpeg', [
    '-hide_banner',
    '-loglevel',
    'error',
    '-y',
    ...inputs,
    '-filter_complex',
    filter,
    '-map',
    '[out]',
    '-c:a',
    'pcm_s16le',
    '-ar',
    '48000',
    '-ac',
    '2',
    file,
  ]);
  return file;
}

/**
 * 하나의 변형을 완성 mp4로 만든다.
 * @returns {{file:string, duration:number}}
 */
export async function composeVariant({ variant, take, scenes, config, outDir }) {
  const byId = new Map(scenes.map((s) => [s.id, s]));
  const timelineById = new Map(take.scenes.map((s) => [s.id, s]));
  const ids = variant.scenes ?? scenes.map((s) => s.id);

  const segments = ids.map((id) => {
    const scene = byId.get(id);
    const slot = timelineById.get(id);
    if (!scene || !slot) throw new Error(`변형 ${variant.id}: 씬 '${id}'를 찾지 못했습니다.`);
    return {
      id,
      audioFile: scene.audioFile,
      narration: scene.narration,
      duration: slot.end - slot.start,
      videoStart: take.leadIn + slot.start + (config.syncOffset ?? 0),
      videoEnd: take.leadIn + slot.end + (config.syncOffset ?? 0),
    };
  });

  const width = variant.width;
  const height = variant.height;
  const fps = config.fps ?? 30;
  const bg = variant.background ?? config.background ?? '#0B1020';

  // 자막 — 변형별로 씬이 빠질 수 있으므로 누적 시간을 다시 계산한다.
  let cursor = 0;
  const cues = segments.map((s) => {
    const cue = { start: cursor + 0.08, end: cursor + s.duration - 0.05, text: s.narration };
    cursor += s.duration;
    return cue;
  });
  const style = subtitleStyle(width, height, config, variant);
  writeSrt(cues, path.join(outDir, `${variant.id}.srt`)); // 유튜브 업로드용 사이드카
  const assName = `${variant.id}.ass`;
  writeAss(cues, path.join(outDir, assName), { width, height, style });

  const narrationFile = path.join(outDir, `${variant.id}.narration.wav`);
  await buildNarration(segments, narrationFile);

  const bgmFile = config.bgm ? path.resolve(outDir, '..', config.bgm) : null;
  const hasBgm = Boolean(bgmFile && fs.existsSync(bgmFile));

  const inputs = ['-i', take.videoFile, '-i', narrationFile];
  if (hasBgm) inputs.push('-stream_loop', '-1', '-i', bgmFile);

  const videoChains = segments.map(
    (s, i) =>
      `[0:v]trim=start=${s.videoStart.toFixed(3)}:end=${s.videoEnd.toFixed(3)},setpts=PTS-STARTPTS[v${i}]`
  );
  const geometry = [
    variant.crop ? `crop=${variant.crop}` : null,
    `fps=${fps}`,
    `scale=${width}:${height}:force_original_aspect_ratio=decrease`,
    `pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=${bg}`,
    'setsar=1',
  ]
    .filter(Boolean)
    .join(',');

  const subtitleFilter = variant.subtitles === false ? '' : `,ass=${assName}`;

  const audioChain = hasBgm
    ? `[1:a]volume=${config.narrationGain ?? 1.0}[na];` +
      `[2:a]volume=${config.bgmGain ?? 0.1}[bg];` +
      `[na][bg]amix=inputs=2:duration=first:dropout_transition=0[am];` +
      `[am]loudnorm=I=-14:TP=-1.5:LRA=11[aout]`
    : `[1:a]volume=${config.narrationGain ?? 1.0},loudnorm=I=-14:TP=-1.5:LRA=11[aout]`;

  const filter = [
    ...videoChains,
    `${segments.map((_, i) => `[v${i}]`).join('')}concat=n=${segments.length}:v=1:a=0[vc]`,
    `[vc]${geometry}${subtitleFilter}[vout]`,
    audioChain,
  ].join(';');

  const outFile = path.join(outDir, `${variant.id}.mp4`);
  await run(
    'ffmpeg',
    [
      '-hide_banner',
      '-loglevel',
      'error',
      '-y',
      ...inputs,
      '-filter_complex',
      filter,
      '-map',
      '[vout]',
      '-map',
      '[aout]',
      '-c:v',
      'libx264',
      '-preset',
      config.preset ?? 'medium',
      '-crf',
      String(config.crf ?? 19),
      '-pix_fmt',
      'yuv420p',
      '-profile:v',
      'high',
      '-r',
      String(fps),
      '-c:a',
      'aac',
      '-b:a',
      '192k',
      '-ar',
      '48000',
      '-movflags',
      '+faststart',
      '-shortest',
      path.basename(outFile),
    ],
    // 자막 필터에 윈도 드라이브 경로(D:\)를 넣으면 필터그래프 파싱이 깨진다 — out 디렉터리에서 상대 경로로 실행한다.
    { cwd: ensureDir(outDir) }
  );

  return { file: outFile, duration: await mediaDuration(outFile) };
}
