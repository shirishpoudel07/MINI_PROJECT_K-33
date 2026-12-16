import React, { useState, useEffect, useMemo } from 'react';
import { AlertTriangle, HeartPulse, Calendar, RefreshCw } from 'lucide-react';
import UpperBodyPainMap from './UpperBodyPainMap';
import {
  TIMEFRAME_OPTIONS,
  UPPER_BODY_ZONE_MAP,
  aggregatePainByZone,
  evaluatePainRedFlags,
  evaluateHighPainSafetyLock,
  filterPainLogsByTimeframe,
  formatPainTimestamp,
  getStoredPainLogs,
  severityLabelFromNumber,
} from '../utils/painAnalytics';
import { fetchPainLogs, getSocket } from '../api/client';

export default function DoctorPainHeatmap({ patient }) {
  const [timeframe, setTimeframe] = useState('7d'); // '7d' | '30d' | 'all'
  const [serverState, setServerState] = useState(null);
  const [isLoading, setIsLoading] = useState(false);

  const patientId = patient?.id;

  useEffect(() => {
    if (!patientId) return undefined;
    let isMounted = true;

    const loadPainHistory = () => {
      fetchPainLogs(patientId, 'all')
        .then((res) => {
          if (!isMounted) return;
          setServerState({ patientId, logs: Array.isArray(res?.logs) ? res.logs : [] });
        })
        .catch(() => {
          // Backend unreachable; fall back cleanly to persisted patient.painLogs
        });
    };

    loadPainHistory();

    const socket = getSocket();
    const handlePainUpdated = (payload) => {
      if (!payload || payload.patientId !== patientId) return;
      if (Array.isArray(payload.painLogs)) {
        setServerState({ patientId, logs: payload.painLogs });
      } else {
        loadPainHistory();
      }
    };

    if (socket) {
      socket.on('pain_logs_updated', handlePainUpdated);
    }

    return () => {
      isMounted = false;
      if (socket) {
        socket.off('pain_logs_updated', handlePainUpdated);
      }
    };
  }, [patientId]);

  const handleManualRefresh = () => {
    if (!patientId) return;
    setIsLoading(true);
    fetchPainLogs(patientId, 'all')
      .then((res) => {
        setServerState({ patientId, logs: Array.isArray(res?.logs) ? res.logs : [] });
      })
      .catch(() => {})
      .finally(() => setIsLoading(false));
  };

  const patientPainLogs = patient?.painLogs;
  const allLogs = useMemo(() => {
    const serverLogs =
      Boolean(patientId) &&
      serverState?.patientId === patientId &&
      Array.isArray(serverState?.logs)
        ? serverState.logs
        : [];
    const baseLogs = Array.isArray(patientPainLogs) ? patientPainLogs : [];
    return getStoredPainLogs(patientId, [...serverLogs, ...baseLogs]);
  }, [serverState, patientId, patientPainLogs]);

  const filteredLogs = useMemo(
    () => filterPainLogsByTimeframe(allLogs, timeframe),
    [allLogs, timeframe]
  );

  const zoneStats = useMemo(
    () => aggregatePainByZone(filteredLogs, allLogs),
    [filteredLogs, allLogs]
  );

  const rawRedFlag = useMemo(() => evaluatePainRedFlags(allLogs), [allLogs]);
  const safetyLock = useMemo(
    () =>
      evaluateHighPainSafetyLock({
        painLogs: allLogs,
        activeVideos: patient?.activeVideos ?? [],
        notifications: patient?.notifications ?? [],
      }),
    [allLogs, patient?.activeVideos, patient?.notifications]
  );
  const showActiveRedFlag = rawRedFlag.isRedFlag && safetyLock.isPaused;
  const redFlag = useMemo(
    () => (showActiveRedFlag ? rawRedFlag : { ...rawRedFlag, isRedFlag: false }),
    [rawRedFlag, showActiveRedFlag]
  );

  const reportedZonesList = useMemo(
    () =>
      Object.values(zoneStats)
        .filter((z) => z.count > 0)
        .sort((a, b) => b.avgSeverity - a.avgSeverity || b.count - a.count),
    [zoneStats]
  );

  if (!patient) return null;

  return (
    <div className="flex-1 h-full overflow-y-auto bg-white/90 backdrop-blur-xl rounded-2xl border border-sky-900/10 shadow-sm p-5 sm:p-6 flex flex-col justify-between gap-5">
      <div className="space-y-5">
        {/* Header + Real High Pain Alert Badge (rendered strictly when redFlag.isRedFlag) + Timeframe Filters */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-slate-100">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-2xl bg-sky-50 text-sky-700 border border-sky-200 flex items-center justify-center shrink-0">
              <HeartPulse size={20} />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base sm:text-lg font-black text-slate-900 tracking-tight">
                  Pain Body-Map &amp; Heatmap
                </h2>
                {redFlag.isRedFlag && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-black bg-rose-100 text-rose-800 border border-rose-300">
                    <AlertTriangle size={12} className="text-rose-600" />
                    <span>High Pain Alert</span>
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Hover or click any illuminated anatomical zone for {patient?.name || 'this patient'} to inspect real pain telemetry.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <div className="flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200 text-xs font-bold">
              {TIMEFRAME_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setTimeframe(opt.id)}
                  className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer flex items-center gap-1 ${
                    timeframe === opt.id
                      ? 'bg-white text-sky-700 shadow-xs border border-sky-200/70'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Calendar size={12} />
                  <span>{opt.label}</span>
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={handleManualRefresh}
              disabled={isLoading}
              className="p-2 rounded-xl bg-slate-50 hover:bg-slate-100 text-slate-600 border border-slate-200 cursor-pointer"
              title="Refresh Pain Logs"
            >
              <RefreshCw size={14} className={isLoading ? 'animate-spin' : ''} />
            </button>
          </div>
        </div>

        {/* Main Content Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Anatomical Heatmap SVG Column */}
          <div className="lg:col-span-6 bg-[#fcfaf5] rounded-2xl border border-slate-200/80 p-5 flex flex-col items-center">
            <UpperBodyPainMap mode="heatmap" zoneStats={zoneStats} />

            {/* Clean Bottom Severity Legend */}
            <div className="mt-4 pt-3 border-t border-slate-200/70 w-full flex items-center justify-center gap-3 flex-wrap text-[11px] font-bold text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-amber-400 border border-amber-600" />
                Mild (Amber)
              </span>
              <span className="text-slate-300">&bull;</span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-orange-500 border border-orange-700" />
                Moderate (Orange)
              </span>
              <span className="text-slate-300">&bull;</span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-rose-500 border border-rose-700" />
                Severe (Coral Red)
              </span>
            </div>
          </div>

          {/* Real Computed Breakdown & Recent Logs Column */}
          <div className="lg:col-span-6 space-y-4">
            {filteredLogs.length === 0 ? (
              <div className="p-8 rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 text-center space-y-2">
                <div className="w-11 h-11 rounded-2xl bg-white border border-slate-200 text-slate-400 flex items-center justify-center mx-auto">
                  <HeartPulse size={20} />
                </div>
                <p className="text-sm font-extrabold text-slate-700">
                  No pain reported in this period.
                </p>
                <p className="text-xs text-slate-500 max-w-xs mx-auto">
                  All 8 upper-body zones are neutral because {patient?.name || 'this patient'} has zero pain entries in the selected timeframe.
                </p>
              </div>
            ) : (
              <>
                <div className="bg-slate-50/80 rounded-2xl border border-slate-200/80 p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-black uppercase tracking-wider text-slate-700">
                      Affected Zones ({reportedZonesList.length})
                    </h3>
                    <span className="text-[11px] font-bold text-slate-500">
                      {filteredLogs.length} {filteredLogs.length === 1 ? 'total log' : 'total logs'}
                    </span>
                  </div>

                  <div className="space-y-2">
                    {reportedZonesList.map((z) => {
                      const pillStyle =
                        z.tier === 'severe'
                          ? 'bg-rose-50 text-rose-800 border-rose-200'
                          : z.tier === 'moderate'
                            ? 'bg-orange-50 text-orange-800 border-orange-200'
                            : 'bg-amber-50 text-amber-800 border-amber-200';
                      return (
                        <div
                          key={z.zoneId}
                          className="p-3 rounded-xl bg-white border border-slate-200/80 flex items-start justify-between gap-3 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="font-bold text-slate-900">
                              {z.label}: {z.mostCommonSensation} — {z.count}{' '}
                              {z.count === 1 ? 'report' : 'reports'}
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              Last logged: {formatPainTimestamp(z.latestLog?.createdAt)}
                            </div>
                            {z.latestLog?.notes && z.latestLog.notes.trim() && (
                              <p className="text-[11px] text-slate-600 italic mt-1">
                                &ldquo;{z.latestLog.notes.trim()}&rdquo;
                              </p>
                            )}
                          </div>
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold border shrink-0 ${pillStyle}`}>
                            {z.severityText} ({z.avgSeverityRounded}/10)
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Chronological Real Entries */}
                <div className="bg-white rounded-2xl border border-slate-200/80 p-4 space-y-2.5">
                  <h3 className="text-xs font-black uppercase tracking-wider text-slate-700">
                    Recent Check-In History
                  </h3>
                  <div className="divide-y divide-slate-100 max-h-56 overflow-y-auto pr-1">
                    {filteredLogs.slice(0, 12).map((log) => (
                      <div key={log.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <span className="font-bold text-slate-800">
                            {UPPER_BODY_ZONE_MAP[log.zoneId]?.label || log.zoneId}
                          </span>{' '}
                          <span className="text-slate-500">
                            &bull; {log.sensation} &bull; {severityLabelFromNumber(log.severity)} ({log.severity}/10)
                          </span>
                          {log.notes && (
                            <p className="text-[11px] text-slate-500 italic truncate">&ldquo;{log.notes}&rdquo;</p>
                          )}
                        </div>
                        <span className="text-[10px] font-mono text-slate-400 shrink-0">
                          {formatPainTimestamp(log.createdAt)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Bottom Clinical Red-Flag Alert Bar — Rendered ONLY when real clinical red-flag criteria are met */}
      {redFlag.isRedFlag && (
        <div className="p-4 rounded-2xl bg-rose-50 border border-rose-300 text-rose-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-xl bg-rose-600 text-white flex items-center justify-center shrink-0">
              <AlertTriangle size={18} />
            </div>
            <div>
              <h4 className="text-xs sm:text-sm font-black text-rose-900">
                High Pain Alert — Clinical Review Recommended
              </h4>
              <p className="text-xs text-rose-800 mt-0.5">
                {redFlag.reasons.join(' • ')}
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
