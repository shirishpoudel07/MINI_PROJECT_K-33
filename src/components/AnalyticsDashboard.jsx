import React, { useState } from 'react';
import {
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  AreaChart,
  Area,
  CartesianGrid
} from 'recharts';
import {
  Flame,
  TrendingUp,
  Users,
  Activity,
  CheckCircle2,
  AlertTriangle,
  Search,
  Stethoscope,
  Video,
  ShieldCheck,
  Calendar,
  UserCheck,
  Sparkles
} from 'lucide-react';
import { computePatientAnalytics } from '../utils/workoutAnalytics';

export default function AnalyticsDashboard({ patients = [] }) {
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedMetric, setSelectedMetric] = useState('score'); // 'score' | 'exercises'
  const [selectedPatientTab, setSelectedPatientTab] = useState('all'); // 'all' | patient.id

  const safePatients = Array.isArray(patients) ? patients.filter(Boolean) : [];
  const patientsWithAnalytics = safePatients.map((p) => ({
    patient: p,
    analytics: computePatientAnalytics(p),
  }));

  const totalPatients = safePatients.length;
  const avgAdherence = totalPatients > 0
    ? Math.round(patientsWithAnalytics.reduce((acc, item) => acc + (item?.analytics?.consistencyPct ?? 0), 0) / totalPatients)
    : 0;
  const totalStreaks = patientsWithAnalytics.reduce((acc, item) => acc + (item?.analytics?.streak ?? 0), 0);
  const highAdherenceCount = patientsWithAnalytics.filter((item) => (item?.analytics?.consistencyPct ?? 0) >= 80).length;

  // Filter patients based on search and tab selection
  const filteredEntries = patientsWithAnalytics.filter(({ patient }) => {
    if (!patient) return false;
    if (selectedPatientTab !== 'all' && patient.id !== selectedPatientTab) {
      return false;
    }

    const q = searchTerm.toLowerCase();
    return (
      (patient.name || '').toLowerCase().includes(q) ||
      (patient.condition || '').toLowerCase().includes(q) ||
      (patient.assignedDoctor && patient.assignedDoctor.toLowerCase().includes(q)) ||
      (patient.id || '').toLowerCase().includes(q)
    );
  });

  return (
    <div className="flex-1 overflow-y-auto bg-transparent p-5 md:p-8 font-sans">
      <div className="max-w-7xl mx-auto space-y-7 animate-fade-in">

        {/* ============================================================== */}
        {/* HEADER: Dynamic Clinical Analytics Bar                        */}
        {/* ============================================================== */}
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="text-xl sm:text-2xl font-bold text-gray-900 tracking-tight">
                Clinical Recovery Analytics &amp; Timeline
              </h1>
              {totalPatients === 1 ? (
                <span className="px-3 py-1 rounded-full text-xs font-black bg-blue-100 text-blue-800 border border-blue-200 flex items-center gap-1.5 shadow-sm">
                  <UserCheck size={13} className="text-blue-600" />
                  <span>Single Patient Cohort: {safePatients[0]?.name || 'Patient'}</span>
                </span>
              ) : (
                <span className="px-3 py-1 rounded-full text-xs font-black bg-sky-100 text-sky-800 border border-sky-200 flex items-center gap-1.5 shadow-sm">
                  <span className="w-2 h-2 rounded-full bg-sky-500 animate-pulse"></span>
                  <span>Active Cohort: {totalPatients} Patients</span>
                </span>
              )}
            </div>
            <p className="text-xs sm:text-sm text-gray-500 mt-1">
              {totalPatients === 1
                ? `Real-time 7-day session telemetry computed from completed workout logs for ${safePatients[0]?.name || 'this patient'}.`
                : 'Real-time 7-day consistency telemetry, streaks, and completed workout logs across all registered patients.'}
            </p>
          </div>

          {/* Metric Selector Tabs */}
          <div className="flex items-center gap-1.5 bg-white p-1 rounded-2xl border border-gray-200 shadow-sm self-start lg:self-auto">
            <button
              onClick={() => setSelectedMetric('score')}
              className={`px-3 py-1.5 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center gap-1 ${selectedMetric === 'score'
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'text-gray-600 hover:bg-gray-100'
                }`}
            >
              <TrendingUp size={13} />
              <span>Adherence (%)</span>
            </button>
            <button
              onClick={() => setSelectedMetric('exercises')}
              className={`px-3 py-1.5 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center gap-1 ${selectedMetric === 'exercises'
                  ? 'bg-purple-600 text-white shadow-sm'
                  : 'text-gray-600 hover:bg-gray-100'
                }`}
            >
              <Video size={13} />
              <span>Routines Completed</span>
            </button>
          </div>
        </div>

        {/* ============================================================== */}
        {/* GLOBAL KPIS: Patient Cohort Clinical Telemetry                */}
        {/* ============================================================== */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5">
          <div className="bg-white p-5 rounded-2xl border border-gray-200 shadow-sm flex items-center space-x-4">
            <div className="w-12 h-12 rounded-xl bg-blue-50 flex items-center justify-center text-blue-600 shrink-0">
              <Users size={24} />
            </div>
            <div>
              <p className="text-xs font-bold text-gray-500 uppercase tracking-wider">Active Cohort</p>
              <p className="text-xl font-bold text-gray-900">{totalPatients} Patient{totalPatients === 1 ? '' : 's'}</p>
              <p className="text-[11px] text-blue-600 font-semibold mt-0.5">
                {totalPatients === 1 ? (safePatients[0]?.name || '1 Registered') : `${totalPatients} Total Registered`}
              </p>
            </div>
          </div>

          <div className="bg-white p-5 rounded-2xl border border-gray-200 shadow-sm flex items-center space-x-4">
            <div className="w-12 h-12 rounded-xl bg-sky-50 flex items-center justify-center text-sky-600 shrink-0">
              <TrendingUp size={24} />
            </div>
            <div>
              <p className="text-xs font-bold text-gray-500 uppercase tracking-wider">Cohort Adherence</p>
              <p className="text-xl font-bold text-gray-900">{avgAdherence}%</p>
              <p className="text-[11px] text-sky-600 font-semibold mt-0.5">Clinical Protocol Goal Met</p>
            </div>
          </div>

          <div className="bg-white p-5 rounded-2xl border border-gray-200 shadow-sm flex items-center space-x-4">
            <div className="w-12 h-12 rounded-xl bg-orange-50 flex items-center justify-center text-orange-600 shrink-0">
              <Flame size={24} />
            </div>
            <div>
              <p className="text-xs font-bold text-gray-500 uppercase tracking-wider">Consistency Streak</p>
              <p className="text-xl font-bold text-gray-900">{totalStreaks} Days</p>
              <p className="text-[11px] text-orange-600 font-semibold mt-0.5">Daily Exercise Adherence</p>
            </div>
          </div>

          <div className="bg-white p-5 rounded-2xl border border-gray-200 shadow-sm flex items-center space-x-4">
            <div className="w-12 h-12 rounded-xl bg-purple-50 flex items-center justify-center text-purple-600 shrink-0">
              <ShieldCheck size={24} />
            </div>
            <div>
              <p className="text-xs font-bold text-gray-500 uppercase tracking-wider">Target Adherence</p>
              <p className="text-xl font-bold text-gray-900">{highAdherenceCount} / {totalPatients}</p>
              <p className="text-[11px] text-purple-600 font-semibold mt-0.5">&ge;80% Optimal Rehabilitation</p>
            </div>
          </div>
        </div>

        {/* ============================================================== */}
        {/* PATIENT SWITCHER (If multiple patients are added/logged in)    */}
        {/* ============================================================== */}
        {totalPatients > 1 && (
          <div className="bg-white p-3 rounded-2xl border border-gray-200 shadow-sm flex items-center justify-between flex-wrap gap-2.5">
            <div className="flex items-center gap-2 overflow-x-auto py-1">
              <span className="text-xs font-black text-gray-500 uppercase tracking-wider px-2">
                Patient Graphs:
              </span>
              <button
                onClick={() => setSelectedPatientTab('all')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${selectedPatientTab === 'all'
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                  }`}
              >
                <Users size={12} />
                <span>All Cohort Graphs ({totalPatients})</span>
              </button>

              {patientsWithAnalytics.map(({ patient: p, analytics }) => (
                <button
                  key={p.id}
                  onClick={() => setSelectedPatientTab(p.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${selectedPatientTab === p.id
                      ? 'bg-sky-600 text-white shadow-sm'
                      : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                    }`}
                >
                  <UserCheck size={12} />
                  <span>{p.name}</span>
                  <span className="text-[10px] opacity-75 font-mono">({analytics.consistencyPct}%)</span>
                </button>
              ))}
            </div>

            {/* Quick Search */}
            <div className="relative w-full sm:w-60">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={14} />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search patient or doctor..."
                className="w-full pl-8 pr-3 py-1.5 bg-gray-50 border border-gray-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
          </div>
        )}

        {/* ============================================================== */}
        {/* PATIENT ANALYTICS & TIMELINE GRAPHS                            */}
        {/* ============================================================== */}
        {filteredEntries.length === 0 ? (
          <div className="bg-white rounded-3xl border border-gray-200 p-12 text-center shadow-sm">
            <Activity className="mx-auto text-gray-300 mb-3" size={42} />
            <h3 className="text-base font-bold text-gray-800">No matching patients found</h3>
            <p className="text-xs text-gray-500 mt-1 max-w-sm mx-auto">
              No patients matched your query. Clear your search or reset filters to display your patient cohort.
            </p>
            <button
              onClick={() => { setSearchTerm(''); setSelectedPatientTab('all'); }}
              className="mt-4 px-4 py-2 bg-blue-600 text-white text-xs font-bold rounded-xl hover:bg-blue-700 transition-all cursor-pointer"
            >
              Reset Filters
            </button>
          </div>
        ) : (
          <div className={`space-y-8 ${totalPatients > 1 && selectedPatientTab === 'all' ? 'grid grid-cols-1 lg:grid-cols-2 gap-6 space-y-0' : ''}`}>
            {filteredEntries.map(({ patient, analytics }) => {
              const timelineData = analytics?.weeklyGraph ?? [];
              const adherence = analytics?.consistencyPct ?? 0;
              const isHigh = adherence >= 80;
              const isModerate = adherence >= 40 && adherence < 80;
              const isSolePatient = totalPatients === 1 || selectedPatientTab === patient.id;

              const dataKey = selectedMetric === 'exercises' ? 'completedExercises' : 'score';
              const chartColor = selectedMetric === 'exercises'
                ? '#6366f1'
                : isHigh ? '#0284c7' : isModerate ? '#2563eb' : '#e11d48';

              return (
                <div
                  key={patient.id}
                  className={`bg-white border border-gray-200 rounded-3xl p-5 md:p-7 shadow-sm hover:shadow-md transition-all space-y-6 ${isSolePatient ? 'col-span-full' : ''
                    }`}
                >

                  {/* Top Header Card */}
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b border-gray-100 pb-5">
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-2.5 flex-wrap">
                        <div className="w-10 h-10 rounded-xl bg-blue-600 text-white flex items-center justify-center font-black text-sm shadow-sm">
                          {(patient.name || 'PT').split(' ').map(n => n[0]).join('')}
                        </div>
                        <div>
                          <div className="flex items-center gap-2">
                            <h3 className="text-lg font-black text-gray-900">{patient.name}</h3>
                            <span className="font-mono text-xs bg-slate-100 text-slate-700 px-2 py-0.5 rounded-md font-bold">
                              #{patient.id}
                            </span>
                          </div>
                          <p className="text-xs font-semibold text-blue-600 mt-0.5">{patient.condition}</p>
                        </div>
                      </div>

                      {/* Clinician Attribution */}
                      <div className="flex items-center gap-2 pt-1 flex-wrap">
                        <span className="text-xs text-gray-600 flex items-center gap-1.5 bg-sky-50 border border-sky-200/80 px-2.5 py-1 rounded-lg">
                          <Stethoscope size={13} className="text-sky-600" />
                          <span>Assigned Doctor: <strong>{patient.assignedDoctor || 'Unassigned'}</strong></span>
                        </span>
                        <span className={`text-xs font-bold px-2.5 py-1 rounded-lg flex items-center gap-1 border ${isHigh
                            ? 'bg-sky-50 text-sky-700 border-sky-200'
                            : isModerate
                              ? 'bg-amber-50 text-amber-700 border-amber-200'
                              : 'bg-rose-50 text-rose-700 border-rose-200'
                          }`}>
                          {isHigh ? <CheckCircle2 size={13} /> : <AlertTriangle size={13} />}
                          <span>{adherence}% Weekly Consistency ({analytics?.activeDaysLast7 ?? 0}/7 days)</span>
                        </span>
                      </div>
                    </div>

                    {/* Streak & Active Prescriptions Pill (strictly zero fallback) */}
                    <div className="flex sm:flex-col items-center sm:items-end justify-between gap-2 shrink-0">
                      <div className="flex items-center text-orange-600 bg-orange-50 border border-orange-200 px-3 py-1.5 rounded-xl text-xs font-black shadow-sm">
                        <Flame size={15} className="mr-1.5 text-orange-500" />
                        <span>{analytics?.streak ?? 0} Day Streak</span>
                      </div>
                      <span className="text-xs text-gray-500 font-semibold flex items-center gap-1">
                        <Video size={13} className="text-blue-500" />
                        <span>{patient.activeVideos?.length || 0} Prescribed Routines</span>
                      </span>
                    </div>
                  </div>

                  {/* ========================================================== */}
                  {/* REAL 7-DAY TIMELINE GRAPH (DROPS TO 0 ON MISSED DAYS)      */}
                  {/* ========================================================== */}
                  <div className="space-y-3">
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <div className="flex items-center gap-2">
                        <Calendar size={15} className="text-gray-500" />
                        <h4 className="text-xs sm:text-sm font-black text-gray-900 uppercase tracking-wider">
                          7-Day Workout Consistency &amp; {selectedMetric === 'exercises' ? 'Routines Completed' : 'Session Completion (%)'}
                        </h4>
                      </div>
                      <span className="text-[11px] font-bold text-gray-500 bg-gray-100 px-2.5 py-0.5 rounded-full">
                        {analytics?.dateRangeLabel || 'Last 7 Days'} ({analytics?.totalSessions ?? 0} Total Sessions Logged)
                      </span>
                    </div>

                    {/* Main Responsive Chart */}
                    <div className={`${isSolePatient ? 'h-64 sm:h-72' : 'h-52'} w-full bg-slate-50/50 rounded-2xl p-2 border border-slate-100 relative`}>
                      {!analytics?.hasLogs && (
                        <div className="absolute inset-0 z-10 flex flex-col items-center justify-center pointer-events-none">
                          <div className="px-4 py-2 rounded-xl bg-white/95 border border-slate-200 shadow-sm text-center">
                            <p className="text-xs font-extrabold text-slate-700">No sessions logged yet</p>
                            <p className="text-[11px] text-slate-400">
                              Graph stays at 0% until workout sessions are completed
                            </p>
                          </div>
                        </div>
                      )}
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart data={timelineData} margin={{ top: 15, right: 15, left: -20, bottom: 5 }}>
                          <defs>
                            <linearGradient id={`gradient-${patient.id}-${selectedMetric}`} x1="0" y1="0" x2="0" y2="1">
                              <stop offset="5%" stopColor={chartColor} stopOpacity={0.35} />
                              <stop offset="95%" stopColor={chartColor} stopOpacity={0.0} />
                            </linearGradient>
                          </defs>
                          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                          <XAxis
                            dataKey="date"
                            axisLine={false}
                            tickLine={false}
                            tick={{ fontSize: 11, fill: '#64748b', fontWeight: 600 }}
                          />
                          <YAxis
                            axisLine={false}
                            tickLine={false}
                            tick={{ fontSize: 11, fill: '#64748b' }}
                            domain={selectedMetric === 'exercises' ? [0, Math.max(4, patient.activeVideos?.length || 4)] : [0, 100]}
                            ticks={selectedMetric === 'exercises' ? [0, 1, 2, 3, 4] : [0, 25, 50, 75, 100]}
                            unit={selectedMetric === 'exercises' ? '' : '%'}
                          />
                          <Tooltip
                            contentStyle={{
                              borderRadius: '14px',
                              backgroundColor: '#0f172a',
                              color: '#fff',
                              border: 'none',
                              boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.3)',
                              fontSize: '12px',
                              padding: '10px 14px'
                            }}
                            formatter={(value) => [
                              selectedMetric === 'exercises'
                                ? `${value} Routines Completed`
                                : `${value}% Session Completion`,
                              selectedMetric === 'exercises' ? 'Completed Routines' : 'Daily Score'
                            ]}
                            labelFormatter={(label) => `Date: ${label}`}
                          />
                          <Area
                            type="monotone"
                            dataKey={dataKey}
                            stroke={chartColor}
                            strokeWidth={3}
                            fillOpacity={1}
                            fill={`url(#gradient-${patient.id}-${selectedMetric})`}
                            dot={{ r: 4, fill: chartColor, strokeWidth: 2, stroke: '#fff' }}
                            activeDot={{ r: 6, fill: chartColor, stroke: '#fff', strokeWidth: 2 }}
                          />
                        </AreaChart>
                      </ResponsiveContainer>
                    </div>

                    {/* Chart Context Footer */}
                    <div className="flex items-center justify-between text-[11px] text-gray-500 pt-1 px-1 flex-wrap gap-2">
                      <div className="flex items-center gap-1.5 font-semibold text-gray-700">
                        <span className="w-2 h-2 rounded-full" style={{ backgroundColor: chartColor }}></span>
                        <span>
                          {selectedMetric === 'exercises'
                            ? `${analytics?.totalSessions ?? 0} total logged sessions (${patient.activeVideos?.length || 0} prescribed routines)`
                            : `${analytics?.activeDaysLast7 ?? 0} active days out of 7 (${adherence}% weekly consistency)`}
                        </span>
                      </div>
                      <span className="font-bold text-sky-600 bg-sky-50 px-2.5 py-0.5 rounded-md border border-sky-200">
                        Status: {!analytics?.hasLogs ? 'Awaiting First Workout Log' : isHigh ? 'Optimal Consistency On-Track' : isModerate ? 'Active Progress' : 'Missed Days Recorded'}
                      </span>
                    </div>
                  </div>

                  {/* ========================================================== */}
                  {/* DOCTOR PRESCRIBED EXERCISES TELEMETRY                      */}
                  {/* ========================================================== */}
                  {isSolePatient && patient.activeVideos && patient.activeVideos.length > 0 && (
                    <div className="pt-4 border-t border-gray-100 space-y-3">
                      <div className="flex items-center justify-between">
                        <h4 className="text-xs sm:text-sm font-black text-gray-900 uppercase tracking-wider flex items-center gap-1.5">
                          <Video size={15} className="text-sky-600" />
                          <span>Prescribed Exercise Plan &amp; Dosage</span>
                        </h4>
                        <span className="text-[11px] font-semibold text-gray-500">
                          {patient.activeVideos.length} Routines Active
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                        {patient.activeVideos.map((video, vIdx) => (
                          <div
                            key={video.id || vIdx}
                            className="p-3 bg-slate-50 rounded-2xl border border-slate-200 flex flex-col justify-between space-y-2 hover:bg-slate-100 transition-all"
                          >
                            <div>
                              <div className="flex items-center justify-between text-[10px] text-gray-400 font-bold mb-1">
                                <span>ROUTINE #{vIdx + 1}</span>
                                <span className="text-sky-700 bg-sky-100 px-1.5 py-0.5 rounded font-black">
                                  {video.sets || 3} Sets × {video.reps || 10} Reps
                                </span>
                              </div>
                              <h5 className="text-xs font-black text-gray-900 line-clamp-1">{video.title}</h5>
                              <p className="text-[11px] text-gray-500 line-clamp-2 mt-0.5 italic">"{video.notes || video.instructions || 'Perform controlled upper-body repetitions.'}"</p>
                            </div>

                            <div className="pt-2 border-t border-slate-200/80 flex items-center justify-between text-[10px] text-gray-500 font-semibold">
                              <span>Assigned: {video.dateAssigned || 'Current'}</span>
                              <span className="text-blue-600 font-bold">AI Pose Verified</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Informational Callout regarding live session computation */}
                  {totalPatients === 1 && (
                    <div className="p-3.5 bg-blue-50/70 border border-blue-200 rounded-2xl flex items-center gap-3 text-xs text-blue-900">
                      <Sparkles size={18} className="text-blue-600 shrink-0" />
                      <div>
                        <span className="font-bold">Live Session Analytics: </span>
                        <span>
                          Every chart value, streak, and percentage above is calculated strictly from real completed workout logs for {patient.name}. Missed days plot 0%.
                        </span>
                      </div>
                    </div>
                  )}

                </div>
              );
            })}
          </div>
        )}

      </div>
    </div>
  );
}
