import { redirect } from 'next/navigation';
import TeacherDashboard from '@/components/teacher/TeacherDashboard';
import { getErrorMessage } from '@/components/teacher/error-utils';
import { loadDashboardDataForClass, getTeacherWorkspace } from '../data';
import type { DashboardData } from '../types';

export const dynamic = 'force-dynamic';

export default async function TeacherDashboardPage() {
  const workspace = await getTeacherWorkspace();
  if (!workspace) redirect('/teacher/login');

  let data: DashboardData | null = null;
  let dataError: string | null = null;

  if (workspace.currentClassId) {
    try {
      data = await loadDashboardDataForClass(workspace.currentClassId);
    } catch (error) {
      dataError = getErrorMessage(
        error,
        '대시보드 자료를 불러오지 못했습니다. 화면을 새로고침한 뒤 다시 시도해주세요.',
      );
    }
  }

  return (
    <TeacherDashboard
      workspace={{
        lab: workspace.lab,
        classes: workspace.classes,
        categories: workspace.categories,
        locations: workspace.locations,
        currentClassId: workspace.currentClassId,
      }}
      data={data}
      dataError={dataError}
    />
  );
}
