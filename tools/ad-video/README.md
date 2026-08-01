# 광고 영상 파이프라인

대본(`scenes.json`) 하나로 **음성 → 실제 화면 녹화 → 완성 mp4**까지 만든다.
UI가 바뀌면 다시 촬영하는 게 아니라 명령을 다시 실행한다.

```bash
node tools/ad-video/build.js                        # 전체 (기본 변형 3개)
node tools/ad-video/build.js --only tts             # 음성만 — 목소리·속도 고를 때
node tools/ad-video/build.js --only record          # 녹화만 — 타임라인 갱신
node tools/ad-video/build.js --only compose         # 합성만 — 자막·BGM 손볼 때 (재촬영 없음)
node tools/ad-video/build.js --variant shorts-9x16  # 특정 변형만
node tools/ad-video/build.js --base-url http://localhost:5175
node tools/ad-video/build.js --provider sapi        # 오프라인 폴백 음성
node tools/ad-video/build.js --headed               # 브라우저를 띄워 놓고 촬영 (디버깅)
node tools/ad-video/build.js --force                # TTS 캐시 무시하고 재생성
```

산출물은 `out/`(git 제외) — `<변형>.mp4`, `<변형>.srt`(유튜브 업로드용), `take.webm`, `timeline.json`.

## 요구사항

| | |
|---|---|
| ffmpeg / ffprobe | PATH에 있어야 한다 |
| Playwright | `backend/node_modules`에서 그대로 끌어 쓴다 (별도 설치 불필요) |
| TTS `edge` (기본) | `pip install edge-tts` — **API 키 불필요**, Azure 뉴럴 음성과 같은 엔진 |
| TTS `sapi` | 윈도 내장. 설치 없음·오프라인. 품질은 낮으니 파이프라인 점검용 |
| TTS `azure` | `AZURE_SPEECH_KEY`, `AZURE_SPEECH_REGION` 환경변수. 상용 납품용 |
| 실행 중인 앱 | `baseUrl`이 가리키는 프론트(+백엔드). 아웃라인 생성 장면은 백엔드가 떠 있어야 나온다 |

## 설계 — 왜 이렇게 만들었나

**오디오가 기준이다.** 먼저 음성을 만들어 실제 길이를 재고, 그 길이에 맞춰 화면을 촬영한다.
반대로 하면 씬마다 싱크를 손으로 맞춰야 한다.

**통짜로 찍고 나중에 자른다.** 씬마다 브라우저 컨텍스트를 새로 만들면 로그인·위저드 진행 상태가
날아간다. 한 번에 찍고 씬 경계 시각만 `timeline.json`에 남겨 두면, 합성 단계에서 씬을 골라
30초·15초·숏츠 버전을 재촬영 없이 뽑을 수 있다.

**자막은 대본에서 나온다.** 씬 경계와 내레이션 원문을 이미 알고 있으므로 음성 인식이 필요 없다.
오타가 없고 타이밍이 정확하다.

씬 길이 = `max(내레이션 길이 + hold, 실제 조작에 걸린 시간)`. 조작이 더 길면 영상을 자르는 대신
음성 뒤에 무음을 덧대므로 화면이 문장 도중에 끊기지 않는다.

## scenes.json

### 씬

```json
{
  "id": "s2",
  "narration": "딸깍 슬라이드는 주제 한 줄이면 충분합니다.",
  "hold": 0.6,
  "actions": [{ "goto": "/new" }, { "type": "#topic", "text": "2027년 신제품 출시 전략 보고" }]
}
```

`hold`는 내레이션이 끝난 뒤 더 머무는 시간(초). 기본 0.6.

### 액션

| 액션 | 예 |
|---|---|
| `goto` | `{ "goto": "/new" }` — `baseUrl` 기준 상대 경로 |
| `click` | `{ "click": "button:has-text('아웃라인 만들기')" }` |
| `type` | `{ "type": "#topic", "text": "...", "delay": 55 }` |
| `waitFor` | `{ "waitFor": "text=아웃라인을 확인해 주세요", "timeout": 25 }` |
| `hover` / `press` | `{ "hover": "#card" }` / `{ "press": "Enter" }` |
| `scroll` | `{ "scroll": 520, "duration": 1.6 }` — 부드럽게 스크롤 |
| `highlight` | `{ "highlight": "#topic", "duration": 1.2 }` — 주변을 어둡게 깔고 테두리 강조 |
| `wait` | `{ "wait": 0.6 }` |

`"optional": true`를 붙이면 실패해도 촬영이 멈추지 않는다(기본 3초 만에 포기). 백엔드·AI가
붙지 않은 환경에서 촬영할 때 쓴다.

셀렉터는 Playwright 문법 그대로다 — `#id`, `text=...`, `button:has-text('...')`.

### 변형

```json
{ "id": "shorts-9x16", "width": 1080, "height": 1920,
  "crop": "960:1080:480:0", "scenes": ["s1", "s2", "s6"],
  "subtitleScale": 0.055, "subtitleMargin": 0.06 }
```

- `scenes` 생략 시 전체 씬. 지정하면 그 씬만 이어 붙인다 → 짧은 버전.
- `crop`은 `w:h:x:y`. 1920×1080 통짜에서 세로 영상을 뽑을 때 **필수** — 그냥 축소하면
  화면이 손톱만 해지고 위아래가 텅 빈다. 기본값은 가운데 960px을 잘라낸다.
- `"subtitles": false`로 자막 굽기를 끌 수 있다(사이드카 `.srt`는 그대로 나온다).

### 로그인이 필요한 화면

에디터(`/deck/:id`)처럼 인증이 필요한 화면은 세션을 한 번 저장해 재사용한다.

```bash
npx playwright open --save-storage=tools/ad-video/auth.json http://localhost:5173
```

로그인한 뒤 `scenes.json`의 `capture.storageState`에 `auth.json`을 넣는다.

## 알아둘 것

- **Playwright 녹화에는 마우스 커서가 찍히지 않는다.** 그래서 가짜 커서를 오버레이로 그린다
  (`lib/record.js`의 `CURSOR_BOOTSTRAP`). 실제 커서는 CSS로 숨긴다.
- **자막 글꼴은 시스템에 설치된 것만 쓸 수 있다.** 기본값 `Malgun Gothic`. Pretendard로 통일하려면
  woff2가 아니라 **TTF/OTF를 시스템에 설치**한 뒤 `render.subtitleFont`를 `Pretendard`로 바꾼다.
- **BGM은 직접 넣어야 한다.** `render.bgm`에 파일 경로(`tools/ad-video/` 기준 상대)를 적으면
  루프·믹스·라우드니스 정규화까지 자동이다. 유튜브 오디오 보관함이나 유료 라이브러리 음원을 쓸 것 —
  임의 음원은 수익화·노출에서 막힌다.
- 최종 오디오는 **-14 LUFS**(유튜브 기준)로 정규화된다.
- 광고 길이는 내레이션 길이에 따라 결정되므로 "15초 버전"이 정확히 15초가 되지는 않는다.
  맞추려면 씬을 빼는 것만으로는 부족하고 **대본을 줄여야 한다**.
- `render.syncOffset`(초)으로 영상 컷 위치를 앞뒤로 밀 수 있다. 음성이 화면보다 이르거나 늦으면 여기서 보정한다.

## 문제 해결

| 증상 | 원인·해결 |
|---|---|
| `edge-tts를 찾지 못했습니다` | `pip install edge-tts` 또는 `--provider sapi` |
| `ERR_CONNECTION_REFUSED` | 앱이 안 떠 있거나 포트가 다르다 → `--base-url` |
| 특정 씬만 비정상적으로 길다 | 셀렉터가 안 맞아 대기한 것. 로그의 `(건너뜀)` 줄 확인 |
| 자막이 화면을 덮는다 | `render.subtitleScale`(짧은 변 기준 비율) 낮추기 |
| 음성과 화면이 어긋난다 | `render.syncOffset`으로 보정 |
