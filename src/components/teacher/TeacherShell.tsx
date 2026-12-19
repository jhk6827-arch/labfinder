'use client';

import {
  useEffect,
  useRef,
  useState,
  useTransition,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  FlaskConical,
  LayoutDashboard,
  LoaderCircle,
  LogOut,
  Map,
  Tags,
} from 'lucide-react';
import { signOutTeacherAction, setCurrentClassAction } from '@/app/teacher/actions';
import type { TeacherWorkspace } from '@/app/teacher/types';
import ConfirmDialog from './ConfirmDialog';
import { isTeacherDirty, setTeacherDirty, subscribeTeacherDirty } from './dirty-guard';
import styles from './teacher-shell.module.css';

type NavItem = {
  href: string;
  label: string;
  icon: ReactNode;
  match: (pathname: string) => boolean;
};

type NavGroup = {
  id: 'class' | 'common';
  label: string;
  hint: string;
  items: NavItem[];
};

const NAV_GROUPS: NavGroup[] = [
  {
    id: 'class',
    label: '학급 기자재 자료',
    hint: '학급을 바꾸면 함께 바뀝니다',
    items: [
      {
        href: '/teacher',
        label: '수업 현황',
        icon: <LayoutDashboard size={18} aria-hidden />,
        match: (pathname) => pathname === '/teacher' || pathname.startsWith('/teacher/items'),
      },
    ],
  },
  {
    id: 'common',
    label: '공통 실험실 설정',
    hint: '모든 학급에 공통 적용됩니다',
    items: [
      {
        href: '/teacher/layout-editor',
        label: '배치도·위치',
        icon: <Map size={18} aria-hidden />,
        match: (pathname) => pathname.startsWith('/teacher/layout-editor'),
      },
      {
        href: '/teacher/categories',
        label: '카테고리',
        icon: <Tags size={18} aria-hidden />,
        match: (pathname) => pathname.startsWith('/teacher/categories'),
      },
    ],
  },
];

type PendingNav =
  | { type: 'href'; href: string; label: string }
  | { type: 'class'; classId: string; label: string }
  | { type: 'logout' }
  | null;

export default function TeacherShell({
  workspace,
  children,
}: {
  workspace: Pick<TeacherWorkspace, 'userEmail' | 'lab' | 'classes' | 'currentClassId'>;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [switchError, setSwitchError] = useState<string | null>(null);
  const [switching, setSwitching] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [pendingNav, setPendingNav] = useState<PendingNav>(null);
  const logoutFormRef = useRef<HTMLFormElement | null>(null);
  const bypassLogoutGuardRef = useRef(false);

  useEffect(() => {
    setDirty(isTeacherDirty());
    return subscribeTeacherDirty((value) => setDirty(value));
  }, []);

  useEffect(() => {
    setPendingNav(null);
  }, [pathname]);

  useEffect(() => {
    if (!dirty) return;
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [dirty]);

  async function doClassChange(classId: string) {
    if (!classId || classId === workspace.currentClassId) return;
    setSwitchError(null);
    setSwitching(true);
    try {
      const result = await setCurrentClassAction(classId);
      if (!result.ok) {
        setSwitchError(result.error);
        return;
      }
      setTeacherDirty(false);
      setDirty(false);
      startTransition(() => {
        if (pathname !== '/teacher') {
          router.push('/teacher');
        }
        router.refresh();
      });
    } catch {
      setSwitchError('학급을 전환하지 못했습니다. 네트워크를 확인하고 다시 시도해주세요.');
    } finally {
      setSwitching(false);
    }
  }

  function handleClassChange(classId: string) {
    if (!classId || classId === workspace.currentClassId) return;
    if (dirty) {
      const target = workspace.classes.find((classroom) => classroom.id === classId);
      setPendingNav({
        type: 'class',
        classId,
        label: target ? `‘${target.name}’ 학급` : '다른 학급',
      });
      return;
    }
    void doClassChange(classId);
  }

  function handleNavClick(event: ReactMouseEvent<HTMLAnchorElement>, href: string) {
    if (!dirty || pathname === href) return;
    event.preventDefault();
    if (href === '/teacher' && pathname.startsWith('/teacher/items')) {
      setPendingNav({ type: 'href', href, label: '수업 현황' });
      return;
    }
    setPendingNav({ type: 'href', href, label: '다른 화면' });
  }

  function handleLogoutSubmit(event: React.FormEvent<HTMLFormElement>) {
    if (bypassLogoutGuardRef.current) return;
    if (dirty) {
      event.preventDefault();
      setPendingNav({ type: 'logout' });
    }
  }

  function handleConfirmLeave() {
    const intent = pendingNav;
    setPendingNav(null);
    if (!intent) return;
    setTeacherDirty(false);
    setDirty(false);
    if (intent.type === 'href') {
      router.push(intent.href);
      return;
    }
    if (intent.type === 'class') {
      void doClassChange(intent.classId);
      return;
    }
    bypassLogoutGuardRef.current = true;
    logoutFormRef.current?.requestSubmit();
  }

  const currentClass = workspace.classes.find(
    (classroom) => classroom.id === workspace.currentClassId,
  );

  let leaveConfirmTitle = '저장하지 않은 변경사항이 있습니다';
  let leaveConfirmDescription =
    '저장하지 않은 변경 내용이 사라집니다. 이 화면에서 이동하시겠습니까?';
  let leaveConfirmLabel = '저장하지 않고 이동';
  if (pendingNav?.type === 'class') {
    leaveConfirmTitle = '저장하지 않은 변경사항이 있습니다';
    leaveConfirmDescription = `학급을 ${pendingNav.label}(으)로 전환하면 저장하지 않은 변경 내용이 사라집니다. 학급을 전환하시겠습니까?`;
    leaveConfirmLabel = '저장하지 않고 전환';
  } else if (pendingNav?.type === 'logout') {
    leaveConfirmTitle = '저장하지 않은 변경사항이 있습니다';
    leaveConfirmDescription =
      '로그아웃하면 저장하지 않은 변경 내용이 사라집니다. 로그아웃하시겠습니까?';
    leaveConfirmLabel = '저장하지 않고 로그아웃';
  } else if (pendingNav?.type === 'href') {
    leaveConfirmDescription = `${pendingNav.label}(으)로 이동하면 저장하지 않은 변경 내용이 사라집니다. 이동하시겠습니까?`;
  }

  return (
    <div className={styles.page}>
      <header className="topbar">
        <div className={`container ${styles.topbarInner}`}>
          <div className={styles.brandGroup}>
            <Link className="brand" href="/teacher" onClick={(event) => handleNavClick(event, '/teacher')}>
              <span className="brand-mark">
                <FlaskConical size={19} aria-hidden />
              </span>
              <span>
                랩파인더
                <small>교사용 관리 화면</small>
              </span>
            </Link>
            <span className={styles.labName} title={workspace.lab.name}>
              <span className={styles.labNameLabel}>공통 실험실</span>
              {workspace.lab.name}
            </span>
          </div>

          <div className={styles.topActions}>
            <label className={styles.classSelectWrap}>
              <span className="sr-only">현재 학급 선택</span>
              <select
                className={`select ${styles.classSelect}`}
                aria-label="현재 학급 선택"
                value={workspace.currentClassId ?? ''}
                onChange={(event) => handleClassChange(event.target.value)}
                disabled={switching || pending || workspace.classes.length === 0}
              >
                {workspace.classes.length === 0 && <option value="">학급 없음</option>}
                {workspace.classes.map((classroom) => (
                  <option key={classroom.id} value={classroom.id}>
                    {classroom.name}
                    {classroom.archived ? ' (보관)' : ''}
                  </option>
                ))}
              </select>
              {(switching || pending) && (
                <LoaderCircle size={15} className={`spinner ${styles.classSpinner}`} aria-hidden />
              )}
            </label>

            <span className={`${styles.email} desktop-only`} title={workspace.userEmail}>
              {workspace.userEmail}
            </span>

            <form ref={logoutFormRef} action={signOutTeacherAction} onSubmit={handleLogoutSubmit}>
              <button className="btn btn-secondary btn-sm" type="submit" disabled={switching || pending}>
                <LogOut size={15} aria-hidden />
                <span className="desktop-only">로그아웃</span>
                <span className="sr-only">로그아웃</span>
              </button>
            </form>
          </div>
        </div>
      </header>

      {switchError && (
        <div className={`container ${styles.switchError}`}>
          <div className="error-box" role="alert">
            {switchError}
          </div>
        </div>
      )}

      <div className={`container ${styles.shell}`}>
        <aside className={`sidebar ${styles.sidebar}`} aria-label="교사 메뉴">
          <div className={styles.sideHead}>
            <span className={styles.sideClassLabel}>현재 학급</span>
            <strong className={styles.sideClassName}>
              {currentClass ? currentClass.name : '아직 학급이 없습니다'}
            </strong>
            <span className={styles.sideLabName} title={workspace.lab.name}>
              공통 실험실 · {workspace.lab.name}
            </span>
          </div>
          <nav className={`side-nav ${styles.nav}`} aria-label="교사 메뉴">
            {NAV_GROUPS.map((group) => (
              <div key={group.id} className={styles.navGroup}>
                <div className={styles.navGroupHead}>
                  <span>{group.label}</span>
                  <small>{group.hint}</small>
                </div>
                {group.items.map((item) => {
                  const active = item.match(pathname);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      className={`side-link ${active ? 'active' : ''}`}
                      aria-current={active ? 'page' : undefined}
                      onClick={(event) => handleNavClick(event, item.href)}
                    >
                      {item.icon}
                      {item.label}
                    </Link>
                  );
                })}
              </div>
            ))}
          </nav>
          <div className={styles.sideTip}>
            <strong>학생 화면 주소</strong>
            <code>/join</code>
            <p>학생은 학급 코드와 학번·이름으로 입장합니다.</p>
          </div>
        </aside>

        <main className={`teacher-content ${styles.content}`}>{children}</main>
      </div>

      <ConfirmDialog
        open={Boolean(pendingNav)}
        title={leaveConfirmTitle}
        description={leaveConfirmDescription}
        confirmLabel={leaveConfirmLabel}
        cancelLabel="계속 편집"
        tone="danger"
        busy={switching || pending}
        onConfirm={handleConfirmLeave}
        onCancel={() => setPendingNav(null)}
      />
    </div>
  );
}
