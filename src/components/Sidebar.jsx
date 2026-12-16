import React, { useState, useEffect } from 'react';
import { Search, ChevronRight, ChevronLeft, Users, X, AlertTriangle, Lock } from 'lucide-react';
import { isPatientAssignedToDoctor } from '../utils/doctorHelpers';
import { evaluateHighPainSafetyLock } from '../utils/painAnalytics';

function HighlightText({ text, query }) {
  if (!query || !query.trim()) return <>{text}</>;
  const parts = String(text || '').split(
    new RegExp(`(${query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi')
  );
  return (
    <>
      {parts.map((part, index) =>
        part.toLowerCase() === query.toLowerCase() ? (
          <mark key={index} className="bg-amber-200 text-amber-900 font-semibold px-0.5 rounded">
            {part}
          </mark>
        ) : (
          part
        )
      )}
    </>
  );
}

function getPatientUnreadCount(patient, unreadCounts = {}) {
  return Math.max(0, Number(unreadCounts?.[patient?.id] || 0));
}

export default function Sidebar({
  patients = [],
  selectedPatientId,
  onSelectPatient,
  currentDoctor = null,
  unreadCounts = {},
}) {
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [restrictedNotice, setRestrictedNotice] = useState('');

  useEffect(() => {
    if (!restrictedNotice) return undefined;
    const t = setTimeout(() => setRestrictedNotice(''), 3500);
    return () => clearTimeout(t);
  }, [restrictedNotice]);

  const safePatients = Array.isArray(patients) ? patients.filter(Boolean) : [];
  const assignedPatients = currentDoctor
    ? safePatients.filter((patient) => isPatientAssignedToDoctor(patient, currentDoctor))
    : safePatients;
  const otherPatients = currentDoctor
    ? safePatients.filter((patient) => !isPatientAssignedToDoctor(patient, currentDoctor))
    : [];

  const matchesQuery = (patient) => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return true;
    return (
      (patient.name || '').toLowerCase().includes(q) ||
      (patient.condition || patient.problem || '').toLowerCase().includes(q) ||
      (patient.assignedDoctor || '').toLowerCase().includes(q)
    );
  };

  const filteredPatients = assignedPatients.filter(matchesQuery);
  const filteredOtherPatients = otherPatients.filter(matchesQuery);

  const handleRestrictedClick = (patient) => {
    const owner = patient?.assignedDoctor
      ? String(patient.assignedDoctor).split(',')[0].trim()
      : 'another clinician';
    setRestrictedNotice(
      `Access restricted: ${patient?.name || 'This patient'} is assigned to ${owner}.`
    );
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Escape') {
      setSearchQuery('');
    } else if (e.key === 'Enter' && filteredPatients.length > 0) {
      onSelectPatient(filteredPatients[0].id);
    }
  };

  if (isCollapsed) {
    return (
      <aside className="w-16 bg-white/75 backdrop-blur-2xl border-r border-sky-900/10 h-full flex flex-col items-center py-4 z-20 shrink-0 transition-all">
        <button
          type="button"
          onClick={() => setIsCollapsed(false)}
          className="w-10 h-10 bg-white hover:bg-sky-50 text-slate-600 hover:text-sky-700 rounded-xl flex items-center justify-center transition-colors border border-slate-200 shadow-2xs mb-4 cursor-pointer"
          title="Expand Assigned Patients"
          aria-label="Expand Assigned Patients"
        >
          <ChevronRight size={18} />
        </button>

        <div className="flex-1 w-full overflow-y-auto scrollbar-none flex flex-col items-center space-y-2.5 px-2">
          {assignedPatients.map((pt) => {
            const isSelected = selectedPatientId === pt.id;
            const initials = pt.name?.split(' ').map((n) => n[0]).join('').slice(0, 2) || 'PT';
            const painLock = evaluateHighPainSafetyLock({
              painLogs: pt?.painLogs ?? [],
              activeVideos: pt?.activeVideos ?? [],
              notifications: pt?.notifications ?? [],
            });
            const statusDotClass =
              pt.isActive === false || pt.status === 'deactivated'
                ? 'bg-slate-400'
                : painLock.isPaused
                  ? 'bg-rose-600 animate-pulse'
                  : 'bg-emerald-500';
            const unreadCount = isSelected ? 0 : getPatientUnreadCount(pt, unreadCounts);

            return (
              <button
                key={pt.id}
                type="button"
                onClick={() => onSelectPatient(pt.id)}
                className={`relative w-10 h-10 rounded-xl flex items-center justify-center font-extrabold text-xs transition-all cursor-pointer ${
                  isSelected
                    ? 'bg-gradient-to-br from-sky-500 to-blue-600 text-white shadow-md ring-2 ring-sky-400/40'
                    : 'bg-white/90 text-slate-700 hover:bg-sky-50 hover:text-sky-700 border border-slate-200/80'
                }`}
                title={`${pt.name} • ${pt.condition || pt.problem || 'Rehab'}`}
              >
                <span>{initials}</span>
                <span className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-white ${statusDotClass}`} />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-rose-500 text-white text-[9px] font-black flex items-center justify-center border border-white">
                    {unreadCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </aside>
    );
  }

  return (
    <aside className="w-[260px] bg-white/75 backdrop-blur-2xl border-r border-sky-900/10 h-full flex flex-col z-20 shrink-0 font-sans">
      {/* Clean Header & Search Filter */}
      <div className="p-4 border-b border-sky-900/10 space-y-3 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <h2 className="text-xs font-black uppercase tracking-wider text-slate-800 truncate">
              Assigned Patients
            </h2>
            <span className="text-[10px] px-2 py-0.5 rounded-full font-extrabold bg-sky-100 text-sky-800 border border-sky-200/80 shrink-0">
              {assignedPatients.length}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setIsCollapsed(true)}
            className="w-7 h-7 shrink-0 bg-white/90 hover:bg-sky-50 border border-slate-200/80 rounded-lg flex items-center justify-center text-slate-500 hover:text-sky-700 transition-colors cursor-pointer"
            title="Collapse Sidebar"
            aria-label="Collapse Sidebar"
          >
            <ChevronLeft size={15} />
          </button>
        </div>

        <div className="relative group">
          <Search
            className={`pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 transition-colors ${
              searchQuery ? 'text-sky-600' : 'text-slate-400 group-focus-within:text-sky-600'
            }`}
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Search patients..."
            aria-label="Search patients"
            className="w-full pl-9 pr-8 py-2 bg-white/90 border border-slate-200/90 rounded-xl text-xs text-slate-900 focus:outline-none focus:bg-white focus:ring-2 focus:ring-sky-500/20 focus:border-sky-500 transition-all placeholder:text-slate-400"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 w-4 h-4 rounded-full bg-slate-200 hover:bg-slate-300 text-slate-600 flex items-center justify-center transition-colors cursor-pointer"
              title="Clear search"
            >
              <X size={10} />
            </button>
          )}
        </div>
      </div>

      {/* Assigned & Hospital Directory Patients List */}
      <div className="flex-1 overflow-y-auto scrollbar-thin p-3 space-y-3">
        {restrictedNotice && (
          <div
            role="status"
            className="px-2.5 py-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-[11px] font-semibold flex items-start gap-2 shadow-2xs"
          >
            <Lock size={12} className="shrink-0 mt-0.5 text-amber-600" />
            <span className="leading-snug">{restrictedNotice}</span>
          </div>
        )}

        {filteredPatients.length === 0 && filteredOtherPatients.length === 0 ? (
          <div className="py-10 px-4 text-center">
            <div className="w-11 h-11 rounded-2xl bg-sky-50 text-sky-500 border border-sky-100 flex items-center justify-center mx-auto mb-3">
              <Users size={20} />
            </div>
            <p className="text-xs font-bold text-slate-800">
              {safePatients.length === 0 ? 'No patients registered yet' : 'No matching patients'}
            </p>
            <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
              {safePatients.length === 0
                ? 'Registered hospital patients will appear here once added.'
                : `No patient matched "${searchQuery}".`}
            </p>
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="mt-3 px-3 py-1.5 bg-sky-50 hover:bg-sky-100 text-sky-700 rounded-lg text-xs font-bold transition-colors cursor-pointer"
              >
                Clear Filter
              </button>
            )}
          </div>
        ) : (
          <>
            {filteredPatients.length === 0 && !searchQuery && (
              <div className="px-3 py-3 rounded-xl bg-sky-50/70 border border-sky-100 text-center">
                <p className="text-[11px] font-bold text-slate-700">0 patients assigned to you</p>
                <p className="text-[10px] text-slate-500 mt-0.5">
                  Patients assigned by Hospital Admin appear below when active.
                </p>
              </div>
            )}

            {filteredPatients.length > 0 && (
              <ul className="space-y-2">
            {filteredPatients.map((patient) => {
              const isSelected = selectedPatientId === patient.id;
              const painLock = evaluateHighPainSafetyLock({
                painLogs: patient?.painLogs ?? [],
                activeVideos: patient?.activeVideos ?? [],
                notifications: patient?.notifications ?? [],
              });
              const hasHighPainLock = Boolean(painLock?.isPaused);
              const isInactive = patient.isActive === false || patient.status === 'deactivated';
              const statusDotClass = isInactive
                ? 'bg-slate-400'
                : hasHighPainLock
                  ? 'bg-rose-600 animate-pulse'
                  : 'bg-emerald-500';
              const unreadCount = isSelected ? 0 : getPatientUnreadCount(patient, unreadCounts);
              const initials =
                patient.name?.split(' ').map((n) => n[0]).join('').slice(0, 2) || 'PT';

              return (
                <li key={patient.id}>
                  <button
                    type="button"
                    onClick={() => onSelectPatient(patient.id)}
                    className={`w-full text-left p-3 rounded-2xl transition-all duration-200 flex items-center justify-between gap-2.5 cursor-pointer ${
                      isSelected
                        ? 'bg-white shadow-[0_10px_24px_-6px_rgba(14,116,144,0.16)] border border-sky-300 ring-2 ring-sky-500/15'
                        : hasHighPainLock
                          ? 'bg-rose-50/75 hover:bg-rose-50 border border-rose-200/90'
                          : 'bg-white/55 hover:bg-white/95 border border-white/90 hover:border-sky-200/80'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <div className="relative shrink-0">
                        <div
                          className={`w-9 h-9 rounded-xl flex items-center justify-center font-extrabold text-xs ${
                            isSelected
                              ? 'bg-gradient-to-br from-sky-500 to-blue-600 text-white shadow-xs'
                              : hasHighPainLock
                                ? 'bg-rose-100 text-rose-800 border border-rose-200'
                                : 'bg-sky-50 text-sky-800 border border-sky-200/70'
                          }`}
                        >
                          {initials}
                        </div>
                        <span
                          className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-white ${statusDotClass}`}
                          title={
                            isInactive
                              ? 'Inactive patient'
                              : hasHighPainLock
                                ? `High Pain Alert (${painLock.latestLevel}/10) — Needs Lighter Plan`
                                : 'Active patient'
                          }
                        />
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <p className={`text-xs font-extrabold truncate ${isSelected ? 'text-sky-950' : 'text-slate-900'}`}>
                            <HighlightText text={patient.name} query={searchQuery} />
                          </p>
                        </div>
                        <p className="text-[11px] text-slate-500 truncate mt-0.5">
                          <HighlightText text={patient.problem || patient.condition || 'Upper-Body Rehab'} query={searchQuery} />
                        </p>
                        {hasHighPainLock && (
                          <span className="mt-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-rose-100 text-rose-800 border border-rose-200 text-[9.5px] font-black leading-tight max-w-full truncate">
                            <AlertTriangle size={9} className="shrink-0 text-rose-600" />
                            <span className="truncate">
                              High Pain Alert ({painLock.latestLevel}/10) — Needs Lighter Plan
                            </span>
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {hasHighPainLock && (
                        <span
                          className="w-5 h-5 rounded-full bg-rose-100 text-rose-700 border border-rose-200 flex items-center justify-center"
                          title={`High Pain Alert (${painLock.latestLevel}/10)`}
                        >
                          <AlertTriangle size={11} />
                        </span>
                      )}
                      {unreadCount > 0 && (
                        <span
                          className="min-w-[20px] h-5 px-1.5 rounded-full bg-sky-600 text-white text-[10px] font-black flex items-center justify-center shadow-2xs"
                          title={`${unreadCount} unread message(s)`}
                        >
                          {unreadCount}
                        </span>
                      )}
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
            )}

            {filteredOtherPatients.length > 0 && (
              <div className="pt-2 border-t border-slate-200/80 space-y-2">
                <div className="flex items-center justify-between px-1">
                  <span className="text-[10px] font-black uppercase tracking-wider text-slate-500">
                    All Hospital Patients ({filteredOtherPatients.length})
                  </span>
                  <span className="inline-flex items-center gap-1 text-[9.5px] font-bold text-slate-400">
                    <Lock size={9} />
                    <span>Restricted</span>
                  </span>
                </div>
                <ul className="space-y-1.5">
                  {filteredOtherPatients.map((patient) => {
                    const initials =
                      patient.name?.split(' ').map((n) => n[0]).join('').slice(0, 2) || 'PT';
                    const assignedDocLabel = patient.assignedDoctor
                      ? String(patient.assignedDoctor).split(',')[0].trim()
                      : 'Unassigned';

                    return (
                      <li key={patient.id}>
                        <button
                          type="button"
                          onClick={() => handleRestrictedClick(patient)}
                          aria-disabled="true"
                          title={`Access restricted — assigned to ${assignedDocLabel}`}
                          className="w-full text-left p-2.5 rounded-xl bg-slate-50/85 hover:bg-slate-100/80 border border-slate-200/75 opacity-75 hover:opacity-90 transition-all flex items-center justify-between gap-2 cursor-not-allowed"
                        >
                          <div className="flex items-center gap-2.5 min-w-0 flex-1">
                            <div className="w-8 h-8 rounded-lg bg-slate-200/80 text-slate-600 flex items-center justify-center font-bold text-[11px] shrink-0">
                              {initials}
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-bold text-slate-700 truncate">
                                <HighlightText text={patient.name} query={searchQuery} />
                              </p>
                              <p className="text-[10px] text-slate-500 truncate">
                                <HighlightText
                                  text={patient.problem || patient.condition || 'Upper-Body Rehab'}
                                  query={searchQuery}
                                />
                              </p>
                              <p className="text-[9.5px] font-semibold text-slate-400 truncate mt-0.5">
                                {assignedDocLabel}
                              </p>
                            </div>
                          </div>
                          <span
                            className="w-6 h-6 rounded-lg bg-slate-200/70 text-slate-500 flex items-center justify-center shrink-0"
                            aria-label="Locked patient"
                          >
                            <Lock size={11} />
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </>
        )}
      </div>
    </aside>
  );
}
