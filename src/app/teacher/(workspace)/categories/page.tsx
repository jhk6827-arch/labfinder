import { redirect } from 'next/navigation';
import { getErrorMessage } from '@/components/teacher/error-utils';
import TeacherCategories from '@/components/teacher/TeacherCategories';
import { getTeacherWorkspace, loadCategoryUsage } from '../../data';
import type { CategoryUsage } from '../../types';

export const dynamic = 'force-dynamic';

export default async function TeacherCategoriesPage() {
  const workspace = await getTeacherWorkspace();
  if (!workspace) redirect('/teacher/login');

  let usage: CategoryUsage = {};
  let usageError: string | null = null;
  try {
    usage = await loadCategoryUsage();
  } catch (error) {
    usageError = getErrorMessage(
      error,
      '카테고리 사용 현황을 불러오지 못했습니다. 연결 기자재 수가 0으로 표시될 수 있습니다.',
    );
  }

  return (
    <TeacherCategories
      initialCategories={workspace.categories}
      initialUsage={usage}
      usageError={usageError}
    />
  );
}
