'use client';

import { FormEvent, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowRight,
  Camera,
  FlaskConical,
  KeyRound,
  LoaderCircle,
  ShieldCheck,
  UserRound,
} from 'lucide-react';
import { getErrorMessage } from '@/components/student/error-utils';
import { createClient, hasSupabaseBrowserEnv } from '@/lib/supabase/client';
import styles from './join.module.css';

type JoinClassRow = {
  class_id: string;
  class_name: string;
  student_id: string;
  lab_id: string;
};

export function JoinForm() {
  const router = useRouter();
  const [code, setCode] = useState('');
  const [studentNumber, setStudentNumber] = useState('');
  const [studentName, setStudentName] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const envReady = hasSupabaseBrowserEnv();

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;

    const normalizedCode = code.trim().toUpperCase();
    const normalizedNumber = studentNumber.trim();
    const normalizedName = studentName.trim();

    if (!normalizedCode || !normalizedNumber || !normalizedName) {
      setError('학급 코드, 학번, 이름을 모두 입력해주세요.');
      return;
    }
    if (!/^[A-Z0-9]{6}$/.test(normalizedCode)) {
      setError('학급 코드는 영문 대문자와 숫자 6자리로 입력해주세요.');
      return;
    }
    if (!envReady) {
      setError('서비스 연결 설정이 완료되지 않았습니다. 선생님께 문의해주세요.');
      return;
    }

    setSubmitting(true);
    setError('');

    try {
      const supabase = createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (user && user.is_anonymous !== true) {
        const { error: signOutError } = await supabase.auth.signOut();
        if (signOutError) {
          setError(
            getErrorMessage(
              signOutError,
              '기존 교사 세션을 종료하지 못했습니다. 잠시 후 다시 시도해주세요.',
            ),
          );
          return;
        }
      }

      if (!user || user.is_anonymous !== true) {
        const { error: anonymousError } = await supabase.auth.signInAnonymously();
        if (anonymousError) {
          setError(
            getErrorMessage(
              anonymousError,
              '학생 접속을 시작하지 못했습니다. 네트워크를 확인하고 다시 시도해주세요.',
            ),
          );
          return;
        }
      }

      const { data, error: joinError } = await supabase.rpc('join_class', {
        p_code: normalizedCode,
        p_student_number: normalizedNumber,
        p_student_name: normalizedName,
      });

      if (joinError) {
        setError(
          getErrorMessage(
            joinError,
            '학급에 접속하지 못했습니다. 입력값을 확인하고 다시 시도해주세요.',
            {
              LF401: '학생 접속을 시작하지 못했습니다. 다시 시도해주세요.',
              LF404: '학급 코드를 다시 확인해주세요.',
              LF409:
                '학번과 이름이 학급 명단과 일치하지 않습니다. 선생님께 명단을 확인해주세요.',
              LF410: '보관된 학급에는 새로 접속할 수 없습니다. 선생님께 문의해주세요.',
              LF422: '학급 코드, 학번, 이름을 모두 올바르게 입력해주세요.',
            },
          ),
        );
        return;
      }

      const joined = (Array.isArray(data) ? data[0] : data) as JoinClassRow | null;
      if (!joined?.class_id || !joined.student_id) {
        setError('학급 접속 결과를 확인하지 못했습니다. 다시 시도해주세요.');
        return;
      }

      router.replace('/student');
      router.refresh();
    } catch (caught) {
      setError(
        getErrorMessage(
          caught,
          '학급에 접속하지 못했습니다. 입력한 내용은 유지됩니다. 네트워크를 확인하고 다시 시도해주세요.',
        ),
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="auth-shell">
      <section className={`card auth-card ${styles.joinCard}`} aria-labelledby="join-title">
        <Link href="/" className="auth-logo" aria-label="랩파인더 홈">
          <span className="brand-mark">
            <FlaskConical size={21} aria-hidden="true" />
          </span>
          <span>랩파인더</span>
        </Link>

        <h1 id="join-title">우리 반 실험실 기자재 지도</h1>
        <p>학급 코드와 본인 정보를 입력하고 친구들과 기자재 위치를 나눠보세요.</p>

        {!envReady ? (
          <div className="warning-box" role="alert">
            서비스 연결 설정을 확인할 수 없습니다. 선생님께 문의해주세요.
          </div>
        ) : null}

        {error ? (
          <div className="error-box" role="alert" aria-live="assertive">
            {error}
          </div>
        ) : null}

        <form className="form" onSubmit={handleSubmit} noValidate>
          <div className="field">
            <label className="label" htmlFor="class-code">
              학급 코드 <span className="required" aria-hidden="true">*</span>
            </label>
            <div className={styles.inputWithIcon}>
              <KeyRound size={19} aria-hidden="true" />
              <input
                id="class-code"
                className="input"
                value={code}
                onChange={(event) =>
                  setCode(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))
                }
                placeholder="영문·숫자 6자리"
                autoComplete="one-time-code"
                autoCapitalize="characters"
                spellCheck={false}
                maxLength={6}
                required
                aria-required="true"
                aria-invalid={Boolean(error)}
                disabled={submitting}
              />
            </div>
          </div>

          <div className={styles.studentFields}>
            <div className="field">
              <label className="label" htmlFor="student-number">
                학번 <span className="required" aria-hidden="true">*</span>
              </label>
              <input
                id="student-number"
                className="input"
                value={studentNumber}
                onChange={(event) => setStudentNumber(event.target.value)}
                placeholder="예: 20314"
                autoComplete="username"
                inputMode="numeric"
                maxLength={20}
                required
                aria-required="true"
                disabled={submitting}
              />
            </div>
            <div className="field">
              <label className="label" htmlFor="student-name">
                이름 <span className="required" aria-hidden="true">*</span>
              </label>
              <div className={styles.inputWithIcon}>
                <UserRound size={19} aria-hidden="true" />
                <input
                  id="student-name"
                  className="input"
                  value={studentName}
                  onChange={(event) => setStudentName(event.target.value)}
                  placeholder="이름"
                  autoComplete="name"
                  maxLength={30}
                  required
                  aria-required="true"
                  disabled={submitting}
                />
              </div>
            </div>
          </div>

          <button
            type="submit"
            className="btn btn-primary btn-lg btn-block"
            disabled={submitting || !envReady}
            aria-busy={submitting}
          >
            {submitting ? (
              <>
                <LoaderCircle className={styles.spin} size={20} aria-hidden="true" />
                학급으로 들어가는 중…
              </>
            ) : (
              <>
                학급으로 들어가기
                <ArrowRight size={19} aria-hidden="true" />
              </>
            )}
          </button>
        </form>

        <div className={styles.notice}>
          <ShieldCheck size={19} aria-hidden="true" />
          <p>
            <Camera size={15} aria-hidden="true" /> 사진에는 얼굴·이름표·개인 소지품이
            찍히지 않도록 주의해주세요.
          </p>
        </div>
      </section>
    </main>
  );
}