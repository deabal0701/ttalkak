// 씬 내레이션 → 음성 파일. 제공자 3종을 같은 인터페이스로 감싼다.
//   edge  : Edge 읽어주기 엔드포인트 (키 불필요, Azure 뉴럴 음성과 동일 — 기본값)
//   sapi  : 윈도 내장 System.Speech (완전 오프라인, 네트워크 차단 환경 폴백)
//   azure : Azure Speech REST (정식 키 필요 — 운영·상용 납품용)
// 대본이 바뀌지 않은 씬은 manifest 해시로 건너뛴다 (반복 실행이 잦은 작업이라 캐시가 중요하다).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ensureDir, mediaDuration, readJson, run, tryRun, writeJson } from './util.js';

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
  const provider = PROVIDERS[voiceConfig.provider];
  if (!provider) {
    throw new Error(`알 수 없는 TTS 제공자: ${voiceConfig.provider} (edge|sapi|azure)`);
  }
  const dir = ensureDir(path.join(outDir, AUDIO_SUBDIR));
  const manifestFile = path.join(dir, 'manifest.json');
  const manifest = !force && fs.existsSync(manifestFile) ? readJson(manifestFile) : {};

  const results = [];
  for (const scene of scenes) {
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
      voice: voiceConfig.voice,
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
