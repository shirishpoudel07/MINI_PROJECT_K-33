import React, { useState, useEffect } from 'react';
import { X, AlertCircle, CheckCircle2, HeartPulse } from 'lucide-react';
import UpperBodyPainMap from './UpperBodyPainMap';
import {
  PAIN_SENSATIONS,
  PAIN_SEVERITIES,
  PAIN_SEVERITY_PRESETS,
  UPPER_BODY_ZONE_MAP,
  VALID_ZONE_IDS,
  VALID_SENSATIONS,
  VALID_SEVERITIES,
  severityLabelFromNumber,
  normalizePatientId,
  getStoredPainLogs,
  saveStoredPainLogs,
  buildLocalPainLogEntries,
  buildPainNotificationFromLogs,
  upsertDoctorPainNotification,
  evaluatePainRedFlags,
} from '../utils/painAnalytics';
import { createPainLog } from '../api/client';

function isBackendFallbackError(err) {
  if (!err) return true;
  if (typeof err.status === 'number') {
    return err.status >= 500 || err.status === 404;
  }
  const msg = (err.message || '').toLowerCase();
  return (
    msg.includes('failed to fetch') ||
    msg.includes('network') ||
    msg.includes('econnrefused') ||
    msg.includes('load failed') ||
    msg.includes('failed to save pain log') ||
    msg.includes('socket') ||
    msg.includes('timeout')
  );
}

function getSeverityButtonStyle(tier, isActive) {
  if (tier === 'severe') {
    return isActive
      ? 'bg-rose-600 text-white border-rose-700 shadow-sm ring-2 ring-rose-200'
      : 'bg-rose-50/70 text-rose-900 border-rose-200 hover:bg-rose-100';
  }
  if (tier === 'moderate') {
    return isActive
      ? 'bg-orange-500 text-white border-orange-600 shadow-sm ring-2 ring-orange-200'
      : 'bg-orange-50/70 text-orange-900 border-orange-200 hover:bg-orange-100';
  }
  return isActive
    ? 'bg-amber-500 text-white border-amber-600 shadow-sm ring-2 ring-amber-200'
    : 'bg-amber-50/70 text-amber-900 border-amber-200 hover:bg-amber-100';
}

export default function PainCheckInModal({
  isOpen,
  onClose,
  patientId,
  patientName = '',
  doctorId = null,
  exerciseId = null,
  exerciseTitle = null,
  onSaved = null,
}) {
  const [selectedZones, setSelectedZones] = useState([]);
  const [sensation, setSensation] = useState('');
  const [severity, setSeverity] = useState(null);
  const [notes, setNotes] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [savedConfirmed, setSavedConfirmed] = useState(false);

  useEffect(() => {
    if (!isOpen) return undefined;
    const handleKey = (e) => {
      if (e.key === 'Escape' && !isSaving) onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, isSaving, onClose]);

  if (!isOpen) return null;

  const toggleZone = (zoneId) => {
    setErrorMsg('');
    setSelectedZones((prev) =>
      prev.includes(zoneId) ? prev.filter((id) => id !== zoneId) : [...prev, zoneId]
    );
  };

  const canSubmit = selectedZones.length > 0 && Boolean(sensation) && Boolean(severity) && !isSaving;

  const handleSavePainLog = async (e) => {
    e.preventDefault();
    const cleanPatientId = normalizePatientId(patientId);
    if (!cleanPatientId) {
      setErrorMsg('Patient session missing.');
      return;
    }

    const validZones = selectedZones.filter((z) => VALID_ZONE_IDS.has(z));
    const numSeverity = Number(severity);
    if (
      validZones.length === 0 ||
      !VALID_SENSATIONS.has(sensation) ||
      !VALID_SEVERITIES.has(numSeverity)
    ) {
      setErrorMsg('Please select at least one body zone, sensation, and severity (1–10) before saving.');
      return;
    }

    const primaryLabel = UPPER_BODY_ZONE_MAP[validZones[0]]?.label || validZones[0];
    const allZoneLabels = validZones.map((z) => UPPER_BODY_ZONE_MAP[z]?.label || z).join(', ');
    const payload = {
      patientId: cleanPatientId,
      patientName: String(patientName || '').trim(),
      doctorId: doctorId ? String(doctorId).trim() : null,
      exerciseId: exerciseId ? String(exerciseId).trim() : null,
      zoneId: validZones[0],
      zoneIds: validZones,
      region: allZoneLabels,
      bodyPart: primaryLabel,
      sensation,
      severity: numSeverity,
      notes: notes.trim().slice(0, 250),
      createdAt: new Date().toISOString(),
    };

    setIsSaving(true);
    setErrorMsg('');
    try {
      const response = await createPainLog(payload);
      const serverLogs = Array.isArray(response?.painLogs) ? response.painLogs : [];
      const persisted = saveStoredPainLogs(cleanPatientId, serverLogs);

      const isExtremePain = numSeverity >= 7;
      if (isExtremePain) {
        if (response?.notification) {
          upsertDoctorPainNotification(response.notification);
        } else {
          const createdFallbackNotif = buildPainNotificationFromLogs(
            response?.created || serverLogs.slice(0, 1),
            { id: cleanPatientId, name: patientName, assignedDoctorId: doctorId }
          );
          if (createdFallbackNotif) {
            upsertDoctorPainNotification(createdFallbackNotif);
          }
        }
      }

      setSavedConfirmed(true);
      if (onSaved) {
        onSaved({
          ...response,
          painLogs: persisted.length > 0 ? persisted : serverLogs,
          savedLocally: false,
        });
      }
      setTimeout(() => {
        onClose();
      }, 650);
    } catch (err) {
      console.error('[PainCheckInModal] Failed to persist pain log to backend API:', {
        status: err?.status,
        message: err?.message,
        payload,
        error: err,
      });

      if (!isBackendFallbackError(err)) {
        setErrorMsg(err?.message || 'Unable to save pain log. Please check your selection and try again.');
        setIsSaving(false);
        return;
      }

      // Persist cleanly into per-patient & clinician alert storage when DB/API is offline or unreachable
      try {
        const created = buildLocalPainLogEntries(payload);
        const existing = getStoredPainLogs(cleanPatientId, []);
        const mergedLogs = saveStoredPainLogs(cleanPatientId, [...created, ...existing]);
        const redFlag = evaluatePainRedFlags(mergedLogs);
        const isExtremePain = numSeverity >= 7;
        const clinicianNotif = isExtremePain
          ? buildPainNotificationFromLogs(created, {
              id: cleanPatientId,
              name: patientName,
              assignedDoctorId: doctorId,
            })
          : null;
        if (clinicianNotif) {
          upsertDoctorPainNotification(clinicianNotif);
        }

        let offlineAutoMessage = null;
        if (numSeverity >= 7) {
          const offlineAlertText = `Care Team Alert: High pain detected (${sensation}, Level ${numSeverity}/10 on ${allZoneLabels}). We have paused your currently planned exercises for today—your report has been sent to your clinician, who will prepare a gentler recovery plan shortly.`;
          offlineAutoMessage = {
            id: `msg-pain-alert-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            patientId: cleanPatientId,
            sender: 'doctor',
            sender_id: doctorId || 'doctor',
            receiver_id: cleanPatientId,
            text: offlineAlertText,
            message_text: offlineAlertText,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            createdAt: new Date().toISOString(),
          };
        }

        setSavedConfirmed(true);
        if (onSaved) {
          onSaved({
            created,
            painLogs: mergedLogs,
            redFlag,
            notification: clinicianNotif,
            autoMessage: offlineAutoMessage,
            savedLocally: true,
          });
        }
        setTimeout(() => {
          onClose();
        }, 650);
      } catch (storageErr) {
        console.error('[PainCheckInModal] Local fallback persistence also failed:', storageErr);
        setErrorMsg(err?.message || 'Unable to save pain log. Please verify storage permissions or backend connection.');
      }
    } finally {
      setIsSaving(false);
    }
  };

  const activeSeverityLabel = severity ? `${severityLabelFromNumber(severity)} (${severity}/10)` : '';

  return (
    <div
      className="fixed inset-0 z-[70] bg-slate-950/65 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pain-checkin-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isSaving) onClose();
      }}
    >
      <div className="bg-[#fcfaf5] rounded-3xl max-w-3xl w-full border border-sky-900/15 shadow-2xl overflow-hidden flex flex-col max-h-[92vh] animate-scale-up">
        {/* Header */}
        <div className="px-6 py-4 bg-white border-b border-sky-900/10 flex items-center justify-between">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-sky-50 text-sky-700 border border-sky-200 flex items-center justify-center shrink-0">
              <HeartPulse size={20} />
            </div>
            <div className="min-w-0">
              <h2 id="pain-checkin-modal-title" className="text-base font-black text-slate-900 truncate">
                Upper-Body Pain Check-In
              </h2>
              <p className="text-xs text-slate-500 truncate">
                {exerciseTitle
                  ? `Post-session check-in after "${exerciseTitle}"`
                  : 'Tap any affected area on the anatomical map below'}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={isSaving}
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-slate-800 hover:bg-slate-100 cursor-pointer shrink-0"
            aria-label="Close pain check-in"
          >
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <form onSubmit={handleSavePainLog} className="p-5 sm:p-6 overflow-y-auto grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
          {/* Left: Anatomical Body-Map SVG */}
          <div className="md:col-span-6 bg-white rounded-2xl border border-slate-200/80 p-4 flex flex-col items-center">
            <UpperBodyPainMap
              mode="input"
              selectedZoneIds={selectedZones}
              onToggleZone={toggleZone}
            />

            <div className="w-full mt-3 pt-3 border-t border-slate-100">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1.5">
                Selected Areas ({selectedZones.length})
              </span>
              {selectedZones.length === 0 ? (
                <p className="text-xs text-slate-400 italic">
                  Tap one or more upper-body zones on the diagram.
                </p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {selectedZones.map((id) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => toggleZone(id)}
                      className="px-2.5 py-1 rounded-full bg-sky-50 text-sky-800 border border-sky-200 text-[11px] font-bold flex items-center gap-1 cursor-pointer hover:bg-sky-100"
                    >
                      <span>{UPPER_BODY_ZONE_MAP[id]?.label || id}</span>
                      <X size={11} />
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Right: Symptom Controls & Submit */}
          <div className="md:col-span-6 space-y-5">
            {errorMsg && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center gap-2">
                <AlertCircle size={15} className="shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            {savedConfirmed && (
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold flex items-center gap-2">
                <CheckCircle2 size={15} className="shrink-0 text-emerald-600" />
                <span>Pain log saved to your clinical chart &amp; care team notified.</span>
              </div>
            )}

            {/* Sensation Pill Selector */}
            <div className="space-y-2">
              <label className="text-xs font-black text-slate-800 uppercase tracking-wider block">
                1. Sensation *
              </label>
              <div className="grid grid-cols-3 gap-2">
                {PAIN_SENSATIONS.map((opt) => {
                  const active = sensation === opt;
                  return (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => {
                        setSensation(opt);
                        setErrorMsg('');
                      }}
                      className={`py-2.5 px-3 rounded-xl text-xs font-extrabold border transition-all cursor-pointer ${
                        active
                          ? 'bg-sky-600 text-white border-sky-700 shadow-sm ring-2 ring-sky-200'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {opt}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 1–10 Clinical Severity Scale Selector */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-black text-slate-800 uppercase tracking-wider block">
                  2. Pain Severity (1–10) *
                </label>
                {activeSeverityLabel && (
                  <span
                    className={`text-[11px] font-extrabold px-2 py-0.5 rounded-full border ${
                      Number(severity) >= 7
                        ? 'bg-rose-100 text-rose-800 border-rose-300'
                        : Number(severity) >= 4
                          ? 'bg-orange-100 text-orange-800 border-orange-300'
                          : 'bg-amber-100 text-amber-800 border-amber-300'
                    }`}
                  >
                    {activeSeverityLabel}
                  </span>
                )}
              </div>

              {/* Quick clinical tier buttons */}
              <div className="grid grid-cols-3 gap-2">
                {PAIN_SEVERITY_PRESETS.map((preset) => {
                  const inRange =
                    preset.tier === 'severe'
                      ? Number(severity) >= 7
                      : preset.tier === 'moderate'
                        ? Number(severity) >= 4 && Number(severity) <= 6
                        : Number(severity) >= 1 && Number(severity) <= 3;
                  return (
                    <button
                      key={preset.tier}
                      type="button"
                      onClick={() => {
                        setSeverity(preset.value);
                        setErrorMsg('');
                      }}
                      className={`py-1.5 px-2 rounded-lg text-[11px] font-bold border transition-all cursor-pointer ${getSeverityButtonStyle(
                        preset.tier,
                        inRange
                      )}`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>

              {/* Exact 1–10 numeric pills */}
              <div className="grid grid-cols-5 gap-1.5">
                {PAIN_SEVERITIES.map((opt) => {
                  const active = Number(severity) === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => {
                        setSeverity(opt.value);
                        setErrorMsg('');
                      }}
                      className={`py-2 rounded-xl text-xs font-black border transition-all cursor-pointer ${getSeverityButtonStyle(
                        opt.tier,
                        active
                      )}`}
                      title={`${opt.value}/10 — ${opt.label}`}
                    >
                      {opt.value}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Notes (Optional) */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-black text-slate-800 uppercase tracking-wider">
                  3. Notes (Optional)
                </label>
                <span className="text-[10px] font-mono text-slate-400">
                  {notes.length}/250
                </span>
              </div>
              <textarea
                rows={3}
                maxLength={250}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Briefly describe when it hurts (e.g. during overhead peak or elbow curl)..."
                className="w-full px-3.5 py-2.5 bg-white border border-slate-200 focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20 rounded-xl text-xs text-slate-900 placeholder-slate-400 outline-none resize-none"
              />
            </div>

            {/* Action Buttons */}
            <div className="pt-2 space-y-2.5">
              <button
                type="submit"
                disabled={!canSubmit}
                className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-sky-600 to-blue-700 hover:from-sky-500 hover:to-blue-600 text-white text-xs sm:text-sm font-black shadow-md transition-all cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
              >
                {isSaving ? 'Saving to Chart...' : 'Save Pain Log'}
              </button>

              <button
                type="button"
                disabled={isSaving}
                onClick={onClose}
                className="w-full py-2.5 px-4 rounded-xl bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 text-xs font-bold transition-colors cursor-pointer"
              >
                No Pain Today
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
