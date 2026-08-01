import net from 'node:net';
import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import { AppError, ErrorCodes } from './errors.js';

// URL 본문 가져오기 (계획서 §4.2 "URL 요약 → 덱 변환").
// 서버가 사용자 지정 URL로 나가는 요청이므로 SSRF 방어가 이 모듈의 핵심 책임이다(§14).

export const URL_TIMEOUT_MS = 10_000;
export const URL_MAX_BYTES = 3 * 1024 * 1024;
const MAX_REDIRECTS = 3;
const UA = 'TtalkakSlideBot/1.0 (+https://ttalkak.example/bot)';

/** IPv4 점표기 → 32비트 정수 */
function ipv4ToInt(ip) {
  return ip.split('.').reduce((acc, part) => acc * 256 + Number(part), 0);
}

const BLOCKED_V4 = [
  ['0.0.0.0', 8], // 현재 네트워크
  ['10.0.0.0', 8], // 사설
  ['100.64.0.0', 10], // CGNAT
  ['127.0.0.0', 8], // 루프백
  ['169.254.0.0', 16], // 링크로컬 — 클라우드 메타데이터(169.254.169.254) 포함
  ['172.16.0.0', 12], // 사설
  ['192.0.0.0', 24], // IETF 프로토콜 할당
  ['192.0.2.0', 24], // 문서용
  ['192.168.0.0', 16], // 사설
  ['198.18.0.0', 15], // 벤치마크
  ['198.51.100.0', 24], // 문서용
  ['203.0.113.0', 24], // 문서용
  ['224.0.0.0', 4], // 멀티캐스트
  ['240.0.0.0', 4], // 예약 + 브로드캐스트
];

/** 공개 인터넷 밖으로 나가는 주소인지 — 내부망·메타데이터 엔드포인트 차단 (§14 SSRF) */
export function isBlockedAddress(ip) {
  if (net.isIPv4(ip)) {
    const value = ipv4ToInt(ip);
    return BLOCKED_V4.some(([base, bits]) => {
      const mask = bits === 0 ? 0 : (-1 << (32 - bits)) >>> 0;
      return (value & mask) >>> 0 === (ipv4ToInt(base) & mask) >>> 0;
    });
  }
  if (!net.isIPv6(ip)) return true; // 판별 불가 = 차단

  const lower = ip.toLowerCase();
  // IPv4 매핑/변환 주소는 내장된 v4 주소로 판정한다 (::ffff:169.254.169.254 우회 방지)
  const embedded = lower.match(/(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/);
  if (embedded) return isBlockedAddress(embedded[1]);

  if (lower === '::' || lower === '::1') return true;
  const head = lower.split(':')[0];
  if (head === '') return true; // ::로 시작하는 특수 주소
  const group = parseInt(head, 16);
  if (Number.isNaN(group)) return true;
  if ((group & 0xfe00) === 0xfc00) return true; // fc00::/7 ULA
  if ((group & 0xffc0) === 0xfe80) return true; // fe80::/10 링크로컬
  if ((group & 0xff00) === 0xff00) return true; // ff00::/8 멀티캐스트
  if (group === 0x2001 && lower.startsWith('2001:db8')) return true; // 문서용
  return false;
}

/**
 * DNS 조회 시점에 주소를 검증하는 lookup — 소켓이 실제로 연결할 IP를 그대로 보므로
 * "검사 후 재조회(DNS rebinding)" 창이 생기지 않는다.
 */
function guardedLookup(hostname, options, callback) {
  dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err);
    const list = Array.isArray(addresses) ? addresses : [addresses];
    const allowed = list.filter((entry) => !isBlockedAddress(entry.address));
    if (allowed.length === 0) {
      return callback(
        new AppError(ErrorCodes.VALIDATION_ERROR, '접근할 수 없는 주소입니다', 400)
      );
    }
    if (options.all) return callback(null, allowed);
    return callback(null, allowed[0].address, allowed[0].family);
  });
}

export function parsePublicUrl(input) {
  let url;
  try {
    url = new URL(String(input).trim());
  } catch {
    throw new AppError(ErrorCodes.VALIDATION_ERROR, '올바른 URL이 아닙니다', 400);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new AppError(ErrorCodes.VALIDATION_ERROR, 'http·https 주소만 가져올 수 있습니다', 400);
  }
  // 호스트가 그 자체로 사설 IP인 경우는 DNS를 거치지 않으므로 여기서 먼저 막는다
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if ((net.isIP(host) && isBlockedAddress(host)) || host === 'localhost') {
    throw new AppError(ErrorCodes.VALIDATION_ERROR, '접근할 수 없는 주소입니다', 400);
  }
  return url;
}

function requestOnce(url) {
  return new Promise((resolve, reject) => {
    const client = url.protocol === 'https:' ? https : http;
    const req = client.request(
      url,
      {
        method: 'GET',
        lookup: guardedLookup,
        headers: { 'User-Agent': UA, Accept: 'text/html,text/plain;q=0.9' },
        timeout: URL_TIMEOUT_MS,
      },
      (res) => {
        const status = res.statusCode ?? 0;
        if (status >= 300 && status < 400 && res.headers.location) {
          res.resume();
          return resolve({ redirect: new URL(res.headers.location, url) });
        }
        if (status !== 200) {
          res.resume();
          return reject(
            new AppError(
              ErrorCodes.VALIDATION_ERROR,
              `페이지를 가져오지 못했습니다 (HTTP ${status})`,
              400
            )
          );
        }
        const type = String(res.headers['content-type'] ?? '');
        if (!/text\/html|text\/plain|application\/xhtml/i.test(type)) {
          res.resume();
          return reject(
            new AppError(ErrorCodes.VALIDATION_ERROR, '웹 페이지 주소만 가져올 수 있습니다', 400)
          );
        }

        const chunks = [];
        let size = 0;
        res.on('data', (chunk) => {
          size += chunk.length;
          if (size > URL_MAX_BYTES) {
            res.destroy();
            return;
          }
          chunks.push(chunk);
        });
        res.on('end', () =>
          resolve({ body: Buffer.concat(chunks).toString('utf8'), contentType: type })
        );
        // 크기 초과로 끊은 경우에도 여기까지 모은 내용으로 진행한다
        res.on('close', () =>
          resolve({ body: Buffer.concat(chunks).toString('utf8'), contentType: type })
        );
        res.on('error', reject);
      }
    );
    req.on('timeout', () => {
      req.destroy(
        new AppError(ErrorCodes.VALIDATION_ERROR, '페이지 응답이 너무 느립니다', 400)
      );
    });
    req.on('error', (err) =>
      reject(
        err instanceof AppError
          ? err
          : new AppError(ErrorCodes.VALIDATION_ERROR, '페이지에 접속할 수 없습니다', 400)
      )
    );
    req.end();
  });
}

/**
 * 공개 URL 본문을 가져온다. 리다이렉트마다 주소를 다시 검증한다.
 * @returns {Promise<{url: string, body: string}>}
 */
export async function fetchPublicPage(input) {
  let url = parsePublicUrl(input);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const result = await requestOnce(url);
    if (!result.redirect) return { url: url.toString(), body: result.body };
    url = parsePublicUrl(result.redirect.toString()); // 리다이렉트 대상도 동일 기준으로 검증
  }
  throw new AppError(ErrorCodes.VALIDATION_ERROR, '리다이렉트가 너무 많습니다', 400);
}
