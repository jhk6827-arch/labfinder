'use client';

const DIRTY_EVENT = 'teacher-dirty-change';

let dirtyState = false;

export function setTeacherDirty(value: boolean): void {
  if (dirtyState === value) return;
  dirtyState = value;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<boolean>(DIRTY_EVENT, { detail: value }));
  }
}

export function isTeacherDirty(): boolean {
  return dirtyState;
}

export function subscribeTeacherDirty(
  listener: (dirty: boolean) => void,
): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const handler = (event: Event) => {
    listener((event as CustomEvent<boolean>).detail);
  };
  window.addEventListener(DIRTY_EVENT, handler);
  return () => window.removeEventListener(DIRTY_EVENT, handler);
}
