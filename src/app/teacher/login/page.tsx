import Link from 'next/link';
import { FlaskConical, ShieldCheck } from 'lucide-react';
import { hasSupabaseServerEnv } from '@/lib/supabase/server';
import LoginForm from './LoginForm';

export const dynamic = 'force-dynamic';

export default async function TeacherLoginPage() {
  const configured = hasSupabaseServerEnv();

  return (
    <main className="auth-shell">
      <section className="auth-card card" aria-labelledby="teacher-login-title">
        <Link className="auth-logo" href="/">
          <span className="brand-mark">
            <FlaskConical size={19} />
          </span>
          랩파인더
        </Link>
        <h1 id="teacher-login-title">교사 로그인</h1>
        <p className="muted">
          학급을 만들고 학생들이 등록한 기자재를 실시간으로 확인하세요.
        </p>

        {!configured && (
          <div className="error-box" role="alert" style={{ marginBottom: 18 }}>
            Supabase 환경 변수가 설정되지 않았습니다. 배포 환경 변수
            (NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY)를 확인해주세요.
          </div>
        )}

        <LoginForm disabled={!configured} />

        <hr className="divider" />
        <p className="small muted" style={{ marginTop: 16 }}>
          <ShieldCheck size={14} style={{ verticalAlign: '-2px', marginRight: 5 }} />
          학생은 선생님께 받은 학급 코드로{' '}
          <Link href="/join" style={{ color: 'var(--primary)', fontWeight: 700 }}>
            학생 입장
          </Link>
          에서 바로 참여합니다.
        </p>
      </section>
    </main>
  );
}
