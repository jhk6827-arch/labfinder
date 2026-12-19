export type ErrorLike = {
  code?: string;
  message?: string;
  name?: string;
  status?: number;
};

const COMMON_ERROR_MESSAGES: Record<string, string> = {
  LF401: '로그인 세션이 만료되었습니다. 학급 코드부터 다시 입력해주세요.',
  LF403: '이 작업을 수행할 권한이 없습니다.',
  LF410: '보관된 학급에는 새로 접속하거나 자료를 저장할 수 없습니다.',
  LF422: '입력한 내용을 다시 확인해주세요.',
  anonymous_provider_disabled: '현재 익명 접속을 사용할 수 없습니다. 선생님께 문의해주세요.',
  over_request_rate_limit: '요청이 너무 많습니다. 잠시 후 다시 시도해주세요.',
  '23505': '이미 처리된 요청입니다. 화면을 새로고침한 뒤 확인해주세요.',
};

function asErrorLike(error: unknown): ErrorLike {
  if (!error || typeof error !== 'object') return {};
  const candidate = error as Record<string, unknown>;
  return {
    code: typeof candidate.code === 'string' ? candidate.code : undefined,
    message: typeof candidate.message === 'string' ? candidate.message : undefined,
    name: typeof candidate.name === 'string' ? candidate.name : undefined,
    status: typeof candidate.status === 'number' ? candidate.status : undefined,
  };
}

export function getErrorMessage(
  error: unknown,
  fallback: string,
  codeOverrides: Record<string, string> = {},
): string {
  const parsed = asErrorLike(error);
  const code = parsed.code ?? parsed.name;

  if (code && codeOverrides[code]) return codeOverrides[code];
  if (code && COMMON_ERROR_MESSAGES[code]) return COMMON_ERROR_MESSAGES[code];

  const message = parsed.message?.trim();
  if (message && /[가-힣]/.test(message)) return message;

  if (
    parsed.status === 0 ||
    (message && /failed to fetch|network|timeout|timed out|fetch failed/i.test(message))
  ) {
    return '네트워크 연결을 확인한 뒤 다시 시도해주세요. 입력한 내용과 사진은 현재 화면에 유지됩니다.';
  }

  return fallback;
}