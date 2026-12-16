/**
 * Pure per-patient workout log persistence and real-time analytics calculations.
 * Computes 7-day daily completion graphs, streaks, and consistency percentages
 * strictly from actual completed workout session logs (zero mock/fallback metrics).
 */

const DAY_SHORT_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_SHORT_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * Convert any Date, YYYY-MM-DD string, or ISO timestamp into a local calendar YYYY-MM-DD key.
 */
export function toLocalDateKey(input = new Date()) {
  if (!input) return '';
  if (typeof input === 'string') {
    const trimmed = input.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      return trimmed;
    }
  }
  const d = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(d.getTime())) return '';
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function addDaysToDate(date, deltaDays) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + deltaDays);
}

/**
 * Build metadata for the last 7 calendar days ending on `referenceDate` (today).
 */
export function getLast7DayWindow(referenceDate = new Date()) {
  const days = [];
  for (let offset = -6; offset <= 0; offset += 1) {
    const d = addDaysToDate(referenceDate, offset);
    const dateKey = toLocalDateKey(d);
    const day = DAY_SHORT_NAMES[d.getDay()];
    const shortDate = `${MONTH_SHORT_NAMES[d.getMonth()]} ${d.getDate()}`;
    days.push({
      dateKey,
      day,
      date: offset === 0 ? `${shortDate} (Today)` : shortDate,
      shortDate,
      isToday: offset === 0,
    });
  }
  return days;
}

/**
 * Normalize a raw workout log entry into a canonical timestamped record.
 */
export function normalizeWorkoutLog(log, fallbackPatientId = '') {
  if (!log || typeof log !== 'object') return null;
  const dateKey = toLocalDateKey(log.date || log.completedAt);
  if (!dateKey) return null;

  const repsCompleted = Math.max(
    0,
    Number(log.repsCompleted ?? log.completedReps ?? log.reps ?? 0) || 0
  );
  const targetReps = Math.max(
    1,
    Number(log.targetReps ?? log.prescribedReps ?? 10) || 10
  );

  return {
    id: log.id || `log-${log.patientId || fallbackPatientId}-${dateKey}-${Math.random().toString(36).slice(2, 7)}`,
    patientId: log.patientId || fallbackPatientId,
    exerciseId: log.exerciseId || log.configId || log.assignmentId || '',
    assignmentId: log.assignmentId || log.id || '',
    title: log.title || 'Rehabilitation Session',
    repsCompleted,
    targetReps,
    sets: Math.max(1, Number(log.sets ?? 1) || 1),
    painLevel: Math.max(0, Number(log.painLevel ?? log.postPainScore ?? 0) || 0),
    date: dateKey,
    completedAt: log.completedAt || new Date(`${dateKey}T12:00:00`).toISOString(),
  };
}

/**
 * Merge two log arrays cleanly without duplicates.
 */
export function mergeWorkoutLogs(primaryLogs = [], secondaryLogs = [], patientId = '') {
  const seen = new Set();
  const merged = [];

  for (const raw of [...(primaryLogs || []), ...(secondaryLogs || [])]) {
    const norm = normalizeWorkoutLog(raw, patientId);
    if (!norm) continue;
    const dedupKey = norm.id || `${norm.patientId}|${norm.exerciseId}|${norm.completedAt}`;
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);
    merged.push(norm);
  }

  merged.sort((a, b) => new Date(b.completedAt).getTime() - new Date(a.completedAt).getTime());
  return merged;
}

/**
 * Read persisted workout session logs strictly for a specific `patientId` from localStorage.
 */
export function getStoredWorkoutLogs(patientId, serverLogs = []) {
  let localLogs = [];
  if (patientId && typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(`workout_logs_${patientId}`);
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
  return mergeWorkoutLogs(serverLogs, localLogs, patientId);
}

/**
 * Save persisted workout session logs strictly under `workout_logs_<patientId>`.
 */
export function saveStoredWorkoutLogs(patientId, logs = []) {
  if (!patientId || typeof window === 'undefined') return;
  try {
    const cleaned = mergeWorkoutLogs(logs, [], patientId);
    window.localStorage.setItem(`workout_logs_${patientId}`, JSON.stringify(cleaned));
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Compute consecutive-day streak walking backward from today or yesterday:
 * - Has log today -> count today + consecutive previous days
 * - No log today -> check yesterday; if present, count yesterday + consecutive previous days
 * - Neither today nor yesterday -> strictly returns 0
 */
export function calculateStreakFromLogs(logs = [], referenceDate = new Date()) {
  const activeDates = new Set();
  for (const raw of logs || []) {
    const norm = normalizeWorkoutLog(raw);
    if (!norm) continue;
    activeDates.add(norm.date);
  }

  const todayKey = toLocalDateKey(referenceDate);
  const yesterdayKey = toLocalDateKey(addDaysToDate(referenceDate, -1));

  let startOffset;
  if (activeDates.has(todayKey)) {
    startOffset = 0;
  } else if (activeDates.has(yesterdayKey)) {
    startOffset = -1;
  } else {
    return 0;
  }

  let streak = 0;
  let offset = startOffset;
  while (true) {
    const key = toLocalDateKey(addDaysToDate(referenceDate, offset));
    if (!activeDates.has(key)) break;
    streak += 1;
    offset -= 1;
  }
  return streak;
}

/**
 * Build real 7-day chart dataset ending today.
 * Any calendar day without completed workout logs explicitly plots 0 so missed days drop cleanly.
 */
export function buildWeeklyGraphData(logs = [], referenceDate = new Date()) {
  const normalizedLogs = (logs || [])
    .map((l) => normalizeWorkoutLog(l))
    .filter(Boolean);

  const logsByDate = new Map();
  for (const log of normalizedLogs) {
    if (!logsByDate.has(log.date)) {
      logsByDate.set(log.date, []);
    }
    logsByDate.get(log.date).push(log);
  }

  return getLast7DayWindow(referenceDate).map((slot) => {
    const dayLogs = logsByDate.get(slot.dateKey) || [];
    if (dayLogs.length === 0) {
      return {
        dateKey: slot.dateKey,
        day: slot.day,
        date: slot.date,
        displayLabel: `${slot.day} (${slot.date})`,
        score: 0,
        completedExercises: 0,
        repsCompleted: 0,
        sessionsCount: 0,
      };
    }

    const totalPct = dayLogs.reduce((sum, l) => {
      const pct = Math.min(100, Math.round((l.repsCompleted / Math.max(1, l.targetReps)) * 100));
      return sum + pct;
    }, 0);

    const uniqueExercises = new Set(
      dayLogs.map((l) => l.exerciseId || l.assignmentId || l.title)
    );

    const repsCompleted = dayLogs.reduce((sum, l) => sum + l.repsCompleted, 0);

    return {
      dateKey: slot.dateKey,
      day: slot.day,
      date: slot.date,
      displayLabel: `${slot.day} (${slot.date})`,
      score: Math.round(totalPct / dayLogs.length),
      completedExercises: uniqueExercises.size,
      repsCompleted,
      sessionsCount: dayLogs.length,
    };
  });
}

/**
 * Compute all patient analytics strictly from real workout session logs.
 * Returns 0% consistency, 0 streak, and flat 0-value 7-day graph when no logs exist.
 */
export function computePatientAnalytics(patientOrLogs, referenceDate = new Date()) {
  const isPatientObj = Boolean(patientOrLogs && !Array.isArray(patientOrLogs) && typeof patientOrLogs === 'object');
  const patientId = isPatientObj ? (patientOrLogs?.id || '') : '';
  const sourceLogs = isPatientObj
    ? (Array.isArray(patientOrLogs?.exerciseLogs)
        ? patientOrLogs.exerciseLogs
        : (Array.isArray(patientOrLogs?.logs) ? patientOrLogs.logs : []))
    : (Array.isArray(patientOrLogs) ? patientOrLogs : []);
  const rawLogs = isPatientObj
    ? getStoredWorkoutLogs(patientId, sourceLogs)
    : mergeWorkoutLogs(sourceLogs, [], '');

  const weeklyGraph = buildWeeklyGraphData(rawLogs, referenceDate);
  const streak = calculateStreakFromLogs(rawLogs, referenceDate);
  const activeDaysLast7 = weeklyGraph.filter((d) => d.sessionsCount > 0).length;
  const consistencyPct = Math.round((activeDaysLast7 / 7) * 100);

  const avgSessionCompletionPct =
    rawLogs.length > 0
      ? Math.round(
          rawLogs.reduce(
            (sum, l) => sum + Math.min(100, Math.round((l.repsCompleted / Math.max(1, l.targetReps)) * 100)),
            0
          ) / rawLogs.length
        )
      : 0;

  return {
    logs: rawLogs,
    hasLogs: rawLogs.length > 0,
    totalSessions: rawLogs.length,
    streak,
    activeDaysLast7,
    consistencyPct,
    avgSessionCompletionPct,
    weeklyGraph,
    dateRangeLabel:
      weeklyGraph.length >= 2
        ? `${weeklyGraph[0].shortDate} – Today`
        : 'Last 7 Days',
  };
}

export function getExerciseCandidateKeys(ex) {
  if (!ex || typeof ex !== 'object') return [];
  const keys = [
    ex.id,
    ex.assignmentId,
    ex.videoId,
    ex.configId,
    ex.trackerProfile,
    ex.trackingPreset,
  ]
    .map((k) => (k ? String(k).trim() : ''))
    .filter(Boolean);
  return Array.from(new Set(keys));
}

const DAILY_RESET_WINDOW_MS = 24 * 60 * 60 * 1000;

function isLogActiveIn24hCycle(raw, todayKey, nowMs = Date.now(), planSentAtMs = null) {
  const norm = normalizeWorkoutLog(raw);
  if (!norm) return false;
  const rawCompletedAt = raw?.completedAt ? String(raw.completedAt) : '';
  const hasExactTimestamp = Boolean(rawCompletedAt && !rawCompletedAt.endsWith('T12:00:00.000Z') && !rawCompletedAt.endsWith('T12:00:00'));
  const hasActivePlanReset = Number.isFinite(planSentAtMs) && planSentAtMs > 0;
  if (hasExactTimestamp) {
    const ms = new Date(rawCompletedAt).getTime();
    if (Number.isFinite(ms)) {
      if (hasActivePlanReset && ms < planSentAtMs) {
        return false;
      }
      const ageMs = nowMs - ms;
      return ageMs >= 0 && ageMs < DAILY_RESET_WINDOW_MS;
    }
  }
  // Legacy date-only logs lack an exact timestamp to prove they were done after the new plan
  if (hasActivePlanReset) return false;
  return norm.date === todayKey;
}

/**
 * Compute Daily Exercise Goal completion strictly from workout logs within the
 * active 24-hour cycle (or since the latest newly sent plan notification, whichever is more recent).
 * Resets automatically after 24 hours or when a doctor sends a new plan without losing history.
 * Clamped to [0, 100]% and returns 0% cleanly when no logs/exercises exist.
 */
export function computeDailyGoalProgress(
  exercises = [],
  logs = [],
  todayOverrides = {},
  todayKey = toLocalDateKey(),
  nowMs = Date.now(),
  planSentAtMs = null
) {
  const list = Array.isArray(exercises) ? exercises : [];
  if (list.length === 0) {
    return {
      completedExerciseIds: new Set(),
      completedCount: 0,
      totalExercises: 0,
      progressPercent: 0,
    };
  }

  const todayLogs = (Array.isArray(logs) ? logs : []).filter((raw) =>
    isLogActiveIn24hCycle(raw, todayKey, nowMs, planSentAtMs)
  );
  const hasActivePlanReset = Number.isFinite(planSentAtMs) && planSentAtMs > 0;

  const loggedIdentifiers = new Set();
  const loggedTitles = new Set();
  for (const raw of todayLogs) {
    if (raw.assignmentId) loggedIdentifiers.add(String(raw.assignmentId).trim());
    if (raw.exerciseId) loggedIdentifiers.add(String(raw.exerciseId).trim());
    if (raw.title) loggedTitles.add(String(raw.title).trim().toLowerCase());
  }

  const completedIds = new Set();
  const overrides = todayOverrides && typeof todayOverrides === 'object' ? todayOverrides : {};

  for (const ex of list) {
    if (!ex?.id) continue;
    const keys = getExerciseCandidateKeys(ex);
    let explicitOverride = null;
    for (const k of keys) {
      const entry = overrides[k];
      if (typeof entry === 'boolean') {
        if (!hasActivePlanReset) {
          explicitOverride = entry;
          break;
        }
        continue;
      }
      if (entry && typeof entry === 'object' && typeof entry.done === 'boolean') {
        const notExpired = !Number.isFinite(entry.expiresAt) || nowMs < entry.expiresAt;
        const afterPlanReset =
          !hasActivePlanReset || (Number.isFinite(entry.setAt) && entry.setAt >= planSentAtMs);
        if (notExpired && afterPlanReset) {
          explicitOverride = entry.done;
          break;
        }
      }
    }

    if (explicitOverride !== null) {
      if (explicitOverride) completedIds.add(ex.id);
      continue;
    }

    const matchedByKey = keys.some((k) => loggedIdentifiers.has(k));
    const matchedByTitle = Boolean(ex.title && loggedTitles.has(String(ex.title).trim().toLowerCase()));
    if (matchedByKey || matchedByTitle) {
      completedIds.add(ex.id);
    }
  }

  const completedCount = completedIds.size;
  const totalExercises = list.length;
  const progressPercent = totalExercises > 0
    ? Math.min(100, Math.round((completedCount / totalExercises) * 100))
    : 0;

  return {
    completedExerciseIds: completedIds,
    completedCount,
    totalExercises,
    progressPercent,
  };
}
