'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { LoaderCircle, LogIn, UserPlus } from 'lucide-react';
import { authErrorMessage, getErrorMessage } from '@/components/teacher/error-utils';
import { createClient } from '@/lib/supabase/client';

type Mode = 'signin' | 'signup';

export default function LoginForm({ disabled = false }: { disabled?: boolean }) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError(null);
    setNotice(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError('올바른 이메일 주소를 입력해주세요.');
      return;
    }
    if (password.length < 6) {
      setError('비밀번호는 6자 이상 입력해주세요.');
      return;
    }

    setBusy(true);
    try {
      const supabase = createClient();

      if (mode === 'signin') {
        const { error: signInError } = await supabase.auth.signInWithPassword({
          email: trimmedEmail,
          password,
        });
        if (signInError) {
          setError(authErrorMessage(signInError, '로그인하지 못했습니다. 다시 시도해주세요.'));
          return;
        }
        router.replace('/teacher');
        router.refresh();
        return;
      }

      const { data: signUpData, error: signUpError } = await supabase.auth.signUp({
        email: trimmedEmail,
        password,
        options: {
          emailRedirectTo: `${window.location.origin}/auth/callback`,
        },
      });
      if (signUpError) {
        setError(authErrorMessage(signUpError, '가입하지 못했습니다. 다시 시도해주세요.'));
        return;
      }

      if (!signUpData.session) {
        setNotice(
          '가입 확인 메일을 보냈습니다. 메일함의 인증 링크를 누른 뒤 로그인해주세요. 메일이 보이지 않으면 스팸함도 확인해주세요.',
        );
        setMode('signin');
        return;
      }

      const { error: bootstrapError } = await supabase.rpc('bootstrap_teacher', {
        p_lab_name: '우리 학교 과학실',
      });
      if (bootstrapError) {
        setError(
          getErrorMessage(
            bootstrapError,
            '가입은 완료되었지만 실험실을 준비하지 못했습니다. 로그인 후 다시 시도해주세요.',
          ),
        );
        return;
      }

      router.replace('/teacher');
      router.refresh();
    } catch (caught) {
      setError(
        getErrorMessage(
          caught,
          '네트워크 연결을 확인한 뒤 다시 시도해주세요. 입력한 내용은 그대로 유지됩니다.',
        ),
      );
    } finally {
      setBusy(false);
    }
  }

  function changeMode(nextMode: Mode) {
    if (busy) return;
    setMode(nextMode);
    setError(null);
    setNotice(null);
  }

  return (
    <>
      <div className="tabs" role="tablist" aria-label="교사 계정" style={{ marginBottom: 20 }}>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'signin'}
          className={`tab ${mode === 'signin' ? 'tab-active' : ''}`}
          style={{ flex: 1 }}
          onClick={() => changeMode('signin')}
        >
          로그인
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'signup'}
          className={`tab ${mode === 'signup' ? 'tab-active' : ''}`}
          style={{ flex: 1 }}
          onClick={() => changeMode('signup')}
        >
          교사 가입
        </button>
      </div>

      <form className="form" onSubmit={handleSubmit} noValidate>
        {error && (
          <div className="error-box" role="alert">
            {error}
          </div>
        )}
        {notice && (
          <div className="success-box" role="status">
            {notice}
          </div>
        )}

        <div className="field">
          <label className="label" htmlFor="teacher-email">
            이메일
          </label>
          <input
            id="teacher-email"
            className="input"
            type="email"
            name="email"
            autoComplete="email"
            inputMode="email"
            placeholder="teacher@school.kr"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            required
            disabled={busy || disabled}
          />
        </div>

        <div className="field">
          <label className="label" htmlFor="teacher-password">
            비밀번호
          </label>
          <input
            id="teacher-password"
            className="input"
            type="password"
            name="password"
            autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
            placeholder="6자 이상"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            minLength={6}
            required
            disabled={busy || disabled}
          />
          {mode === 'signup' && (
            <p className="hint">비밀번호는 6자 이상이어야 합니다. 비밀번호는 채팅이나 메모에 남기지 마세요.</p>
          )}
        </div>

        <button className="btn btn-primary btn-lg btn-block" type="submit" disabled={busy || disabled}>
          {busy ? (
            <>
              <LoaderCircle size={18} className="spinner" aria-hidden /> 처리 중...
            </>
          ) : mode === 'signin' ? (
            <>
              <LogIn size={18} aria-hidden /> 로그인
            </>
          ) : (
            <>
              <UserPlus size={18} aria-hidden /> 교사 계정 만들기
            </>
          )}
        </button>
      </form>
    </>
  );
}
