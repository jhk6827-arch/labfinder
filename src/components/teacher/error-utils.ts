export type ErrorLike = {
  code?: string;
  message?: string;
  name?: string;
  status?: number;
};

const COMMON_ERROR_MESSAGES: Record<string, string> = {
  LF401: '교사 로그인 세션이 만료되었습니다. 다시 로그인해주세요.',
  LF403: '이 작업을 수행할 권한이 없습니다.',
  LF404: '요청한 정보를 찾을 수 없습니다. 화면을 새로고침한 뒤 다시 시도해주세요.',
  LF410: '보관된 학급의 자료는 수정할 수 없습니다.',
  LF422: '입력한 내용을 다시 확인해주세요.',
  LF500: '학급 코드를 발급하지 못했습니다. 잠시 후 다시 시도해주세요.',
  '23505': '이미 같은 이름이 있습니다. 다른 이름을 사용해주세요.',
  over_request_rate_limit: '요청이 너무 많습니다. 잠시 후 다시 시도해주세요.',
  invalid_credentials: '이메일 또는 비밀번호가 올바르지 않습니다.',
  email_not_confirmed: '이메일 인증을 완료한 뒤 로그인해주세요.',
  user_already_exists: '이미 가입된 이메일입니다. 로그인해주세요.',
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
    return '네트워크 연결을 확인한 뒤 다시 시도해주세요. 입력한 내용은 현재 화면에 유지됩니다.';
  }

  return fallback;
}

export function authErrorMessage(error: unknown, fallback: string): string {
  const parsed = asErrorLike(error);
  const message = parsed.message?.toLowerCase() ?? '';

  if (message.includes('invalid login credentials')) {
    return '이메일 또는 비밀번호가 올바르지 않습니다.';
  }
  if (message.includes('user already registered') || message.includes('already been registered')) {
    return '이미 가입된 이메일입니다. 로그인해주세요.';
  }
  if (message.includes('email not confirmed')) {
    return '이메일 인증을 완료한 뒤 로그인해주세요.';
  }
  if (message.includes('password should be at least')) {
    return '비밀번호는 6자 이상으로 입력해주세요.';
  }
  if (message.includes('unable to validate email') || message.includes('invalid email')) {
    return '올바른 이메일 주소를 입력해주세요.';
  }

  return getErrorMessage(error, fallback);
}