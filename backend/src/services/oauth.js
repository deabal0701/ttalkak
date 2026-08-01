import { AppError, ErrorCodes } from '../lib/errors.js';

// 소셜 로그인 3종 (설계서 §14, 계획서 §4.1) — env 미설정 프로바이더는 비활성.
// 앱 등록·redirect URI 설정은 개발주 작업: docs/INTEGRATIONS.md.

const PROVIDERS = {
  google: {
    authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenUrl: 'https://oauth2.googleapis.com/token',
    profileUrl: 'https://openidconnect.googleapis.com/v1/userinfo',
    scope: 'openid email profile',
    extraAuthParams: {},
    parseProfile: (raw) => ({ email: raw.email, name: raw.name ?? null }),
  },
  kakao: {
    authorizeUrl: 'https://kauth.kakao.com/oauth/authorize',
    tokenUrl: 'https://kauth.kakao.com/oauth/token',
    profileUrl: 'https://kapi.kakao.com/v2/user/me',
    scope: 'account_email profile_nickname',
    extraAuthParams: {},
    parseProfile: (raw) => ({
      email: raw.kakao_account?.email ?? null,
      name: raw.kakao_account?.profile?.nickname ?? null,
    }),
  },
  naver: {
    authorizeUrl: 'https://nid.naver.com/oauth2.0/authorize',
    tokenUrl: 'https://nid.naver.com/oauth2.0/token',
    profileUrl: 'https://openapi.naver.com/v1/nid/me',
    scope: '', // 네이버는 앱 등록 시 동의 항목으로 결정
    extraAuthParams: {},
    parseProfile: (raw) => ({
      email: raw.response?.email ?? null,
      name: raw.response?.name ?? raw.response?.nickname ?? null,
    }),
  },
};

export function createOauthService(config) {
  function credentialsOf(provider) {
    const id = config[`OAUTH_${provider.toUpperCase()}_CLIENT_ID`];
    const secret = config[`OAUTH_${provider.toUpperCase()}_CLIENT_SECRET`];
    return id && secret ? { id, secret } : null;
  }

  function redirectUri(provider) {
    return `${config.APP_BASE_URL}/api/auth/oauth/${provider}/callback`;
  }

  return {
    /** 활성 프로바이더 목록 — 프론트 로그인 버튼 노출 제어 */
    enabledProviders() {
      return Object.keys(PROVIDERS).filter((p) => credentialsOf(p) !== null);
    },

    /** 인가 요청 URL 생성 (state는 CSRF 방지 — 호출측이 쿠키로 보관·검증) */
    buildAuthorizeUrl(provider, state) {
      const def = PROVIDERS[provider];
      const creds = def && credentialsOf(provider);
      if (!creds) {
        throw new AppError(
          ErrorCodes.OAUTH_NOT_CONFIGURED,
          '해당 소셜 로그인은 아직 설정되지 않았습니다',
          400
        );
      }
      const params = new URLSearchParams({
        response_type: 'code',
        client_id: creds.id,
        redirect_uri: redirectUri(provider),
        state,
        ...(def.scope ? { scope: def.scope } : {}),
        ...def.extraAuthParams,
      });
      return `${def.authorizeUrl}?${params}`;
    },

    /** code → 액세스 토큰 → 프로필 {email, name} */
    async fetchProfile(provider, code) {
      const def = PROVIDERS[provider];
      const creds = def && credentialsOf(provider);
      if (!creds) {
        throw new AppError(ErrorCodes.OAUTH_NOT_CONFIGURED, '설정되지 않은 프로바이더입니다', 400);
      }

      const tokenRes = await fetch(def.tokenUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          client_id: creds.id,
          client_secret: creds.secret,
          redirect_uri: redirectUri(provider),
          code,
        }),
      });
      if (!tokenRes.ok) {
        throw new AppError(ErrorCodes.OAUTH_FAILED, '소셜 로그인에 실패했습니다', 502);
      }
      const { access_token: accessToken } = await tokenRes.json();
      if (!accessToken) {
        throw new AppError(ErrorCodes.OAUTH_FAILED, '소셜 로그인에 실패했습니다', 502);
      }

      const profileRes = await fetch(def.profileUrl, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!profileRes.ok) {
        throw new AppError(ErrorCodes.OAUTH_FAILED, '프로필 조회에 실패했습니다', 502);
      }
      const profile = def.parseProfile(await profileRes.json());
      if (!profile.email) {
        throw new AppError(
          ErrorCodes.OAUTH_FAILED,
          '이메일 제공에 동의해야 가입할 수 있습니다',
          400
        );
      }
      return profile;
    },
  };
}
