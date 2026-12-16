import {
  CORE_DEFAULT_EXERCISES,
  PROTECTED_DEFAULT_EXERCISE_IDS,
  REMOVED_EXERCISE_IDENTIFIERS,
  extractYouTubeId,
  resolveVerifiedExercise,
  resolveYouTubeEmbedUrl,
  isGymOrLegacyVideo,
  resolveClinicalMediaForExercise,
  resolveClinicalThumbnail,
} from './verifiedExercises.js';

export const patientExercises = CORE_DEFAULT_EXERCISES.map((ex) => ({ ...ex }));

export const availableVideos = CORE_DEFAULT_EXERCISES.map((ex) => ({ ...ex }));

export const DEPRECATED_EXERCISE_IDS = REMOVED_EXERCISE_IDENTIFIERS;

export function sanitizeClinicalNote(rawNote, fallbackNote = 'Perform controlled repetitions within comfort range.') {
  const cleaned = String(rawNote ?? '').trim();
  if (!cleaned || /^[,.;:\-–—_\s]+$/.test(cleaned) || cleaned.toLowerCase() === 'n/a') {
    return fallbackNote;
  }
  return cleaned;
}

export const getExerciseDedupKey = (ex) => {
  if (!ex) return null;
  const rawVideoId = typeof ex === 'object' ? String(ex.videoId || '').trim() : '';
  const rawId = typeof ex === 'object' ? String(ex.id || '').trim() : String(ex || '').trim();
  if (rawVideoId && rawVideoId.startsWith('vid_')) {
    return rawVideoId;
  }
  if (rawId && rawId.startsWith('vid_')) {
    return rawId;
  }
  const verified = resolveVerifiedExercise(ex);
  if (verified?.id) {
    return verified.id;
  }
  if (rawVideoId && !rawVideoId.startsWith('assign-') && !rawVideoId.startsWith('ex-cv-')) {
    return rawVideoId;
  }
  return (
    ex.detectorKey ||
    ex.trackingMode ||
    ex.exerciseKey ||
    ex.configId ||
    ex.trackerProfile ||
    ex.trackingPreset ||
    rawVideoId ||
    rawId ||
    null
  );
};

export const initialPatients = [
  {
    id: 'p1',
    name: 'Shirish Poudel',
    condition: 'Upper-Body Shoulder & Elbow Tele-Rehab',
    adherenceScore: 0,
    consistencyStreak: 0,
    exerciseLogs: [],
    progressData: [],
    assignedDoctor: 'Dr. Alex Vance, PT, DPT, PhD',
    assignedDoctorId: 'doc_1',
    medicalReport: {
      fileName: 'Clinical_Prescription_Summary_Poudel_Shirish.pdf',
      fileSize: '2.8 MB',
      notes: 'Upper-body glenohumeral abduction, elbow flexion, overhead reach, and forward arm raise protocol optimized for front-facing webcam tele-rehabilitation under Dr. Alex Vance.'
    },
    activeVideos: [],
    messages: [],
    recoveryTimeline: [
      { phase: 'Phase 1: Elbow Flexion & Shoulder Warm-Up', date: 'Oct 28', status: 'Completed', detail: 'Controlled front-facing elbow flexion and lateral abduction mobility.' },
      { phase: 'Phase 2: Active Shoulder Abduction & Overhead Reach', date: 'Nov 04', status: 'Completed', detail: 'AI-monitored upper-body elevation and overhead reach range.' },
      { phase: 'Phase 3: Forward Arm Raise & Functional Extension', date: 'Nov 12', status: 'In Progress', detail: 'Straight-arm anterior shoulder flexion with real-time MediaPipe pose tracking.' },
      { phase: 'Phase 4: Functional Upper-Body Endurance', date: 'Nov 24', status: 'Upcoming', detail: 'Controlled multi-planar shoulder and arm strength.' }
    ]
  }
];

/**
 * Read strictly per-patient prescribed exercises from localStorage (`exercises_<patientId>`).
 * Returns [] for any new/unknown patient unless explicit fallback is supplied (e.g., Shirish demo).
 */
export function getStoredPatientExercises(patientId, fallback = []) {
  if (!patientId || typeof window === 'undefined') {
    return Array.isArray(fallback) ? fallback : [];
  }
  try {
    const raw = window.localStorage.getItem(`exercises_${patientId}`);
    if (raw !== null) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // Ignore storage read errors
  }
  return Array.isArray(fallback) ? fallback : [];
}

/**
 * Persist a patient's prescribed exercise list strictly scoped under `exercises_<patientId>`.
 */
export function saveStoredPatientExercises(patientId, exercises) {
  if (!patientId || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      `exercises_${patientId}`,
      JSON.stringify(Array.isArray(exercises) ? exercises : [])
    );
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Normalize a patient's assigned exercise list strictly to the 4 verified upper-body clinical PT exercises.
 * Purges any gym/bodybuilding/untrackable entries and upgrades legacy URLs/titles to Hospital Admin or curated PT media.
 * Strictly returns [] when the patient has no prescribed exercises (no global fallback).
 */
export function normalizeAssignedExercises(rawList, fallbackList = [], adminVideoLibrary = []) {
  const list = Array.isArray(rawList) ? rawList : fallbackList;
  if (!Array.isArray(list) || list.length === 0) return [];

  const seenExerciseIds = new Set();

  return list
    .map((v) => {
      if (!v) return null;
      const verified = resolveVerifiedExercise(v);
      if (!verified) return null;

      const dedupKey = getExerciseDedupKey(v) || verified.id;
      if (seenExerciseIds.has(dedupKey)) return null;
      seenExerciseIds.add(dedupKey);

      const resolvedVideoId =
        v.videoId && !String(v.videoId).startsWith('assign-') && !String(v.videoId).startsWith('ex-cv-')
          ? v.videoId
          : v.id && String(v.id).startsWith('vid_')
            ? v.id
            : verified.id;

      const clinicalMedia = resolveClinicalMediaForExercise(v, adminVideoLibrary);
      const hasGymOrLegacyMedia = isGymOrLegacyVideo(v);
      const isCustomVid = String(resolvedVideoId).startsWith('vid_');
      const lockCoreMedia = !isCustomVid && PROTECTED_DEFAULT_EXERCISE_IDS.has(verified.id);

      const cleanTitle = lockCoreMedia || hasGymOrLegacyMedia || !v.title ? clinicalMedia.title : v.title;
      const cleanVideoUrl = lockCoreMedia || hasGymOrLegacyMedia || !v.videoUrl ? clinicalMedia.videoUrl : v.videoUrl;
      const cleanYoutubeId = lockCoreMedia || hasGymOrLegacyMedia
        ? clinicalMedia.youtubeId
        : (extractYouTubeId(cleanVideoUrl) || v.youtubeId || clinicalMedia.youtubeId);
      const cleanThumbnail = lockCoreMedia
        ? clinicalMedia.thumbnail
        : resolveClinicalThumbnail(
            { ...v, title: cleanTitle, videoUrl: cleanVideoUrl, youtubeId: cleanYoutubeId },
            adminVideoLibrary
          );

      return {
        ...verified,
        ...v,
        id: v.id && !String(v.id).startsWith('ex-cv-') ? v.id : resolvedVideoId,
        videoId: resolvedVideoId,
        title: cleanTitle,
        videoUrl: cleanVideoUrl,
        thumbnail: cleanThumbnail,
        youtubeId: cleanYoutubeId,
        duration: v.duration || clinicalMedia.duration || verified.duration,
        category: v.category || verified.category,
        detectorKey: verified.detectorKey || verified.id,
        trackerProfile: verified.id,
        trackingMode: verified.trackingMode || verified.id,
        exerciseKey: verified.exerciseKey || verified.id,
        configId: verified.id,
        trackingPreset: verified.id,
        jointName: verified.jointName || verified.target || verified.title,
        jointAngleSummary: verified.jointAngleSummary || verified.metricLabel,
        metricLabel: verified.metricLabel,
        guidedMode: verified.detectorKey || verified.id,
        instructions: isGymOrLegacyVideo({ notes: v.instructions || v.notes })
          ? verified.instructions
          : sanitizeClinicalNote(v.instructions || v.notes, verified.instructions),
        sets: Number(v.sets) || Number(v.defaultSets) || verified.sets,
        reps: Number(v.reps) || Number(v.defaultReps) || verified.reps,
        notes: isGymOrLegacyVideo({ notes: v.notes || v.instructions })
          ? verified.instructions
          : sanitizeClinicalNote(v.notes || v.instructions, verified.instructions),
        completionCount: Number(v.completionCount) || 0,
      };
    })
    .filter(Boolean);
}

/**
 * Purge or upgrade legacy gym/fitness video cards inside persisted patient/doctor messages.
 */
export function cleanClinicalMessages(messages = [], adminVideoLibrary = []) {
  if (!Array.isArray(messages)) return [];
  return messages
    .map((m) => {
      if (!m) return null;
      if (!isGymOrLegacyVideo(m)) return m;
      const matched = resolveVerifiedExercise(m);
      if (!matched) {
        return null;
      }
      const media = resolveClinicalMediaForExercise(matched.id, adminVideoLibrary);
      return {
        ...m,
        title: matched.title,
        videoUrl: media.videoUrl,
        thumbnail: media.thumbnail,
        youtubeId: media.youtubeId,
      };
    })
    .filter(Boolean);
}

/**
 * Filter/upgrade stored notifications so zero gym titles or deprecated URLs persist.
 */
export function cleanClinicalNotifications(notifications = [], adminVideoLibrary = []) {
  if (!Array.isArray(notifications)) return [];
  return notifications
    .map((n) => {
      if (!n) return null;
      if (!isGymOrLegacyVideo(n)) return n;
      const matched = resolveVerifiedExercise(n);
      if (!matched) return null;
      const media = resolveClinicalMediaForExercise(matched.id, adminVideoLibrary);
      return {
        ...n,
        exerciseTitle: matched.title,
        videoUrl: media.videoUrl,
        thumbnail: media.thumbnail,
        youtubeId: media.youtubeId,
      };
    })
    .filter(Boolean);
}

export { resolveYouTubeEmbedUrl };
