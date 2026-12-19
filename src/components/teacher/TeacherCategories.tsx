'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  ArrowDown,
  ArrowUp,
  Check,
  LoaderCircle,
  Pencil,
  Plus,
  Power,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import {
  createCategoryAction,
  deleteCategoryAction,
  loadCategoryUsageAction,
  renameCategoryAction,
  reorderCategoriesAction,
  setCategoryActiveAction,
} from '@/app/teacher/actions';
import type { CategoryUsage } from '@/app/teacher/types';
import { getErrorMessage } from '@/components/teacher/error-utils';
import type { Category, UUID } from '@/lib/types';
import ConfirmDialog from './ConfirmDialog';
import styles from './teacher-categories.module.css';

type Props = {
  initialCategories: Category[];
  initialUsage: CategoryUsage;
  usageError: string | null;
};

function sortCategories(categories: Category[]): Category[] {
  return [...categories].sort(
    (a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name, 'ko'),
  );
}

export default function TeacherCategories({
  initialCategories,
  initialUsage,
  usageError,
}: Props) {
  const router = useRouter();
  const [categories, setCategories] = useState<Category[]>(() =>
    sortCategories(initialCategories),
  );
  const [usage, setUsage] = useState<CategoryUsage>(initialUsage);

  const [newName, setNewName] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<UUID | null>(null);
  const [editName, setEditName] = useState('');
  const [rowBusyId, setRowBusyId] = useState<UUID | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);
  const [reordering, setReordering] = useState(false);
  const [reorderError, setReorderError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<
    | { type: 'delete'; category: Category; count: number }
    | { type: 'blocked'; category: Category; count: number }
    | { type: 'deactivate'; category: Category; count: number }
    | null
  >(null);
  const [dialogBusy, setDialogBusy] = useState(false);

  useEffect(() => {
    setCategories(sortCategories(initialCategories));
  }, [initialCategories]);

  useEffect(() => {
    setUsage(initialUsage);
  }, [initialUsage]);

  async function refreshUsage() {
    try {
      const result = await loadCategoryUsageAction();
      if (result.ok) setUsage(result.data);
    } catch {
      // 사용 현황 갱신 실패는 다음 새로고침에서 반영된다.
    }
  }

  const activeCount = useMemo(
    () => categories.filter((category) => category.active).length,
    [categories],
  );

  async function handleCreate(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (creating) return;
    setCreateError(null);
    const name = newName.trim();
    if (!name) {
      setCreateError('카테고리 이름을 입력해주세요.');
      return;
    }
    setCreating(true);
    try {
      const result = await createCategoryAction(name);
      if (!result.ok) {
        setCreateError(result.error);
        return;
      }
      setCategories((previous) => sortCategories([...previous, result.data]));
      setNewName('');
      void refreshUsage();
      router.refresh();
    } catch (error) {
      setCreateError(
        getErrorMessage(
          error,
          '카테고리를 추가하지 못했습니다. 네트워크를 확인하고 다시 시도해주세요.',
        ),
      );
    } finally {
      setCreating(false);
    }
  }

  function startEdit(category: Category) {
    setEditingId(category.id);
    setEditName(category.name);
    setRowError(null);
    setRowBusyId(null);
  }

  async function handleRename(category: Category) {
    if (rowBusyId) return;
    const name = editName.trim();
    if (!name) {
      setRowError('카테고리 이름을 입력해주세요.');
      return;
    }
    if (name === category.name) {
      setEditingId(null);
      setRowError(null);
      return;
    }
    setRowError(null);
    setRowBusyId(category.id);
    try {
      const result = await renameCategoryAction(category.id, name);
      if (!result.ok) {
        setRowError(result.error);
        return;
      }
      setCategories((previous) =>
        previous.map((item) => (item.id === category.id ? result.data : item)),
      );
      setEditingId(null);
      router.refresh();
    } catch (error) {
      setRowError(
        getErrorMessage(
          error,
          '카테고리 이름을 바꾸지 못했습니다. 네트워크를 확인하고 다시 시도해주세요.',
        ),
      );
    } finally {
      setRowBusyId(null);
    }
  }

  function requestToggleActive(category: Category) {
    if (rowBusyId) return;
    const count = usage[category.id] ?? 0;
    if (category.active && count > 0) {
      setDialog({ type: 'deactivate', category, count });
      return;
    }
    void performToggleActive(category, !category.active);
  }

  async function performToggleActive(category: Category, nextActive: boolean) {
    if (rowBusyId) return;
    setRowError(null);
    setRowBusyId(category.id);
    try {
      const result = await setCategoryActiveAction(category.id, nextActive);
      if (!result.ok) {
        setRowError(result.error);
        return;
      }
      setCategories((previous) =>
        previous.map((item) =>
          item.id === category.id ? { ...item, active: result.data.active } : item,
        ),
      );
      void refreshUsage();
      router.refresh();
    } catch (error) {
      setRowError(
        getErrorMessage(
          error,
          '카테고리 상태를 바꾸지 못했습니다. 네트워크를 확인하고 다시 시도해주세요.',
        ),
      );
    } finally {
      setRowBusyId(null);
    }
  }

  function requestDelete(category: Category) {
    if (rowBusyId) return;
    const count = usage[category.id] ?? 0;
    if (count > 0) {
      setDialog({ type: 'blocked', category, count });
      return;
    }
    setDialog({ type: 'delete', category, count: 0 });
  }

  async function confirmDelete(category: Category) {
    if (rowBusyId || dialogBusy) return;
    setRowError(null);
    setRowBusyId(category.id);
    setDialogBusy(true);
    try {
      const result = await deleteCategoryAction(category.id);
      if (!result.ok) {
        setDialog(null);
        setRowError(result.error);
        return;
      }
      setCategories((previous) => previous.filter((item) => item.id !== category.id));
      setUsage((previous) => {
        if (!(category.id in previous)) return previous;
        const next = { ...previous };
        delete next[category.id];
        return next;
      });
      setDialog(null);
      void refreshUsage();
      router.refresh();
    } catch (error) {
      setDialog(null);
      setRowError(
        getErrorMessage(
          error,
          '카테고리를 삭제하지 못했습니다. 네트워크를 확인하고 다시 시도해주세요.',
        ),
      );
    } finally {
      setRowBusyId(null);
      setDialogBusy(false);
    }
  }

  async function confirmDeactivate(category: Category) {
    if (rowBusyId || dialogBusy) return;
    setDialogBusy(true);
    setDialog(null);
    try {
      await performToggleActive(category, false);
    } finally {
      setDialogBusy(false);
    }
  }

  async function handleMove(index: number, direction: -1 | 1) {
    if (reordering) return;
    const target = index + direction;
    if (target < 0 || target >= categories.length) return;
    const reordered = [...categories];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(target, 0, moved);
    const withOrder = reordered.map((category, order) => ({ ...category, sort_order: order }));

    setReorderError(null);
    setReordering(true);
    try {
      const result = await reorderCategoriesAction(withOrder.map((category) => category.id));
      if (!result.ok) {
        setReorderError(result.error);
        return;
      }
      setCategories(withOrder);
      router.refresh();
    } catch (error) {
      setReorderError(
        getErrorMessage(
          error,
          '카테고리 순서를 저장하지 못했습니다. 네트워크를 확인하고 다시 시도해주세요.',
        ),
      );
    } finally {
      setReordering(false);
    }
  }

  return (
    <div className="stack" style={{ gap: 20 }}>
      <div className="section-head" style={{ marginBottom: 0 }}>
        <div>
          <h1>카테고리 관리</h1>
          <p>
            기자재를 분류하는 카테고리를 추가·수정합니다. 카테고리는 선생님의 모든 학급이 함께
            사용하며, 학생의 등록·검색 화면에 바로 반영됩니다.
          </p>
        </div>
        <div className="row wrap">
          <span className="badge badge-blue">전체 {categories.length}개</span>
          <span className="badge badge-green">활성 {activeCount}개</span>
        </div>
      </div>

      {usageError && (
        <div className="warning-box" role="status">
          {usageError}
        </div>
      )}

      <section className="card" aria-labelledby="category-add-title">
        <div className="card-header">
          <h2 id="category-add-title" style={{ fontSize: '1.08rem' }}>
            새 카테고리 추가
          </h2>
        </div>
        <form className={styles.addForm} onSubmit={handleCreate}>
          <label className="sr-only" htmlFor="new-category-name">
            새 카테고리 이름
          </label>
          <input
            id="new-category-name"
            className="input"
            placeholder="예: 현미경·해부 도구"
            value={newName}
            onChange={(event) => setNewName(event.target.value)}
            maxLength={30}
            disabled={creating}
          />
          <button className="btn btn-primary" type="submit" disabled={creating}>
            {creating ? (
              <LoaderCircle size={16} className="spinner" aria-hidden />
            ) : (
              <Plus size={16} aria-hidden />
            )}
            추가
          </button>
        </form>
        {createError && (
          <div className="error-box" role="alert" style={{ margin: '0 22px 18px' }}>
            {createError}
          </div>
        )}
      </section>

      <section className="card" aria-labelledby="category-list-title">
        <div className="card-header row-between wrap">
          <div>
            <h2 id="category-list-title" style={{ fontSize: '1.08rem' }}>
              카테고리 목록
            </h2>
            <p className="small muted" style={{ margin: '3px 0 0' }}>
              위·아래 버튼으로 학생 화면의 표시 순서를 바꿀 수 있습니다. 사용 중인 카테고리는
              삭제할 수 없으니 비활성으로 전환해주세요.
            </p>
          </div>
          {reordering && (
            <span className="badge badge-blue">
              <LoaderCircle size={12} className="spinner" aria-hidden /> 순서 저장 중...
            </span>
          )}
        </div>

        {reorderError && (
          <div className="error-box" role="alert" style={{ margin: '14px 22px 0' }}>
            {reorderError}
          </div>
        )}
        {rowError && (
          <div className="error-box" role="alert" style={{ margin: '14px 22px 0' }}>
            {rowError}
          </div>
        )}

        {categories.length === 0 ? (
          <div className="empty">
            <Tag size={28} aria-hidden />
            <h3>카테고리가 없습니다</h3>
            <p className="small">위에서 첫 카테고리를 추가해주세요. 학생 등록에 최소 1개가 필요합니다.</p>
          </div>
        ) : (
          <div className={styles.tableWrap}>
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col" style={{ width: 68 }}>
                    순서
                  </th>
                  <th scope="col">이름</th>
                  <th scope="col">상태</th>
                  <th scope="col">연결 기자재</th>
                  <th scope="col" style={{ textAlign: 'right' }}>
                    관리
                  </th>
                </tr>
              </thead>
              <tbody>
                {categories.map((category, index) => {
                  const count = usage[category.id] ?? 0;
                  const busy = rowBusyId === category.id;
                  const editing = editingId === category.id;
                  return (
                    <tr key={category.id} className={!category.active ? styles.inactiveRow : undefined}>
                      <td>
                        <div className={styles.orderCell}>
                          <span className={styles.orderNumber}>{index + 1}</span>
                          <div className={styles.orderButtons}>
                            <button
                              type="button"
                              className="icon-btn"
                              aria-label={`${category.name} 위로 이동`}
                              onClick={() => void handleMove(index, -1)}
                              disabled={index === 0 || reordering || busy || editing}
                            >
                              <ArrowUp size={15} aria-hidden />
                            </button>
                            <button
                              type="button"
                              className="icon-btn"
                              aria-label={`${category.name} 아래로 이동`}
                              onClick={() => void handleMove(index, 1)}
                              disabled={
                                index === categories.length - 1 || reordering || busy || editing
                              }
                            >
                              <ArrowDown size={15} aria-hidden />
                            </button>
                          </div>
                        </div>
                      </td>
                      <td>
                        {editing ? (
                          <input
                            className={`input ${styles.editInput}`}
                            value={editName}
                            onChange={(event) => setEditName(event.target.value)}
                            maxLength={30}
                            autoFocus
                            disabled={busy}
                            aria-label={`${category.name} 새 이름`}
                            onKeyDown={(event) => {
                              if (event.key === 'Enter') {
                                event.preventDefault();
                                void handleRename(category);
                              } else if (event.key === 'Escape') {
                                setEditingId(null);
                                setRowError(null);
                              }
                            }}
                          />
                        ) : (
                          <span className={styles.categoryName}>
                            <Tag size={15} aria-hidden /> {category.name}
                          </span>
                        )}
                      </td>
                      <td>
                        {category.active ? (
                          <span className="badge badge-green">
                            <Power size={11} aria-hidden /> 활성
                          </span>
                        ) : (
                          <span className="badge">비활성</span>
                        )}
                      </td>
                      <td>
                        <span className={styles.usageText}>
                          {count > 0 ? `${count}개` : '없음'}
                        </span>
                      </td>
                      <td>
                        <div className={styles.actionsCell}>
                          {editing ? (
                            <>
                              <button
                                type="button"
                                className="btn btn-primary btn-sm"
                                onClick={() => void handleRename(category)}
                                disabled={busy}
                              >
                                {busy ? (
                                  <LoaderCircle size={14} className="spinner" aria-hidden />
                                ) : (
                                  <Check size={14} aria-hidden />
                                )}
                                저장
                              </button>
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                onClick={() => {
                                  setEditingId(null);
                                  setRowError(null);
                                }}
                                disabled={busy}
                              >
                                <X size={14} aria-hidden /> 취소
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                onClick={() => startEdit(category)}
                                disabled={busy}
                              >
                                <Pencil size={14} aria-hidden /> 이름 변경
                              </button>
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                onClick={() => requestToggleActive(category)}
                                disabled={busy}
                              >
                                {busy ? (
                                  <LoaderCircle size={14} className="spinner" aria-hidden />
                                ) : (
                                  <Power size={14} aria-hidden />
                                )}
                                {category.active ? '비활성' : '활성'}
                              </button>
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                onClick={() => requestDelete(category)}
                                disabled={busy}
                                title={
                                  count > 0
                                    ? '사용 중인 카테고리는 삭제할 수 없습니다. 자세한 안내를 확인해주세요.'
                                    : undefined
                                }
                                aria-label={`${category.name} 삭제`}
                              >
                                <Trash2 size={14} aria-hidden /> 삭제
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <ConfirmDialog
        open={dialog?.type === 'delete'}
        title={dialog ? `'${dialog.category.name}' 카테고리를 삭제할까요?` : ''}
        description="사용 중인 기자재가 없어 바로 삭제할 수 있습니다. 삭제한 카테고리는 되돌릴 수 없으며 모든 학급의 선택지에서 사라집니다."
        confirmLabel="삭제"
        tone="danger"
        busy={dialogBusy}
        onConfirm={() => {
          if (dialog?.type === 'delete') void confirmDelete(dialog.category);
        }}
        onCancel={() => setDialog(null)}
      />

      <ConfirmDialog
        open={dialog?.type === 'blocked'}
        title={
          dialog ? `'${dialog.category.name}' 카테고리는 사용 중이라 삭제할 수 없습니다` : ''
        }
        description={
          dialog ? (
            <>
              <p>
                이 카테고리를 사용하는 기자재가 <strong>{dialog.count}개</strong> 있습니다. 삭제
                대신 <strong>비활성</strong>으로 전환하면 기존 자료의 분류는 그대로 유지되고, 학생의
                새 등록 화면에서만 선택할 수 없게 됩니다.
              </p>
              <p className="small muted" style={{ margin: 0 }}>
                기존 자료는 찾기·수정 화면에서 계속 확인할 수 있습니다.
              </p>
            </>
          ) : null
        }
        confirmLabel={dialog?.category.active ? '비활성으로 전환' : '확인'}
        cancelLabel="닫기"
        hideCancel={!dialog?.category.active}
        busy={dialogBusy}
        onConfirm={() => {
          if (dialog?.type === 'blocked') {
            if (dialog.category.active) void confirmDeactivate(dialog.category);
            else setDialog(null);
          }
        }}
        onCancel={() => setDialog(null)}
      />

      <ConfirmDialog
        open={dialog?.type === 'deactivate'}
        title={dialog ? `'${dialog.category.name}' 카테고리를 비활성으로 전환할까요?` : ''}
        description={
          dialog ? (
            <>
              <p>
                이 카테고리를 사용하는 기자재 <strong>{dialog.count}개</strong>는 기존 분류가 그대로
                유지됩니다.
              </p>
              <p>
                비활성 카테고리는 학생의 새 등록 화면에서 선택할 수 없게 됩니다. 언제든 다시 활성으로
                전환할 수 있습니다.
              </p>
            </>
          ) : null
        }
        confirmLabel="비활성으로 전환"
        tone="primary"
        busy={dialogBusy}
        onConfirm={() => {
          if (dialog?.type === 'deactivate') void confirmDeactivate(dialog.category);
        }}
        onCancel={() => setDialog(null)}
      />
    </div>
  );
}
