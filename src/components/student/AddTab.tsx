'use client';

import { useEffect, useState } from 'react';
import { ArrowLeft, MapPin } from 'lucide-react';
import type { SaveIntent } from '@/app/student/types';
import type {
  Category,
  Equipment,
  Lab,
  LabLocation,
  StudentIdentity,
  UUID,
} from '@/lib/types';
import styles from './AddTab.module.css';
import { EquipmentForm } from './EquipmentForm';
import { LocationPicker } from './LocationPicker';

type SaveComplete = {
  name: string;
  locationPath: string;
  intent: SaveIntent;
  mode: 'create' | 'edit';
  equipmentId: string;
};

type AddTabProps = {
  identity: StudentIdentity;
  lab: Lab;
  locations: LabLocation[];
  categories: Category[];
  equipment: Equipment[];
  editing: Equipment | null;
  onSaveComplete: (result: SaveComplete) => void;
  onCancelEdit: () => void;
  onDirtyChange: (dirty: boolean) => void;
};

export function AddTab({
  identity,
  lab,
  locations,
  categories,
  equipment,
  editing,
  onSaveComplete,
  onCancelEdit,
  onDirtyChange,
}: AddTabProps) {
  const [view, setView] = useState<'location' | 'form'>(editing ? 'form' : 'location');
  const [formLocationId, setFormLocationId] = useState<UUID | null>(
    editing?.location_id ?? null,
  );
  const [pickerLocationId, setPickerLocationId] = useState<UUID | null>(
    editing?.location_id ?? null,
  );
  const [createKey, setCreateKey] = useState(0);

  useEffect(() => {
    if (!editing) return;
    setFormLocationId(editing.location_id);
    setPickerLocationId(editing.location_id);
    setView('form');
  }, [editing]);

  function handleSaveComplete(result: SaveComplete) {
    if (result.mode === 'create') {
      setCreateKey((current) => current + 1);
    }
    onSaveComplete(result);
  }

  function startAtSelectedLocation() {
    if (!pickerLocationId) return;
    setFormLocationId(pickerLocationId);
    setView('form');
  }

  function returnToForm() {
    if (!formLocationId) return;
    setPickerLocationId(formLocationId);
    setView('form');
  }

  return (
    <div className="stack">
      <div className="section-head">
        <div>
          <h1>{editing ? '내 기자재 수정' : '기자재 추가'}</h1>
          <p>
            {editing
              ? '잘못 적은 내용을 고치고 사진과 카테고리를 다시 확인하세요.'
              : '사진을 찍고 이름과 위치를 남기면 우리 반 기자재 지도가 완성됩니다.'}
          </p>
        </div>
      </div>

      {view === 'location' ? (
        <>
          {formLocationId ? (
            <div className={styles.returnBar}>
              <span>
                <MapPin size={17} aria-hidden="true" /> 작성 중인 내용은 그대로
                유지됩니다.
              </span>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={returnToForm}
              >
                <ArrowLeft size={16} aria-hidden="true" /> 현재 위치 등록으로 돌아가기
              </button>
            </div>
          ) : null}
          <LocationPicker
            lab={lab}
            locations={locations}
            equipment={equipment}
            selectedLocationId={pickerLocationId}
            onSelectLocation={setPickerLocationId}
            onStart={startAtSelectedLocation}
          />
        </>
      ) : null}

      {formLocationId ? (
        <div hidden={view !== 'form'}>
          <EquipmentForm
            key={editing ? `edit-${editing.id}` : `new-${createKey}`}
            identity={identity}
            categories={categories}
            locations={locations}
            locationId={formLocationId}
            editing={editing}
            onSaveComplete={handleSaveComplete}
            onCancelEdit={onCancelEdit}
            onChangeLocation={() => {
              setPickerLocationId(formLocationId);
              setView('location');
            }}
            onDirtyChange={onDirtyChange}
          />
        </div>
      ) : null}
    </div>
  );
}