import React, { useState } from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from 'recharts';
import ChatInterface from './ChatInterface';
import VideoAssignment from './VideoAssignment';
import MedicalReportModal from './MedicalReportModal';
import PlanOfVideosModal from './PlanOfVideosModal';
import {
  Activity,
  HeartPulse,
  FileCheck,
  MessageSquare,
  Dumbbell,
  Stethoscope,
  Lock,
  ShieldAlert,
  Users,
  Flame,
  CalendarCheck,
  UserCog,
  Columns,
  TrendingUp,
  CheckCircle2,
  Clock,
} from 'lucide-react';
import { isPatientAssignedToDoctor } from '../utils/doctorHelpers';
import { computePatientAnalytics } from '../utils/workoutAnalytics';
import {
  evaluateHighPainSafetyLock,
  formatPainTimestamp,
  getStoredDoctorNotifications,
  saveStoredDoctorNotifications,
} from '../utils/painAnalytics';
import { markNotificationRead } from '../api/client';

function AnalyticsTooltip({ active, payload }) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload;
  if (!point) return null;
  return (
    <div className="bg-white/95 backdrop-blur-md rounded-2xl border border-sky-200/80 shadow-xl px-3.5 py-2.5 text-xs space-y-1">
      <p className="font-black text-slate-900">{point.displayLabel}</p>
      <p className="text-sky-700 font-bold">Completion Score: {point.score}%</p>
      <p className="text-slate-600">
        {point.sessionsCount} session(s) &bull; {point.repsCompleted} reps &bull; {point.completedExercises} unique exercise(s)
      </p>
    </div>
  );
}

export default function PatientWorkspace({
  patient,
  patients = [],
  videoLibrary = null,
  onSendMessage,
  onAssignVideo,
  onUpdatePatient,
  targetedNotification = null,
  onClearTargetedNotification = null,
  currentDoctor = null,
  onOpenDoctorProfile = null,
}) {
  // 'split' (Side-by-Side Chat + Video Plan) | 'plan' | 'chat' | 'analytics'
  const [workspaceMode, setWorkspaceMode] = useState('split');
  const [analyticsMetric, setAnalyticsMetric] = useState('score'); // 'score' | 'sessionsCount'
  const [isReportModalOpen, setIsReportModalOpen] = useState(false);
  const [isPlanModalOpen, setIsPlanModalOpen] = useState(false);
  const [selectedPlanModalVideo, setSelectedPlanModalVideo] = useState(null);
  const [prevNotif, setPrevNotif] = useState(targetedNotification);
  const [painPauseClearedAt, setPainPauseClearedAt] = useState(null);
  const [clearingPainPause, setClearingPainPause] = useState(false);

  // Auto-switch workspace tab when clicking a notification action (chat or plan)
  if (targetedNotification !== prevNotif) {
    setPrevNotif(targetedNotification);
    if (targetedNotification) {
      const targetTab = targetedNotification.workspaceTab;
      if (targetTab === 'plan' || targetTab === 'chat' || targetTab === 'analytics' || targetTab === 'split') {
        setWorkspaceMode(targetTab);
      } else {
        setWorkspaceMode('chat');
      }
    }
  }

  const handleOpenPlanModal = (videoOrMsg) => {
    setSelectedPlanModalVideo(videoOrMsg);
    setIsPlanModalOpen(true);
  };

  if (!patient) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center bg-transparent relative h-full p-8 text-center font-sans">
        <div className="bg-white/80 backdrop-blur-xl rounded-3xl border border-white/95 shadow-sm p-8 max-w-md w-full flex flex-col items-center">
          <div className="w-16 h-16 rounded-2xl bg-sky-50 text-sky-600 flex items-center justify-center mb-4 border border-sky-200 shadow-xs">
            <Users size={30} />
          </div>
          <h2 className="text-base sm:text-lg font-black text-slate-900">No Patient Selected</h2>
          <p className="text-xs text-slate-500 mt-1.5 leading-relaxed">
            Select an assigned patient from the left sidebar to open their side-by-side chat &amp; care plan studio or consistency analytics.
          </p>
        </div>
      </div>
    );
  }

  const isAssigned = isPatientAssignedToDoctor(patient, currentDoctor);

  if (!isAssigned) {
    return (
      <div className="flex-1 flex flex-col h-full bg-transparent relative overflow-hidden font-sans">
        <div className="bg-white/80 backdrop-blur-xl px-6 py-4 border-b border-sky-900/10 flex items-center justify-between shrink-0 z-20">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center font-extrabold text-xs border border-slate-200 shrink-0">
              {patient.name?.split(' ').map((n) => n[0]).join('').slice(0, 2) || 'PT'}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="text-base font-extrabold text-slate-900 truncate tracking-tight">
                  {patient.name}
                </h1>
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200 shrink-0">
                  <Lock size={10} className="text-amber-600" />
                  Restricted Access
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1.5">
                <Stethoscope size={11} className="text-sky-600 shrink-0" />
                <span>
                  Attending Clinician:{' '}
                  <strong className="text-slate-800 font-semibold">
                    {patient.assignedDoctor || 'Another Attending Physician'}
                  </strong>
                </span>
              </p>
            </div>
          </div>
        </div>

        <div className="flex-1 flex flex-col items-center justify-center p-6 text-center z-10">
          <div className="max-w-md w-full bg-white/90 backdrop-blur-xl rounded-3xl p-8 border border-amber-200/80 shadow-lg flex flex-col items-center">
            <div className="w-16 h-16 rounded-2xl bg-amber-50 border border-amber-200 text-amber-600 flex items-center justify-center mb-4">
              <ShieldAlert size={32} />
            </div>
            <h2 className="text-base sm:text-lg font-black text-slate-900">
              Clinical Records Restricted
            </h2>
            <p className="text-xs text-slate-600 mt-2 leading-relaxed">
              Only the attending clinician (<strong className="text-slate-900">{patient.assignedDoctor || 'Assigned Doctor'}</strong>) may review charts, allocate videos, or chat with <strong className="text-slate-900">{patient.name}</strong>.
            </p>
          </div>
        </div>
      </div>
    );
  }

  const patientInitials = patient.name?.split(' ').map((n) => n[0]).join('').slice(0, 2) || 'PT';
  const patientAnalytics = computePatientAnalytics(patient);
  const weeklyGraph = Array.isArray(patientAnalytics.weeklyGraph) ? patientAnalytics.weeklyGraph : [];
  const activeExercises = Array.isArray(patient.activeVideos) ? patient.activeVideos : [];

  const painSafetyLock = evaluateHighPainSafetyLock({
    painLogs: patient?.painLogs ?? [],
    activeVideos: activeExercises,
    notifications: patient?.notifications ?? [],
    clearedAtOverride: painPauseClearedAt,
  });

  const handleClearPainPause = async () => {
    if (!patient?.id || clearingPainPause) return;
    setClearingPainPause(true);
    const nowIso = new Date().toISOString();
    setPainPauseClearedAt(nowIso);
    try {
      const painNotifs = (patient?.notifications || []).filter(
        (n) => n && (n.type === 'pain' || n.type === 'alert') && n.isUnread !== false
      );
      await Promise.all(painNotifs.map((n) => markNotificationRead(n.id).catch(() => null)));
      const stored = getStoredDoctorNotifications();
      saveStoredDoctorNotifications(
        stored.map((n) =>
          n.patientId === patient.id && (n.type === 'pain' || n.type === 'alert')
            ? { ...n, isUnread: false, isRead: true }
            : n
        )
      );
      if (onUpdatePatient) {
        onUpdatePatient((prev) =>
          prev && prev.id === patient.id
            ? {
                ...prev,
                notifications: (prev.notifications || []).map((n) =>
                  n.type === 'pain' || n.type === 'alert'
                    ? { ...n, isUnread: false, isRead: true }
                    : n
                ),
              }
            : prev
        );
      }
    } finally {
      setClearingPainPause(false);
    }
  };

  const workspaceTabs = [
    {
      id: 'split',
      label: 'Side-by-Side',
      icon: Columns,
    },
    {
      id: 'plan',
      label: 'Care Plan',
      badge: activeExercises.length,
      icon: Dumbbell,
    },
    {
      id: 'chat',
      label: 'Patient Chat',
      badge: patient.messages?.length || 0,
      icon: MessageSquare,
    },
    {
      id: 'analytics',
      label: 'Consistency & Analytics',
      icon: TrendingUp,
    },
  ];

  return (
    <div className="flex-1 flex flex-col h-full bg-transparent relative overflow-hidden font-sans min-w-0">
      {/* Spacious Clinical Header + Clean View Switcher (No Pain Tab in Nav) */}
      <div className="bg-white/80 backdrop-blur-2xl px-6 py-4 border-b border-sky-900/10 flex flex-col xl:flex-row xl:items-center justify-between gap-4 shrink-0 z-20">
        {/* Patient Snapshot */}
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="relative shrink-0">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-sky-500 to-blue-600 text-white flex items-center justify-center font-extrabold text-sm shadow-sm">
              {patientInitials}
            </div>
            <span className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full bg-emerald-500 border-2 border-white" />
          </div>

          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-base font-black text-slate-900 truncate tracking-tight">
                {patient.name}
              </h1>
              <span className="text-[10px] font-mono text-slate-500 font-bold bg-slate-100/90 px-2 py-0.5 rounded-md border border-slate-200/70">
                #{patient.id}
              </span>
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-sky-50 text-sky-800 border border-sky-200/80 truncate max-w-[220px]">
                <HeartPulse size={11} className="text-sky-600 shrink-0" />
                <span className="truncate">{patient.problem || patient.condition || 'Upper-Body Rehab'}</span>
              </span>
            </div>

            <div className="flex items-center gap-2.5 mt-1 text-[11px] text-slate-500 flex-wrap">
              <span className={`font-semibold ${patientAnalytics.consistencyPct === 0 ? 'text-rose-700' : 'text-slate-700'}`}>
                {patientAnalytics.consistencyPct}% Consistency
              </span>
              <span className="text-slate-300">&bull;</span>
              <span className={`font-semibold ${patientAnalytics.streak === 0 ? 'text-rose-700' : 'text-orange-700'}`}>
                {patientAnalytics.streak}d Streak
              </span>
              <span className="text-slate-300">&bull;</span>
              <span className="font-semibold text-slate-600">
                {patientAnalytics.totalSessions} Sessions
              </span>
              {painSafetyLock.isPaused && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black bg-rose-600 text-white shadow-xs">
                  <ShieldAlert size={11} />
                  <span>High Pain Alert ({painSafetyLock.latestLevel}/10) — Needs Lighter Plan</span>
                </span>
              )}
              {(patientAnalytics.consistencyPct === 0 || patientAnalytics.streak === 0) && (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-50 text-rose-700 border border-rose-200">
                  Needs Action
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Right Controls: Side-by-Side, Care Plan, Chat, Consistency & Analytics */}
        <div className="flex items-center gap-2.5 flex-wrap shrink-0">
          {patient.medicalReport && (
            <button
              type="button"
              onClick={() => setIsReportModalOpen(true)}
              className="flex items-center gap-1.5 px-3 py-2 bg-white/90 hover:bg-sky-50 text-sky-800 border border-sky-200/90 rounded-xl text-xs font-bold shadow-2xs transition-all cursor-pointer"
              title={`Review intake report: ${patient.medicalReport.fileName || 'Intake Findings'}`}
            >
              <FileCheck size={14} className="text-sky-600" />
              <span>Intake</span>
            </button>
          )}

          {onOpenDoctorProfile && (
            <button
              type="button"
              onClick={() => onOpenDoctorProfile(currentDoctor)}
              className="flex items-center gap-1.5 px-3 py-2 bg-white/90 hover:bg-slate-50 text-slate-700 border border-slate-200/90 rounded-xl text-xs font-bold shadow-2xs transition-all cursor-pointer"
              title="Open Clinician Profile & Settings"
            >
              <UserCog size={14} className="text-sky-600" />
              <span className="hidden 2xl:inline">Clinician Profile</span>
            </button>
          )}

          <div
            role="tablist"
            aria-label="Patient Workspace Mode"
            className="flex items-center bg-slate-100/90 p-1 rounded-2xl border border-slate-200/80 text-xs font-bold overflow-x-auto max-w-full"
          >
            {workspaceTabs.map((tab) => {
              const Icon = tab.icon;
              const isActive = workspaceMode === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setWorkspaceMode(tab.id)}
                  className={`flex items-center gap-1.5 px-3 py-2 rounded-xl transition-all cursor-pointer whitespace-nowrap ${
                    isActive
                      ? 'bg-gradient-to-r from-sky-600 to-blue-600 text-white shadow-sm'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                  }`}
                >
                  <Icon size={14} className="shrink-0" />
                  <span>{tab.label}</span>
                  {typeof tab.badge === 'number' && tab.badge > 0 && (
                    <span
                      className={`px-1.5 py-0.2 rounded-full text-[10px] font-black ${
                        isActive ? 'bg-white/20 text-white' : 'bg-sky-100 text-sky-800'
                      }`}
                    >
                      {tab.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Main Workspace Canvas */}
      <div className="flex-1 p-5 lg:p-6 z-10 overflow-y-auto lg:overflow-hidden scrollbar-thin min-h-0 flex flex-col">
        {/* SIDE-BY-SIDE (CHAT + VIDEO PLAN) OR SINGLE CHAT / CARE PLAN */}
        {workspaceMode !== 'analytics' && (
          <div
            className={`w-full flex-1 min-h-0 ${
              workspaceMode === 'split'
                ? 'grid grid-cols-1 xl:grid-cols-12 gap-5 h-full'
                : 'flex flex-col h-full'
            }`}
          >
            {(workspaceMode === 'split' || workspaceMode === 'chat') && (
              <div
                className={`min-h-[480px] lg:min-h-0 min-w-0 h-full flex flex-col ${
                  workspaceMode === 'split' ? 'xl:col-span-5 w-full' : 'max-w-4xl mx-auto w-full'
                }`}
              >
                <ChatInterface
                  patient={patient}
                  onSendMessage={onSendMessage}
                  onUpdatePatient={onUpdatePatient}
                  targetedNotification={targetedNotification}
                  onClearTargetedNotification={onClearTargetedNotification}
                  isExpanded={workspaceMode === 'chat'}
                  onToggleExpand={() =>
                    setWorkspaceMode((prev) => (prev === 'chat' ? 'split' : 'chat'))
                  }
                  onOpenPlanContainer={handleOpenPlanModal}
                  onOpenPlanAside={() => setWorkspaceMode('split')}
                />
              </div>
            )}

            {(workspaceMode === 'split' || workspaceMode === 'plan') && (
              <div
                className={`min-h-[520px] lg:min-h-0 min-w-0 h-full flex flex-col overflow-hidden ${
                  workspaceMode === 'split' ? 'xl:col-span-7 w-full' : 'max-w-6xl mx-auto w-full'
                }`}
              >
                <VideoAssignment
                  patient={patient}
                  patients={patients}
                  videoLibrary={videoLibrary}
                  currentDoctor={currentDoctor}
                  onAssignVideo={onAssignVideo}
                  onSendMessage={onSendMessage}
                  onToggleCollapse={() => setWorkspaceMode('chat')}
                  isExpanded={workspaceMode === 'plan'}
                  onToggleExpand={() =>
                    setWorkspaceMode((prev) => (prev === 'plan' ? 'split' : 'plan'))
                  }
                  onUpdatePatient={onUpdatePatient}
                  onSwitchToChat={() => setWorkspaceMode('chat')}
                />
              </div>
            )}
          </div>
        )}

        {/* CONSISTENCY & ANALYTICS TAB (Recharts Graph + Session Telemetry Details) */}
        {workspaceMode === 'analytics' && (
          <div className="flex-1 overflow-y-auto scrollbar-thin pr-1">
            <div className="max-w-6xl mx-auto w-full space-y-6 pb-6">
              {painSafetyLock.isPaused && painSafetyLock.latestHighPain && (
                <div className="bg-rose-50/95 backdrop-blur-xl rounded-3xl border border-rose-200 shadow-sm p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="flex items-start gap-3.5 min-w-0">
                    <div className="w-11 h-11 rounded-2xl bg-rose-100 text-rose-700 border border-rose-200 flex items-center justify-center shrink-0">
                      <ShieldAlert size={22} />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-rose-600 text-white">
                          High Pain Alert ({painSafetyLock.latestLevel}/10) — Needs Lighter Plan
                        </span>
                        <span className="text-[11px] font-semibold text-rose-800">
                          {painSafetyLock.latestHighPain.region || painSafetyLock.latestHighPain.zoneId} &bull;{' '}
                          {painSafetyLock.latestHighPain.sensation} &bull;{' '}
                          {formatPainTimestamp(painSafetyLock.latestHighPain.createdAt)}
                        </span>
                      </div>
                      <p className="text-xs text-rose-900 font-medium mt-1.5 leading-relaxed">
                        Patient&apos;s exercises are paused until you allocate/update a gentler exercise in Care Plan Studio or clear the alert.
                        {painSafetyLock.latestHighPain.notes
                          ? ` Note: "${painSafetyLock.latestHighPain.notes}"`
                          : ''}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0 flex-wrap">
                    <button
                      type="button"
                      onClick={() => setWorkspaceMode('plan')}
                      className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold shadow-xs transition-all cursor-pointer"
                    >
                      Allocate Lighter Plan
                    </button>
                    <button
                      type="button"
                      disabled={clearingPainPause}
                      onClick={handleClearPainPause}
                      className="px-3.5 py-2 rounded-xl bg-white hover:bg-rose-100 text-rose-800 border border-rose-200 text-xs font-bold transition-all cursor-pointer disabled:opacity-60"
                    >
                      {clearingPainPause ? 'Clearing...' : 'Clear Pain Pause'}
                    </button>
                  </div>
                </div>
              )}

              {/* Top 4 Real Analytics Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                <div className="bg-white/85 backdrop-blur-xl rounded-3xl border border-white/95 shadow-sm p-5 flex items-center gap-4">
                  <div className="w-12 h-12 rounded-2xl bg-sky-50 text-sky-600 border border-sky-200/80 flex items-center justify-center shrink-0">
                    <Activity size={22} />
                  </div>
                  <div>
                    <p className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                      7-Day Consistency
                    </p>
                    <p className="text-2xl font-black text-slate-900 mt-0.5">
                      {patientAnalytics.consistencyPct}%
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {patientAnalytics.activeDaysLast7} of 7 active days
                    </p>
                  </div>
                </div>

                <div className="bg-white/85 backdrop-blur-xl rounded-3xl border border-white/95 shadow-sm p-5 flex items-center gap-4">
                  <div className="w-12 h-12 rounded-2xl bg-orange-50 text-orange-600 border border-orange-200/80 flex items-center justify-center shrink-0">
                    <Flame size={22} />
                  </div>
                  <div>
                    <p className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                      Active Streak
                    </p>
                    <p className="text-2xl font-black text-slate-900 mt-0.5">
                      {patientAnalytics.streak} {patientAnalytics.streak === 1 ? 'Day' : 'Days'}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Consecutive workout days
                    </p>
                  </div>
                </div>

                <div className="bg-white/85 backdrop-blur-xl rounded-3xl border border-white/95 shadow-sm p-5 flex items-center gap-4">
                  <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-600 border border-emerald-200/80 flex items-center justify-center shrink-0">
                    <CalendarCheck size={22} />
                  </div>
                  <div>
                    <p className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                      Completed Sessions
                    </p>
                    <p className="text-2xl font-black text-slate-900 mt-0.5">
                      {patientAnalytics.totalSessions}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Avg rep completion: {patientAnalytics.avgSessionCompletionPct}%
                    </p>
                  </div>
                </div>

                <div className="bg-white/85 backdrop-blur-xl rounded-3xl border border-white/95 shadow-sm p-5 flex items-center gap-4">
                  <div className="w-12 h-12 rounded-2xl bg-indigo-50 text-indigo-600 border border-indigo-200/80 flex items-center justify-center shrink-0">
                    <Dumbbell size={22} />
                  </div>
                  <div>
                    <p className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                      Prescribed Routines
                    </p>
                    <p className="text-2xl font-black text-slate-900 mt-0.5">
                      {activeExercises.length}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Active upper-body exercises
                    </p>
                  </div>
                </div>
              </div>

              {/* Recharts 7-Day Consistency & Completion Timeline Graph */}
              <div className="bg-white/85 backdrop-blur-xl rounded-3xl border border-white/95 shadow-sm p-6 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-black text-slate-900">
                      7-Day Consistency &amp; Recovery Graph ({patientAnalytics.dateRangeLabel})
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Real completed workout telemetry for {patient.name} (drops to 0 on missed days).
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-xl border border-slate-200 self-start sm:self-auto">
                    <button
                      type="button"
                      onClick={() => setAnalyticsMetric('score')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                        analyticsMetric === 'score'
                          ? 'bg-sky-600 text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Completion Score (%)
                    </button>
                    <button
                      type="button"
                      onClick={() => setAnalyticsMetric('sessionsCount')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                        analyticsMetric === 'sessionsCount'
                          ? 'bg-indigo-600 text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Daily Sessions
                    </button>
                  </div>
                </div>

                {!patientAnalytics.hasLogs && (
                  <div className="p-3.5 rounded-2xl bg-sky-50/70 border border-sky-200/70 text-xs text-slate-600 flex items-center justify-between gap-3">
                    <span>No sessions logged yet — graph updates live as soon as {patient.name} finishes a guided exercise.</span>
                    <span className="font-black text-sky-800 shrink-0">0%</span>
                  </div>
                )}

                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={weeklyGraph} margin={{ top: 10, right: 16, left: -12, bottom: 0 }}>
                      <defs>
                        <linearGradient id="workspaceConsistencyGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop
                            offset="5%"
                            stopColor={analyticsMetric === 'score' ? '#0284c7' : '#4f46e5'}
                            stopOpacity={0.35}
                          />
                          <stop
                            offset="95%"
                            stopColor={analyticsMetric === 'score' ? '#0284c7' : '#4f46e5'}
                            stopOpacity={0.02}
                          />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                      <XAxis dataKey="day" tick={{ fontSize: 12, fill: '#64748b', fontWeight: 600 }} axisLine={false} tickLine={false} />
                      <YAxis
                        domain={analyticsMetric === 'score' ? [0, 100] : [0, 'auto']}
                        allowDecimals={false}
                        tick={{ fontSize: 11, fill: '#64748b' }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip content={<AnalyticsTooltip />} />
                      <Area
                        type="monotone"
                        dataKey={analyticsMetric}
                        stroke={analyticsMetric === 'score' ? '#0284c7' : '#4f46e5'}
                        strokeWidth={2.5}
                        fillOpacity={1}
                        fill="url(#workspaceConsistencyGrad)"
                        activeDot={{ r: 5 }}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Detailed Session Completion History & Prescribed Plan Summary */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                <div className="lg:col-span-7 bg-white/85 backdrop-blur-xl rounded-3xl border border-white/95 shadow-sm p-6 space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-black text-slate-900">
                      Recent Session Logs ({patientAnalytics.logs.length})
                    </h3>
                    <span className="text-[11px] font-bold text-slate-500">
                      Verified MediaPipe &amp; Guided Rep Telemetry
                    </span>
                  </div>

                  {patientAnalytics.logs.length === 0 ? (
                    <div className="py-10 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-2xl bg-slate-50/50">
                      No completed workout sessions recorded yet for {patient.name}.
                    </div>
                  ) : (
                    <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1 scrollbar-thin">
                      {patientAnalytics.logs.slice(0, 12).map((log) => {
                        const pct = Math.min(
                          100,
                          Math.round((log.repsCompleted / Math.max(1, log.targetReps)) * 100)
                        );
                        return (
                          <div
                            key={log.id}
                            className="p-3.5 rounded-2xl bg-white border border-slate-200/80 flex items-center justify-between gap-3"
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-extrabold text-slate-900 truncate">
                                {log.title}
                              </p>
                              <p className="text-[11px] text-slate-500 flex items-center gap-1.5 mt-0.5">
                                <Clock size={11} className="text-slate-400 shrink-0" />
                                <span>
                                  {log.date} &bull; {log.sets} set(s) &bull; {log.repsCompleted}/{log.targetReps} reps
                                </span>
                              </p>
                            </div>
                            <span
                              className={`px-2.5 py-1 rounded-full text-[11px] font-black border shrink-0 ${
                                pct >= 80
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : 'bg-sky-50 text-sky-700 border-sky-200'
                              }`}
                            >
                              {pct}%
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="lg:col-span-5 bg-white/85 backdrop-blur-xl rounded-3xl border border-white/95 shadow-sm p-6 space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-black text-slate-900">
                      Active Prescribed Plan ({activeExercises.length})
                    </h3>
                    <button
                      type="button"
                      onClick={() => setWorkspaceMode('plan')}
                      className="text-xs font-bold text-sky-700 hover:underline cursor-pointer"
                    >
                      Edit Plan &rarr;
                    </button>
                  </div>

                  {activeExercises.length === 0 ? (
                    <div className="py-10 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-2xl bg-slate-50/50">
                      No exercises allocated yet. Use Side-by-Side or Care Plan to prescribe exercises.
                    </div>
                  ) : (
                    <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1 scrollbar-thin">
                      {activeExercises.map((ex, idx) => (
                        <div
                          key={ex.id || idx}
                          className="p-3.5 rounded-2xl bg-white border border-slate-200/80 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-extrabold text-slate-900 truncate">
                              {idx + 1}. {ex.title}
                            </p>
                            <p className="text-[11px] text-slate-500 mt-0.5">
                              {ex.sets || 3} Sets &times; {ex.reps || 10} Reps
                            </p>
                          </div>
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 shrink-0">
                            <CheckCircle2 size={10} />
                            <span>Active</span>
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Hospital Intake Medical Report Modal */}
      <MedicalReportModal
        isOpen={isReportModalOpen}
        onClose={() => setIsReportModalOpen(false)}
        patient={patient}
      />

      {/* Prescribed Plan of Videos Container Modal */}
      <PlanOfVideosModal
        isOpen={isPlanModalOpen}
        onClose={() => setIsPlanModalOpen(false)}
        patient={patient}
        initialVideo={selectedPlanModalVideo}
        onOpenCarePlanStudio={() => {
          setIsPlanModalOpen(false);
          setWorkspaceMode('split');
        }}
      />
    </div>
  );
}
