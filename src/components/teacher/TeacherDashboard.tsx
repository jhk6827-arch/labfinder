'use client';

import { useEffect, useMemo, useRef, useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowRight,
  Camera,
  Check,
  Copy,
  Eye,
  LoaderCircle,
  Map as MapIcon,
  MapPin,
  Plus,
  Radio,
  RefreshCw,
  ShieldAlert,
  Users,
} from 'lucide-react';
import {
  createClassAction,
  loadFeedItemAction,
  regenerateClassCodeAction,
} from '@/app/teacher/actions';
import type { DashboardData, TeacherWorkspace } from '@/app/teacher/types';
import type { Equipment } from '@/lib/types';
import { createClient } from '@/lib/supabase/client';
import { locationPath, representativePhoto } from '@/lib/types';
import ConfirmDialog from './ConfirmDialog';
import styles from './teacher-dashboard.module.css';

type Props = {
  workspace: Pick<
    TeacherWorkspace,
    'lab' | 'classes' | 'categories' | 'locations' | 'currentClassId'
  >;
  data: DashboardData | null;
  dataError: string | null;
};

type SurveyChild = {
  id: string;
  name: string;
  count: number;
};

type SurveyRow = {
  id: string;
  name: string;
  kind: 'furniture' | 'storage' | 'zone';
  x: number | null;
  y: number | null;
  count: number;
  children: SurveyChild[];
};

const FEED_LIMIT = 20;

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

function locationKindLabel(kind: SurveyRow['kind']): string {
  if (kind === 'zone') return '구역';
  if (kind === 'storage') return '수납공간';
  return '가구';
}

function compareLocations(
  a: { sort_order: number; name: string },
  b: { sort_order: number; name: string },
): number {
  if (a.sort_order !== b.sort_order) return a.sort_order - b.sort_order;
  return a.name.localeCompare(b.name, 'ko');
}

export default function TeacherDashboard({ workspace, data, dataError }: Props) {
  const router = useRouter();
  const currentClass = workspace.classes.find(
    (classroom) => classroom.id === workspace.currentClassId,
  );
  const realtimeClassId = data?.classId ?? workspace.currentClassId ?? null;

  const [codeOverride, setCodeOverride] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [codeBusy, setCodeBusy] = useState(false);
  const [codeError, setCodeError] = useState<string | null>(null);
  const [confirmRegenerate, setConfirmRegenerate] = useState(false);

  const [newClassName, setNewClassName] = useState('');
  const [createError, setCreateError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [createPending, startCreateTransition] = useTransition();

  const [realtimeStatus, setRealtimeStatus] = useState<
    'connecting' | 'connected' | 'error'
  >('connecting');
  const [reconnectTick, setReconnectTick] = useState(0);

  const [items, setItems] = useState<Equipment[]>(data?.equipment ?? []);
  const [feed, setFeed] = useState<Equipment[]>(data?.feed ?? []);
  const [participantCount, setParticipantCount] = useState(
    data?.participantCount ?? 0,
  );
  const [pendingItems, setPendingItems] = useState<Equipment[]>([]);

  const itemsRef = useRef<Equipment[]>(items);
  const feedRef = useRef<Equipment[]>(feed);
  const pendingRef = useRef<Equipment[]>(pendingItems);
  const hasConnectedClassRef = useRef<string | null>(null);

  const [surveyView, setSurveyView] = useState<'map' | 'list'>('map');
  const [surveySelectedId, setSurveySelectedId] = useState<string | null>(null);

  const displayedCode = codeOverride ?? currentClass?.code ?? '';
  const activeCategories = useMemo(
    () => workspace.categories.filter((category) => category.active),
    [workspace.categories],
  );
  const activeLocations = useMemo(
    () => workspace.locations.filter((location) => location.active),
    [workspace.locations],
  );
  const locationsById = useMemo(
    () =>
      new Map(
        workspace.locations.map((location) => [location.id, location] as const),
      ),
    [workspace.locations],
  );

  // items 기준으로 각 위치(하위 포함)에 등록된 기자재 수를 계산한다.
  const locationCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const item of items) {
      let current = item.location_id ? locationsById.get(item.location_id) : undefined;
      const visited = new Set<string>();
      while (current && !visited.has(current.id)) {
        visited.add(current.id);
        counts[current.id] = (counts[current.id] ?? 0) + 1;
        current = current.parent_id ? locationsById.get(current.parent_id) : undefined;
      }
    }
    return counts;
  }, [items, locationsById]);

  const surveyRows: SurveyRow[] = useMemo(() => {
    const active = workspace.locations.filter((location) => location.active);
    const tops = active
      .filter((location) => !location.parent_id)
      .sort(compareLocations);
    return tops.map((top) => {
      const children = active
        .filter((location) => location.parent_id === top.id)
        .sort(compareLocations)
        .map((child) => ({
          id: child.id,
          name: child.name,
          count: locationCounts[child.id] ?? 0,
        }));
      return {
        id: top.id,
        name: top.name,
        kind: top.kind,
        x: top.x,
        y: top.y,
        count: locationCounts[top.id] ?? 0,
        children,
      };
    });
  }, [workspace.locations, locationCounts]);

  const rowsWithItems = surveyRows.filter((row) => row.count > 0);
  const rowsWithoutItems = surveyRows.filter((row) => row.count === 0);
  const mappedRows = surveyRows.filter(
    (row) => typeof row.x === 'number' && typeof row.y === 'number',
  );
  const unmappedRows = surveyRows.filter(
    (row) => typeof row.x !== 'number' || typeof row.y !== 'number',
  );
  const selectedSurveyRow =
    surveyRows.find((row) => row.id === surveySelectedId) ?? null;

  useEffect(() => {
    setCodeOverride(null);
    setCopied(false);
    setCodeError(null);
  }, [currentClass?.id, currentClass?.code]);

  // 서버 데이터(초기 로드·학급 전환·새로고침)가 바뀌면 로컬 상태를 맞춘다.
  useEffect(() => {
    const nextItems = data?.equipment ?? [];
    const nextFeed = data?.feed ?? [];
    itemsRef.current = nextItems;
    feedRef.current = nextFeed;
    setItems(nextItems);
    setFeed(nextFeed);
    setParticipantCount(data?.participantCount ?? 0);

    const filteredPending = pendingRef.current.filter(
      (pending) =>
        pending.class_id === workspace.currentClassId &&
        !nextItems.some((item) => item.id === pending.id),
    );
    pendingRef.current = filteredPending;
    setPendingItems(filteredPending);
  }, [data, workspace.currentClassId]);

  useEffect(() => {
    setPendingItems([]);
    pendingRef.current = [];
    setSurveySelectedId(null);
  }, [workspace.currentClassId]);

  // 같은 학급의 기자재 변경만 실시간으로 구독한다. (RLS가 다른 학급/교사 데이터를 차단)
  useEffect(() => {
    const classId = realtimeClassId;
    if (!classId) {
      setRealtimeStatus('connecting');
      return;
    }

    let active = true;
    let syncTimer: ReturnType<typeof setTimeout> | null = null;
    let supabase: ReturnType<typeof createClient> | null = null;
    let channel: ReturnType<ReturnType<typeof createClient>['channel']> | null = null;

    const scheduleSync = () => {
      if (syncTimer) clearTimeout(syncTimer);
      syncTimer = setTimeout(() => {
        if (active) router.refresh();
      }, 450);
    };

    const commitItems = (next: Equipment[]) => {
      itemsRef.current = next;
      setItems(next);
    };
    const commitFeed = (next: Equipment[]) => {
      feedRef.current = next;
      setFeed(next);
    };
    const commitPending = (next: Equipment[]) => {
      pendingRef.current = next;
      setPendingItems(next);
    };

    // 새 등록은 읽던 피드를 밀지 않도록 대기 목록에 쌓고, 교사가 "보기"를 누를 때 반영한다.
    const handleInsert = (item: Equipment) => {
      if (itemsRef.current.some((existing) => existing.id === item.id)) {
        commitItems(
          itemsRef.current.map((existing) =>
            existing.id === item.id ? item : existing,
          ),
        );
        if (feedRef.current.some((existing) => existing.id === item.id)) {
          commitFeed(
            feedRef.current.map((existing) =>
              existing.id === item.id ? item : existing,
            ),
          );
        }
        return;
      }
      const nextPending = [
        item,
        ...pendingRef.current.filter((pending) => pending.id !== item.id),
      ];
      commitPending(nextPending);
    };

    const handleUpdate = (item: Equipment) => {
      if (itemsRef.current.some((existing) => existing.id === item.id)) {
        commitItems(
          itemsRef.current.map((existing) =>
            existing.id === item.id ? item : existing,
          ),
        );
      } else if (pendingRef.current.some((pending) => pending.id === item.id)) {
        commitPending(
          pendingRef.current.map((pending) =>
            pending.id === item.id ? item : pending,
          ),
        );
        return;
      } else {
        commitPending([
          item,
          ...pendingRef.current.filter((pending) => pending.id !== item.id),
        ]);
        return;
      }
      if (feedRef.current.some((existing) => existing.id === item.id)) {
        commitFeed(
          feedRef.current.map((existing) =>
            existing.id === item.id ? item : existing,
          ),
        );
      }
    };

    const handleDelete = (equipmentId: string) => {
      if (itemsRef.current.some((item) => item.id === equipmentId)) {
        commitItems(itemsRef.current.filter((item) => item.id !== equipmentId));
      }
      if (feedRef.current.some((item) => item.id === equipmentId)) {
        commitFeed(feedRef.current.filter((item) => item.id !== equipmentId));
      }
      if (pendingRef.current.some((item) => item.id === equipmentId)) {
        commitPending(
          pendingRef.current.filter((item) => item.id !== equipmentId),
        );
      }
    };

    const handleRowEvent = async (
      eventType: 'INSERT' | 'UPDATE',
      equipmentId: string,
    ) => {
      try {
        const result = await loadFeedItemAction(classId, equipmentId);
        if (!active) return;
        if (!result.ok) {
          scheduleSync();
          return;
        }
        if (eventType === 'INSERT') handleInsert(result.data);
        else handleUpdate(result.data);
      } catch {
        if (active) scheduleSync();
      }
    };

    // 페이지 새로고침 직후에는 세션 복원보다 구독이 먼저 나가 익명 토큰으로
    // 거부될 수 있으므로, 세션과 Realtime 토큰을 확정한 뒤 구독한다.
    const start = async () => {
      try {
        supabase = createClient();
        setRealtimeStatus('connecting');
        await supabase.auth.getSession();
        if (!active) return;
        await supabase.realtime.setAuth();
        if (!active) return;
        channel = supabase
          .channel(`teacher-feed:${classId}`)
          .on(
            'postgres_changes',
            {
              event: '*',
              schema: 'public',
              table: 'equipment',
              filter: `class_id=eq.${classId}`,
            },
            (payload: { eventType: string; new: unknown; old: unknown }) => {
              if (!active) return;
              const newRow = payload.new as { id?: unknown } | null;
              const oldRow = payload.old as { id?: unknown } | null;
              const rowId =
                typeof newRow?.id === 'string'
                  ? newRow.id
                  : typeof oldRow?.id === 'string'
                    ? oldRow.id
                    : null;
              if (!rowId) {
                scheduleSync();
                return;
              }
              if (payload.eventType === 'INSERT') {
                void handleRowEvent('INSERT', rowId);
              } else if (payload.eventType === 'UPDATE') {
                void handleRowEvent('UPDATE', rowId);
              } else if (payload.eventType === 'DELETE') {
                handleDelete(rowId);
              }
            },
          )
          .subscribe((status: string) => {
            if (!active) return;
            if (status === 'SUBSCRIBED') {
              setRealtimeStatus('connected');
              if (hasConnectedClassRef.current === classId) {
                // 재연결 시 놓친 변경을 서버에서 다시 맞춘다.
                scheduleSync();
              } else {
                hasConnectedClassRef.current = classId;
              }
            } else if (
              status === 'CHANNEL_ERROR' ||
              status === 'TIMED_OUT' ||
              status === 'CLOSED'
            ) {
              setRealtimeStatus('error');
            } else {
              setRealtimeStatus('connecting');
            }
          });
      } catch {
        if (active) setRealtimeStatus('error');
      }
    };
    void start();

    return () => {
      active = false;
      if (syncTimer) clearTimeout(syncTimer);
      if (supabase && channel) void supabase.removeChannel(channel);
    };
  }, [realtimeClassId, reconnectTick, router]);

  function applyPendingItems() {
    if (pendingItems.length === 0) return;
    const pending = pendingRef.current;
    const pendingIds = new Set(pending.map((item) => item.id));
    const nextItems = [
      ...pending,
      ...itemsRef.current.filter((item) => !pendingIds.has(item.id)),
    ];
    itemsRef.current = nextItems;
    setItems(nextItems);
    const nextFeed = [
      ...pending,
      ...feedRef.current.filter((item) => !pendingIds.has(item.id)),
    ].slice(0, FEED_LIMIT);
    feedRef.current = nextFeed;
    setFeed(nextFeed);
    pendingRef.current = [];
    setPendingItems([]);
  }

  function handleReconnect() {
    setRealtimeStatus('connecting');
    setReconnectTick((tick) => tick + 1);
  }

  async function handleCopyCode() {
    if (!displayedCode) return;
    try {
      await navigator.clipboard.writeText(displayedCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCodeError(
        '클립보드에 복사하지 못했습니다. 코드를 길게 눌러 직접 선택해 복사해주세요.',
      );
    }
  }

  async function handleRegenerate() {
    if (!currentClass || codeBusy) return;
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
      setCodeError(
        '학급 코드를 재발급하지 못했습니다. 네트워크를 확인하고 다시 시도해주세요.',
      );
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
      setCreateError(
        '학급을 만들지 못했습니다. 네트워크를 확인하고 다시 시도해주세요.',
      );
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
            <span>
              {realtimeStatus === 'connected'
                ? '실시간 연결됨'
                : realtimeStatus === 'error'
                  ? '실시간 연결 오류'
                  : '실시간 연결 중...'}
            </span>
            {realtimeStatus === 'error' && (
              <button
                type="button"
                className={styles.reconnectBtn}
                onClick={handleReconnect}
              >
                <RefreshCw size={12} aria-hidden /> 다시 연결
              </button>
            )}
          </div>
          <h1>수업 현황</h1>
          <p>
            {currentClass
              ? `${currentClass.name} 학생들이 등록한 기자재를 실시간으로 확인하고 관리합니다.`
              : '첫 학급을 만들면 학생들이 학급 코드로 참여할 수 있습니다.'}
          </p>
          {currentClass && (
            <div className={`row wrap ${styles.metaRow}`}>
              <span className="badge badge-blue">{currentClass.name}</span>
              <span className="badge">공통 실험실 · {workspace.lab.name}</span>
            </div>
          )}
        </div>
        <div className="row wrap">
          <Link className="btn btn-secondary" href="/teacher/layout-editor">
            <MapIcon size={17} aria-hidden /> 배치도
          </Link>
          <Link className="btn btn-primary" href="/teacher/layout-editor?preview=1">
            <Eye size={17} aria-hidden /> 학생 미리보기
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
            <div className="stat-value">{items.length}</div>
            <div className="tiny muted">
              현재 학급 전체
              {pendingItems.length > 0 ? ` · 새 등록 ${pendingItems.length}건 대기` : ''}
            </div>
          </div>
          <div className="card stat-card">
            <div className="stat-label">참여 학생</div>
            <div className="stat-value">{participantCount}</div>
            <div className="tiny muted">학급에 입장한 학생</div>
          </div>
          <div className="card stat-card">
            <div className="stat-label">등록된 위치</div>
            <div className="stat-value">{rowsWithItems.length}</div>
            <div className="tiny muted">
              활성 위치 {surveyRows.length}곳 중 · 등록 없음 {rowsWithoutItems.length}곳
            </div>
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
                  onClick={() => setConfirmRegenerate(true)}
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
          <form
            className={`${styles.createForm} ${styles.firstClassForm}`}
            onSubmit={handleCreateClass}
          >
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
        <>
          <section className="card" aria-labelledby="survey-title">
            <div className="card-header row-between wrap">
              <div>
                <h2 id="survey-title" style={{ fontSize: '1.12rem' }}>
                  위치별 조사 현황
                </h2>
                <p className="small muted" style={{ margin: '3px 0 0' }}>
                  활성 위치 기준 · 하위 수납공간 포함 · 등록 없는 위치 표시
                </p>
              </div>
              <div className="tabs" role="tablist" aria-label="위치별 조사 현황 보기 방식">
                <button
                  type="button"
                  role="tab"
                  aria-selected={surveyView === 'map'}
                  className={`tab ${surveyView === 'map' ? 'tab-active' : ''}`}
                  onClick={() => setSurveyView('map')}
                >
                  <MapIcon size={15} aria-hidden /> 지도
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={surveyView === 'list'}
                  className={`tab ${surveyView === 'list' ? 'tab-active' : ''}`}
                  onClick={() => setSurveyView('list')}
                >
                  <MapPin size={15} aria-hidden /> 목록
                </button>
              </div>
            </div>

            {surveyRows.length === 0 ? (
              <div className="empty" style={{ padding: '28px 16px' }}>
                <MapIcon size={28} aria-hidden />
                <h3>활성 위치가 없습니다</h3>
                <p className="small">
                  배치도에서 위치를 추가하고 활성화하면 여기에 조사 현황이 표시됩니다.
                </p>
                <Link className="btn btn-primary btn-sm" href="/teacher/layout-editor">
                  배치도 편집
                </Link>
              </div>
            ) : surveyView === 'map' ? (
              <div className={styles.surveyMapWrap}>
                {workspace.lab.floorPlanUrl ? (
                  <div className={styles.surveyMapLayout}>
                    <div className={`map-shell ${styles.surveyMapShell}`}>
                      <div className={`map-canvas ${styles.surveyCanvas}`}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          className="floor-plan"
                          src={workspace.lab.floorPlanUrl}
                          alt={`${workspace.lab.name} 평면도`}
                        />
                        {mappedRows.map((row) => (
                          <button
                            key={row.id}
                            type="button"
                            className={`map-marker ${
                              surveySelectedId === row.id ? 'selected' : ''
                            } ${row.count === 0 ? styles.markerEmpty : ''}`}
                            style={{ left: `${row.x}%`, top: `${row.y}%` }}
                            onClick={() =>
                              setSurveySelectedId((current) =>
                                current === row.id ? null : row.id,
                              )
                            }
                            aria-label={`${row.name} 기자재 ${row.count}개`}
                            aria-pressed={surveySelectedId === row.id}
                          >
                            <span>{row.name}</span>
                            <span className="count">{row.count}</span>
                          </button>
                        ))}
                        {unmappedRows.length > 0 && (
                          <div className={styles.unmappedNote}>
                            좌표 없음: {unmappedRows.map((row) => row.name).join(', ')}
                          </div>
                        )}
                      </div>
                    </div>
                    <div className={styles.surveySide}>
                      {selectedSurveyRow ? (
                        <div className={styles.surveyDetail}>
                          <div className="row-between wrap" style={{ gap: 8 }}>
                            <h3>{selectedSurveyRow.name}</h3>
                            <span
                              className={`badge ${
                                selectedSurveyRow.count > 0 ? 'badge-blue' : 'badge-yellow'
                              }`}
                            >
                              {selectedSurveyRow.count > 0
                                ? `기자재 ${selectedSurveyRow.count}개`
                                : '등록 없음'}
                            </span>
                          </div>
                          <p className="tiny muted" style={{ margin: 0 }}>
                            {locationKindLabel(selectedSurveyRow.kind)}
                          </p>
                          {selectedSurveyRow.children.length === 0 ? (
                            <p className="small muted" style={{ margin: 0 }}>
                              하위 수납공간이 없습니다. 이 위치에 바로 기자재가 등록됩니다.
                            </p>
                          ) : (
                            <ul className={styles.surveyChildList}>
                              {selectedSurveyRow.children.map((child) => (
                                <li key={child.id}>
                                  <span>{child.name}</span>
                                  {child.count > 0 ? (
                                    <span className="badge badge-blue">{child.count}개</span>
                                  ) : (
                                    <span className={styles.emptyBadge}>등록 없음</span>
                                  )}
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      ) : (
                        <p className="small muted" style={{ margin: 0 }}>
                          지도에서 위치 마커를 누르면 하위 수납공간별 등록 현황을 확인할 수
                          있습니다.
                        </p>
                      )}
                      <div className={`row wrap ${styles.surveySummaryRow}`}>
                        <span className="badge badge-blue">등록 있음 {rowsWithItems.length}곳</span>
                        <span className="badge badge-yellow">
                          등록 없음 {rowsWithoutItems.length}곳
                        </span>
                      </div>
                      {unmappedRows.length > 0 && (
                        <p className="tiny muted" style={{ margin: 0 }}>
                          좌표가 없는 위치: {unmappedRows.map((row) => row.name).join(', ')}
                        </p>
                      )}
                      <Link
                        className="btn btn-secondary btn-sm"
                        href="/teacher/layout-editor"
                      >
                        <MapIcon size={15} aria-hidden /> 배치도 편집
                      </Link>
                    </div>
                  </div>
                ) : (
                  <div className="empty" style={{ padding: '28px 16px' }}>
                    <MapIcon size={28} aria-hidden />
                    <h3>등록된 평면도가 없습니다</h3>
                    <p className="small">
                      배치도·위치 관리에서 평면도를 올리면 지도에서 위치별 현황을 볼 수
                      있습니다. 아래 목록에서도 확인할 수 있습니다.
                    </p>
                    <div className="row wrap" style={{ justifyContent: 'center' }}>
                      <Link className="btn btn-primary btn-sm" href="/teacher/layout-editor">
                        평면도 등록하기
                      </Link>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => setSurveyView('list')}
                      >
                        목록으로 보기
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className={styles.surveyList}>
                <div className={`row wrap ${styles.surveySummaryRow}`}>
                  <span className="badge badge-blue">등록 있음 {rowsWithItems.length}곳</span>
                  <span className="badge badge-yellow">
                    등록 없음 {rowsWithoutItems.length}곳
                  </span>
                </div>
                <div className={styles.surveyRows}>
                  {surveyRows.map((row) => (
                    <div
                      key={row.id}
                      className={`${styles.surveyRow} ${
                        row.count === 0 ? styles.surveyRowEmpty : ''
                      }`}
                    >
                      <div className={styles.surveyRowHead}>
                        <div>
                          <strong>{row.name}</strong>
                          <span className="tiny muted"> · {locationKindLabel(row.kind)}</span>
                        </div>
                        <div className="row wrap" style={{ gap: 6 }}>
                          {row.count > 0 ? (
                            <span className="badge badge-blue">기자재 {row.count}개</span>
                          ) : (
                            <span className="badge badge-yellow">등록 없음</span>
                          )}
                          <span className="badge">수납공간 {row.children.length}곳</span>
                        </div>
                      </div>
                      {row.children.length > 0 ? (
                        <ul className={styles.surveyChildList}>
                          {row.children.map((child) => (
                            <li key={child.id}>
                              <span>{child.name}</span>
                              {child.count > 0 ? (
                                <span className="badge badge-blue">{child.count}개</span>
                              ) : (
                                <span className={styles.emptyBadge}>등록 없음</span>
                              )}
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="tiny muted" style={{ margin: 0 }}>
                          하위 수납공간 없음
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>

          <div className={styles.dashboardGrid}>
            <section className="card" aria-labelledby="equipment-list-title">
              <div className="card-header row-between wrap">
                <div>
                  <h2 id="equipment-list-title" style={{ fontSize: '1.12rem' }}>
                    등록된 기자재
                  </h2>
                  <p className="small muted" style={{ margin: '3px 0 0' }}>
                    총 {items.length}개 · 최신 등록 순
                  </p>
                </div>
              </div>
              {items.length === 0 ? (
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
                      {items.map((item) => {
                        const photo = representativePhoto(item);
                        const path = locationPath(item.location_id, workspace.locations);
                        return (
                          <tr
                            key={item.id}
                            className={item.is_hidden ? styles.hiddenRow : undefined}
                          >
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
              {pendingItems.length > 0 && (
                <div className={styles.pendingBar} role="status">
                  <span className={styles.pendingText}>
                    새 등록 {pendingItems.length}건이 도착했습니다. 읽던 목록은 그대로
                    유지됩니다.
                  </span>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={applyPendingItems}
                  >
                    새 등록 {pendingItems.length}건 보기
                  </button>
                </div>
              )}
              <div className={styles.feedBody}>
                {feed.length === 0 ? (
                  <div className="empty" style={{ padding: '26px 10px' }}>
                    <Users size={26} aria-hidden />
                    <p className="small" style={{ margin: 0 }}>
                      학생 등록이 시작되면 최신 소식이 여기에 나타납니다.
                    </p>
                  </div>
                ) : (
                  feed.map((item) => {
                    const photo = representativePhoto(item);
                    const path = locationPath(item.location_id, workspace.locations);
                    return (
                      <Link
                        key={item.id}
                        href={`/teacher/items/${item.id}`}
                        className="feed-item"
                      >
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
                        <span
                          className={styles.feedTime}
                          title={formatSeoulDateTime(item.updated_at ?? item.created_at)}
                        >
                          {formatSeoulDateTime(item.created_at)}
                        </span>
                      </Link>
                    );
                  })
                )}
              </div>
            </section>
          </div>
        </>
      )}

      <ConfirmDialog
        open={confirmRegenerate}
        title={`${currentClass?.name ?? '학급'} 코드를 새로 발급할까요?`}
        description="기존 코드로는 더 이상 새로 입장할 수 없습니다. 이미 입장한 학생의 화면은 유지됩니다."
        confirmLabel="코드 재발급"
        cancelLabel="취소"
        tone="danger"
        busy={codeBusy}
        onCancel={() => setConfirmRegenerate(false)}
        onConfirm={() => {
          setConfirmRegenerate(false);
          void handleRegenerate();
        }}
      />
    </div>
  );
}
