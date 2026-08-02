# 템플릿 정의 — 표준 레이아웃 명세

설계서 §6 기준. **생성 엔진은 1개, 템플릿은 데이터(template.json)로만 늘어난다.**

## 규칙 (위반 금지 — 설계서 §6.4)

1. 레이아웃 ID는 아래 **표준 14종**만 사용한다. 템플릿 고유 레이아웃 추가 금지 — 세트 확장이 필요하면 전 템플릿에 공통 반영한다.
2. 템플릿은 표준 세트 중 **10~14종**을 구현한다. 템플릿 전환은 `templateId` 교체만으로 동작해야 한다(블록 데이터 불변).
3. 좌표는 0~1 비율 (웹 1280×720 / PPTX 10×5.63in 공통 매핑).
4. 정의는 zod 스키마(`backend/src/templates/schema.js`)로 검증되며, 잘못된 정의는 **앱 기동이 실패**한다.
5. 슬롯은 `{ name, type }` 객체다. 단순한 경우 name == type. 같은 타입이 2개 이상이면 name으로 구분한다(예: `bullets-left`).
6. 참조 PPT에서 가져올 수 있는 것은 레이아웃 구조·배색 아이디어뿐 — 자산 복제 금지(§7.3).

## 표준 14 레이아웃

| ID | 슬롯 (name:type) | 용도·제약 가이드 |
|---|---|---|
| `title-cover` | heading, subheading | 표지. heading ≤30자, subheading ≤40자(부서·날짜) |
| `agenda` | heading, bullets | 목차. 불릿 ≤6개, 항목 ≤30자 |
| `section-divider` | divider-title, subheading | 섹션 구분. 제목 ≤24자 |
| `bullets-full` | heading, bullets | 전폭 개조식. 불릿 ≤5개, 항목 ≤48자 |
| `bullets-image-right` | heading, bullets, image | 본문+우측 이미지. 불릿 ≤4개, 항목 ≤40자 |
| `bullets-image-left` | heading, bullets, image | 본문+좌측 이미지 (미러) |
| `two-column-bullets` | heading, bullets-left:bullets, bullets-right:bullets | 2열 개조식. 열당 ≤4개, ≤36자 |
| `image-full-caption` | image, caption:paragraph | 풀블리드 이미지+캡션 ≤60자 |
| `quote` | quote | 인용. ≤80자, cite ≤24자 |
| `big-number` | heading, number:heading, caption:paragraph | 핵심 수치. number ≤12자(fontScale 4.2) |
| `timeline` | heading, bullets | 단계·일정. 불릿 ≤5개 ≤30자, box variant `timeline` |
| `comparison` | heading, label-left:subheading, bullets-left:bullets, label-right:subheading, bullets-right:bullets | 비교. 라벨 ≤16자 |
| `team-grid` | heading, bullets | 팀·항목 그리드. variant `grid`, ≤6개 ≤30자 |
| `process-flow` | heading, bullets | 단계 흐름. variant `process` — 셰브론 화살표. ≤5개 ≤14자 |
| `architecture` | heading, bullets | 계층 구조도. variant `stack` — level 0=계층 이름, level 1=그 계층 구성요소. ≤12개 ≤16자 |
| `closing` | heading, subheading | 마무리. heading ≤20자 |

- `variant`(box 선택 필드)는 렌더러가 같은 `bullets` 데이터를 다른 도형으로 그리기 위한 힌트다 — 블록 타입을 늘리지 않고 표현만 넓힌다.
  `process`·`stack`은 PPTX에서도 평범한 불릿으로 떨어지지 않고 셰브론·계층 도형으로 나간다(render-pptx.js).
- 모든 슬롯은 필수다 — LLM 출력 스키마가 슬롯 순서대로 블록을 강제한다(§6.3).

## 표현 수단 (box · decor)

레이아웃 ID와 슬롯은 고정이지만, **같은 슬롯을 어떻게 배치·장식하느냐는 템플릿의 자유**다.
여기가 템플릿의 개성이 나오는 유일한 자리이므로 아래 필드를 적극적으로 쓴다.

**box** (슬롯 상자)

| 필드 | 값 | 쓰임 |
|---|---|---|
| `x·y·w·h` | 0~1 비율 | 위치·크기 |
| `fontScale` | ~6 | 본문 24px 기준 배수 |
| `align` | left·center·right | 가로 정렬 |
| `valign` | top·middle·bottom | **세로 정렬**. 글자 수가 달라도 기준선이 안 흔들린다 |
| `color` | primary·accent·text·muted·**bg** | `bg`는 배경색으로 글자를 찍는다 — 어두운 면 위 반전 텍스트 |
| `fit` `radius` | image 전용 | 채움 방식·모서리 |
| `variant` | timeline·grid·process·stack | bullets 렌더 힌트 |

**decor** (장식 도형 — 슬롯 뒤에 깔린다)

| 필드 | 값 | 쓰임 |
|---|---|---|
| `kind` | `bar` 채운 사각 / `circle` 원 / **`frame` 외곽선만** | |
| `color` | primary·accent·muted·text | |
| `opacity` | 0~1 (기본 1) | **옅은 면**을 깔아 구획을 나눈다. 단색 슬래브만 쓰면 템플릿이 다 비슷해진다 |
| `radius` | 0~64 | bar 모서리 |

세 가지 조합이 실제로 만드는 것들 — 전면 색 배경 + 반전 텍스트(`bar` 전체 크기 + `color:bg`),
이미지 뒤 어긋난 강조판(`bar` + `opacity` + 오프셋), 인용 테두리(`frame`), 비교 패널(`bar` + 낮은 `opacity`).

**웹 렌더러와 PPTX 렌더러가 같은 규칙을 구현한다** — `opacity`는 PPTX 도형 투명도로, `frame`은
`noFill + line`으로 나간다. 한쪽만 고치면 화면과 내려받은 파일이 갈라진다.

## 제작 방법

- 신규 템플릿: `tools/generate-templates.js`의 스타일 표에 항목 추가 → `node tools/generate-templates.js` → 생성된 `templates/<id>/template.json` 검토·커밋.
- 기하(좌표) 공통 수정: 같은 파일의 base 정의 수정 후 재생성 — 아직 손대지 않은 템플릿에만 반영된다.
- **템플릿을 한 종씩 다듬는다**: base 기하는 출발점일 뿐이라 그대로 두면 10종이 "색만 다른 같은 덱"이 된다.
  한 종을 위 표현 수단으로 제대로 설계한 뒤 `generate-templates.js`의 `HAND_AUTHORED`에 id를 추가한다 —
  그래야 재생성이 그 작업을 지우지 않는다. 완성 예시는 `biz-report-navy`(v2).
- **템플릿 정의는 앱 기동 시 한 번 로드된다** — 고친 뒤에는 백엔드를 재기동해야 반영된다.
  `/api/templates`는 `max-age=300`이라 브라우저 캐시도 함께 비워야 한다.
- 검증: `cd backend && npm test` (템플릿 검증 테스트 포함), 또는 앱 기동 시 자동 검증.
- 갤러리 미리보기 이미지는 S10 썸네일 파이프라인에서 빌드 타임 생성 예정 (`preview/`).
