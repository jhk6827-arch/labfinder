'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { getErrorMessage } from '@/components/student/error-utils';
import { createClient } from '@/lib/supabase/server';
import type { ActionResult, EquipmentDraft, UUID } from '@/lib/types';
import {
  getServerStudentContext,
  loadStudentWorkspace,
  type StudentServerContext,
} from './data';
import type {
  DeleteEquipmentResult,
  SaveEquipmentResult,
  StudentWorkspace,
} from './types';

function cleanList(values: string[]): string[] {
  return [
    ...new Set(
      values
        .map((value) => value.trim())
        .filter(Boolean)
        .slice(0, 20),
    ),
  ];
}

async function requireWritableContext(): Promise<
  | { ok: true; context: StudentServerContext }
  | { ok: false; error: string }
> {
  const context = await getServerStudentContext();
  if (!context) {
    return {
      ok: false,
      error: '로그인 세션이 만료되었습니다. 학급 코드부터 다시 입력해주세요.',
    };
  }
  if (context.classArchived) {
    return {
      ok: false,
      error: '보관된 학급은 읽기 전용입니다. 새 학급 코드를 받아 다시 접속해주세요.',
    };
  }
  return { ok: true, context };
}

export async function loadStudentWorkspaceAction(): Promise<
  ActionResult<StudentWorkspace>
> {
  const context = await getServerStudentContext();
  if (!context) {
    return {
      ok: false,
      error: '로그인 세션이 만료되었습니다. 학급 코드부터 다시 입력해주세요.',
    };
  }
  return loadStudentWorkspace(context);
}

export async function saveEquipmentAction(
  draft: EquipmentDraft,
): Promise<ActionResult<SaveEquipmentResult>> {
  const required = await requireWritableContext();
  if (!required.ok) return required;

  const { context } = required;
  if (draft.classId !== context.identity.classId) {
    return { ok: false, error: '현재 접속한 학급에는 저장할 수 없습니다.' };
  }

  const name = draft.name.trim();
  const photoPaths = draft.photoPaths.filter(Boolean);
  const categoryIds = [...new Set(draft.categoryIds.filter(Boolean))];

  if (!name) {
    return { ok: false, error: '기자재 명칭을 입력해주세요.' };
  }
  if (!draft.locationId) {
    return { ok: false, error: '기자재를 발견한 위치를 선택해주세요.' };
  }
  if (!categoryIds.length) {
    return { ok: false, error: '카테고리를 하나 이상 선택해주세요.' };
  }
  if (!photoPaths.length || photoPaths.length > 5) {
    return { ok: false, error: '대표 사진을 포함해 사진을 1~5장 선택해주세요.' };
  }
  if (
    !Number.isInteger(draft.representativeIndex) ||
    draft.representativeIndex < 0 ||
    draft.representativeIndex >= photoPaths.length
  ) {
    return { ok: false, error: '대표 사진을 다시 지정해주세요.' };
  }
  if (photoPaths.some((path) => !path.startsWith(`${draft.classId}/`))) {
    return { ok: false, error: '사진 경로가 현재 학급과 일치하지 않습니다.' };
  }

  try {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc('save_equipment', {
      p_equipment_id: draft.id ?? null,
      p_class_id: draft.classId,
      p_location_id: draft.locationId,
      p_name: name,
      p_description: draft.description.trim(),
      p_experiment_topic: draft.experimentTopic.trim(),
      p_category_ids: categoryIds,
      p_aliases: cleanList(draft.aliases),
      p_tags: cleanList(draft.tags),
      p_photo_paths: photoPaths,
      p_representative_index: draft.representativeIndex,
      p_safety_note: draft.safetyNote ?? null,
    });

    if (error) {
      return {
        ok: false,
        error: getErrorMessage(
          error,
          '기자재를 저장하지 못했습니다. 입력과 사진은 유지됩니다. 다시 시도해주세요.',
          {
            LF403: '본인이 등록한 단독 자료만 수정할 수 있습니다.',
            LF404: '기자재 또는 학급 정보를 찾을 수 없습니다. 화면을 새로고침해주세요.',
            LF422:
              '필수 항목과 사진을 확인해주세요. 위치나 카테고리가 바뀌었을 수 있습니다.',
          },
        ),
      };
    }

    if (!data) {
      return {
        ok: false,
        error: '저장 결과를 확인하지 못했습니다. 같은 사진으로 다시 시도해주세요.',
      };
    }

    revalidatePath('/student');
    return { ok: true, data: { equipmentId: String(data) } };
  } catch (error) {
    return {
      ok: false,
      error: getErrorMessage(
        error,
        '기자재를 저장하지 못했습니다. 입력과 사진은 유지됩니다. 네트워크를 확인하고 다시 시도해주세요.',
      ),
    };
  }
}

export async function deleteEquipmentAction(
  equipmentId: UUID,
): Promise<ActionResult<DeleteEquipmentResult>> {
  const required = await requireWritableContext();
  if (!required.ok) return required;

  const { identity } = required.context;

  try {
    const supabase = await createClient();
    const { data: equipment, error: findError } = await supabase
      .from('equipment')
      .select('id,class_id,author_student_id,is_merged,is_hidden')
      .eq('id', equipmentId)
      .eq('class_id', identity.classId)
      .maybeSingle();

    if (findError) {
      return {
        ok: false,
        error: '삭제할 기자재 정보를 확인하지 못했습니다. 다시 시도해주세요.',
      };
    }

    if (
      !equipment ||
      equipment.author_student_id !== identity.studentId ||
      equipment.is_merged ||
      equipment.is_hidden
    ) {
      return {
        ok: false,
        error: '본인이 등록한 단독 자료만 삭제할 수 있습니다.',
      };
    }

    const { error } = await supabase.rpc('delete_equipment', {
      p_equipment_id: equipmentId,
    });

    if (error) {
      return {
        ok: false,
        error: getErrorMessage(
          error,
          '기자재를 삭제하지 못했습니다. 잠시 후 다시 시도해주세요.',
          {
            LF403: '본인이 등록한 단독 자료만 삭제할 수 있습니다.',
            LF404: '이미 삭제되었거나 찾을 수 없는 기자재입니다.',
          },
        ),
      };
    }

    revalidatePath('/student');
    return { ok: true, data: { equipmentId } };
  } catch (error) {
    return {
      ok: false,
      error: getErrorMessage(
        error,
        '기자재를 삭제하지 못했습니다. 네트워크를 확인하고 다시 시도해주세요.',
      ),
    };
  }
}

export async function signOutStudentAction(): Promise<void> {
  const supabase = await createClient();
  await supabase.auth.signOut();
  revalidatePath('/student');
  redirect('/join');
}