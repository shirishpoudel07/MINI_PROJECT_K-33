export const UPPER_BODY_ZONES = [
  {
    id: 'neck',
    label: 'Neck',
    side: 'Center',
    cx: 160,
    cy: 76,
    r: 17,
    hint: 'Cervical / Upper Trap',
  },
  {
    id: 'right_shoulder',
    label: 'Right Shoulder',
    side: 'Right',
    cx: 96,
    cy: 118,
    r: 21,
    hint: 'Anatomical Right Deltoid / Rotator Cuff',
  },
  {
    id: 'left_shoulder',
    label: 'Left Shoulder',
    side: 'Left',
    cx: 224,
    cy: 118,
    r: 21,
    hint: 'Anatomical Left Deltoid / Rotator Cuff',
  },
  {
    id: 'upper_torso',
    label: 'Upper Torso',
    side: 'Center',
    cx: 160,
    cy: 152,
    r: 26,
    hint: 'Upper Chest / Scapular Ribcage',
  },
  {
    id: 'right_elbow',
    label: 'Right Elbow',
    side: 'Right',
    cx: 70,
    cy: 190,
    r: 17,
    hint: 'Anatomical Right Elbow Joint',
  },
  {
    id: 'left_elbow',
    label: 'Left Elbow',
    side: 'Left',
    cx: 250,
    cy: 190,
    r: 17,
    hint: 'Anatomical Left Elbow Joint',
  },
  {
    id: 'right_wrist',
    label: 'Right Wrist',
    side: 'Right',
    cx: 54,
    cy: 264,
    r: 15,
    hint: 'Anatomical Right Wrist / Hand',
  },
  {
    id: 'left_wrist',
    label: 'Left Wrist',
    side: 'Left',
    cx: 266,
    cy: 264,
    r: 15,
    hint: 'Anatomical Left Wrist / Hand',
  },
];

export const UPPER_BODY_ZONE_MAP = Object.fromEntries(UPPER_BODY_ZONES.map((z) => [z.id, z]));
export const VALID_ZONE_IDS = new Set(UPPER_BODY_ZONES.map((z) => z.id));

export function resolveZoneId(rawZone) {
  const clean = String(rawZone || '').trim();
  if (!clean) return '';
  if (VALID_ZONE_IDS.has(clean)) return clean;

  const normalizedKey = clean.toLowerCase().replace(/[\s-]+/g, '_');
  if (VALID_ZONE_IDS.has(normalizedKey)) return normalizedKey;

  const labelMatch = UPPER_BODY_ZONES.find(
    (z) => z.label.toLowerCase() === clean.toLowerCase()
  );
  return labelMatch ? labelMatch.id : '';
}

export const PAIN_SENSATIONS = ['Sharp', 'Stiff', 'Sore'];
export const VALID_SENSATIONS = new Set(PAIN_SENSATIONS);

export const PAIN_SEVERITY_VALUES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
export const VALID_SEVERITIES = new Set(PAIN_SEVERITY_VALUES);

export const PAIN_SEVERITIES = PAIN_SEVERITY_VALUES.map((value) => ({
  value,
  label: value >= 7 ? 'Severe' : value >= 4 ? 'Moderate' : 'Mild',
  tier: value >= 7 ? 'severe' : value >= 4 ? 'moderate' : 'mild',
}));

export const PAIN_SEVERITY_PRESETS = [
  { value: 2, label: 'Mild (1-3)', tier: 'mild' },
  { value: 5, label: 'Moderate (4-6)', tier: 'moderate' },
  { value: 8, label: 'Severe (7-10)', tier: 'severe' },
];

export const TIMEFRAME_OPTIONS = [
  { id: '7d', label: 'Last 7 Days' },
  { id: '30d', label: 'Last 30 Days' },
  { id: 'all', label: 'All Time' },
];

export const DOCTOR_NOTIFICATIONS_KEY = 'virtuheal_doctor_notifications';
export const PAIN_NOTIFICATION_EVENT = 'virtuheal_pain_notification';

export function severityLabelFromNumber(sev) {
  const num = Number(sev) || 1;
  if (num >= 7) return 'Severe';
  if (num >= 4) return 'Moderate';
  return 'Mild';
}

export function severityTierFromStats(avgSeverity, hasRecentHighPriority) {
  const rounded = Math.round(Number(avgSeverity) * 10) / 10;
  if (hasRecentHighPriority || rounded >= 7) return 'severe';
  if (rounded >= 4) return 'moderate';
  if (rounded >= 1) return 'mild';
  return 'none';
}

export function isHighPriorityPainLog(log) {
  if (!log) return false;
  return Number(log.severity) >= 7;
}

export function normalizePatientId(rawId) {
  const str = String(rawId || '').trim();
  if (!str) return '';
  return str.startsWith('#') ? str.slice(1) : str;
}

export function formatPainTimestamp(isoOrDate) {
  if (!isoOrDate) return '';
  const d = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function filterPainLogsByTimeframe(logs = [], timeframe = '7d', referenceDate = new Date()) {
  const list = Array.isArray(logs) ? logs : [];
  if (timeframe === 'all') return list;

  const days = timeframe === '30d' ? 30 : 7;
  const cutoffMs = referenceDate.getTime() - days * 24 * 60 * 60 * 1000;

  return list.filter((log) => {
    const t = new Date(log?.createdAt).getTime();
    return Number.isFinite(t) && t >= cutoffMs;
  });
}

export function evaluatePainRedFlags(logs = [], referenceDate = new Date()) {
  const list = Array.isArray(logs) ? logs : [];
  const normalizedSorted = list
    .map((l) => normalizePainLogEntry(l))
    .filter(Boolean)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  const newestLog = normalizedSorted[0] || null;
  if (!newestLog || Number(newestLog.severity) < 7) {
    return {
      isRedFlag: false,
      highPriorityCount48h: 0,
      sharpSevereCount48h: 0,
      repeatedSevereZones7d: [],
      reasons: [],
    };
  }

  const refMs = referenceDate.getTime();
  const cutoff48h = refMs - 48 * 60 * 60 * 1000;
  const cutoff7d = refMs - 7 * 24 * 60 * 60 * 1000;

  const highPriority48h = [];
  const severe7dByZone = new Map();

  for (const log of normalizedSorted) {
    const resolvedZone = resolveZoneId(log.zoneId || log.region || log.bodyPart);
    if (!resolvedZone) continue;

    const t = new Date(log.createdAt).getTime();
    if (!Number.isFinite(t)) continue;

    const sev = Number(log.severity);
    if (t >= cutoff48h && sev >= 7) {
      highPriority48h.push({ ...log, zoneId: resolvedZone });
    }
    if (t >= cutoff7d && sev >= 7) {
      severe7dByZone.set(resolvedZone, (severe7dByZone.get(resolvedZone) || 0) + 1);
    }
  }

  const repeatedSevereZones7d = Array.from(severe7dByZone.entries())
    .filter(([, count]) => count >= 3)
    .map(([zoneId, count]) => ({
      zoneId,
      label: UPPER_BODY_ZONE_MAP[zoneId]?.label || zoneId,
      count,
    }));

  const reasons = [];
  if (highPriority48h.length > 0) {
    const latest = highPriority48h[0];
    reasons.push(
      `${latest.sensation} (${latest.severity}/10) pain logged at ${UPPER_BODY_ZONE_MAP[latest.zoneId]?.label || latest.zoneId} within the last 48 hours`
    );
  }
  for (const rz of repeatedSevereZones7d) {
    reasons.push(`${rz.label}: ${rz.count} Severe reports (>=7/10) in the last 7 days`);
  }

  return {
    isRedFlag: highPriority48h.length > 0 || repeatedSevereZones7d.length > 0,
    highPriorityCount48h: highPriority48h.length,
    sharpSevereCount48h: highPriority48h.length,
    repeatedSevereZones7d,
    reasons,
  };
}

export function aggregatePainByZone(filteredLogs = [], allLogsForRedFlag = filteredLogs, referenceDate = new Date()) {
  const logs = Array.isArray(filteredLogs) ? filteredLogs : [];
  const cutoff48h = referenceDate.getTime() - 48 * 60 * 60 * 1000;

  const grouped = new Map();
  for (const z of UPPER_BODY_ZONES) {
    grouped.set(z.id, []);
  }

  for (const log of logs) {
    const resolvedZone = resolveZoneId(log?.zoneId || log?.region || log?.bodyPart);
    if (log && resolvedZone && grouped.has(resolvedZone)) {
      grouped.get(resolvedZone).push({ ...log, zoneId: resolvedZone });
    }
  }

  const recentList = Array.isArray(allLogsForRedFlag) ? allLogsForRedFlag : logs;

  const statsByZone = {};
  for (const z of UPPER_BODY_ZONES) {
    const zoneLogs = grouped
      .get(z.id)
      .slice()
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    if (zoneLogs.length === 0) {
      statsByZone[z.id] = {
        zoneId: z.id,
        label: z.label,
        count: 0,
        avgSeverity: 0,
        avgSeverityRounded: 0,
        severityText: null,
        mostCommonSensation: null,
        tier: 'none',
        latestLog: null,
        hasRecentSharpSevere: false,
        hasRecentHighPriority: false,
      };
      continue;
    }

    let sevSum = 0;
    const sensationCounts = new Map();
    for (const item of zoneLogs) {
      sevSum += Number(item.severity) || 1;
      sensationCounts.set(item.sensation, (sensationCounts.get(item.sensation) || 0) + 1);
    }

    const avgSeverity = sevSum / zoneLogs.length;
    const avgSeverityRounded = Math.round(avgSeverity * 10) / 10;

    let mostCommonSensation = zoneLogs[0].sensation;
    let bestCount = -1;
    for (const [sens, c] of sensationCounts.entries()) {
      if (c > bestCount) {
        bestCount = c;
        mostCommonSensation = sens;
      }
    }

    const hasRecentHighPriority = recentList.some((l) => {
      const rz = resolveZoneId(l?.zoneId || l?.region || l?.bodyPart);
      if (rz !== z.id) return false;
      const t = new Date(l.createdAt).getTime();
      return (
        Number.isFinite(t) &&
        t >= cutoff48h &&
        Number(l.severity) >= 7
      );
    });

    const tier = severityTierFromStats(avgSeverity, hasRecentHighPriority);

    statsByZone[z.id] = {
      zoneId: z.id,
      label: z.label,
      count: zoneLogs.length,
      avgSeverity,
      avgSeverityRounded,
      severityText:
        avgSeverityRounded >= 7
          ? 'Severe'
          : avgSeverityRounded >= 4
            ? 'Moderate'
            : 'Mild',
      mostCommonSensation,
      tier,
      latestLog: zoneLogs[0],
      hasRecentSharpSevere: hasRecentHighPriority,
      hasRecentHighPriority,
    };
  }

  return statsByZone;
}

export function normalizePainLogEntry(log, fallbackPatientId = '') {
  if (!log || typeof log !== 'object') return null;
  const resolvedZone = resolveZoneId(log.zoneId || log.region || log.bodyPart);
  if (!resolvedZone) return null;

  const sensation = VALID_SENSATIONS.has(log.sensation) ? log.sensation : 'Sore';
  const rawSev = Number(log.severity);
  const clampedSev = Number.isFinite(rawSev) ? Math.min(10, Math.max(1, Math.round(rawSev))) : 1;
  const createdAt = log.createdAt || new Date().toISOString();
  const zoneMeta = UPPER_BODY_ZONE_MAP[resolvedZone];

  return {
    id:
      log.id ||
      `pain_${Date.now()}_${resolvedZone}_${Math.random().toString(36).slice(2, 6)}`,
    patientId: normalizePatientId(log.patientId || fallbackPatientId || ''),
    patientName: log.patientName ? String(log.patientName).trim() : '',
    doctorId: log.doctorId ? String(log.doctorId).trim() : null,
    exerciseId: log.exerciseId || null,
    zoneId: resolvedZone,
    region: zoneMeta?.label || resolvedZone,
    bodyPart: zoneMeta?.label || resolvedZone,
    sensation,
    severity: clampedSev,
    notes: log.notes ? String(log.notes).trim().slice(0, 250) : null,
    createdAt,
  };
}

export function mergePainLogs(primaryLogs = [], secondaryLogs = [], patientId = '') {
  const seen = new Set();
  const merged = [];

  for (const raw of [...(primaryLogs || []), ...(secondaryLogs || [])]) {
    const norm = normalizePainLogEntry(raw, patientId);
    if (!norm) continue;
    const dedupKey = norm.id || `${norm.patientId}|${norm.zoneId}|${norm.createdAt}`;
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);
    merged.push(norm);
  }

  merged.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  return merged;
}

export function getStoredPainLogs(patientId, serverLogs = []) {
  const normPid = normalizePatientId(patientId);
  let localLogs = [];
  if (normPid && typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(`pain_logs_${normPid}`);
      if (raw !== null) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          localLogs = parsed;
        }
      }
    } catch {
      // Ignore storage read errors
    }
  }
  return mergePainLogs(serverLogs, localLogs, normPid);
}

export function saveStoredPainLogs(patientId, logs = []) {
  const normPid = normalizePatientId(patientId);
  if (!normPid || typeof window === 'undefined') return [];
  const cleaned = mergePainLogs(logs, [], normPid);
  window.localStorage.setItem(`pain_logs_${normPid}`, JSON.stringify(cleaned));
  return cleaned;
}

export function buildLocalPainLogEntries({
  patientId,
  patientName = '',
  doctorId = null,
  exerciseId = null,
  zoneIds = [],
  region = null,
  bodyPart = null,
  sensation,
  severity,
  notes = '',
}) {
  const nowMs = Date.now();
  const createdAt = new Date(nowMs).toISOString();
  const cleanNotes = notes ? String(notes).trim().slice(0, 250) : null;
  const candidateZones = Array.isArray(zoneIds) && zoneIds.length > 0
    ? zoneIds
    : [region || bodyPart].filter(Boolean);
  const uniqueZones = Array.from(
    new Set(candidateZones.map(resolveZoneId).filter((z) => VALID_ZONE_IDS.has(z)))
  );
  const cleanPid = normalizePatientId(patientId);
  const clampedSev = Math.min(10, Math.max(1, Math.round(Number(severity) || 1)));

  return uniqueZones.map((zoneId, idx) => {
    const label = UPPER_BODY_ZONE_MAP[zoneId]?.label || zoneId;
    return {
      id: `pain_${nowMs}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
      patientId: cleanPid,
      patientName: String(patientName || '').trim(),
      doctorId: doctorId ? String(doctorId).trim() : null,
      exerciseId: exerciseId || null,
      zoneId,
      region: label,
      bodyPart: label,
      sensation,
      severity: clampedSev,
      notes: cleanNotes || null,
      createdAt,
    };
  });
}

export function buildPainNotificationFromLogs(logs = [], patientInfo = {}) {
  const list = Array.isArray(logs) ? logs.filter(Boolean) : [];
  if (list.length === 0) return null;

  const primary = list[0];
  const zoneLabels = Array.from(
    new Set(list.map((l) => UPPER_BODY_ZONE_MAP[l.zoneId]?.label || l.region || l.zoneId))
  ).join(', ');
  const highPriority = list.some((l) => isHighPriorityPainLog(l));
  const patName = primary.patientName || patientInfo.name || 'Patient';
  const cleanPid = normalizePatientId(primary.patientId || patientInfo.id);

  return {
    id: `n_pain_${primary.id || Date.now()}`,
    patientId: cleanPid,
    patientName: patName,
    patientCondition: patientInfo.condition || `${zoneLabels} • Tele-Rehab`,
    doctorId: primary.doctorId || patientInfo.assignedDoctorId || null,
    painLogId: primary.id,
    zoneId: primary.zoneId,
    region: zoneLabels,
    bodyPart: zoneLabels,
    sensation: primary.sensation,
    severity: primary.severity,
    notes: primary.notes || null,
    highPriority,
    isReviewed: false,
    title: highPriority
      ? `High Pain Alert: ${zoneLabels} (${primary.sensation} · ${primary.severity}/10)`
      : `Pain Check-In: ${zoneLabels} (${primary.sensation} · ${primary.severity}/10)`,
    message: `${patName} reported ${primary.sensation} pain (${primary.severity}/10) at ${zoneLabels}${
      primary.notes ? ` — "${primary.notes}"` : '.'
    }`,
    type: highPriority ? 'alert' : 'pain',
    time: 'Just now',
    isUnread: true,
    createdAt: primary.createdAt || new Date().toISOString(),
  };
}

export function parsePainNotification(notification) {
  if (!notification || typeof notification !== 'object') {
    return { isPainNotification: false };
  }

  const title = String(notification.title || '');
  const message = String(notification.message || '');
  const combined = `${title} ${message}`;

  const hasExplicitFields =
    Boolean(notification.painLogId) ||
    Boolean(notification.sensation && notification.severity !== undefined) ||
    notification.type === 'pain';

  const looksLikePainText =
    title.includes('Pain Alert') ||
    title.includes('Pain Check-In') ||
    /reported\s+(Sharp|Stiff|Sore)\s+pain/i.test(message);

  if (!hasExplicitFields && !looksLikePainText) {
    return { isPainNotification: false };
  }

  // Parse "(Sharp · 8/10)" or "Sharp pain (8/10)"
  let sensation = VALID_SENSATIONS.has(notification.sensation) ? notification.sensation : '';
  let severity = Number(notification.severity) || null;

  const badgeMatch = combined.match(/\((Sharp|Stiff|Sore)\s*[·•-]\s*(\d+)\s*\/\s*10\)/i);
  if (badgeMatch) {
    sensation = sensation || `${badgeMatch[1][0].toUpperCase()}${badgeMatch[1].slice(1).toLowerCase()}`;
    severity = severity || Number(badgeMatch[2]);
  }
  const msgMatch = combined.match(/\b(Sharp|Stiff|Sore)\b[^()]*\((\d+)\s*\/\s*10\)/i);
  if (msgMatch) {
    sensation = sensation || `${msgMatch[1][0].toUpperCase()}${msgMatch[1].slice(1).toLowerCase()}`;
    severity = severity || Number(msgMatch[2]);
  }
  if (!severity && /sharp\s*\+?\s*severe/i.test(combined)) {
    sensation = sensation || 'Sharp';
    severity = 9;
  }

  let zoneId = resolveZoneId(notification.zoneId || notification.region || notification.bodyPart);
  if (!zoneId) {
    const lowerCombined = combined.toLowerCase();
    let bestIndex = Infinity;
    for (const z of UPPER_BODY_ZONES) {
      const idx = lowerCombined.indexOf(z.label.toLowerCase());
      if (idx !== -1 && idx < bestIndex) {
        bestIndex = idx;
        zoneId = z.id;
      }
    }
  }

  const region =
    notification.region ||
    UPPER_BODY_ZONE_MAP[zoneId]?.label ||
    'Upper Body';

  const highPriority = Number(severity || 0) >= 7;

  return {
    isPainNotification: true,
    zoneId,
    region,
    sensation: sensation || 'Sore',
    severity: severity ? Math.min(10, Math.max(1, severity)) : 5,
    highPriority,
    notes: notification.notes || null,
  };
}

export function getStoredDoctorNotifications() {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(DOCTOR_NOTIFICATIONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveStoredDoctorNotifications(list = []) {
  if (typeof window === 'undefined') return [];
  const arr = Array.isArray(list) ? list.filter((n) => n && n.id) : [];
  const seen = new Set();
  const deduped = [];
  for (const n of arr) {
    if (seen.has(n.id)) continue;
    seen.add(n.id);
    deduped.push(n);
  }
  try {
    window.localStorage.setItem(DOCTOR_NOTIFICATIONS_KEY, JSON.stringify(deduped.slice(0, 60)));
  } catch {
    // Ignore storage write errors
  }
  return deduped.slice(0, 60);
}

export function upsertDoctorPainNotification(notification) {
  if (!notification || !notification.id) return [];
  const current = getStoredDoctorNotifications();
  const next = saveStoredDoctorNotifications([
    notification,
    ...current.filter((n) => n.id !== notification.id),
  ]);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(PAIN_NOTIFICATION_EVENT, { detail: notification }));
  }
  return next;
}

export function buildPainTrendSeries(logs = [], targetZoneId = null) {
  const sorted = (Array.isArray(logs) ? logs : [])
    .map((l) => normalizePainLogEntry(l))
    .filter(Boolean)
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());

  return sorted.map((log) => {
    const d = new Date(log.createdAt);
    const shortLabel = Number.isNaN(d.getTime())
      ? 'Log'
      : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    return {
      id: log.id,
      dateLabel: shortLabel,
      fullTime: formatPainTimestamp(log.createdAt),
      severity: log.severity,
      sensation: log.sensation,
      zoneId: log.zoneId,
      region: log.region,
      notes: log.notes || '',
      isHighlighted: Boolean(targetZoneId && log.zoneId === targetZoneId),
    };
  });
}

/**
 * Derives whether a patient's planned exercises must be paused due to a recent
 * high/severe pain report (`severity >= 7`), and
 * automatically clears once the assigned clinician allocates/updates a lighter
 * exercise, sends a care plan update notification, or marks the pain alert reviewed.
 */
export function evaluateHighPainSafetyLock({
  painLogs = [],
  activeVideos = [],
  notifications = [],
  clearedAtOverride = null,
} = {}) {
  const normalized = (Array.isArray(painLogs) ? painLogs : [])
    .map((l) => normalizePainLogEntry(l))
    .filter(Boolean)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  const newestLog = normalized[0] || null;
  if (!newestLog || !isHighPriorityPainLog(newestLog)) {
    return {
      isPaused: false,
      latestHighPain: null,
      latestLevel: 0,
      pauseSince: null,
    };
  }
  const latestHighPain = newestLog;

  const painMs = new Date(latestHighPain.createdAt).getTime();
  if (!Number.isFinite(painMs)) {
    return {
      isPaused: false,
      latestHighPain: null,
      latestLevel: 0,
      pauseSince: null,
    };
  }

  // Only consider logs from the last 72 hours so stale historical logs don't permanently lock
  const maxAgeMs = 72 * 60 * 60 * 1000;
  if (Date.now() - painMs > maxAgeMs) {
    return {
      isPaused: false,
      latestHighPain,
      latestLevel: latestHighPain.severity,
      pauseSince: latestHighPain.createdAt,
    };
  }

  const overrideMs = clearedAtOverride ? new Date(clearedAtOverride).getTime() : NaN;
  if (Number.isFinite(overrideMs) && overrideMs >= painMs) {
    return {
      isPaused: false,
      latestHighPain,
      latestLevel: latestHighPain.severity,
      pauseSince: latestHighPain.createdAt,
    };
  }

  const hasNewerPlanExercise = (Array.isArray(activeVideos) ? activeVideos : []).some((ex) => {
    const rawTs = ex?.updatedAt || ex?.createdAt;
    if (!rawTs) return false;
    const ms = new Date(rawTs).getTime();
    return Number.isFinite(ms) && ms > painMs;
  });

  if (hasNewerPlanExercise) {
    return {
      isPaused: false,
      latestHighPain,
      latestLevel: latestHighPain.severity,
      pauseSince: latestHighPain.createdAt,
    };
  }

  const allNotifs = Array.isArray(notifications) ? notifications : [];
  const hasNewerPlanNotif = allNotifs.some((n) => {
    if (!n) return false;
    if (n.type !== 'plan_updated' && n.type !== 'plan') return false;
    const ms = new Date(n.createdAt).getTime();
    return Number.isFinite(ms) && ms >= painMs;
  });

  if (hasNewerPlanNotif) {
    return {
      isPaused: false,
      latestHighPain,
      latestLevel: latestHighPain.severity,
      pauseSince: latestHighPain.createdAt,
    };
  }

  // If the linked pain/alert notification for this pain report was explicitly reviewed/read by clinician
  const painNotifsForReport = allNotifs.filter((n) => {
    if (!n || (n.type !== 'pain' && n.type !== 'alert')) return false;
    const ms = new Date(n.createdAt).getTime();
    return Number.isFinite(ms) && ms >= painMs - 5000;
  });

  if (
    painNotifsForReport.length > 0 &&
    painNotifsForReport.every((n) => n.isUnread === false || n.isRead === true)
  ) {
    return {
      isPaused: false,
      latestHighPain,
      latestLevel: latestHighPain.severity,
      pauseSince: latestHighPain.createdAt,
    };
  }

  return {
    isPaused: true,
    latestHighPain,
    latestLevel: latestHighPain.severity,
    pauseSince: latestHighPain.createdAt,
  };
}
