import type { ReactNode } from 'react';
import { redirect } from 'next/navigation';
import TeacherShell from '@/components/teacher/TeacherShell';
import { getTeacherWorkspace } from '../data';

export const dynamic = 'force-dynamic';

export default async function TeacherWorkspaceLayout({ children }: { children: ReactNode }) {
  const workspace = await getTeacherWorkspace();
  if (!workspace) redirect('/teacher/login');

  return (
    <TeacherShell
      workspace={{
        userEmail: workspace.userEmail,
        lab: workspace.lab,
        classes: workspace.classes,
        currentClassId: workspace.currentClassId,
      }}
    >
      {children}
    </TeacherShell>
  );
}
