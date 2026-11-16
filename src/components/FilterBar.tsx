import React, { useState } from 'react';
import { Search, X, SlidersHorizontal, LayoutGrid, Rows3, Grid3X3, Table2, Check } from 'lucide-react';
import { DefectItem, FilterState } from '../types/inspection';
import { canonicalPerson } from '../lib/people';
import { missingMeasure, useDefectTypes } from '../lib/defectTypes';
import { useI18n, STATUS_LABEL, URGENCY_LABEL } from '../i18n';

export type ViewMode = 'rows' | 'photos' | 'matrix' | 'table';

interface FilterBarProps {
  items: DefectItem[];
  filters: FilterState;
  onFilterChange: (newFilters: FilterState) => void;
  viewMode: ViewMode;
  onViewModeChange: (mode: ViewMode) => void;
  filteredCount: number;
  readOnly?: boolean;
}

export const FilterBar: React.FC<FilterBarProps> = ({
  items,
  filters,
  onFilterChange,
  viewMode,
  onViewModeChange,
  filteredCount,
  readOnly = false,
}) => {
  const { t } = useI18n();
  const [showAdvanced, setShowAdvanced] = useState(false);

  const activeFilterCount =
    (filters.searchQuery ? 1 : 0) +
    filters.orientations.length +
    filters.defects.length +
    filters.urgencies.length +
    filters.statuses.length +
    filters.drops.length +
    filters.levels.length +
    filters.technicians.length +
    (filters.hasPhotosOnly ? 1 : 0) +
    (filters.noPhotosOnly ? 1 : 0) +
    (filters.noMeasuresOnly ? 1 : 0) +
    (filters.clientCommentOnly ? 1 : 0) +
    (filters.myWork ? 1 : 0);

  const clearAllFilters = () => {
    onFilterChange({
      searchQuery: '',
      orientations: [],
      defects: [],
      urgencies: [],
      statuses: [],
      drops: [],
      levels: [],
      technicians: [],
      hasPhotosOnly: false,
      noPhotosOnly: false,
      clientCommentOnly: false,
    });
  };


  return (
    <div className="bg-white border-b border-slate-200">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3.5 space-y-3">
        {/* Main Row: Search + Quick Category Chips + View Mode Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Search Box */}
          <div className="relative flex-1 min-w-[240px] max-w-md">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
            <input
              type="text"
              placeholder={t('Buscar por defecto, drop, piso, técnico, nota...')}
              value={filters.searchQuery}
              onChange={e => onFilterChange({ ...filters, searchQuery: e.target.value })}
              className="w-full pl-9 pr-8 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:outline-hidden focus:border-slate-400 focus:bg-white transition-colors"
            />
            {filters.searchQuery && (
              <button
                onClick={() => onFilterChange({ ...filters, searchQuery: '' })}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 text-slate-400 hover:text-slate-600 rounded"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* View Mode Switcher */}
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200">
            <button
              onClick={() => onViewModeChange('rows')}
              title={t('Vista de Filas & Inspección')}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                viewMode === 'rows'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Rows3 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{t('Filas')}</span>
            </button>

            <button
              onClick={() => onViewModeChange('photos')}
              title={t('Mosaico de Todas las Fotografías')}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                viewMode === 'photos'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{t('Mosaico')}</span>
            </button>

            <button
              onClick={() => onViewModeChange('matrix')}
              title={t('Elevación Fachada (Drop vs Piso)')}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                viewMode === 'matrix'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Grid3X3 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{t('Elevación')}</span>
            </button>

            <button
              onClick={() => onViewModeChange('table')}
              title={t('Vista Tabla')}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                viewMode === 'table'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Table2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{t('Tabla')}</span>
            </button>
          </div>

          {/* Toggle Advanced Filters & Reset */}
          <div className="flex items-center gap-2">
            <button
              onClick={() => setShowAdvanced(!showAdvanced)}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border rounded-lg transition-colors ${
                showAdvanced || activeFilterCount > 0
                  ? 'border-slate-900 bg-slate-900 text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>{t('Filtros')}</span>
              {activeFilterCount > 0 && (
                <span className="ml-1 px-1.5 py-0.2 bg-amber-400 text-slate-950 font-bold rounded-full text-[10px]">
                  {activeFilterCount}
                </span>
              )}
            </button>

            {activeFilterCount > 0 && (
              <button
                onClick={clearAllFilters}
                className="text-xs text-rose-600 hover:text-rose-700 font-medium px-2 py-1 transition-colors"
              >
                {t('Limpiar todo')}
              </button>
            )}
          </div>
        </div>

        {/* Filters panel: Stage, Defect, Drop & Level, Status, Photos, Technician, Urgency */}
        {showAdvanced && (
          <div className="pt-3 border-t border-slate-100">
            <FilterPanel items={items} filters={filters} onFilterChange={onFilterChange} />
          </div>
        )}

        {/* From the profile: only this person's started / During / completed defects */}
        {filters.myWork && (
          <button
            onClick={() => onFilterChange({ ...filters, myWork: null })}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-slate-900 bg-slate-900 text-white text-xs font-medium"
          >
            {t(
              filters.myWork.step === 'start'
                ? 'Iniciados por {name}'
                : filters.myWork.step === 'during'
                ? 'En progreso por {name}'
                : 'Completados por {name}',
              { name: filters.myWork.person }
            )}
            <X className="w-3.5 h-3.5" />
          </button>
        )}

        {/* Count Indicator */}
        <div className="flex items-center justify-between text-xs text-slate-500 pt-0.5">
          <div>
            {t('Mostrando {n} de {total} registros de inspección', { n: filteredCount, total: items.length })}
          </div>
          {!readOnly && (
            <div className="hidden sm:block text-[11px] text-slate-400">
              {t('Arrastra las fotos entre filas o casillas para reordenar o cambiar de defecto')}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

// The filter options (Stage, Defect type, Drop & Level, Status, Photos, Last modified by, Urgency).
// Used in the filters panel and in the export dialog; `compact` for narrow places.
export const FilterPanel: React.FC<{
  items: DefectItem[];
  filters: FilterState;
  onFilterChange: (next: FilterState) => void;
  compact?: boolean;
}> = ({ items, filters, onFilterChange, compact = false }) => {
  const { t } = useI18n();
  const { types } = useDefectTypes();
  // Extract unique values
  const uniqueStages = Array.from(new Set(items.map(i => i.orientation).filter(Boolean))).sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true })
  );
  // Like the elevation view: once a stage is chosen, the other filters offer (and count) only that
  // stage's defects. Values already selected stay listed so they can be turned off.
  const stageItems =
    filters.orientations.length > 0 ? items.filter(i => filters.orientations.includes(i.orientation)) : items;
  const withSelected = (values: string[], selected: string[]) => Array.from(new Set([...values, ...selected]));
  const uniqueDefects = withSelected(stageItems.map(i => i.defect).filter(Boolean), filters.defects).sort();
  const uniqueDrops = withSelected(stageItems.map(i => i.drop).filter(Boolean), filters.drops).sort((a, b) => Number(a) - Number(b));
  const uniqueLevels = withSelected(stageItems.map(i => i.level).filter(Boolean), filters.levels).sort((a, b) => {
    if (a === 'G') return -1;
    if (b === 'G') return 1;
    if (a === 'R') return 1;
    if (b === 'R') return -1;
    return Number(a) - Number(b);
  });
  const uniqueTechnicians = withSelected(
    stageItems.map(i => canonicalPerson(i.modifiedBy || '')).filter(Boolean),
    filters.technicians
  ).sort();

  const toggleFilterItem = (category: keyof FilterState, value: string) => {
    const list = (filters[category] as string[]) || [];
    const next = list.includes(value) ? list.filter(v => v !== value) : [...list, value];
    onFilterChange({
      ...filters,
      [category]: next,
    });
  };

  return (
    <div className="space-y-4 text-xs">
      {/* Stage (larger buttons, as before) */}
      {uniqueStages.length > 0 && (
        <div className="space-y-1.5">
          <label className="font-semibold text-slate-700 block">{t('Stage')}</label>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => onFilterChange({ ...filters, orientations: [] })}
              className={`flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border transition-all ${
                filters.orientations.length === 0
                  ? 'border-slate-900 bg-slate-900 text-white shadow-xs'
                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              }`}
            >
              <span>{t('Todos')}</span>
              <span className={`text-[10px] tabular-nums ${filters.orientations.length === 0 ? 'text-slate-300' : 'text-slate-500'}`}>
                ({items.length})
              </span>
            </button>
            {uniqueStages.map(stg => {
              const isSelected = filters.orientations.includes(stg);
              const count = items.filter(i => i.orientation === stg).length;
              return (
                <button
                  key={stg}
                  onClick={() => toggleFilterItem('orientations', stg)}
                  className={`flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border transition-all ${
                    isSelected
                      ? 'border-slate-900 bg-slate-900 text-white shadow-xs'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {isSelected && <Check className="w-3 h-3" />}
                  <span>{stg}</span>
                  <span className={`text-[10px] tabular-nums ${isSelected ? 'text-slate-300' : 'text-slate-500'}`}>
                    ({count})
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className={`grid grid-cols-1 gap-4 ${compact ? 'sm:grid-cols-2' : 'md:grid-cols-3'}`}>
      {/* Defect Type */}
      <div className="space-y-1.5">
        <label className="font-semibold text-slate-700 block">{t('Tipo de Defecto')}</label>
        <div className="flex flex-wrap gap-1">
          {uniqueDefects.slice(0, 12).map(df => {
            const isSelected = filters.defects.includes(df);
            const count = stageItems.filter(i => i.defect === df).length;
            return (
              <button
                key={df}
                onClick={() => toggleFilterItem('defects', df)}
                className={`px-2 py-0.5 rounded text-[11px] border transition-colors truncate max-w-[160px] ${
                  isSelected
                    ? 'bg-slate-800 text-white border-slate-800 font-medium'
                    : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300'
                }`}
                title={df}
              >
                {df} ({count})
              </button>
            );
          })}
        </div>
      </div>

      {/* Drop & Level */}
      <div className="space-y-1.5">
        <label className="font-semibold text-slate-700 block">{t('Línea (Drop) & Nivel')}</label>
        <div className="space-y-2">
          <div className="flex flex-wrap gap-1 items-center">
            <span className="text-[10px] text-slate-400 font-bold mr-1">{t('Drop:')}</span>
            {uniqueDrops.map(dr => {
              const isSelected = filters.drops.includes(dr);
              return (
                <button
                  key={dr}
                  onClick={() => toggleFilterItem('drops', dr)}
                  className={`w-6 h-6 flex items-center justify-center rounded text-[10px] border transition-colors ${
                    isSelected
                      ? 'bg-slate-900 text-white border-slate-900 font-bold'
                      : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
                  }`}
                >
                  {dr}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap gap-1 items-center">
            <span className="text-[10px] text-slate-400 font-bold mr-1">{t('Piso:')}</span>
            {uniqueLevels.map(lv => {
              const isSelected = filters.levels.includes(lv);
              return (
                <button
                  key={lv}
                  onClick={() => toggleFilterItem('levels', lv)}
                  className={`min-w-6 h-6 px-1 flex items-center justify-center rounded text-[10px] border transition-colors ${
                    isSelected
                      ? 'bg-slate-900 text-white border-slate-900 font-bold'
                      : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
                  }`}
                >
                  {lv}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Status: the three on one line */}
      <div className="space-y-1.5">
        <label className="font-semibold text-slate-700 block">{t('Estado')}</label>
        <div className="flex flex-wrap gap-1">
          {(['BEFORE', 'IN PROGRESS', 'COMPLETED'] as const).map(st => {
            const isSelected = filters.statuses.includes(st);
            const count = stageItems.filter(i => i.status === st).length;
            return (
              <button
                key={st}
                onClick={() => toggleFilterItem('statuses', st)}
                className={`px-2 py-0.5 rounded text-[11px] border transition-colors whitespace-nowrap ${
                  isSelected
                    ? 'bg-slate-800 text-white border-slate-800 font-medium'
                    : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300'
                }`}
              >
                {t(STATUS_LABEL[st])} ({count})
              </button>
            );
          })}
        </div>

        {/* Photos: defects that don't have any photo yet */}
        <label className="font-semibold text-slate-700 block pt-2">{t('Fotos')}</label>
        <div className="flex flex-wrap gap-1 pr-1">
          <button
            onClick={() => onFilterChange({ ...filters, noPhotosOnly: !filters.noPhotosOnly })}
            className={`px-2 py-0.5 rounded text-[11px] border transition-colors whitespace-nowrap ${
              filters.noPhotosOnly
                ? 'bg-slate-800 text-white border-slate-800 font-medium'
                : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300'
            }`}
          >
            {t('Sin fotos')} ({stageItems.filter(i => i.photos.length === 0).length})
          </button>
        </div>

        {/* Measurements: defects without the one their type needs */}
        <label className="font-semibold text-slate-700 block pt-2">{t('Medidas')}</label>
        <div className="flex flex-wrap gap-1 pr-1">
          <button
            onClick={() => onFilterChange({ ...filters, noMeasuresOnly: !filters.noMeasuresOnly })}
            className={`px-2 py-0.5 rounded text-[11px] border transition-colors whitespace-nowrap ${
              filters.noMeasuresOnly
                ? 'bg-slate-800 text-white border-slate-800 font-medium'
                : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300'
            }`}
          >
            {t('Sin medidas')} ({stageItems.filter(i => missingMeasure(i, types)).length})
          </button>
        </div>

        {/* Client comments: defects the client has commented on */}
        <label className="font-semibold text-slate-700 block pt-2">{t('Comentario del cliente')}</label>
        <div className="flex flex-wrap gap-1 pr-1">
          <button
            onClick={() => onFilterChange({ ...filters, clientCommentOnly: !filters.clientCommentOnly })}
            className={`px-2 py-0.5 rounded text-[11px] border transition-colors whitespace-nowrap ${
              filters.clientCommentOnly
                ? 'bg-sky-700 text-white border-sky-700 font-medium'
                : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300'
            }`}
          >
            {t('Con comentario del cliente')} ({stageItems.filter(i => i.clientComment?.trim()).length})
          </button>
        </div>
      </div>

      {/* Technicians */}
      <div className="space-y-1.5">
        <label className="font-semibold text-slate-700 block">{t('Última modificación por')}</label>
        <div className="flex flex-wrap gap-1">
          {uniqueTechnicians.map(tc => {
            const isSelected = filters.technicians.includes(tc);
            return (
              <button
                key={tc}
                onClick={() => toggleFilterItem('technicians', tc)}
                className={`px-2 py-0.5 rounded text-[11px] border transition-colors ${
                  isSelected
                    ? 'bg-slate-800 text-white border-slate-800 font-medium'
                    : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300'
                }`}
              >
                {tc}
              </button>
            );
          })}
        </div>
      </div>
      {/* Urgency (last, small) */}
      <div className="space-y-1.5">
        <label className="font-semibold text-slate-700 block">{t('Urgencia')}</label>
        <div className="flex flex-wrap gap-1 pr-1">
          {(['HIGH', 'MEDIUM', 'LOW'] as const).map(ug => {
            const isSelected = filters.urgencies.includes(ug);
            const count = stageItems.filter(i => i.urgency === ug).length;
            return (
              <button
                key={ug}
                onClick={() => toggleFilterItem('urgencies', ug)}
                className={`px-2 py-0.5 rounded text-[11px] border transition-colors whitespace-nowrap ${
                  isSelected
                    ? 'bg-slate-800 text-white border-slate-800 font-medium'
                    : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300'
                }`}
              >
                {t(URGENCY_LABEL[ug])} ({count})
              </button>
            );
          })}
        </div>
      </div>
      </div>
    </div>
  );
};
