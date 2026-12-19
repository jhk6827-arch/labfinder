'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  FlaskConical,
  LogOut,
  PlusCircle,
  Search,
  School,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {
  loadStudentWorkspaceAction,
  signOutStudentAction,
} from '@/app/student/actions';
import type { SaveIntent, StudentTab, StudentWorkspace } from '@/app/student/types';
import type { Equipment } from '@/lib/types';
import { createClient, hasSupabaseBrowserEnv } from '@/lib/supabase/client';
import { AddTab } from './AddTab';
import { FindPanel } from './FindPanel';
import styles from './StudentApp.module.css';

type Toast = {
  message: string;
  tone: 'success' | 'error' | 'info';
};

type SaveComplete = {
  name: string;
  locationPath: string;
  intent: SaveIntent;
  mode: 'create' | 'edit';
  equipmentId: string;
};

type ConnectionState = 'connecting' | 'online' | 'unstable' | 'offline';

type StudentAppProps = {
  initialWorkspace: StudentWorkspace;
};

export function StudentApp({ initialWorkspace }: StudentAppProps) {
  const [findWorkspace, setFindWorkspace] = useState(initialWorkspace);
  const [addResources] = useState(() => ({
    identity: initialWorkspace.identity,
    lab: initialWorkspace.lab,
    locations: initialWorkspace.locations,
    categories: initialWorkspace.categories,
  }));
  const [activeTab, setActiveTab] = useState<StudentTab>('add');
  const [editing, setEditing] = useState<Equipment | null>(null);
  const [formDirty, setFormDirty] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [connection, setConnection] = useState<ConnectionState>('connecting');
  const [online, setOnline] = useState(true);
  const [toast, setToast] = useState<Toast | null>(null);
  const [exitPending, setExitPending] = useState(false);

  const refreshInProgressRef = useRef(false);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { identity } = initialWorkspace;

  const notify = useCallback((message: string, tone: Toast['tone'] = 'info') => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToast({ message, tone });
    toastTimerRef.current = setTimeout(
      () => setToast(null),
      tone === 'error' ? 8000 : 5000,
    );
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const refreshFindData = useCallback(async () => {
    if (refreshInProgressRef.current) return;
    refreshInProgressRef.current = true;
    setRefreshing(true);
    try {
      const result = await loadStudentWorkspaceAction();
      if (result.ok) {
        setFindWorkspace(result.data);
      } else {
        notify(result.error, 'error');
      }
    } catch {
      notify(
        '최신 기자재 자료를 불러오지 못했습니다. 현재 화면은 유지됩니다. 잠시 후 다시 시도해주세요.',
        'error',
      );
    } finally {
      refreshInProgressRef.current = false;
      setRefreshing(false);
    }
  }, [notify]);

  useEffect(() => {
    if (!hasSupabaseBrowserEnv()) {
      setConnection('unstable');
      return;
    }

    const supabase = createClient();
    let active = true;
    let refreshTimer: ReturnType<typeof setTimeout> | null = null;
    let channel: ReturnType<ReturnType<typeof createClient>['channel']> | null = null;

    const scheduleRefresh = () => {
      if (!active) return;
      if (refreshTimer) clearTimeout(refreshTimer);
      refreshTimer = setTimeout(() => {
        void refreshFindData();
      }, 350);
    };

    // 세션 복원 전에 구독하면 익명 API 키로 조인되어 거부되므로 토큰 확정 후 구독한다.
    const start = async () => {
      try {
        await supabase.auth.getSession();
        if (!active) return;
        await supabase.realtime.setAuth();
        if (!active) return;
        channel = supabase
          .channel(`student-equipment-${identity.classId}`)
          .on(
            'postgres_changes',
            {
              event: '*',
              schema: 'public',
              table: 'equipment',
              filter: `class_id=eq.${identity.classId}`,
            },
            scheduleRefresh,
          )
          .subscribe((status: string) => {
            if (!active) return;
            if (status === 'SUBSCRIBED') setConnection('online');
            if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
              setConnection('unstable');
            }
            if (status === 'CLOSED') setConnection('offline');
          });
      } catch {
        if (active) setConnection('unstable');
      }
    };
    void start();

    const handleOnline = () => {
      setOnline(true);
      setConnection('connecting');
      scheduleRefresh();
    };
    const handleOffline = () => {
      setOnline(false);
      setConnection('offline');
    };

    setOnline(window.navigator.onLine);
    if (!window.navigator.onLine) setConnection('offline');
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      active = false;
      if (refreshTimer) clearTimeout(refreshTimer);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      if (channel) void supabase.removeChannel(channel);
    };
  }, [identity.classId, refreshFindData]);

  useEffect(() => {
    if (!formDirty) return;
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [formDirty]);

  useEffect(() => {
    if (!editing) return;
    const current = findWorkspace.equipment.find((item) => item.id === editing.id);
    if (
      !current ||
      current.is_merged ||
      current.is_hidden ||
      current.author_student_id !== identity.studentId
    ) {
      setEditing(null);
      setFormDirty(false);
      setActiveTab('find');
      notify(
        '수정하던 기자재가 선생님에 의해 정리되거나 숨겨져 수정을 종료했습니다. 최신 자료를 확인해주세요.',
        'info',
      );
    }
  }, [editing, findWorkspace.equipment, identity.studentId, notify]);

  const handleDirtyChange = useCallback((dirty: boolean) => {
    setFormDirty(dirty);
  }, []);

  function switchTab(tab: StudentTab) {
    setActiveTab(tab);
  }

  function handleEdit(equipment: Equipment) {
    if (
      formDirty &&
      !window.confirm(
        '작성 중인 기자재 내용이 있습니다. 수정 화면으로 이동하면 작성 중이던 폼이 바뀝니다. 계속할까요?',
      )
    ) {
      return;
    }
    setEditing(equipment);
    setActiveTab('add');
    window.setTimeout(() => window.scrollTo({ top: 0, behavior: 'smooth' }), 0);
  }

  function handleSaveComplete(result: SaveComplete) {
    if (result.mode === 'edit') {
      notify(
        `'${result.name}' 기자재 정보를 수정했습니다. 위치: ${result.locationPath}`,
        'success',
      );
      setEditing(null);
      setActiveTab('find');
    } else if (result.intent === 'finish') {
      notify(
        `'${result.name}' 기자재를 '${result.locationPath}'에 등록했습니다. 학급 친구들에게 공개됩니다.`,
        'success',
      );
      setActiveTab('find');
    } else {
      notify(
        `'${result.name}' 기자재를 '${result.locationPath}'에 등록했습니다. 같은 위치에서 다음 기자재를 입력하세요.`,
        'success',
      );
    }
    void refreshFindData();
  }

  function handleCancelEdit() {
    if (
      formDirty &&
      !window.confirm('수정한 내용이 저장되지 않습니다. 상세 화면으로 돌아갈까요?')
    ) {
      return;
    }
    setEditing(null);
    setFormDirty(false);
    setActiveTab('find');
  }

  async function handleExit() {
    if (exitPending) return;
    if (
      formDirty &&
      !window.confirm(
        '입력 중이거나 저장하지 않은 사진이 있습니다. 나가면 현재 화면의 작성 내용을 잃을 수 있습니다. 계속할까요?',
      )
    ) {
      return;
    }

    setExitPending(true);
    try {
      await signOutStudentAction();
    } catch {
      notify(
        '나가기를 완료하지 못했습니다. 네트워크를 확인하고 다시 시도해주세요.',
        'error',
      );
      setExitPending(false);
    }
  }

  const connectionLabel = !online
    ? '오프라인'
    : refreshing || connection === 'connecting'
      ? '동기화 중'
      : connection === 'online'
        ? '연결됨'
        : connection === 'unstable'
          ? '연결 불안정'
          : '오프라인';

  return (
    <div className="page">
      <header className="app-header">
        <div className={`container app-header-inner ${styles.headerInner}`}>
          <div className={`brand ${styles.headerBrand}`} aria-label="랩파인더 학생 화면">
            <span className="brand-mark">
              <FlaskConical size={21} aria-hidden="true" />
            </span>
            <span>
              랩파인더<small>LabFinder</small>
            </span>
          </div>

          <div className={styles.studentMeta}>
            <span className="class-chip">
              <School size={16} aria-hidden="true" />
              {identity.className}
            </span>
            <span className={styles.studentName}>
              <strong>{identity.studentName}</strong>
            </span>
            <span
              className={`${styles.connection} ${
                connection === 'online' && online ? styles.connected : ''
              } ${!online || connection === 'offline' ? styles.offline : ''}`}
              role="status"
              aria-live="polite"
            >
              {!online || connection === 'offline' ? (
                <WifiOff size={15} aria-hidden="true" />
              ) : (
                <Wifi size={15} aria-hidden="true" />
              )}
              {connectionLabel}
            </span>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={handleExit}
              disabled={exitPending}
              aria-busy={exitPending}
            >
              <LogOut size={16} aria-hidden="true" />
              {exitPending ? '나가는 중…' : '학생 변경'}
            </button>
          </div>
        </div>
      </header>

      <div className={styles.mainTabBar}>
        <div className="container">
          <div className="tabs" role="tablist" aria-label="학생 메인 메뉴">
            <button
              type="button"
              role="tab"
              id="student-tab-add"
              aria-controls="student-panel-add"
              aria-selected={activeTab === 'add'}
              className={`tab ${activeTab === 'add' ? 'tab-active' : ''}`}
              onClick={() => switchTab('add')}
            >
              <PlusCircle size={18} aria-hidden="true" /> 기자재 추가
            </button>
            <button
              type="button"
              role="tab"
              id="student-tab-find"
              aria-controls="student-panel-find"
              aria-selected={activeTab === 'find'}
              className={`tab ${activeTab === 'find' ? 'tab-active' : ''}`}
              onClick={() => switchTab('find')}
            >
              <Search size={18} aria-hidden="true" /> 기자재 찾기
            </button>
          </div>
        </div>
      </div>

      <main className="app-main">
        <div className="container">
          <section
            id="student-panel-add"
            role="tabpanel"
            aria-labelledby="student-tab-add"
            hidden={activeTab !== 'add'}
            tabIndex={0}
          >
            <AddTab
              identity={addResources.identity}
              lab={addResources.lab}
              locations={addResources.locations}
              categories={addResources.categories}
              equipment={findWorkspace.equipment}
              editing={editing}
              onSaveComplete={handleSaveComplete}
              onCancelEdit={handleCancelEdit}
              onDirtyChange={handleDirtyChange}
            />
          </section>

          <section
            id="student-panel-find"
            role="tabpanel"
            aria-labelledby="student-tab-find"
            hidden={activeTab !== 'find'}
            tabIndex={0}
          >
            <FindPanel
              workspace={findWorkspace}
              refreshing={refreshing}
              offline={!online || connection === 'offline'}
              onRefresh={refreshFindData}
              onEdit={handleEdit}
              onGoAdd={() => switchTab('add')}
              onDelete={async (equipment) => {
                const { deleteEquipmentAction } = await import(
                  '@/app/student/actions'
                );
                const result = await deleteEquipmentAction(equipment.id);
                if (!result.ok) {
                  notify(result.error, 'error');
                  return result.error;
                }
                notify(`'${equipment.name}' 기자재 자료를 삭제했습니다.`, 'success');
                return null;
              }}
            />
          </section>
        </div>
      </main>

      {toast ? (
        <div
          className={`toast ${styles.toast}`}
          role={toast.tone === 'error' ? 'alert' : 'status'}
          aria-live={toast.tone === 'error' ? 'assertive' : 'polite'}
        >
          <span>{toast.message}</span>
          <button
            type="button"
            className={styles.toastClose}
            onClick={() => setToast(null)}
            aria-label="알림 닫기"
          >
            ×
          </button>
        </div>
      ) : null}
    </div>
  );
}