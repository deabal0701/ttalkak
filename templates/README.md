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
| `closing` | heading, subheading | 마무리. heading ≤20자 |

- `variant`(box 선택 필드)는 렌더러가 목록형 데이터를 타임라인/그리드로 그리기 위한 힌트다. 데이터 모델은 여전히 `bullets`.
- 모든 슬롯은 필수다 — LLM 출력 스키마가 슬롯 순서대로 블록을 강제한다(§6.3).

## 제작 방법

- 신규 템플릿: `tools/generate-templates.js`의 스타일 표에 항목 추가 → `node tools/generate-templates.js` → 생성된 `templates/<id>/template.json` 검토·커밋.
- 기하(좌표) 공통 수정: 같은 파일의 base 정의 수정 후 재생성 — 전 템플릿에 일괄 반영된다.
- 검증: `cd backend && npm test` (템플릿 검증 테스트 포함), 또는 앱 기동 시 자동 검증.
- 갤러리 미리보기 이미지는 S10 썸네일 파이프라인에서 빌드 타임 생성 예정 (`preview/`).
