'use client';

import { useEffect, useMemo, useRef, useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowRight,
  Camera,
  Check,
  Copy,
  LoaderCircle,
  MapPin,
  Plus,
  Radio,
  RefreshCw,
  ShieldAlert,
  Users,
} from 'lucide-react';
import {
  createClassAction,
  regenerateClassCodeAction,
} from '@/app/teacher/actions';
import type { DashboardData, TeacherWorkspace } from '@/app/teacher/types';
import { createClient } from '@/lib/supabase/client';
import { locationPath, representativePhoto } from '@/lib/types';
import styles from './teacher-dashboard.module.css';

type Props = {
  workspace: Pick<
    TeacherWorkspace,
    'lab' | 'classes' | 'categories' | 'locations' | 'currentClassId'
  >;
  data: DashboardData | null;
  dataError: string | null;
};

function formatSeoulDateTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat('ko-KR', {
      month: 'numeric',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Asia/Seoul',
    }).format(new Date(iso));
  } catch {
    return '';
  }
}

export default function TeacherDashboard({ workspace, data, dataError }: Props) {
  const router = useRouter();
  const currentClass = workspace.classes.find(
    (classroom) => classroom.id === workspace.currentClassId,
  );

  const [codeOverride, setCodeOverride] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [codeBusy, setCodeBusy] = useState(false);
  const [codeError, setCodeError] = useState<string | null>(null);

  const [newClassName, setNewClassName] = useState('');
  const [createError, setCreateError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [createPending, startCreateTransition] = useTransition();

  const [realtimeStatus, setRealtimeStatus] = useState<'connecting' | 'connected' | 'error'>(
    'connecting',
  );
  const [toast, setToast] = useState<string | null>(null);
  const previousIdsRef = useRef<{ classId: string | null; ids: Set<string> }>({
    classId: null,
    ids: new Set(),
  });
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const displayedCode = codeOverride ?? currentClass?.code ?? '';
  const activeCategories = useMemo(
    () => workspace.categories.filter((category) => category.active),
    [workspace.categories],
  );
  const activeTopLocations = useMemo(
    () => workspace.locations.filter((location) => !location.parent_id && location.active),
    [workspace.locations],
  );

  useEffect(() => {
    setCodeOverride(null);
    setCopied(false);
    setCodeError(null);
  }, [currentClass?.id, currentClass?.code]);

  useEffect(() => {
    if (!data) {
      previousIdsRef.current = { classId: workspace.currentClassId, ids: new Set() };
      return;
    }
    const nextIds = new Set(data.equipment.map((item) => item.id));
    const previous = previousIdsRef.current;
    if (previous.classId === data.classId) {
      const added = [...nextIds].filter((id) => !previous.ids.has(id));
      if (added.length > 0) {
        setToast(
          added.length === 1
            ? '새 기자재가 등록되었습니다.'
            : `새 기자재 ${added.length}개가 등록되었습니다.`,
        );
        if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
        toastTimerRef.current = setTimeout(() => setToast(null), 3200);
      }
    }
    previousIdsRef.current = { classId: data.classId, ids: nextIds };
  }, [data, workspace.currentClassId]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  // 같은 학급의 기자재 변경만 실시간으로 구독한다. (RLS가 다른 학급/교사 데이터를 차단)
  useEffect(() => {
    const classId = workspace.currentClassId;
    if (!classId) {
      setRealtimeStatus('connecting');
      return;
    }

    let active = true;
    let refreshTimer: ReturnType<typeof setTimeout> | null = null;
    let supabase: ReturnType<typeof createClient> | null = null;

    try {
      supabase = createClient();
      const channel = supabase
        .channel(`teacher-feed:${classId}`)
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'equipment',
            filter: `class_id=eq.${classId}`,
          },
          () => {
            if (!active) return;
            if (refreshTimer) clearTimeout(refreshTimer);
            refreshTimer = setTimeout(() => router.refresh(), 220);
          },
        )
        .subscribe((status: string) => {
          if (!active) return;
          if (status === 'SUBSCRIBED') setRealtimeStatus('connected');
          else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
            setRealtimeStatus('error');
          } else setRealtimeStatus('connecting');
        });

      setRealtimeStatus('connecting');

      return () => {
        active = false;
        if (refreshTimer) clearTimeout(refreshTimer);
        if (supabase) void supabase.removeChannel(channel);
      };
    } catch {
      setRealtimeStatus('error');
      return () => {
        active = false;
        if (refreshTimer) clearTimeout(refreshTimer);
      };
    }
  }, [workspace.currentClassId, router]);

  async function handleCopyCode() {
    if (!displayedCode) return;
    try {
      await navigator.clipboard.writeText(displayedCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCodeError('클립보드에 복사하지 못했습니다. 코드를 길게 눌러 직접 선택해 복사해주세요.');
    }
  }

  async function handleRegenerate() {
    if (!currentClass || codeBusy) return;
    const confirmed = window.confirm(
      `${currentClass.name}의 학급 코드를 새로 발급할까요?\n\n기존 코드로는 더 이상 새로 입장할 수 없습니다. 이미 입장한 학생의 화면은 유지됩니다.`,
    );
    if (!confirmed) return;
    setCodeBusy(true);
    setCodeError(null);
    try {
      const result = await regenerateClassCodeAction(currentClass.id);
      if (!result.ok) {
        setCodeError(result.error);
        return;
      }
      setCodeOverride(result.data.code);
      setCopied(false);
      router.refresh();
    } catch {
      setCodeError('학급 코드를 재발급하지 못했습니다. 네트워크를 확인하고 다시 시도해주세요.');
    } finally {
      setCodeBusy(false);
    }
  }

  async function handleCreateClass(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (creating || createPending) return;
    setCreateError(null);
    const name = newClassName.trim();
    if (!name) {
      setCreateError('학급 이름을 입력해주세요.');
      return;
    }
    setCreating(true);
    try {
      const result = await createClassAction(name);
      if (!result.ok) {
        setCreateError(result.error);
        return;
      }
      setNewClassName('');
      startCreateTransition(() => {
        router.refresh();
      });
    } catch {
      setCreateError('학급을 만들지 못했습니다. 네트워크를 확인하고 다시 시도해주세요.');
    } finally {
      setCreating(false);
    }
  }

  const busyCreate = creating || createPending;

  return (
    <div className="stack" style={{ gap: 22 }}>
      <div className="section-head" style={{ marginBottom: 0 }}>
        <div>
          <div className={styles.eyebrow}>
            <span
              className={`${styles.liveDot} ${
                realtimeStatus === 'connected'
                  ? styles.liveOn
                  : realtimeStatus === 'error'
                    ? styles.liveError
                    : styles.liveConnecting
              }`}
              aria-hidden
            />
            {realtimeStatus === 'connected'
              ? '실시간 연결됨'
              : realtimeStatus === 'error'
                ? '실시간 연결 오류 · 화면을 새로고침해주세요'
                : '실시간 연결 중...'}
          </div>
          <h1>수업 현황</h1>
          <p>
            {currentClass
              ? `${currentClass.name} 학생들이 등록한 기자재를 실시간으로 확인하고 관리합니다.`
              : '첫 학급을 만들면 학생들이 학급 코드로 참여할 수 있습니다.'}
          </p>
        </div>
        <div className="row wrap">
          <Link className="btn btn-secondary" href="/teacher/layout-editor">
            <MapPin size={17} aria-hidden /> 배치도·위치 관리
          </Link>
          <Link className="btn btn-secondary" href="/teacher/categories">
            <RefreshCw size={16} aria-hidden /> 카테고리 관리
          </Link>
        </div>
      </div>

      {dataError && (
        <div className="error-box" role="alert">
          {dataError}
        </div>
      )}

      {currentClass && data && (
        <div className="stat-grid">
          <div className="card stat-card">
            <div className="stat-label">등록 기자재</div>
            <div className="stat-value">{data.equipmentCount}</div>
            <div className="tiny muted">현재 학급 전체</div>
          </div>
          <div className="card stat-card">
            <div className="stat-label">참여 학생</div>
            <div className="stat-value">{data.participantCount}</div>
            <div className="tiny muted">학급에 입장한 학생</div>
          </div>
          <div className="card stat-card">
            <div className="stat-label">활성 위치</div>
            <div className="stat-value">{activeTopLocations.length}</div>
            <div className="tiny muted">가구·구역 기준</div>
          </div>
          <div className="card stat-card">
            <div className="stat-label">활성 카테고리</div>
            <div className="stat-value">{activeCategories.length}</div>
            <div className="tiny muted">전체 학급 공통</div>
          </div>
        </div>
      )}

      <section className={`card ${styles.classPanel}`} aria-labelledby="class-panel-title">
        <div className={styles.classPanelHead}>
          <div>
            <h2 id="class-panel-title" className={styles.h2Small}>
              학급 관리
            </h2>
            <p className="small muted" style={{ margin: '4px 0 0' }}>
              학생에게 학급 코드를 알려주면 학번·이름으로 입장할 수 있습니다.
            </p>
          </div>
        </div>

        {currentClass ? (
          <div className={styles.classGrid}>
            <div className={styles.codeBox}>
              <div className="tiny muted strong">현재 학급 · {currentClass.name}</div>
              <div className={styles.codeRow}>
                <strong className={styles.codeValue} aria-label={`학급 코드 ${displayedCode}`}>
                  {displayedCode}
                </strong>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => void handleCopyCode()}
                  disabled={!displayedCode}
                >
                  {copied ? <Check size={15} aria-hidden /> : <Copy size={15} aria-hidden />}
                  {copied ? '복사됨' : '코드 복사'}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => void handleRegenerate()}
                  disabled={codeBusy}
                >
                  {codeBusy ? (
                    <LoaderCircle size={15} className="spinner" aria-hidden />
                  ) : (
                    <RefreshCw size={15} aria-hidden />
                  )}
                  코드 재발급
                </button>
              </div>
              {codeError && (
                <div className="error-box" role="alert" style={{ marginTop: 10 }}>
                  {codeError}
                </div>
              )}
            </div>

            <form className={styles.createForm} onSubmit={handleCreateClass}>
              <label className="label" htmlFor="new-class-name">
                새 학급 만들기
              </label>
              <div className={styles.createRow}>
                <input
                  id="new-class-name"
                  className="input"
                  placeholder="예: 2학년 3반"
                  value={newClassName}
                  onChange={(event) => setNewClassName(event.target.value)}
                  maxLength={40}
                  disabled={busyCreate}
                />
                <button className="btn btn-primary" type="submit" disabled={busyCreate}>
                  {busyCreate ? (
                    <LoaderCircle size={16} className="spinner" aria-hidden />
                  ) : (
                    <Plus size={16} aria-hidden />
                  )}
                  학급 추가
                </button>
              </div>
              {createError && (
                <div className="error-box" role="alert">
                  {createError}
                </div>
              )}
            </form>
          </div>
        ) : (
          <form className={`${styles.createForm} ${styles.firstClassForm}`} onSubmit={handleCreateClass}>
            <label className="label" htmlFor="first-class-name">
              첫 학급 이름
            </label>
            <div className={styles.createRow}>
              <input
                id="first-class-name"
                className="input"
                placeholder="예: 2학년 3반"
                value={newClassName}
                onChange={(event) => setNewClassName(event.target.value)}
                maxLength={40}
                disabled={busyCreate}
                autoFocus
              />
              <button className="btn btn-primary" type="submit" disabled={busyCreate}>
                {busyCreate ? (
                  <LoaderCircle size={16} className="spinner" aria-hidden />
                ) : (
                  <Plus size={16} aria-hidden />
                )}
                학급 만들기
              </button>
            </div>
            {createError && (
              <div className="error-box" role="alert">
                {createError}
              </div>
            )}
            <p className="hint" style={{ margin: 0 }}>
              학급을 만들면 입장용 6자리 코드가 자동으로 발급됩니다. 학급마다 기자재 자료는
              완전히 분리됩니다.
            </p>
          </form>
        )}
      </section>

      {currentClass && !data && !dataError && (
        <div className="card empty">
          <LoaderCircle size={26} className="spinner" aria-hidden />
          <p>학급 자료를 불러오는 중입니다...</p>
        </div>
      )}

      {currentClass && data && (
        <div className={styles.dashboardGrid}>
          <section className="card" aria-labelledby="equipment-list-title">
            <div className="card-header row-between wrap">
              <div>
                <h2 id="equipment-list-title" style={{ fontSize: '1.12rem' }}>
                  등록된 기자재
                </h2>
                <p className="small muted" style={{ margin: '3px 0 0' }}>
                  총 {data.equipmentCount}개 · 최신 등록 순
                </p>
              </div>
            </div>
            {data.equipment.length === 0 ? (
              <div className="empty">
                <Camera size={30} aria-hidden />
                <h3>아직 등록된 기자재가 없습니다</h3>
                <p className="small">
                  학생들이 <strong>/join</strong>에서 학급 코드로 입장해 기자재를 등록하면
                  여기에 실시간으로 표시됩니다.
                </p>
              </div>
            ) : (
              <div className={styles.tableWrap}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th scope="col">사진</th>
                      <th scope="col">명칭</th>
                      <th scope="col">보관 위치</th>
                      <th scope="col">등록자</th>
                      <th scope="col">상태</th>
                      <th scope="col">
                        <span className="sr-only">관리</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.equipment.map((item) => {
                      const photo = representativePhoto(item);
                      const path = locationPath(item.location_id, workspace.locations);
                      return (
                        <tr key={item.id} className={item.is_hidden ? styles.hiddenRow : undefined}>
                          <td>
                            {photo?.url ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                className={styles.tableThumb}
                                src={photo.url}
                                alt=""
                                loading="lazy"
                              />
                            ) : (
                              <span className={styles.tableThumbPlaceholder} aria-hidden>
                                <Camera size={17} />
                              </span>
                            )}
                          </td>
                          <td>
                            <Link className={styles.itemName} href={`/teacher/items/${item.id}`}>
                              {item.name}
                            </Link>
                            {item.aliases.length > 0 && (
                              <div className="tiny muted">
                                별칭: {item.aliases.slice(0, 2).join(', ')}
                                {item.aliases.length > 2 ? ' 외' : ''}
                              </div>
                            )}
                          </td>
                          <td>
                            <span className={styles.locationCell}>
                              <MapPin size={14} aria-hidden /> {path}
                            </span>
                          </td>
                          <td>
                            <span className="strong">{item.author_name}</span>
                            {item.author_number && (
                              <div className="tiny muted">{item.author_number}번</div>
                            )}
                          </td>
                          <td>
                            <div className="row wrap" style={{ gap: 5 }}>
                              {item.is_hidden ? (
                                <span className="badge badge-red">숨김</span>
                              ) : (
                                <span className="badge badge-green">공개</span>
                              )}
                              {item.safety_note ? (
                                <span className="badge badge-yellow" title="안전 수칙 있음">
                                  <ShieldAlert size={12} aria-hidden /> 안전
                                </span>
                              ) : null}
                            </div>
                          </td>
                          <td>
                            <Link
                              className="btn btn-secondary btn-sm"
                              href={`/teacher/items/${item.id}`}
                              aria-label={`${item.name} 상세 보기`}
                            >
                              상세
                              <ArrowRight size={14} aria-hidden />
                            </Link>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="card" aria-labelledby="feed-title">
            <div className="card-header row-between">
              <div>
                <h2 id="feed-title" style={{ fontSize: '1.12rem' }}>
                  실시간 등록 현황
                </h2>
                <p className="small muted" style={{ margin: '3px 0 0' }}>
                  최근 등록·수정된 기자재
                </p>
              </div>
              <Radio size={18} aria-hidden style={{ color: 'var(--primary)' }} />
            </div>
            <div className={styles.feedBody}>
              {data.feed.length === 0 ? (
                <div className="empty" style={{ padding: '26px 10px' }}>
                  <Users size={26} aria-hidden />
                  <p className="small" style={{ margin: 0 }}>
                    학생 등록이 시작되면 최신 소식이 여기에 나타납니다.
                  </p>
                </div>
              ) : (
                data.feed.map((item) => {
                  const photo = representativePhoto(item);
                  const path = locationPath(item.location_id, workspace.locations);
                  return (
                    <Link key={item.id} href={`/teacher/items/${item.id}`} className="feed-item">
                      {photo?.url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img className="feed-thumb" src={photo.url} alt="" loading="lazy" />
                      ) : (
                        <span className={`feed-thumb ${styles.feedNoImg}`} aria-hidden>
                          <Camera size={17} />
                        </span>
                      )}
                      <span className={styles.feedText}>
                        <strong>{item.name}</strong>
                        <span className="tiny muted">
                          {item.author_name}
                          {item.author_number ? ` · ${item.author_number}번` : ''} · {path}
                        </span>
                      </span>
                      <span className={styles.feedTime}>
                        {formatSeoulDateTime(item.created_at)}
                      </span>
                    </Link>
                  );
                })
              )}
            </div>
          </section>
        </div>
      )}

      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </div>
  );
}
