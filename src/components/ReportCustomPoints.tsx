import React, { useRef, useState } from 'react';
import { ChevronDown, ChevronRight, ImagePlus, Loader2, Menu, Pencil, Plus, Table2, Trash2, X } from 'lucide-react';
import { useI18n } from '../i18n';
import { AddOnSet, CustomSection, PhotoCols, TableSize, photoSizeOf } from '../lib/progressReport';
import { uploadPhoto } from '../lib/supabase';
import { useDragReorder } from '../lib/useDragReorder';
import { RichTextarea } from './RichTextarea';

// The points added by hand at the end of a report: each with a title, a text, and if wanted a
// table and photos.

const field = 'w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-300 bg-white';
export const newId = () => Math.random().toString(36).slice(2, 10);

const TableEditor: React.FC<{ rows: string[][]; onChange: (rows: string[][] | undefined) => void }> = ({ rows, onChange }) => {
  const { t } = useI18n();
  const cols = rows[0]?.length || 0;
  const set = (r: number, c: number, v: string) => onChange(rows.map((row, i) => (i === r ? row.map((x, j) => (j === c ? v : x)) : row)));
  const small = 'p-0.5 text-slate-400 hover:text-red-600';
  return (
    <div className="mt-2 rounded-lg border border-slate-200 bg-slate-50 p-2">
      <div className="overflow-x-auto">
        <table className="border-separate border-spacing-1">
          <thead>
            <tr>
              {rows[0].map((_, c) => (
                <th key={c} className="text-center">
                  {cols > 1 && (
                    <button onClick={() => onChange(rows.map(row => row.filter((_, j) => j !== c)))} title={t('Quitar columna')} className={small}>
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </th>
              ))}
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((row, r) => (
              <tr key={r}>
                {row.map((v, c) => (
                  <td key={c}>
                    <input
                      value={v}
                      onChange={e => set(r, c, e.target.value)}
                      placeholder={r === 0 ? t('Título') : ''}
                      className={`w-28 px-1.5 py-1 text-[11px] border border-slate-200 rounded bg-white ${r === 0 ? 'font-semibold' : ''}`}
                    />
                  </td>
                ))}
                <td>
                  {r > 0 && (
                    <button onClick={() => onChange(rows.filter((_, i) => i !== r))} title={t('Quitar fila')} className={small}>
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap gap-3 mt-1 text-[11px]">
        <button onClick={() => onChange([...rows, Array(cols).fill('')])} className="text-blue-700 hover:underline">
          + {t('Fila')}
        </button>
        <button onClick={() => onChange(rows.map(row => [...row, '']))} className="text-blue-700 hover:underline">
          + {t('Columna')}
        </button>
        <button onClick={() => onChange(undefined)} className="ml-auto text-slate-500 hover:text-red-600">
          {t('Quitar tabla')}
        </button>
      </div>
    </div>
  );
};

// How big the table text is and how many photos go in each row (in the report).
const SizeControls: React.FC<{ value: AddOnSet; onChange: (v: Partial<AddOnSet>) => void }> = ({ value, onChange }) => {
  const { t } = useI18n();
  const seg = (on: boolean) =>
    `px-2 py-0.5 text-[11px] border first:rounded-l-md last:rounded-r-md -ml-px first:ml-0 ${on ? 'bg-slate-800 text-white border-slate-800' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'}`;
  const hasTable = !!value.table;
  const hasPhotos = !!value.photos?.length;
  if (!hasTable && !hasPhotos) return null;
  return (
    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1.5 text-[11px] text-slate-500">
      {hasTable && (
        <div className="flex items-center gap-1.5">
          {t('Tamaño de la tabla')}
          <div className="flex">
            {(['Normal', 'Pequeña', 'Muy pequeña'] as const).map((l, i) => (
              <button key={l} onClick={() => onChange({ tableSize: i as TableSize })} className={seg((value.tableSize ?? 0) === i)}>
                {t(l)}
              </button>
            ))}
          </div>
        </div>
      )}
      {hasPhotos && (
        <div className="flex items-center gap-1.5">
          {t('Fotos por fila')}
          <div className="flex">
            {([1, 2, 3] as const).map(n => (
              <button key={n} onClick={() => onChange({ photoCols: n as PhotoCols })} className={seg((value.photoCols ?? 2) === n)}>
                {n}
              </button>
            ))}
          </div>
        </div>
      )}
      {hasPhotos && (
        <label className="flex items-center gap-1.5">
          {t('Tamaño de las fotos')}
          <input
            type="range"
            min={40}
            max={100}
            step={5}
            value={photoSizeOf(value)}
            onChange={e => onChange({ photoSize: Number(e.target.value) })}
            className="w-28 accent-slate-800"
          />
          <span className="w-8 tabular-nums text-slate-700">{photoSizeOf(value)}%</span>
        </label>
      )}
    </div>
  );
};

export const Point: React.FC<{
  c: CustomSection;
  number: string;
  handle: React.HTMLAttributes<HTMLSpanElement>;
  row: Record<string, unknown>;
  active: boolean;
  // Starts on a new page when the point doesn't say.
  newPageDefault?: boolean;
  // The editing fields are shown only when open (missing: always).
  open?: boolean;
  onToggle?: () => void;
  onChange: (c: CustomSection) => void;
  onRemove: () => void;
}> = ({ c, number, handle, row, active, newPageDefault = false, open = true, onToggle, onChange, onRemove }) => {
  const { t } = useI18n();
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(0);
  const latest = useRef(c);
  latest.current = c;
  const addPhotos = async (files: FileList | null) => {
    const list = [...(files || [])];
    if (!list.length) return;
    setUploading(n => n + list.length);
    for (const f of list) {
      try {
        const url = await uploadPhoto(f);
        const cur = latest.current;
        onChange({ ...cur, photos: [...(cur.photos || []), url] });
      } catch (e) {
        console.error(e);
        window.alert(t('No se pudo subir la foto.'));
      }
      setUploading(n => n - 1);
    }
  };
  const btn = 'inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50';
  return (
    <div {...row} className={`px-3 py-3 border-b border-slate-100 transition-colors ${active ? 'bg-blue-50' : 'bg-amber-50/30'}`}>
      <div className={`flex items-center gap-2 ${open ? 'mb-2' : 'mb-1'}`}>
        <span {...handle} title={t('Arrastra para mover')} className="p-1 -m-1 text-slate-400 hover:text-slate-700 select-none">
          <Menu className="w-4 h-4" />
        </span>
        <span className="text-xs font-light text-indigo-500 w-5">{number}</span>
        {open ? (
          <input value={c.title} onChange={e => onChange({ ...c, title: e.target.value })} placeholder={t('Título')} className={`${field} font-semibold`} />
        ) : (
          <span className={`flex-1 text-xs font-medium truncate ${c.title.trim() ? 'text-slate-900' : 'text-slate-400 italic'}`}>{c.title.trim() || t('Sin título')}</span>
        )}
        <button
          onClick={() => window.confirm(t('¿Quitar este punto del informe?')) && onRemove()}
          title={t('Eliminar')}
          className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-md"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>
      {onToggle && (
        <div className={`ml-11 ${open ? 'mb-2' : ''}`}>
          <button onClick={onToggle} className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-700 hover:underline">
            <Pencil className="w-3 h-3" />
            {t('Editar')}
            {open ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
          </button>
        </div>
      )}
      {open && (
      <div className="ml-11">
        <label className="mb-1.5 flex items-center gap-1 text-[11px] text-slate-500">
          <input type="checkbox" checked={c.newPage ?? newPageDefault} onChange={e => onChange({ ...latest.current, newPage: e.target.checked })} />
          {t('Empieza en página nueva')}
        </label>
        <RichTextarea value={c.text} onChange={text => onChange({ ...c, text })} rows={4} placeholder={t('Texto')} />
        {c.table && <TableEditor rows={c.table} onChange={table => onChange({ ...c, table })} />}
        {(c.photos?.length || uploading > 0) && (
          <div className="mt-2 grid grid-cols-3 gap-1.5">
            {(c.photos || []).map((u, i) => (
              <div key={u + i} className="relative aspect-[4/3] rounded-md overflow-hidden bg-slate-100">
                <img src={u} alt="" className="w-full h-full object-cover" />
                <button
                  onClick={() => onChange({ ...c, photos: (c.photos || []).filter((_, j) => j !== i) })}
                  title={t('Quitar foto')}
                  className="absolute top-1 right-1 p-0.5 rounded-full bg-black/60 text-white hover:bg-red-600"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            ))}
            {Array.from({ length: uploading }, (_, i) => (
              <div key={'u' + i} className="aspect-[4/3] rounded-md bg-slate-100 flex items-center justify-center">
                <Loader2 className="w-4 h-4 animate-spin text-slate-400" />
              </div>
            ))}
          </div>
        )}
        <SizeControls value={c} onChange={v => onChange({ ...latest.current, ...v })} />
        <div className="flex flex-wrap gap-2 mt-2">
          {!c.table && (
            <button
              onClick={() =>
                onChange({
                  ...c,
                  table: [
                    ['', '', ''],
                    ['', '', ''],
                  ],
                })
              }
              className={btn}
            >
              <Table2 className="w-3.5 h-3.5" />
              {t('Añadir tabla')}
            </button>
          )}
          <button onClick={() => fileRef.current?.click()} className={btn}>
            <ImagePlus className="w-3.5 h-3.5" />
            {t('Añadir foto')}
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={e => {
              addPhotos(e.target.files);
              e.target.value = '';
            }}
          />
        </div>
      </div>
      )}
    </div>
  );
};

// A table and photos for any section (the same as in the extra points).
export const SectionAddOns: React.FC<{
  value: AddOnSet;
  onChange: (v: AddOnSet) => void;
}> = ({ value, onChange }) => {
  const { t } = useI18n();
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(0);
  const latest = useRef(value);
  latest.current = value;
  const addPhotos = async (files: FileList | null) => {
    const list = [...(files || [])];
    if (!list.length) return;
    setUploading(n => n + list.length);
    for (const f of list) {
      try {
        const url = await uploadPhoto(f);
        const cur = latest.current;
        onChange({ ...cur, photos: [...(cur.photos || []), url] });
      } catch (e) {
        console.error(e);
        window.alert(t('No se pudo subir la foto.'));
      }
      setUploading(n => n - 1);
    }
  };
  const btn = 'inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50 bg-white';
  const photos = value.photos || [];
  return (
    <div>
      {value.table && <TableEditor rows={value.table} onChange={table => onChange({ ...value, table })} />}
      {(photos.length > 0 || uploading > 0) && (
        <div className="mt-2 grid grid-cols-3 gap-1.5">
          {photos.map((u, i) => (
            <div key={u + i} className="relative aspect-[4/3] rounded-md overflow-hidden bg-slate-100">
              <img src={u} alt="" className="w-full h-full object-cover" />
              <button
                onClick={() => onChange({ ...value, photos: photos.filter((_, j) => j !== i) })}
                title={t('Quitar foto')}
                className="absolute top-1 right-1 p-0.5 rounded-full bg-black/60 text-white hover:bg-red-600"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          ))}
          {Array.from({ length: uploading }, (_, i) => (
            <div key={'u' + i} className="aspect-[4/3] rounded-md bg-slate-100 flex items-center justify-center">
              <Loader2 className="w-4 h-4 animate-spin text-slate-400" />
            </div>
          ))}
        </div>
      )}
      <SizeControls value={value} onChange={v => onChange({ ...latest.current, ...v })} />
      <div className="flex flex-wrap gap-2 mt-2">
        {!value.table && (
          <button onClick={() => onChange({ ...value, table: [['', '', ''], ['', '', '']] })} className={btn}>
            <Table2 className="w-3.5 h-3.5" />
            {t('Añadir tabla')}
          </button>
        )}
        <button onClick={() => fileRef.current?.click()} className={btn}>
          <ImagePlus className="w-3.5 h-3.5" />
          {t('Añadir foto')}
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={e => {
            addPhotos(e.target.files);
            e.target.value = '';
          }}
        />
      </div>
    </div>
  );
};

export const ReportCustomPoints: React.FC<{ points: CustomSection[]; firstNumber: number; onChange: (p: CustomSection[]) => void }> = ({ points, firstNumber, onChange }) => {
  const { t } = useI18n();
  // Several photo uploads may finish one after the other: each change applies to the newest list.
  const latest = useRef(points);
  latest.current = points;
  const update = (id: string, c: CustomSection) => onChange(latest.current.map(x => (x.id === id ? c : x)));
  const drag = useDragReorder(points, onChange, 'points');
  return (
    <div className="rounded-xl border border-slate-200 bg-white">
      <div className="px-3 pt-3 pb-2">
        <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">{t('Puntos extra')}</p>
      </div>
      {points.map((c, i) => (
        <Point
          key={c.id}
          c={c}
          number={String(firstNumber + i).padStart(2, '0')}
          handle={drag.handleProps(i)}
          row={drag.rowProps(i)}
          active={drag.dragging === i}
          onChange={x => update(c.id, x)}
          onRemove={() => onChange(points.filter(x => x.id !== c.id))}
        />
      ))}
      <div className="px-3 py-3 border-t border-slate-100">
        <button
          onClick={() => onChange([...points, { id: newId(), title: '', text: '' }])}
          className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-blue-700 border border-dashed border-blue-300 rounded-lg hover:bg-blue-50"
        >
          <Plus className="w-3.5 h-3.5" />
          {t('Añadir punto nuevo')}
        </button>
      </div>
    </div>
  );
};
