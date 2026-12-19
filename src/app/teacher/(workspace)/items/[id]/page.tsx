import { notFound, redirect } from 'next/navigation';
import EquipmentEditor from '@/components/teacher/EquipmentEditor';
import { getTeacherWorkspace, loadEquipmentEditorData } from '../../../data';

export const dynamic = 'force-dynamic';

export default async function TeacherEquipmentPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const workspace = await getTeacherWorkspace();
  if (!workspace) redirect('/teacher/login');

  let data = null;
  try {
    data = await loadEquipmentEditorData(id);
  } catch {
    data = null;
  }
  if (!data) notFound();

  return (
    <EquipmentEditor
      data={data}
      lab={workspace.lab}
      locations={workspace.locations}
      categories={workspace.categories}
    />
  );
}
