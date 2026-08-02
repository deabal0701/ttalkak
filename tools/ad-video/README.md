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
| TTS `file` | 직접 녹음·촬영한 파일. 합성하지 않고 길이만 잰다 (아래 "인물 출연") |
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
  "id": "s4",
  "narration": "AI가 아웃라인부터 보여줍니다.",
  "caption": "AI가 아웃라인부터",
  "badge": { "text": "12장 자동 생성", "at": 1.2 },
  "hold": 0.6,
  "actions": [{ "waitFor": "text=아웃라인을 확인해 주세요", "optional": true }]
}
```

`hold`는 내레이션이 끝난 뒤 더 머무는 시간(초). 기본 0.6.
`caption`·`badge`는 선택이며, 없으면 그 씬에는 안 나온다.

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

### 화면에 얹는 문구 5종

전부 하나의 ASS 파일에 스타일만 달리해 들어가고, 굽기는 geometry 뒤에 한 번에 처리한다.

| | 위치 | 설정 |
|---|---|---|
| 자막(CC) | 하단 중앙 | 씬의 `narration`에서 자동 |
| 상단 헤드라인 | 상단 중앙 | 씬의 `caption` — 소리 없이 보는 시청자용 |
| 강조 뱃지 | 헤드라인 바로 아래 | 씬의 `badge: { text, at, duration }` |
| 로고 워터마크 | 구석(변형별) | `render.watermark.text` |
| 엔드카드 | 마지막에 붙는 화면 | `render.endCard` |

뱃지 자리를 헤드라인 바로 아래로 고정한 이유는 16:9와 9:16 어느 쪽에서도 유튜브 UI와
겹치지 않는 유일한 자리이기 때문이다.

엔드카드는 촬영 대상이 아니라 합성 단계에서 만드는 단색 화면이라, 문구만 바꾸면 `--only compose`로
바로 반영된다. `narration`을 넣으면 그 길이에 맞춰 자동으로 늘어난다.

```json
"endCard": { "duration": 3.2, "narration": "",
             "title": "딸깍 슬라이드", "subtitle": "주제 한 줄로, 3분 안에",
             "url": "", "background": "#0B1020" }
```

### 모션그래픽 구간

HTML/CSS 애니메이션을 프레임 단위로 굽어 광고 중간에 끼워 넣는다. 인트로·전환 카드·수치 강조처럼
**찍을 실물이 없는 구간**을 웹 기술로 만드는 자리다.

```json
"motion": {
  "dir": "motion",
  "clips": [
    { "id": "intro", "file": "intro.html", "duration": 2.4, "before": "s1", "narration": "" }
  ]
}
```

- `before`는 그 씬 **앞에** 끼운다. `"end"`면 마지막 씬 뒤(엔드카드 앞).
- `narration`을 주면 TTS로 읽고 그 길이만큼 구간이 늘어난다. `"subtitle": false`로 자막만 끌 수 있다.
- `"variants": ["shorts-9x16"]`로 특정 변형에만 넣을 수 있다.
- html이 바뀌지 않으면 다시 굽지 않는다. 강제로 다시 만들려면 `out/motion/`을 지운다.

**모션 html을 만들 때 지켜야 할 것** — 렌더러가 `currentTime`을 밀어 가며 한 프레임씩 찍는다.
그래서 애니메이션은 멈춘 채로 두고 `animation-fill-mode: both`여야 한다. 그리고 이 두 속성은
반드시 `animation:` 단축 속성 **뒤에** 써야 한다. 단축 속성은 명시하지 않은 하위 속성을 초기값으로
되돌리므로, 앞에 두면 fill-mode가 `none`이 되어 지연 구간에서 요소가 처음부터 다 보인다.

녹화(recordVideo)가 아니라 프레임 캡처인 이유는 헤드리스 녹화의 타임라인이 실시간과 어긋나기
때문이다. 2~3초짜리 짧은 구간에서는 그 오차가 그대로 "애니메이션이 잘렸다"로 나타난다.

모션 구간도 통짜 녹화본과 같은 해상도(1920×1080)로 만들어 뒤에 함께 geometry를 통과한다.
따라서 **쇼츠에서 잘리지 않도록 내용을 화면 가운데 절반 안에 두는 것이 좋다**.

### 변형

```json
{ "id": "shorts-9x16", "width": 1080, "height": 1920,
  "crop": "960:1080:480:0", "padY": 260, "watermarkAlign": 7,
  "scenes": ["s1", "s2", "s6"],
  "subtitleScale": 0.05, "subtitleMargin": 0.185, "captionMargin": 0.025 }
```

- `scenes` 생략 시 전체 씬. 지정하면 그 씬만 이어 붙인다 → 짧은 버전.
- `crop`은 `w:h:x:y`. 1920×1080 통짜에서 세로 영상을 뽑을 때 **필수** — 그냥 축소하면
  화면이 손톱만 해지고 위아래가 텅 빈다. 기본값은 가운데 960px을 잘라낸다.
- `padY`는 화면을 세로 어디에 놓을지(px). 생략하면 가운데. **쇼츠에서는 필수** — 아래 참고.
- `watermarkAlign`은 ASS 숫자패드 정렬(7=좌상, 8=중상, 9=우상 … 3=우하). 기본 3.
- `subtitleScale`·`subtitleMargin`·`captionMargin`으로 변형별 자막·헤드라인 위치를 덮어쓴다.
- `"subtitles": false`로 자막 굽기를, `"endCard": false`로 엔드카드를 변형별로 끌 수 있다.

### 인물 출연 (직접 촬영)

씬마다 한 컷씩 찍어 `presenter/<씬id>.mp4`로 넣으면 **같은 파일이 음성과 인물 영상 양쪽으로**
쓰인다. 목소리도 본인 것이 되고, 화면 한쪽에 원형 PiP로 얹힌다.

```json
"voice":     { "provider": "file", "dir": "presenter", "fallback": "edge" },
"presenter": { "enabled": true, "dir": "presenter", "size": 0.22,
               "align": "middle-right", "margin": 0.04,
               "zoom": 0.62, "focusX": 0.52, "focusY": 0.02 }
```

`zoom`·`focusX`·`focusY`로 원본에서 정사각형을 어디서 얼마나 떼어낼지 정한다. **거의 항상 조정이
필요하다** — 얼굴은 보통 화면 위쪽에 있어서 그냥 가운데를 자르면 원 안이 책상·가슴으로 차 버린다.
`zoom`을 낮추면 얼굴로 좁혀 들어가고, `focusY`를 0에 가깝게 두면 위쪽을 잡는다.

- `fallback`을 두면 아직 안 찍은 씬은 TTS로 채운다 — 한두 컷씩 나눠 찍을 때 유용하다.
- `align`은 `top|middle|bottom` × `left|center|right`. `x`·`y`(px)로 직접 지정해도 된다.
- 변형별로 `presenterAlign`·`presenterSize`, `"presenter": false`(그 변형만 끄기)를 쓸 수 있다.
- **말하지 않는 컷은 사진(png/jpg)도 된다.** 얼어붙어 보이지 않게 아주 느린 줌이 걸린다.
- `presenter/`는 git에서 제외된다(용량·개인 소재).

**촬영 가이드**

| | |
|---|---|
| 단위 | 씬당 한 컷. `scenes.json`의 `narration` 문장을 **그대로** 읽는다(자막이 그 문장으로 생성된다) |
| 프레이밍 | 가슴 위 반신. **정사각형으로 가운데를 잘라 쓰므로** 얼굴을 화면 한가운데에 두고 좌우 여백을 넉넉히 |
| 화질 | 1080p 이상 30fps 권장(60fps도 무방 — 30으로 변환된다). 가로·세로 어느 쪽이든 무관 |
| 조명 | 창을 마주보고 촬영. 창을 등지면 역광으로 얼굴이 어두워진다 |
| 배경 | 흰 벽은 앱 화면과 붙어 보인다. 약간 어둡거나 색이 있는 배경이 원형 PiP에서 또렷하다 |
| 소리 | **가장 중요.** 스마트폰 내장 마이크 대신 라발리에(핀) 마이크. 조용한 방, 에어컨·환풍기 끄기 |
| 여유 | 각 컷 앞뒤로 1초씩 여유를 두고 시작·종료 |
| 테이크 | 한 문장을 여러 번 찍고 가장 나은 것만 남긴다. 파일명만 맞으면 나머지는 자동 |

찍은 파일을 넣고 `node tools/ad-video/build.js`를 그대로 실행하면 된다. 대사 길이가 바뀌므로
**녹화(촬영이 아니라 화면 녹화)까지 다시 돈다** — 씬 길이가 본인 발화 길이에 맞춰지기 때문이다.

### 로그인이 필요한 화면

에디터(`/deck/:id`)처럼 인증이 필요한 화면은 세션을 한 번 저장해 재사용한다.

```bash
npx playwright open --save-storage=tools/ad-video/auth.json http://localhost:5173
```

로그인한 뒤 `scenes.json`의 `capture.storageState`에 `auth.json`을 넣는다.

## 유튜브 규격

산출물은 `H.264 High / yuv420p / 30fps / AAC-LC 192kbps 48kHz / MP4 +faststart`로, 유튜브
권장 사양을 그대로 충족한다. 오디오는 **-14 LUFS**로 정규화된다.

비트레이트는 350kbps 안팎으로 유튜브 권장(1080p30 = 8Mbps)보다 훨씬 낮다. UI 화면은 평면 색이라
실제 화질은 작은 한글 본문까지 또렷하지만, 병목은 인코딩 설정이 아니라 **Playwright 녹화기**다
(원본 `take.webm`이 VP8 550kbps). CRF를 낮춰도 원본에 없는 정보는 살아나지 않는다. 더 올리려면
녹화를 스크린샷 시퀀스 캡처로 바꿔야 한다.

**쇼츠 안전 영역** — 세로 영상은 유튜브가 UI로 화면을 덮는다.

- 하단 약 330px: 영상 제목·채널명·설명
- 우측 약 160px: 좋아요·댓글·공유 버튼
- 상단 약 90px: 상태 표시

그래서 `padY`로 화면을 위로 올려 하단에 자막 자리를 비우고, 워터마크는 위쪽 여백 띠로 보낸다.
가운데 정렬로 두면 자막이 제목·채널명에 가려진다. 세로 비율이면 업로드 시 자동으로 쇼츠로
분류되므로 `#Shorts` 해시태그는 필요 없다(길이는 3분까지 허용).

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
