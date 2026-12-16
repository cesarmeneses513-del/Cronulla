import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ImagePlus, Loader2, Trash2, X } from 'lucide-react';
import { useI18n } from '../i18n';
import { DEFAULT_PROJECT, Project, deleteProject, fetchProjectStats, fetchProjectStages, updateProject, updateSiteCover } from '../lib/projects';
import { GridStage, expandList, normalStage } from '../lib/projectGrid';
import { uploadPhoto } from '../lib/supabase';
import { thumbUrl, fallbackTo } from '../lib/thumb';

// Administrators: a project's name, address, cover, its site's photo, whether the team edits it,
// and for each stage its facade reference drawing (FCRS) and grid (drops and levels).
// Pictures are uploaded like defect photos; saving is immediate.
export const ProjectEditor: React.FC<{ project: Project; onClose: () => void; onChanged: () => void }> = ({
  project,
  onClose,
  onChanged,
}) => {
  const { t } = useI18n();
  const [name, setName] = useState(project.name);
  const [address, setAddress] = useState(project.address);
  const [cover, setCover] = useState(project.cover_url);
  const [siteCover, setSiteCover] = useState(project.site_cover_url || '');
  const [images, setImages] = useState<Record<string, string>>(project.stage_images || {});
  const [stages, setStages] = useState<string[] | null>(null);
  const [newStage, setNewStage] = useState('');
  const [editable, setEditable] = useState(!!project.editable);
  // Defects in the project: only an empty project can be deleted.
  const [defectCount, setDefectCount] = useState<number | null>(null);
  useEffect(() => {
    fetchProjectStats([project.id]).then(r => setDefectCount(r[project.id]?.total ?? null));
  }, [project.id]);
  const remove = () => {
    const typed = window.prompt(t('Para borrar el proyecto escribe su nombre: {name}', { name: project.name }));
    if (typed === null) return;
    if (typed.trim().toLowerCase() !== project.name.trim().toLowerCase()) {
      window.alert(t('El nombre no coincide: no se borró nada.'));
      return;
    }
    run('delete', async () => {
      await deleteProject(project.id);
      onClose();
    });
  };
  const [grid, setGrid] = useState<GridStage[]>(Array.isArray(project.grid) ? project.grid : []);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    fetchProjectStages(project.id)
      .then(list =>
        setStages(
          [...new Set([...(project.grid || []).map(g => normalStage(g.stage)), ...list, ...Object.keys(project.stage_images || {})])]
        )
      )
      .catch(e => setError(String(e?.message || e)));
  }, [project]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const run = async (key: string, task: () => Promise<void>) => {
    setBusy(key);
    setError('');
    try {
      await task();
      onChanged();
    } catch (e) {
      const text = String((e as Error)?.message || e);
      setError(
        /grid/.test(text)
          ? t('Primero hay que ejecutar supabase/projects-grid.sql en Supabase.')
          : /stage_images|site_cover_url/.test(text)
          ? t('Primero hay que ejecutar supabase/projects-media.sql en Supabase.')
          : text
      );
    } finally {
      setBusy(null);
    }
  };

  const saveText = () =>
    run('text', async () => {
      await updateProject(project.id, { name: name.trim() || project.name, address: address.trim() });
    });
  const setCoverFile = (file: File) =>
    run('cover', async () => {
      const url = await uploadPhoto(file);
      await updateProject(project.id, { cover_url: url });
      setCover(url);
    });
  const setSiteFile = (file: File) =>
    run('site', async () => {
      const url = await uploadPhoto(file);
      await updateSiteCover(project.site!, url);
      setSiteCover(url);
    });
  const setStageFile = (stage: string, file: File) =>
    run(`stage:${stage}`, async () => {
      const url = await uploadPhoto(file);
      const next = { ...images, [stage]: url };
      await updateProject(project.id, { stage_images: next });
      setImages(next);
    });
  const removeStage = (stage: string) =>
    run(`stage:${stage}`, async () => {
      const next = { ...images };
      delete next[stage];
      await updateProject(project.id, { stage_images: next });
      setImages(next);
    });

  const toggleEditable = () =>
    run('editable', async () => {
      await updateProject(project.id, { editable: !editable });
      setEditable(!editable);
    });
  // The grid row of a stage (empty when the stage isn't in the grid).
  const gridOf = (stage: string) => grid.find(g => normalStage(g.stage) === stage);
  const setGridField = (stage: string, key: 'drops' | 'levels', value: string) =>
    setGrid(g => (gridOf(stage) ? g.map(x => (normalStage(x.stage) === stage ? { ...x, [key]: value } : x)) : [...g, { stage, drops: '', levels: '', [key]: value }]));
  const saveGrid = (next = grid) =>
    run('grid', async () => {
      await updateProject(project.id, { grid: next });
    });
  const removeFromGrid = (stage: string) => {
    const next = grid.filter(g => normalStage(g.stage) !== stage);
    setGrid(next);
    saveGrid(next);
  };

  const field = 'w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm focus:outline-hidden focus:border-blue-700';
  const label = 'text-xs font-semibold text-slate-700';

  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-slate-900/60 backdrop-blur-xs" onClick={onClose}>
      <div
        className="w-full sm:max-w-2xl max-h-[92vh] overflow-y-auto bg-white rounded-t-2xl sm:rounded-2xl p-5 sm:p-6 shadow-2xl space-y-5"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900">{t('Editar proyecto')}</h2>
            <p className="text-xs text-slate-500">{t('Los cambios se guardan al momento y los ve todo el que tenga acceso.')}</p>
          </div>
          <button onClick={onClose} className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg hover:bg-slate-100" aria-label={t('Cerrar')}>
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && <p className="text-xs text-rose-600">{error}</p>}

        <div className="grid sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <label className={label}>{t('Nombre')}</label>
            <input value={name} onChange={e => setName(e.target.value)} onBlur={saveText} className={field} />
          </div>
          <div className="space-y-1">
            <label className={label}>{t('Dirección')}</label>
            <input value={address} onChange={e => setAddress(e.target.value)} onBlur={saveText} className={field} />
          </div>
        </div>

        <label className="flex items-start gap-3 p-3 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer">
          <input type="checkbox" checked={editable} onChange={toggleEditable} disabled={busy === 'editable'} className="mt-0.5 w-4 h-4" />
          <span>
            <span className="block text-sm font-semibold text-slate-900">{t('El equipo trabaja en este proyecto')}</span>
            <span className="block text-[11px] text-slate-500">
              {t('Las personas asignadas (Datos → Usuarios → Edificios) pueden crear defectos y subir fotos. Si no, es solo de consulta.')}
            </span>
          </span>
        </label>

        <div className={`grid gap-3 ${project.site ? 'sm:grid-cols-2' : ''}`}>
          <Picture label={t('Foto de portada')} url={cover} busy={busy === 'cover'} onFile={setCoverFile} />
          {project.site && (
            <Picture label={t('Foto del sitio ({site})', { site: project.site })} url={siteCover} busy={busy === 'site'} onFile={setSiteFile} />
          )}
        </div>

        <div className="space-y-2">
          <div>
            <h3 className={label}>{t('Stages: FCRS y grilla')}</h3>
            <p className="text-[11px] text-slate-500">
              {t('El FCRS aparece como primera miniatura en los defectos de ese Stage. Drops y niveles son las opciones al crear un defecto: escribe rangos como 1-6 o G, 1-12, R (vacío = se escribe a mano).')}
            </p>
          </div>
          {!stages ? (
            <Loader2 className="w-4 h-4 animate-spin text-slate-400" />
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {stages.map(stage => (
                <div key={stage || '_none'} className="space-y-1">
                  <Picture
                    label={stage || t('Sin Stage')}
                    url={images[stage] || ''}
                    busy={busy === `stage:${stage}`}
                    onFile={file => setStageFile(stage, file)}
                    small
                  />
                  {images[stage] && (
                    <button onClick={() => removeStage(stage)} className="inline-flex items-center gap-1 text-[11px] text-rose-600 hover:text-rose-700">
                      <Trash2 className="w-3 h-3" />
                      {t('Quitar')}
                    </button>
                  )}
                  {stage && (
                    <div className="grid grid-cols-2 gap-1.5 pt-1">
                      <label className="text-[10px] font-semibold text-slate-500">
                        {t('Drops')}
                        <input
                          value={gridOf(stage)?.drops || ''}
                          onChange={e => setGridField(stage, 'drops', e.target.value)}
                          onBlur={() => saveGrid()}
                          placeholder="1-6"
                          className="w-full px-2 py-1 border border-slate-300 rounded-md text-xs font-mono"
                        />
                      </label>
                      <label className="text-[10px] font-semibold text-slate-500">
                        {t('Niveles')}
                        <input
                          value={gridOf(stage)?.levels || ''}
                          onChange={e => setGridField(stage, 'levels', e.target.value)}
                          onBlur={() => saveGrid()}
                          placeholder="G, 1-5"
                          className="w-full px-2 py-1 border border-slate-300 rounded-md text-xs font-mono"
                        />
                      </label>
                      {gridOf(stage) && (
                        <p className="col-span-2 text-[10px] text-slate-400 flex justify-between gap-2">
                          <span className="truncate">
                            {expandList(gridOf(stage)!.drops).length} drops · {expandList(gridOf(stage)!.levels).length} {t('niveles')}
                          </span>
                          <button type="button" onClick={() => removeFromGrid(stage)} className="text-rose-500 hover:text-rose-700 shrink-0">
                            {t('Quitar de la grilla')}
                          </button>
                        </p>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
          <div className="flex gap-2">
            <input
              value={newStage}
              onChange={e => setNewStage(e.target.value)}
              placeholder={t('Nuevo Stage (p. ej. STAGE 1 o NORTH)')}
              className={`${field} max-w-xs`}
            />
            <button
              type="button"
              onClick={() => {
                const s = normalStage(newStage);
                if (s && stages && !stages.includes(s)) setStages([...stages, s]);
                // A stage added here is part of the grid (the stages offered when creating a defect).
                if (s && !gridOf(s)) {
                  const next = [...grid, { stage: s, drops: '', levels: '' }];
                  setGrid(next);
                  saveGrid(next);
                }
                setNewStage('');
              }}
              className="px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
            >
              {t('Añadir')}
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-100">
          {project.id !== DEFAULT_PROJECT ? (
            defectCount === 0 ? (
              <button
                onClick={remove}
                disabled={busy === 'delete'}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-rose-600 border border-rose-200 hover:bg-rose-50 rounded-lg disabled:opacity-50"
              >
                {busy === 'delete' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                {t('Borrar proyecto')}
              </button>
            ) : (
              <p className="text-[11px] text-slate-400">
                {defectCount === null ? '' : t('Tiene {n} defectos: solo se pueden borrar proyectos vacíos.', { n: defectCount })}
              </p>
            )
          ) : (
            <span />
          )}
          <button onClick={onClose} className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg">
            {t('Listo')}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};

// A picture with "upload / change" (one file, any image).
const Picture: React.FC<{ label: string; url: string; busy: boolean; onFile: (f: File) => void; small?: boolean }> = ({
  label,
  url,
  busy,
  onFile,
  small = false,
}) => {
  const { t } = useI18n();
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="space-y-1">
      <div className="text-xs font-semibold text-slate-700 truncate">{label}</div>
      <button
        type="button"
        onClick={() => input.current?.click()}
        disabled={busy}
        className={`relative w-full ${small ? 'aspect-[4/3]' : 'aspect-[16/9]'} rounded-xl border border-dashed border-slate-300 bg-slate-50 hover:bg-slate-100 overflow-hidden flex items-center justify-center`}
      >
        {url && <img src={thumbUrl(url, 480)} onError={fallbackTo(url)} alt="" referrerPolicy="no-referrer" className="absolute inset-0 w-full h-full object-cover" />}
        <span className={`relative inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold ${url ? 'bg-white/90 text-slate-800' : 'text-slate-500'}`}>
          {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ImagePlus className="w-3.5 h-3.5" />}
          {url ? t('Cambiar') : t('Subir')}
        </span>
      </button>
      <input
        ref={input}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={e => {
          const f = e.target.files?.[0];
          if (f) onFile(f);
          e.target.value = '';
        }}
      />
    </div>
  );
};
