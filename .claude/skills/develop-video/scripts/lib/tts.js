// 씬 내레이션 → 음성 파일. 제공자 4종을 같은 인터페이스로 감싼다.
//   edge  : Edge 읽어주기 엔드포인트 (키 불필요, Azure 뉴럴 음성과 동일 — 기본값)
//   sapi  : 윈도 내장 System.Speech (완전 오프라인, 네트워크 차단 환경 폴백)
//   azure : Azure Speech REST (정식 키 필요 — 운영·상용 납품용)
//   file  : 직접 녹음/촬영한 파일을 그대로 쓴다 (합성하지 않고 길이만 잰다)
//
// file 제공자가 이 파이프라인의 핵심 확장점이다. 씬마다 한 컷씩 찍은 영상을 넣으면
// 음성은 그 파일에서 나오고, 같은 파일이 인물 PiP 영상으로도 쓰인다 (compose.js의 presenter).
// 대본이 바뀌지 않은 씬은 manifest 해시로 건너뛴다 (반복 실행이 잦은 작업이라 캐시가 중요하다).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { AD_DIR, ensureDir, mediaDuration, readJson, run, tryRun, writeJson } from './util.js';

// 녹음 파일로 받아들이는 확장자 — 영상 파일도 오디오 트랙만 뽑아 쓴다.
const VOICE_EXTS = ['wav', 'mp3', 'm4a', 'aac', 'flac', 'mp4', 'mov', 'mkv'];

export function findVoiceFile(dir, id) {
  for (const ext of VOICE_EXTS) {
    const file = path.join(dir, `${id}.${ext}`);
    if (fs.existsSync(file)) return file;
  }
  return null;
}

const AUDIO_SUBDIR = 'audio';

let pythonRunner = null;

// edge-tts는 PATH의 실행 파일일 수도, 파이썬 모듈일 수도 있다 — 처음 한 번만 탐색한다.
async function resolveEdgeRunner() {
  if (pythonRunner) return pythonRunner;
  const candidates = [
    ['edge-tts', []],
    ['py', ['-m', 'edge_tts']],
    ['python', ['-m', 'edge_tts']],
    ['python3', ['-m', 'edge_tts']],
  ];
  for (const [cmd, prefix] of candidates) {
    if (await tryRun(cmd, [...prefix, '--version'])) {
      pythonRunner = { cmd, prefix };
      return pythonRunner;
    }
  }
  throw new Error(
    'edge-tts를 찾지 못했습니다. `pip install edge-tts` 후 다시 실행하거나 --provider sapi 를 쓰세요.'
  );
}

async function synthEdge({ text, file, voice, rate, volume, pitch }) {
  const { cmd, prefix } = await resolveEdgeRunner();
  await run(cmd, [
    ...prefix,
    '--voice',
    voice,
    '--rate',
    rate,
    '--volume',
    volume,
    '--pitch',
    pitch,
    '--text',
    text,
    '--write-media',
    file,
  ]);
}

// PowerShell 인용 문제를 피하려고 대본을 파일로 넘긴다.
async function synthSapi({ text, file, voice, rate }) {
  const txt = `${file}.txt`;
  fs.writeFileSync(txt, text, 'utf8');
  const script = [
    'Add-Type -AssemblyName System.Speech',
    '$s = New-Object System.Speech.Synthesis.SpeechSynthesizer',
    `$v = '${voice.replace(/'/g, "''")}'`,
    'if ($v) { try { $s.SelectVoice($v) } catch { } }',
    `$s.Rate = ${Math.round(Number.parseFloat(rate) / 10) || 0}`,
    `$s.SetOutputToWaveFile('${file.replace(/'/g, "''")}')`,
    `$s.Speak([IO.File]::ReadAllText('${txt.replace(/'/g, "''")}', [Text.Encoding]::UTF8))`,
    '$s.Dispose()',
  ].join('; ');
  await run('powershell', ['-NoProfile', '-NonInteractive', '-Command', script]);
  fs.rmSync(txt, { force: true });
}

async function synthAzure({ text, file, voice, rate, pitch }) {
  const key = process.env.AZURE_SPEECH_KEY;
  const region = process.env.AZURE_SPEECH_REGION;
  if (!key || !region) {
    throw new Error('AZURE_SPEECH_KEY / AZURE_SPEECH_REGION 환경변수가 필요합니다.');
  }
  const lang = voice.split('-').slice(0, 2).join('-');
  const ssml =
    `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="${lang}">` +
    `<voice name="${voice}"><prosody rate="${rate}" pitch="${pitch}">` +
    `${text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}` +
    `</prosody></voice></speak>`;
  const res = await fetch(`https://${region}.tts.speech.microsoft.com/cognitiveservices/v1`, {
    method: 'POST',
    headers: {
      'Ocp-Apim-Subscription-Key': key,
      'Content-Type': 'application/ssml+xml',
      'X-Microsoft-OutputFormat': 'audio-24khz-96kbitrate-mono-mp3',
      'User-Agent': 'ttalkak-ad-video',
    },
    body: ssml,
  });
  if (!res.ok) throw new Error(`Azure TTS ${res.status}: ${(await res.text()).slice(0, 500)}`);
  fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
}


// 목소리는 언어 × 성별로 고른다. voice에 정확한 id를 직접 쓰면 그쪽이 우선한다.
// (edge-tts `--list-voices`로 더 많은 후보를 볼 수 있다.)
const VOICE_TABLE = {
  ko: { female: 'ko-KR-SunHiNeural', male: 'ko-KR-InJoonNeural' },
  en: { female: 'en-US-JennyNeural', male: 'en-US-GuyNeural' },
  ja: { female: 'ja-JP-NanamiNeural', male: 'ja-JP-KeitaNeural' },
  zh: { female: 'zh-CN-XiaoxiaoNeural', male: 'zh-CN-YunxiNeural' },
};

export function resolveVoice(voiceConfig = {}) {
  if (voiceConfig.voice) return voiceConfig.voice;
  const table = VOICE_TABLE[voiceConfig.lang ?? 'ko'] ?? VOICE_TABLE.ko;
  return table[voiceConfig.gender ?? 'female'] ?? table.female;
}

const PROVIDERS = {
  edge: { synth: synthEdge, ext: 'mp3' },
  sapi: { synth: synthSapi, ext: 'wav' },
  azure: { synth: synthAzure, ext: 'mp3' },
};

/**
 * 씬별 음성을 만들고 실제 길이를 되돌려준다.
 * 영상은 이 길이에 맞춰 촬영되므로 이 단계가 파이프라인의 기준선이다.
 */
export async function synthesizeScenes(scenes, voiceConfig, outDir, { force = false } = {}) {
  const useFile = voiceConfig.provider === 'file';
  const synthName = useFile ? voiceConfig.fallback : voiceConfig.provider;
  const provider = synthName ? PROVIDERS[synthName] : null;
  if (synthName && !provider) {
    throw new Error(`알 수 없는 TTS 제공자: ${synthName} (edge|sapi|azure|file)`);
  }
  if (!useFile && !provider) {
    throw new Error(`알 수 없는 TTS 제공자: ${voiceConfig.provider} (edge|sapi|azure|file)`);
  }
  const dir = ensureDir(path.join(outDir, AUDIO_SUBDIR));
  const manifestFile = path.join(dir, 'manifest.json');
  const manifest = !force && fs.existsSync(manifestFile) ? readJson(manifestFile) : {};

  // file 제공자: 직접 녹음/촬영한 파일을 그대로 쓴다. 없는 씬은 fallback으로 합성해
  // 일부만 먼저 찍어 두고 나머지는 TTS로 메우는 식의 제작이 가능하다.
  const voiceDir = voiceConfig.dir
    ? path.resolve(AD_DIR, voiceConfig.dir)
    : path.join(AD_DIR, 'presenter');

  const results = [];
  for (const scene of scenes) {
    if (useFile) {
      const recorded = findVoiceFile(voiceDir, scene.id);
      if (recorded) {
        results.push({
          ...scene,
          audioFile: recorded,
          audioDuration: await mediaDuration(recorded),
          recorded: true,
        });
        continue;
      }
      if (!voiceConfig.fallback) {
        throw new Error(
          `녹음 파일이 없습니다: ${path.join(voiceDir, scene.id)}.{${VOICE_EXTS.join('|')}}\n` +
            `일부만 찍었다면 voice.fallback을 "edge"로 두면 나머지는 TTS로 채웁니다.`
        );
      }
    }

    const file = path.join(dir, `${scene.id}.${provider.ext}`);
    const hash = crypto
      .createHash('sha1')
      .update(JSON.stringify([scene.narration, voiceConfig]))
      .digest('hex')
      .slice(0, 12);
    const cached = manifest[scene.id];

    if (cached?.hash === hash && fs.existsSync(file)) {
      results.push({ ...scene, audioFile: file, audioDuration: cached.duration, cached: true });
      continue;
    }
    await provider.synth({
      text: scene.narration,
      file,
      voice: resolveVoice(voiceConfig),
      rate: voiceConfig.rate ?? '+0%',
      volume: voiceConfig.volume ?? '+0%',
      pitch: voiceConfig.pitch ?? '+0Hz',
    });
    const duration = await mediaDuration(file);
    manifest[scene.id] = { hash, duration };
    results.push({ ...scene, audioFile: file, audioDuration: duration, cached: false });
  }

  writeJson(manifestFile, manifest);
  return results;
}
