import { redirect } from 'next/navigation';
import LayoutEditor from '@/components/teacher/LayoutEditor';
import { getErrorMessage } from '@/components/teacher/error-utils';
import { getTeacherWorkspace, loadLocationUsage } from '../../data';
import type { LocationUsage } from '../../types';

export const dynamic = 'force-dynamic';

export default async function TeacherLayoutEditorPage() {
  const workspace = await getTeacherWorkspace();
  if (!workspace) redirect('/teacher/login');

  let usage: LocationUsage = {};
  let usageError: string | null = null;
  try {
    usage = await loadLocationUsage(workspace.lab.id);
  } catch (error) {
    usageError = getErrorMessage(
      error,
      '위치별 기자재 연결 현황을 불러오지 못했습니다. 연결된 기자재 수가 0으로 표시될 수 있습니다.',
    );
  }

  return (
    <LayoutEditor
      lab={workspace.lab}
      initialLocations={workspace.locations}
      initialUsage={usage}
      currentClassId={workspace.currentClassId}
      usageError={usageError}
    />
  );
}
