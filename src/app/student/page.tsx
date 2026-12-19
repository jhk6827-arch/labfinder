import Link from 'next/link';
import { redirect } from 'next/navigation';
import { FlaskConical, LogIn, RefreshCw } from 'lucide-react';
import { getServerStudentContext, loadStudentWorkspace } from './data';
import { StudentApp } from '@/components/student/StudentApp';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export const metadata = {
  title: '우리 반 기자재 지도 | 랩파인더',
  description: '기자재의 사진과 실제 보관 위치를 기록하고 친구들과 나눕니다.',
};

export default async function StudentPage() {
  const context = await getServerStudentContext();
  if (!context) redirect('/join');

  const workspace = await loadStudentWorkspace(context);

  if (workspace.ok) {
    return <StudentApp initialWorkspace={workspace.data} />;
  }

  return (
    <main className="page join-page">
      <section className="join-layout container" aria-labelledby="workspace-error-title">
        <div className="hero-panel">
          <div className="eyebrow">
            <FlaskConical size={16} aria-hidden="true" />
            랩파인더 학생 화면
          </div>
          <h1>기자재 자료를 준비하고 있어요.</h1>
          <p>
            {context.identity.className} · {context.identity.studentName} 학생의
            수업 연결은 확인했습니다. 자료를 불러오는 중 문제가 발생했습니다.
          </p>
        </div>

        <div className="card join-card" role="alert">
          <div>
            <h2 id="workspace-error-title" className="card-title">
              기자재 자료를 불러오지 못했습니다
            </h2>
            <p className="muted" style={{ marginTop: 8 }}>
              {workspace.error} 입력하신 기자재는 이 오류로 삭제되지 않습니다.
              네트워크와 수업 연결을 확인한 뒤 다시 시도해주세요.
            </p>
          </div>
          <div className="btn-row">
            <Link href="/student" className="btn btn-primary btn-full">
              <RefreshCw size={18} aria-hidden="true" /> 다시 불러오기
            </Link>
            <Link href="/join" className="btn btn-secondary btn-full">
              <LogIn size={18} aria-hidden="true" /> 수업 다시 선택
            </Link>
          </div>
        </div>
      </section>
    </main>
  );
}