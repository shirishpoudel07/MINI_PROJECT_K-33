import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  AlertTriangle,
  HeartPulse,
  CheckCircle2,
  MessageSquare,
  Dumbbell,
  TrendingUp,
  Clock,
  Check,
} from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
} from 'recharts';
import UpperBodyPainMap from './UpperBodyPainMap';
import {
  aggregatePainByZone,
  buildPainTrendSeries,
  evaluatePainRedFlags,
  formatPainTimestamp,
  getStoredPainLogs,
  normalizePatientId,
  parsePainNotification,
  saveStoredPainLogs,
  severityLabelFromNumber,
  UPPER_BODY_ZONE_MAP,
} from '../utils/painAnalytics';
import { fetchPainLogs, getSocket } from '../api/client';

function ChartTooltip({ active, payload }) {
  if (!active || !payload || payload.length === 0) return null;
  const pt = payload[0]?.payload;
  if (!pt) return null;
  return (
    <div className="bg-white/98 backdrop-blur-md rounded-xl border border-slate-200 shadow-xl px-3 py-2 text-xs space-y-0.5 max-w-[210px]">
      <div className="font-black text-slate-900">
        {pt.region} &bull; {pt.sensation} ({pt.severity}/10)
      </div>
      <div className="text-[11px] text-slate-500">{pt.fullTime}</div>
      {pt.notes && (
        <div className="text-[11px] text-slate-600 italic truncate">&ldquo;{pt.notes}&rdquo;</div>
      )}
    </div>
  );
}

export default function DoctorPainInspectionModal({
  notification,
  patient = null,
  onClose,
  onToggleReviewed = null,
  onMessagePatient = null,
  onAdjustExercisePlan = null,
}) {
  const cleanPatientId = normalizePatientId(notification?.patientId || patient?.id || '');
  const [liveServerPainState, setLiveServerPainState] = useState({ patientId: '', logs: null });

  useEffect(() => {
    if (!notification || !cleanPatientId) return undefined;
    let isMounted = true;

    fetchPainLogs(cleanPatientId, 'all')
      .then((res) => {
        if (!isMounted) return;
        const rows = Array.isArray(res?.logs) ? res.logs : [];
        const merged = saveStoredPainLogs(cleanPatientId, rows);
        setLiveServerPainState({ patientId: cleanPatientId, logs: merged });
      })
      .catch(() => {
        // Fallback smoothly to per-patient local storage & patient prop
      });

    const socket = getSocket();
    const handlePainUpdated = (payload) => {
      const payloadPid = normalizePatientId(payload?.patientId);
      if (payloadPid === cleanPatientId && Array.isArray(payload?.painLogs)) {
        const merged = saveStoredPainLogs(cleanPatientId, payload.painLogs);
        setLiveServerPainState({ patientId: cleanPatientId, logs: merged });
      }
    };
    if (socket) {
      socket.on('pain_logs_updated', handlePainUpdated);
    }

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      isMounted = false;
      if (socket) socket.off('pain_logs_updated', handlePainUpdated);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [notification, cleanPatientId, onClose]);

  const patientPropLogs = patient?.painLogs;
  const effectivePainLogs = useMemo(() => {
    const serverLogs =
      Boolean(cleanPatientId) &&
      liveServerPainState?.patientId === cleanPatientId &&
      Array.isArray(liveServerPainState?.logs)
        ? liveServerPainState.logs
        : [];
    const baseLogs = Array.isArray(patientPropLogs) ? patientPropLogs : [];
    return getStoredPainLogs(cleanPatientId, [...serverLogs, ...baseLogs]);
  }, [liveServerPainState, cleanPatientId, patientPropLogs]);

  const painMeta = useMemo(() => parsePainNotification(notification), [notification]);

  const zoneStats = useMemo(
    () => aggregatePainByZone(effectivePainLogs, effectivePainLogs),
    [effectivePainLogs]
  );

  const redFlag = useMemo(() => evaluatePainRedFlags(effectivePainLogs), [effectivePainLogs]);

  const trendSeries = useMemo(
    () => buildPainTrendSeries(effectivePainLogs, painMeta.zoneId),
    [effectivePainLogs, painMeta.zoneId]
  );

  if (!notification) return null;

  const isReviewed = Boolean(notification.isReviewed || !notification.isUnread);
  const sevNumber = Number(painMeta.severity || 5);
  const sevLabel = severityLabelFromNumber(sevNumber);
  const badgeColorClass =
    sevNumber >= 7
      ? 'bg-rose-100 text-rose-800 border-rose-300'
      : sevNumber >= 4
        ? 'bg-orange-100 text-orange-800 border-orange-300'
        : 'bg-amber-100 text-amber-800 border-amber-300';

  const patientDisplayName = patient?.name || notification.patientName || `Patient #${cleanPatientId}`;
  const formattedTime =
    formatPainTimestamp(notification.createdAt) || notification.time || 'Just now';
  const latestMatchingNote =
    painMeta.notes ||
    effectivePainLogs.find((l) => (!painMeta.zoneId || l.zoneId === painMeta.zoneId) && l.notes)?.notes ||
    '';

  return (
    <div
      className="fixed inset-0 z-[70] bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5 animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="doctor-pain-inspection-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div className="bg-[#fcfaf5] rounded-3xl max-w-4xl w-full border border-sky-900/15 shadow-2xl overflow-hidden flex flex-col max-h-[92vh] animate-scale-up min-w-0">
        {/* Clinical Inspection Header */}
        <div className="px-4 sm:px-6 py-4 bg-white border-b border-sky-900/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0 min-w-0">
          <div className="flex items-start gap-3 min-w-0 flex-1">
            <div
              className={`w-10 h-10 rounded-2xl border flex items-center justify-center shrink-0 ${
                painMeta.highPriority
                  ? 'bg-rose-50 text-rose-600 border-rose-200'
                  : 'bg-sky-50 text-sky-700 border-sky-200'
              }`}
            >
              {painMeta.highPriority ? <AlertTriangle size={20} /> : <HeartPulse size={20} />}
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h2
                  id="doctor-pain-inspection-title"
                  className="text-base sm:text-lg font-black text-slate-900 truncate"
                >
                  {patientDisplayName}
                </h2>
                <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 border border-slate-200 text-[11px] font-mono font-bold shrink-0">
                  #{cleanPatientId}
                </span>
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[11px] font-black border shrink-0 ${badgeColorClass}`}
                >
                  {painMeta.sensation} &middot; {sevNumber}/10 ({sevLabel})
                </span>
                {painMeta.highPriority && (
                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-rose-600 text-white border border-rose-700 shrink-0 uppercase tracking-wider">
                    High Priority Alert
                  </span>
                )}
              </div>

              <div className="flex items-center gap-3 text-xs text-slate-500 mt-1 flex-wrap">
                <span className="inline-flex items-center gap-1">
                  <Clock size={12} className="text-slate-400" />
                  <span>{formattedTime}</span>
                </span>
                <span>&bull;</span>
                <span className="font-semibold text-slate-700">
                  Logged Region:{' '}
                  {UPPER_BODY_ZONE_MAP[painMeta.zoneId]?.label || painMeta.region || 'Upper Body'}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onToggleReviewed?.(notification, !isReviewed)}
              className={`px-3 py-1.5 rounded-xl text-xs font-extrabold border transition-all cursor-pointer flex items-center gap-1.5 ${
                isReviewed
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                  : 'bg-slate-900 text-white border-slate-900 hover:bg-slate-800'
              }`}
            >
              {isReviewed ? <CheckCircle2 size={14} /> : <Check size={14} />}
              <span>{isReviewed ? 'Reviewed' : 'Mark Reviewed'}</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl text-slate-400 hover:text-slate-800 hover:bg-slate-100 cursor-pointer"
              aria-label="Close pain inspection"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Body: Body-Map + Severity Trend Chart */}
        <div className="p-4 sm:p-6 overflow-y-auto grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left: Anatomical Body Map */}
          <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200/80 p-4 flex flex-col items-center min-w-0">
            <div className="w-full flex items-center justify-between mb-2">
              <span className="text-[11px] font-black uppercase tracking-wider text-slate-500">
                Upper-Body Pain Map
              </span>
              {redFlag.isRedFlag && (
                <span className="text-[10px] font-extrabold text-rose-700 bg-rose-50 px-2 py-0.5 rounded-full border border-rose-200">
                  48h Red Flag
                </span>
              )}
            </div>

            <UpperBodyPainMap mode="heatmap" zoneStats={zoneStats} />

            <div className="mt-3 pt-2.5 border-t border-slate-100 w-full flex items-center justify-center gap-3 flex-wrap text-[11px] font-bold text-slate-600">
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-full bg-amber-400 border border-amber-600" />
                Mild (1-3)
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-full bg-orange-500 border border-orange-700" />
                Moderate (4-6)
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-full bg-rose-500 border border-rose-700" />
                Severe (7-10)
              </span>
            </div>
          </div>

          {/* Right: Real Severity History Trend Chart & Patient Notes */}
          <div className="lg:col-span-7 space-y-4 min-w-0">
            <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 space-y-3 min-w-0">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2">
                  <TrendingUp size={16} className="text-sky-600 shrink-0" />
                  <h3 className="text-sm font-black text-slate-900">
                    Pain Severity History Trend (1–10)
                  </h3>
                </div>
                <span className="text-[11px] font-bold text-slate-500">
                  {effectivePainLogs.length}{' '}
                  {effectivePainLogs.length === 1 ? 'saved log' : 'saved logs'}
                </span>
              </div>

              {trendSeries.length === 0 ? (
                <div className="p-6 rounded-xl bg-slate-50 border border-dashed border-slate-200 text-center text-xs text-slate-500">
                  No saved pain log history available for this patient yet.
                </div>
              ) : trendSeries.length === 1 ? (
                <div className="space-y-3">
                  <div className="p-4 rounded-xl bg-sky-50/70 border border-sky-200 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-black text-slate-900">
                        Single Baseline Entry &bull; {trendSeries[0].region}
                      </p>
                      <p className="text-[11px] text-slate-600 mt-0.5">
                        {trendSeries[0].sensation} ({trendSeries[0].severity}/10) logged on{' '}
                        {trendSeries[0].fullTime}. Additional check-ins will populate a multi-point curve.
                      </p>
                    </div>
                    <div
                      className={`w-12 h-12 rounded-2xl font-black text-base flex items-center justify-center shrink-0 border ${badgeColorClass}`}
                    >
                      {trendSeries[0].severity}/10
                    </div>
                  </div>
                  <div className="h-44 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={trendSeries} margin={{ top: 10, right: 14, left: -20, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                        <XAxis dataKey="dateLabel" tick={{ fontSize: 11, fill: '#64748b' }} />
                        <YAxis domain={[0, 10]} ticks={[0, 3, 6, 7, 10]} tick={{ fontSize: 11, fill: '#64748b' }} />
                        <ReferenceLine y={7} stroke="#e11d48" strokeDasharray="4 4" />
                        <Tooltip content={<ChartTooltip />} />
                        <Area
                          type="monotone"
                          dataKey="severity"
                          stroke="#0284c7"
                          strokeWidth={2}
                          fill="#bae6fd"
                          fillOpacity={0.35}
                          dot={{ r: 5, fill: '#e11d48', stroke: '#fff', strokeWidth: 2 }}
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              ) : (
                <div className="h-56 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={trendSeries} margin={{ top: 10, right: 14, left: -20, bottom: 0 }}>
                      <defs>
                        <linearGradient id="doctorPainTrendFill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#f43f5e" stopOpacity={0.38} />
                          <stop offset="95%" stopColor="#f43f5e" stopOpacity={0.04} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="dateLabel" tick={{ fontSize: 11, fill: '#64748b' }} />
                      <YAxis domain={[0, 10]} ticks={[0, 3, 6, 7, 10]} tick={{ fontSize: 11, fill: '#64748b' }} />
                      <ReferenceLine y={7} stroke="#e11d48" strokeDasharray="4 4" />
                      <Tooltip content={<ChartTooltip />} />
                      <Area
                        type="monotone"
                        dataKey="severity"
                        stroke="#e11d48"
                        strokeWidth={2.5}
                        fill="url(#doctorPainTrendFill)"
                        dot={{ r: 4, fill: '#e11d48', stroke: '#ffffff', strokeWidth: 1.5 }}
                        activeDot={{ r: 6 }}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            {/* Patient Symptom Note */}
            {latestMatchingNote && (
              <div className="bg-amber-50/70 rounded-2xl border border-amber-200/80 p-3.5 text-xs text-slate-800">
                <span className="font-black uppercase tracking-wider text-[10px] text-amber-800 block mb-1">
                  Patient Note
                </span>
                <p className="italic break-words">&ldquo;{latestMatchingNote}&rdquo;</p>
              </div>
            )}

            {/* Recent Real Logs List */}
            {effectivePainLogs.length > 0 && (
              <div className="bg-white rounded-2xl border border-slate-200/80 p-4 space-y-2">
                <span className="text-[11px] font-black uppercase tracking-wider text-slate-500 block">
                  Recent Logged Regions
                </span>
                <div className="divide-y divide-slate-100 max-h-36 overflow-y-auto">
                  {effectivePainLogs.slice(0, 6).map((log) => (
                    <div key={log.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <span className="font-bold text-slate-900">
                          {UPPER_BODY_ZONE_MAP[log.zoneId]?.label || log.region || log.zoneId}
                        </span>{' '}
                        <span className="text-slate-500">
                          &bull; {log.sensation} &bull; {log.severity}/10
                        </span>
                      </div>
                      <span className="text-[10px] font-mono text-slate-400 shrink-0">
                        {formatPainTimestamp(log.createdAt)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Footer: Direct Clinical Actions */}
        <div className="px-4 sm:px-6 py-4 bg-white border-t border-sky-900/10 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 shrink-0">
          <p className="text-xs text-slate-500">
            Respond directly to adjust exercise intensity or follow up in care chat.
          </p>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                onAdjustExercisePlan?.(notification);
                onClose?.();
              }}
              className="px-4 py-2.5 rounded-xl bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 text-xs font-black flex items-center gap-2 cursor-pointer transition-all"
            >
              <Dumbbell size={15} className="text-sky-600" />
              <span>Adjust Exercise Plan</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onMessagePatient?.(notification);
                onClose?.();
              }}
              className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-sky-600 to-blue-700 hover:from-sky-500 hover:to-blue-600 text-white text-xs font-black shadow-sm flex items-center gap-2 cursor-pointer transition-all"
            >
              <MessageSquare size={15} />
              <span>Message Patient</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
