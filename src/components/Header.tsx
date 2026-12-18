import React, { useEffect, useRef, useState } from 'react';
import { RefreshCw, Download, Upload, ListOrdered, Users, Plus, Undo2, History, FileSpreadsheet, ChevronDown, Database, LayoutGrid, FileText } from 'lucide-react';
import { DefectItem, WorkStep } from '../types/inspection';
import { useI18n } from '../i18n';
import { ProfileSheet, levelBadgeClass, initialsOf, ViewAs } from './ProfileSheet';

// The "Cronulla vs Code" spreadsheet kept in sync with the web (google-sheets/sync.gs).
const CVC_SHEET_URL = 'https://docs.google.com/spreadsheets/d/1T46fR5QS6E6vcc568Tc0JjjiIzc6kLebtvtsL2wam9s/edit';

interface HeaderProps {
  items: DefectItem[];
  filteredCount: number;
  totalPhotos: number;
  // Each action is passed only when the person's role allows it (missing = button hidden).
  onNewDefect?: () => void;
  onExportCsv?: () => void;
  // Progress report (Data → Progress report).
  onNewReport?: () => void;
  onOpenImportModal?: () => void;
  onOpenHistoryAllowed?: boolean;
  // Shortcut to the synced sheet (people who manage users).
  showSheetLink?: boolean;
  // The person's role, shown in the badge (e.g. "Project Manager").
  roleLabel?: string;
  // Administrators: sort and renumber all defects.
  onRenumber?: () => void;
  // Administrators signed in with an account: manage the accounts.
  onOpenUsers?: () => void;
  // Who is signed in, shown above their level; `viaPin` while they still use the temporary PIN.
  userName?: string;
  viaPin?: boolean;
  // Signed in with an account: shown in the profile.
  userEmail?: string;
  jobTitle?: string;
  readOnly: boolean;
  isAdmin?: boolean;
  onLogout: () => void;
  onUndo: () => void;
  undoLabel: string | null;
  onOpenHistory: () => void;
  // Administrators: look at the app as another role.
  viewAs?: ViewAs;
  onReload?: () => void;
  reloading?: boolean;
  // Profile counters: show only the defects the person started, took to During, or completed.
  onShowMyWork?: (step: WorkStep) => void;
  // A project other than Cronulla: its name is the title.
  projectName?: string;
  // Several projects visible: back to the list.
  onOpenProjects?: () => void;
  // The notifications bell (missing: not shown).
  bell?: React.ReactNode;
}

export const Header: React.FC<HeaderProps> = ({
  items,
  filteredCount,
  totalPhotos,
  onNewDefect,
  onExportCsv,
  onNewReport,
  onOpenImportModal,
  onOpenHistoryAllowed = false,
  showSheetLink = false,
  roleLabel,
  onRenumber,
  onOpenUsers,
  userName,
  viaPin = false,
  userEmail,
  jobTitle,
  readOnly,
  isAdmin = false,
  onLogout,
  onUndo,
  undoLabel,
  onOpenHistory,
  viewAs,
  onReload,
  reloading = false,
  onShowMyWork,
  projectName,
  onOpenProjects,
  bell,
}) => {
  const { t } = useI18n();
  const [showProfile, setShowProfile] = useState(false);
  const levelLabel = roleLabel ? t(roleLabel) : readOnly ? t('Cliente') : isAdmin ? t('Administrador') : t('Editor');
  // Import CSV, Cronulla vs Code and Export CSV share one dropdown.
  const [dataOpen, setDataOpen] = useState(false);
  const dataRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!dataOpen) return;
    const onDown = (e: MouseEvent | TouchEvent) => {
      if (dataRef.current && !dataRef.current.contains(e.target as Node)) setDataOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('touchstart', onDown);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('touchstart', onDown);
    };
  }, [dataOpen]);
  // History, Undo and Data: the same size; on phones they share the row equally.
  const iconButton =
    'inline-flex items-center justify-center gap-1.5 h-9 px-3 flex-1 sm:flex-none text-xs font-medium text-slate-700 rounded-lg transition-colors whitespace-nowrap';
  const menuItem =
    'w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 rounded-md hover:bg-slate-100 text-start whitespace-nowrap';
  const completedCount = items.filter(i => i.status === 'COMPLETED').length;
  const inProgressCount = items.filter(i => i.status === 'IN PROGRESS').length;
  const beforeCount = items.filter(i => i.status === 'BEFORE').length;
  const percentCompleted = items.length > 0 ? Math.round((completedCount / items.length) * 100) : 0;

  // Profile button: opens the profile sheet, which holds sign out. On phones it sits next to the
  // title, so the actions fit in one row below; from tablets up, at the end of the actions.
  const profileButton = (className: string) => (
    <button
      type="button"
      onClick={() => setShowProfile(true)}
      title={t('Mi perfil')}
      aria-label={t('Mi perfil')}
      className={`items-center gap-2 p-1 pe-2 rounded-xl hover:bg-slate-100 transition-colors text-start shrink-0 ${className}`}
    >
      <div className="w-9 h-9 rounded-full bg-slate-900 text-white flex items-center justify-center font-bold text-xs uppercase shadow-xs">
        {initialsOf(userName || levelLabel)}
      </div>
      <div className="hidden lg:block text-start">
        <div className="text-xs font-semibold text-slate-900 leading-tight whitespace-nowrap max-w-[10rem] truncate">{userName || levelLabel}</div>
        <span className={`inline-block text-[10px] font-semibold px-1.5 rounded border ${levelBadgeClass(readOnly)}`}>
          {levelLabel.toUpperCase()}
          {viaPin && ' · PIN'}
        </span>
      </div>
    </button>
  );

  return (
    <header className="border-b border-slate-200 bg-white sticky top-0 z-30 shadow-xs">
      {/* Top Bar Contract: Brand - Info/Stats - Actions */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        {/* Zone 1: Wordmark Brand Title */}
        <div className="flex items-center gap-3 shrink-0 w-full sm:w-auto">
          <img src="/cpr-logo-circle.png" alt="CPR" className="w-11 h-11 shrink-0" />
          <div className="flex-1 min-w-0">
            <h1 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight leading-tight">
              {projectName || 'Cronulla'} Inspection Gallery
            </h1>
            {onOpenProjects ? (
              <button
                onClick={onOpenProjects}
                className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:text-blue-900"
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                {t('Proyectos')}
              </button>
            ) : (
              <p className="text-xs text-slate-500 font-medium">{t('Control de Defectos & Galería Fotográfica')}</p>
            )}
          </div>
          {profileButton('flex sm:hidden -me-2')}
        </div>

        {/* Zone 2: Progress & Counts — own line below brand + actions so the header never overflows */}
        <div className="hidden md:flex order-last basis-full flex-wrap items-center gap-x-6 gap-y-1 pt-2 border-t border-slate-100 text-xs text-slate-600 whitespace-nowrap">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-slate-900 tabular-nums">{items.length}</span>
            <span>{t('defectos')}</span>
            <span className="text-slate-300">|</span>
            <span className="font-semibold text-slate-900 tabular-nums">{totalPhotos}</span>
            <span>{t('fotografías')}</span>
          </div>

          <div className="flex items-center gap-2">
            <div className="w-24 bg-slate-100 rounded-full h-2 overflow-hidden border border-slate-200">
              <div
                className="bg-emerald-500 h-full transition-all duration-300"
                style={{ width: `${percentCompleted}%` }}
              />
            </div>
            <span className="font-semibold text-emerald-700 tabular-nums">{percentCompleted}%</span>
            <span className="text-slate-500">{t('completado')}</span>
          </div>

          <div className="flex items-center gap-3 text-slate-500">
            <span className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-slate-400" />
              <span className="tabular-nums font-medium">{beforeCount}</span> {t('Antes')}
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-amber-500" />
              <span className="tabular-nums font-medium">{inProgressCount}</span> {t('En Progreso')}
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
              <span className="tabular-nums font-medium">{completedCount}</span> {t('Completado')}
            </span>
            {onReload && (
              <button
                onClick={onReload}
                disabled={reloading}
                title={t('Volver a cargar los datos')}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-50 disabled:opacity-60 transition-colors"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${reloading ? 'animate-spin' : ''}`} />
                {t('Actualizar')}
              </button>
            )}
          </div>
        </div>

        {/* Zone 3: Primary Actions */}
        <div className="flex items-center justify-between sm:justify-end gap-1.5 sm:gap-2 w-full sm:w-auto sm:flex-wrap">
          {bell}

          {!readOnly && (
          <button
            onClick={onUndo}
            disabled={!undoLabel}
            title={undoLabel ? t('Deshacer: {label} (Ctrl/Cmd + Z)', { label: undoLabel }) : t('Nada que deshacer')}
            className={`${iconButton} bg-slate-100 hover:bg-slate-200 disabled:opacity-40 disabled:hover:bg-slate-100 disabled:cursor-not-allowed`}
          >
            <Undo2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{t('Deshacer')}</span>
          </button>
          )}

          {(onOpenHistoryAllowed || onOpenImportModal || onExportCsv || onNewReport || onRenumber || onOpenUsers || showSheetLink) && (
          <div ref={dataRef} className="relative flex-1 sm:flex-none">
            <button
              onClick={() => setDataOpen(o => !o)}
              aria-expanded={dataOpen}
              className={`${iconButton} w-full bg-slate-100 hover:bg-slate-200`}
            >
              <Database className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{t('Datos')}</span>
              <ChevronDown className={`hidden sm:block w-3.5 h-3.5 transition-transform ${dataOpen ? 'rotate-180' : ''}`} />
            </button>

            {dataOpen && (
              <div className="absolute end-0 top-full mt-1.5 z-40 min-w-48 p-1.5 bg-white border border-slate-200 rounded-xl shadow-xl">
                {onOpenImportModal && (
                  <button onClick={() => { setDataOpen(false); onOpenImportModal(); }} className={menuItem}>
                    <Upload className="w-3.5 h-3.5" />
                    {t('Importar')} CSV
                  </button>
                )}

                {/* Shortcut to the synced spreadsheet, on computers only */}
                {showSheetLink && (
                  <a
                    href={CVC_SHEET_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => setDataOpen(false)}
                    title={t('Abrir la planilla Cronulla vs Code')}
                    className={`${menuItem} hidden md:flex text-emerald-800 hover:bg-emerald-50`}
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    Cronulla vs Code
                  </a>
                )}

                {onRenumber && (
                  <button onClick={() => { setDataOpen(false); onRenumber(); }} className={menuItem}>
                    <ListOrdered className="w-3.5 h-3.5" />
                    {t('Ordenar y renumerar')}
                  </button>
                )}

                {onOpenUsers && (
                  <button onClick={() => { setDataOpen(false); onOpenUsers(); }} className={menuItem}>
                    <Users className="w-3.5 h-3.5" />
                    {t('Usuarios')}
                  </button>
                )}

                {onOpenHistoryAllowed && (
                  <button onClick={() => { setDataOpen(false); onOpenHistory(); }} title={t('Historial de cambios')} className={menuItem}>
                    <History className="w-3.5 h-3.5" />
                    {t('Historial')}
                  </button>
                )}

                {onExportCsv && (
                  <button onClick={() => { setDataOpen(false); onExportCsv(); }} className={menuItem}>
                    <Download className="w-3.5 h-3.5" />
                    {t('Exportar')} CSV
                  </button>
                )}

                {onNewReport && (
                  <button onClick={() => { setDataOpen(false); onNewReport(); }} className={menuItem}>
                    <FileText className="w-3.5 h-3.5" />
                    {t('Informe de avance')}
                  </button>
                )}
              </div>
            )}
          </div>
          )}

          {onNewDefect && (
          <button
            onClick={onNewDefect}
            className="inline-flex items-center justify-center gap-1.5 h-9 px-3.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg shadow-xs transition-colors whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>{t('Nuevo Defecto')}</span>
          </button>
          )}

          {profileButton('hidden sm:flex')}

        </div>
      </div>
      {showProfile && (
        <ProfileSheet
          name={userName || ''}
          roleLabel={levelLabel}
          email={userEmail}
          jobTitle={jobTitle}
          viaPin={viaPin}
          readOnly={readOnly}
          items={items}
          onClose={() => setShowProfile(false)}
          onLogout={onLogout}
          onShowMyWork={onShowMyWork}
          viewAs={viewAs}
        />
      )}
    </header>
  );
};
