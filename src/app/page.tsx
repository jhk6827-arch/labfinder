import Link from 'next/link';
import { ArrowRight, Camera, FlaskConical, MapPin, Search, ShieldCheck } from 'lucide-react';

export default function HomePage() {
  return (
    <main className="page">
      <header className="topbar">
        <div className="container topbar-inner">
          <Link href="/" className="brand" aria-label="랩파인더 홈">
            <span className="brand-mark"><FlaskConical size={21} /></span>
            <span>랩파인더<small>LabFinder</small></span>
          </Link>
          <Link href="/teacher/login" className="btn btn-ghost btn-sm">교사 로그인</Link>
        </div>
      </header>

      <section className="hero">
        <div className="container hero-grid">
          <div>
            <span className="eyebrow"><MapPin size={15} /> 우리 반 실험실 지도</span>
            <h1>기자재를 찍고,<br />기록하고, <span>바로 찾기</span></h1>
            <p>
              학생들이 실험실 기자재의 이름과 사용법, 보관 위치를 직접 기록합니다.
              친구들의 기록은 실시간으로 공유되어 다음 실험 준비가 더 빨라집니다.
            </p>
            <div className="hero-actions">
              <Link href="/join" className="btn btn-primary btn-lg">
                학생으로 시작하기 <ArrowRight size={19} />
              </Link>
              <Link href="/teacher/login" className="btn btn-secondary btn-lg">
                교사 화면 열기
              </Link>
            </div>
          </div>

          <div className="hero-visual" aria-label="랩파인더 화면 예시">
            <div className="preview-card">
              <div className="row-between" style={{ marginBottom: 12 }}>
                <span className="strong">실험실 지도</span>
                <span className="badge badge-blue">실시간</span>
              </div>
              <div className="preview-map">
                <span className="preview-pin" style={{ left: '12%', top: '21%' }}>A캐비닛 · 6</span>
                <span className="preview-pin" style={{ right: '10%', bottom: '22%', background: '#087f8c' }}>실험 테이블 · 3</span>
              </div>
            </div>
            <div className="preview-card">
              <div className="row">
                <span className="brand-mark" style={{ width: 42, height: 42 }}><Search size={19} /></span>
                <div className="grow">
                  <div className="strong">스포이트는 어디 있지?</div>
                  <div className="small muted">A캐비닛 &gt; 2번 서랍</div>
                </div>
                <span className="badge badge-green">위치 확인</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="container feature-grid" aria-label="주요 기능">
        <article className="card feature">
          <span className="feature-icon"><Camera size={22} /></span>
          <h3>사진으로 쉽게 기록</h3>
          <p>기자재를 촬영하고 이름과 사용법을 적으면 우리 반 기자재 카드가 완성됩니다.</p>
        </article>
        <article className="card feature">
          <span className="feature-icon"><MapPin size={22} /></span>
          <h3>위치까지 한눈에</h3>
          <p>캐비닛과 서랍별로 찾거나, 기자재 이름에서 실제 보관 위치를 바로 확인할 수 있습니다.</p>
        </article>
        <article className="card feature">
          <span className="feature-icon"><ShieldCheck size={22} /></span>
          <h3>우리 반만의 안전한 공간</h3>
          <p>학급별로 자료가 분리되고, 교사의 안전 주의사항은 학생 화면의 기자재 카드에 함께 표시됩니다.</p>
        </article>
      </section>
    </main>
  );
}