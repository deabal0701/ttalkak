import zlib from 'node:zlib';

// 테스트용 문서 픽스처 생성기.
// DOCX·TXT는 여기서 즉석 생성한다(바이너리를 저장소에 두지 않고, 무엇이 들었는지 코드로 보인다).
// PDF만은 실제 파서를 통과하는 구조가 필요해 `test/fixtures/docs/sample.pdf`로 커밋되어 있다.

export const SAMPLE_PARAGRAPHS = [
  '2027년 스마트 물류 플랫폼 사업 계획',
  '국내 물류 시장은 이커머스 성장에 힘입어 연평균 8.4% 확대되고 있으나, 라스트마일 구간의 단가 상승이 수익성을 압박하고 있다.',
  '본 사업은 배송 경로 최적화 엔진과 거점 자동화를 결합해 건당 배송 원가를 18% 절감하는 것을 목표로 한다.',
  '1단계에서는 수도권 3개 물류 거점에 파일럿을 적용하고, 2단계에서 전국 12개 거점으로 확대한다.',
  '핵심 지표는 건당 배송 원가, 정시 배송률, 거점 처리량 세 가지로 관리한다.',
  '예상 투자 규모는 초기 3년간 240억 원이며, 손익분기점은 4년 차로 전망한다.',
  '주요 리스크는 인건비 상승과 규제 변화이며, 각각 자동화 확대와 사전 협의 채널 확보로 대응한다.',
];

export const SAMPLE_TEXT = SAMPLE_PARAGRAPHS.join('\n\n');

export function makeTxt(text = SAMPLE_TEXT) {
  return Buffer.from(text, 'utf8');
}

/** 저장(무압축) 방식 ZIP 엔트리 하나 */
function zipEntry(name, content) {
  const nameBuf = Buffer.from(name, 'utf8');
  const data = Buffer.from(content, 'utf8');
  const crc = zlib.crc32(data);

  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0); // 로컬 파일 헤더 시그니처
  local.writeUInt16LE(20, 4); // version needed
  local.writeUInt16LE(0, 6); // flags
  local.writeUInt16LE(0, 8); // method = store
  local.writeUInt16LE(0, 10); // time
  local.writeUInt16LE(0x21, 12); // date (1996-01-01 — 결정적 출력)
  local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(data.length, 18);
  local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(nameBuf.length, 26);
  local.writeUInt16LE(0, 28); // extra length

  return { nameBuf, data, crc, local: Buffer.concat([local, nameBuf, data]) };
}

/** 최소 구성의 유효한 DOCX (word/document.xml만 담은 OOXML 패키지) */
export function makeDocx(paragraphs = SAMPLE_PARAGRAPHS) {
  const escape = (s) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const body = paragraphs
    .map((p) => `<w:p><w:r><w:t xml:space="preserve">${escape(p)}</w:t></w:r></w:p>`)
    .join('');

  const files = [
    [
      '[Content_Types].xml',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`,
    ],
    [
      '_rels/.rels',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`,
    ],
    [
      'word/document.xml',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`,
    ],
  ];

  const entries = files.map(([name, content]) => zipEntry(name, content));
  const locals = [];
  const centrals = [];
  let offset = 0;

  for (const entry of entries) {
    locals.push(entry.local);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); // 중앙 디렉토리 시그니처
    central.writeUInt16LE(20, 4); // version made by
    central.writeUInt16LE(20, 6); // version needed
    central.writeUInt16LE(0, 8); // flags
    central.writeUInt16LE(0, 10); // method = store
    central.writeUInt16LE(0, 12); // time
    central.writeUInt16LE(0x21, 14); // date
    central.writeUInt32LE(entry.crc, 16);
    central.writeUInt32LE(entry.data.length, 20);
    central.writeUInt32LE(entry.data.length, 24);
    central.writeUInt16LE(entry.nameBuf.length, 28);
    central.writeUInt32LE(offset, 42); // 로컬 헤더 오프셋
    centrals.push(Buffer.concat([central, entry.nameBuf]));
    offset += entry.local.length;
  }

  const centralBuf = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralBuf.length, 12);
  end.writeUInt32LE(offset, 16);

  return Buffer.concat([...locals, centralBuf, end]);
}

/** multipart/form-data 본문 조립 — app.inject로 업로드를 흉내내기 위한 최소 구현 */
export function multipart({ filename, contentType, buffer, field = 'file' }) {
  const boundary = '----ttalkaktest0123456789';
  const head = Buffer.from(
    `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="${field}"; filename="${filename}"\r\n` +
      `Content-Type: ${contentType}\r\n\r\n`,
    'utf8'
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8');
  return {
    payload: Buffer.concat([head, buffer, tail]),
    headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
  };
}
