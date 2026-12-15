import { initialVerifiedDoctors } from '../data/doctorData.js';
import {
  CORE_DEFAULT_EXERCISES,
  DEFAULT_CLINICAL_EXERCISES,
  PROTECTED_DEFAULT_EXERCISE_IDS,
  VERIFIED_EXERCISES,
  VERIFIED_TIER2_SEED_EXERCISES,
  extractYouTubeId,
  resolveVerifiedExercise,
  isGymOrLegacyVideo,
} from '../data/verifiedExercises.js';

export {
  CORE_DEFAULT_EXERCISES,
  DEFAULT_CLINICAL_EXERCISES,
  PROTECTED_DEFAULT_EXERCISE_IDS,
  VERIFIED_TIER2_SEED_EXERCISES,
};
import {
  getExerciseDedupKey,
  normalizeAssignedExercises,
  getStoredPatientExercises,
} from '../data/mockData.js';
import { getAssignedDoctorForPatient, isPatientAssignedToDoctor } from './doctorHelpers.js';

export const STORAGE_KEYS = {
  PATIENTS: 'virtuheal_patients',
  DOCTORS: 'virtuheal_doctors',
  VIDEOS: 'virtuheal_video_library',
};

const VERIFIED_TRACKER_SET = new Set(VERIFIED_EXERCISES.map((ex) => ex.id));

export function normalizeDoctorStatus(doc) {
  return doc?.status === 'suspended' || doc?.isActive === false ? 'suspended' : 'active';
}

export function normalizeDoctorRecord(doc) {
  if (!doc) return null;
  const matchedInit = initialVerifiedDoctors.find(
    (d) =>
      d.id === doc.id ||
      (d.email && doc.email && d.email.toLowerCase() === doc.email.toLowerCase()) ||
      (d.name && doc.name && d.name.toLowerCase() === doc.name.toLowerCase())
  );

  const name = doc.name || matchedInit?.name || '';
  const shortName =
    doc.shortName ||
    matchedInit?.shortName ||
    (name ? name.split(',')[0].trim() : '');
  const resolvedStatus = normalizeDoctorStatus(doc);

  return {
    ...(matchedInit || {}),
    ...doc,
    name,
    shortName: shortName.toLowerCase().startsWith('dr.') ? shortName : `Dr. ${shortName}`,
    specialization:
      doc.specialization ||
      doc.specialty ||
      matchedInit?.specialization ||
      (Array.isArray(doc.specialties) ? doc.specialties[0] : '') ||
      'Orthopedic Rehabilitation',
    specialty:
      doc.specialty ||
      doc.specialization ||
      matchedInit?.specialty ||
      'General Upper-Body',
    license: doc.license || matchedInit?.license || 'NY-PT-PENDING',
    clinic: doc.clinic || matchedInit?.clinic || 'VirtuHeal Clinical Center',
    avatar: doc.avatar || matchedInit?.avatar || null,
    isActive: resolvedStatus === 'active',
    status: resolvedStatus,
  };
}

/**
 * Idempotently ensure initial hospital doctors exist alongside any server/local records,
 * matching by ID or lowercase email so reloads never create duplicates or overwrite edits.
 */
export function ensureInitialDoctorsList(rawDoctors = []) {
  const input = Array.isArray(rawDoctors) ? rawDoctors : [];
  const result = [];
  const seenIds = new Set();
  const seenEmails = new Set();

  for (const raw of input) {
    const doc = normalizeDoctorRecord(raw);
    if (!doc) continue;
    const emailKey = (doc.email || '').trim().toLowerCase();
    if (doc.id && seenIds.has(doc.id)) continue;
    if (emailKey && seenEmails.has(emailKey)) continue;
    if (doc.id) seenIds.add(doc.id);
    if (emailKey) seenEmails.add(emailKey);
    result.push(doc);
  }

  for (const initDoc of initialVerifiedDoctors) {
    const normalizedInit = normalizeDoctorRecord(initDoc);
    const emailKey = (normalizedInit.email || '').trim().toLowerCase();
    const existsById = normalizedInit.id && seenIds.has(normalizedInit.id);
    const existsByEmail = emailKey && seenEmails.has(emailKey);
    const existsByName = result.some(
      (d) => d.name && normalizedInit.name && d.name.toLowerCase() === normalizedInit.name.toLowerCase()
    );
    if (!existsById && !existsByEmail && !existsByName) {
      result.push(normalizedInit);
      if (normalizedInit.id) seenIds.add(normalizedInit.id);
      if (emailKey) seenEmails.add(emailKey);
    }
  }

  return result;
}

export function getDefaultVerifiedVideoLibrary() {
  const formatSeed = (ex, isCore) => ({
    id: ex.id,
    videoId: ex.id,
    title: ex.title,
    duration: ex.duration || '2:00',
    thumbnail: ex.thumbnail,
    videoUrl: ex.videoUrl,
    youtubeId: ex.youtubeId,
    sourceType: 'embed',
    detectorKey: ex.detectorKey || ex.id,
    trackerProfile: ex.id,
    trackingMode: ex.trackingMode || ex.id,
    exerciseKey: ex.exerciseKey || ex.id,
    configId: ex.id,
    trackingPreset: ex.id,
    jointAngleSummary: ex.jointAngleSummary || ex.metricLabel,
    defaultSets: ex.defaultSets || ex.sets || (isCore ? 2 : 3),
    defaultReps: ex.defaultReps || ex.reps || 10,
    sets: ex.defaultSets || ex.sets || (isCore ? 2 : 3),
    reps: ex.defaultReps || ex.reps || 10,
    instructions: ex.instructions || '',
    category: ex.category || 'Upper-Body Rehabilitation',
    isCoreDefault: isCore,
    isProtectedDefault: isCore,
    isAdminApproved: !isCore,
    tier: isCore ? 'default' : 'admin_approved',
    allocatedDoctorIds: [],
    isActive: true,
  });

  return [
    ...CORE_DEFAULT_EXERCISES.map((ex) => formatSeed(ex, true)),
    ...VERIFIED_TIER2_SEED_EXERCISES.map((ex) => formatSeed(ex, false)),
  ];
}

export function parseVideoMetaDescription(rawDescription) {
  if (!rawDescription || typeof rawDescription !== 'string') {
    return { tracker: null, allocatedDoctorIds: [] };
  }
  const trimmed = rawDescription.trim();
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed);
      const allocated = Array.isArray(parsed.allocatedDoctorIds)
        ? [...new Set(parsed.allocatedDoctorIds.map((id) => String(id).trim()).filter(Boolean))]
        : [];
      return {
        tracker: parsed.tracker || null,
        allocatedDoctorIds: allocated,
      };
    } catch {
      return { tracker: trimmed, allocatedDoctorIds: [] };
    }
  }
  return { tracker: trimmed, allocatedDoctorIds: [] };
}

export function serializeVideoMetaDescription(trackerProfile, allocatedDoctorIds = []) {
  const cleanIds = Array.isArray(allocatedDoctorIds)
    ? [...new Set(allocatedDoctorIds.map((id) => String(id).trim()).filter(Boolean))]
    : [];
  if (cleanIds.length > 0) {
    return JSON.stringify({ tracker: trackerProfile, allocatedDoctorIds: cleanIds });
  }
  return trackerProfile;
}

export function filterVideosForDoctor(videos = [], doctorId = null) {
  const list = Array.isArray(videos) ? videos : [];
  const docKey = doctorId ? String(doctorId).trim() : '';
  return list.filter((v) => {
    if (!v || v.isActive === false) return false;
    if (
      v.isCoreDefault ||
      v.isProtectedDefault ||
      PROTECTED_DEFAULT_EXERCISE_IDS.has(v.id) ||
      VERIFIED_TIER2_SEED_EXERCISES.some((seed) => seed.id === v.id)
    ) {
      return true;
    }
    const alloc = Array.isArray(v.allocatedDoctorIds) ? v.allocatedDoctorIds : [];
    if (alloc.length === 0) return true;
    return Boolean(docKey && alloc.includes(docKey));
  });
}

export function countVideosAllocatedToDoctor(videos = [], doctorId = null) {
  const list = Array.isArray(videos) ? videos : [];
  const docKey = doctorId ? String(doctorId).trim() : '';
  if (!docKey) return 0;
  return list.filter((v) => {
    if (!v || v.isActive === false) return false;
    if (v.isCoreDefault || v.isProtectedDefault) return true;
    const alloc = Array.isArray(v.allocatedDoctorIds) ? v.allocatedDoctorIds : [];
    return alloc.length === 0 || alloc.includes(docKey);
  }).length;
}

export function normalizeVideoLibraryEntry(video) {
  if (!video) return null;
  const meta = parseVideoMetaDescription(video.description);
  const resolved = resolveVerifiedExercise({
    id: video.detectorKey || video.trackerProfile || video.trackingMode || video.exerciseKey || video.configId || meta.tracker || video.id,
    detectorKey: video.detectorKey,
    trackerProfile: video.trackerProfile || video.trackingMode || video.exerciseKey || meta.tracker,
    trackingMode: video.trackingMode,
    exerciseKey: video.exerciseKey,
    configId: video.configId,
    title: video.title,
  });
  const trackerProfile = VERIFIED_TRACKER_SET.has(video.detectorKey || video.trackerProfile)
    ? (video.detectorKey || video.trackerProfile)
    : resolved?.id || null;

  if (!trackerProfile || !VERIFIED_TRACKER_SET.has(trackerProfile)) {
    return null;
  }

  const canonical = VERIFIED_EXERCISES.find((ex) => ex.id === trackerProfile);
  const rawVidId = String(video.id || '').trim();
  const isLegacyDefaultAlias = Boolean(rawVidId && canonical?.legacyIds?.includes(rawVidId));
  const id = !rawVidId || isLegacyDefaultAlias ? trackerProfile : rawVidId;
  const isLegacyOrGym = isGymOrLegacyVideo(video);
  if (isLegacyOrGym && id !== trackerProfile) {
    return null;
  }

  const isCoreDefault = id === trackerProfile && PROTECTED_DEFAULT_EXERCISE_IDS.has(id);
  const isStaleShoulderFlexionSeed =
    id === 'shoulder_flexion' &&
    canonical &&
    (String(video.videoUrl || '').includes('wT8gPa-6B-c') ||
      String(video.title || '').trim() === 'Seated Forward Arm Raise');
  const defaultBaseline = isCoreDefault
    ? CORE_DEFAULT_EXERCISES.find((d) => d.id === id)
    : canonical;

  const defaultSets = Math.max(
    1,
    Number(video.defaultSets || video.sets || defaultBaseline?.defaultSets || defaultBaseline?.sets) || 3
  );
  const defaultReps = Math.max(
    1,
    Number(video.defaultReps || video.reps || defaultBaseline?.defaultReps || defaultBaseline?.reps) || 10
  );

  const resolvedVideoUrl = isCoreDefault
    ? defaultBaseline.videoUrl
    : isStaleShoulderFlexionSeed || isLegacyOrGym || !video.videoUrl
      ? canonical?.videoUrl || ''
      : video.videoUrl;
  const resolvedYoutubeId = isCoreDefault
    ? defaultBaseline.youtubeId
    : isStaleShoulderFlexionSeed || isLegacyOrGym
      ? canonical?.youtubeId
      : (extractYouTubeId(resolvedVideoUrl) || video.youtubeId || canonical?.youtubeId);
  const resolvedThumbnail = isCoreDefault
    ? defaultBaseline.thumbnail
    : resolvedYoutubeId && !String(resolvedVideoUrl || '').startsWith('/uploads/')
      ? `https://img.youtube.com/vi/${resolvedYoutubeId}/hqdefault.jpg`
      : isStaleShoulderFlexionSeed || isLegacyOrGym || !video.thumbnail
        ? canonical?.thumbnail || ''
        : video.thumbnail;

  return {
    ...video,
    id,
    videoId: id,
    title: isCoreDefault
      ? defaultBaseline.title
      : isStaleShoulderFlexionSeed || isLegacyOrGym || !video.title
        ? canonical?.title || trackerProfile
        : video.title,
    duration: isCoreDefault
      ? defaultBaseline.duration
      : (video.duration || canonical?.duration || '2:00'),
    thumbnail: resolvedThumbnail,
    videoUrl: resolvedVideoUrl,
    youtubeId: resolvedYoutubeId,
    sourceType: video.sourceType || (String(video.videoUrl || '').startsWith('/uploads/') && !isLegacyOrGym ? 'mp4' : 'embed'),
    detectorKey: trackerProfile,
    trackerProfile,
    trackingMode: trackerProfile,
    exerciseKey: trackerProfile,
    configId: trackerProfile,
    trackingPreset: trackerProfile,
    jointAngleSummary: canonical?.jointAngleSummary || canonical?.metricLabel || '',
    defaultSets,
    defaultReps,
    sets: defaultSets,
    reps: defaultReps,
    instructions: isCoreDefault
      ? (video.instructions && !isGymOrLegacyVideo({ notes: video.instructions }) ? video.instructions : defaultBaseline.instructions)
      : (isLegacyOrGym ? (canonical?.instructions || '') : (video.instructions !== undefined ? video.instructions : (canonical?.instructions || ''))),
    category: isCoreDefault
      ? defaultBaseline.category
      : (video.category || canonical?.category || 'Upper-Body Rehabilitation'),
    isCoreDefault,
    isProtectedDefault: isCoreDefault,
    tier: isCoreDefault ? 'default' : 'admin_approved',
    allocatedDoctorIds: isCoreDefault
      ? []
      : Array.isArray(video.allocatedDoctorIds)
        ? [...new Set(video.allocatedDoctorIds.map((d) => String(d).trim()).filter(Boolean))]
        : meta.allocatedDoctorIds,
    isActive: isCoreDefault ? true : video.isActive !== false,
  };
}

/**
 * Unbreakable two-tier clinical catalog merger:
 *   getClinicalCatalog(adminAddedVideos)
 * Always returns [...CORE_DEFAULT_EXERCISES, ...validAdminAddedVideos] deduplicated by ID.
 */
export function getClinicalCatalog(adminAddedVideos = []) {
  const input = Array.isArray(adminAddedVideos) ? adminAddedVideos : [];
  const defaults = CORE_DEFAULT_EXERCISES.map((ex) => ({
    id: ex.id,
    videoId: ex.id,
    title: ex.title,
    duration: ex.duration || '2:00',
    thumbnail: ex.thumbnail,
    videoUrl: ex.videoUrl,
    youtubeId: ex.youtubeId,
    sourceType: 'embed',
    detectorKey: ex.detectorKey || ex.id,
    trackerProfile: ex.id,
    trackingMode: ex.trackingMode || ex.id,
    exerciseKey: ex.exerciseKey || ex.id,
    configId: ex.id,
    trackingPreset: ex.id,
    jointAngleSummary: ex.jointAngleSummary || ex.metricLabel,
    defaultSets: ex.defaultSets || ex.sets || 2,
    defaultReps: ex.defaultReps || ex.reps || 10,
    sets: ex.defaultSets || ex.sets || 2,
    reps: ex.defaultReps || ex.reps || 10,
    instructions: ex.instructions || '',
    category: ex.category || 'Upper-Body Rehabilitation',
    isCoreDefault: true,
    isProtectedDefault: true,
    tier: 'default',
    isActive: true,
  }));
  const tier2 = [];
  const seenIds = new Set(defaults.map((d) => d.id));

  for (const raw of input) {
    const normalized = normalizeVideoLibraryEntry(raw);
    if (!normalized) continue;
    if (normalized.isCoreDefault || normalized.isProtectedDefault) {
      const defIdx = defaults.findIndex((d) => d.id === normalized.id);
      if (defIdx >= 0) {
        defaults[defIdx] = {
          ...defaults[defIdx],
          ...normalized,
          isCoreDefault: true,
          isProtectedDefault: true,
          tier: 'default',
          isActive: true,
        };
      }
      continue;
    }
    if (seenIds.has(normalized.id)) continue;
    seenIds.add(normalized.id);
    tier2.push(normalized);
  }

  return [...defaults, ...tier2];
}

export const ensureVerifiedVideoLibrary = getClinicalCatalog;

export function getStoredVideoLibrary() {
  if (typeof window === 'undefined') {
    return getDefaultVerifiedVideoLibrary();
  }
  const seedFlagKey = 'virtuheal_seeded_tier2_v3';
  try {
    const raw = window.localStorage.getItem(STORAGE_KEYS.VIDEOS);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        let catalog = ensureVerifiedVideoLibrary(parsed);
        const alreadySeeded = window.localStorage.getItem(seedFlagKey) === '1';
        if (!alreadySeeded) {
          const defaultSeeded = getDefaultVerifiedVideoLibrary();
          const missingSeeds = defaultSeeded.filter(
            (seed) => !seed.isCoreDefault && !catalog.some((v) => v.id === seed.id)
          );
          if (missingSeeds.length > 0) {
            catalog = ensureVerifiedVideoLibrary([...catalog, ...missingSeeds]);
            window.localStorage.setItem(STORAGE_KEYS.VIDEOS, JSON.stringify(catalog));
          }
        }
        window.localStorage.setItem(seedFlagKey, '1');
        return catalog;
      }
    }
    window.localStorage.setItem(seedFlagKey, '1');
  } catch {
    // Ignore storage read failures
  }
  return getDefaultVerifiedVideoLibrary();
}

export function saveStoredVideoLibrary(videos) {
  if (typeof window === 'undefined') return;
  try {
    const clean = Array.isArray(videos) ? videos : [];
    window.localStorage.setItem(STORAGE_KEYS.VIDEOS, JSON.stringify(clean));
  } catch {
    // Ignore storage write failures
  }
}

export function getPatientAssignedDoctor(patient, doctors = []) {
  if (!patient) return { doctor: null, assignedDoctorId: null, assignedDoctor: null };

  const matched = getAssignedDoctorForPatient(patient, doctors);
  if (matched) {
    return {
      doctor: matched,
      assignedDoctorId: matched.id,
      assignedDoctor: matched.name,
    };
  }

  const rawName = (patient.assignedDoctor || '').trim();
  const rawId = (patient.assignedDoctorId || '').trim();
  return {
    doctor: null,
    assignedDoctorId: rawId || null,
    assignedDoctor: rawName || null,
  };
}

export function countAssignedPatientsForDoctor(patients = [], doctor, allDoctors = []) {
  if (!doctor?.id) return 0;
  const roster = Array.isArray(allDoctors) && allDoctors.length > 0 ? allDoctors : [doctor];
  return (Array.isArray(patients) ? patients : []).filter((p) => {
    const { doctor: matched } = getPatientAssignedDoctor(p, roster);
    if (matched) {
      return matched.id === doctor.id;
    }
    return isPatientAssignedToDoctor(p, doctor);
  }).length;
}

export function computeAdminKpis(doctors = [], patients = [], videos = []) {
  const safeDoctors = Array.isArray(doctors) ? doctors : [];
  const safePatients = Array.isArray(patients) ? patients : [];
  const safeVideos = Array.isArray(videos) ? videos : [];

  const activeDoctors = safeDoctors.filter((d) => normalizeDoctorStatus(d) === 'active').length;
  const unassignedPatients = safePatients.filter((p) => {
    const { doctor, assignedDoctor, assignedDoctorId } = getPatientAssignedDoctor(p, safeDoctors);
    return !doctor && !assignedDoctorId && !(assignedDoctor || '').trim();
  }).length;
  const activeLibraryVideos = safeVideos.filter((v) => v.isActive !== false).length;

  return {
    totalDoctors: safeDoctors.length,
    activeDoctors,
    totalPatients: safePatients.length,
    unassignedPatients,
    activeLibraryVideos,
  };
}

export function buildPatientAllotmentDraft(patient, libraryVideos = []) {
  if (!patient) return [];
  const rawVideos = Array.isArray(patient.activeVideos)
    ? patient.activeVideos
    : getStoredPatientExercises(patient.id, []);
  const normalized = normalizeAssignedExercises(rawVideos, []);

  const seenKeys = new Set();
  const draft = [];

  for (const item of normalized) {
    const tracker =
      resolveVerifiedExercise(
        item.trackingMode || item.exerciseKey || item.trackerProfile || item.configId || item.trackingPreset || item
      )?.id || 'elbow_flexion';
    const rawKey = getExerciseDedupKey(item) || tracker;
    const matchedLib =
      libraryVideos.find((v) => v.id === item.videoId || v.id === rawKey || v.id === item.id) ||
      libraryVideos.find((v) => (resolveVerifiedExercise(v)?.id || v.trackerProfile) === tracker);

    const videoId = matchedLib?.id || (VERIFIED_TRACKER_SET.has(rawKey) ? rawKey : tracker);
    const exerciseId = tracker;
    const dedupKey = matchedLib?.id || (rawKey && !String(rawKey).startsWith('assign-') ? rawKey : exerciseId);

    if (seenKeys.has(dedupKey)) continue;
    seenKeys.add(dedupKey);

    draft.push({
      videoId,
      exerciseId,
      title: item.title || matchedLib?.title || tracker,
      sets: Math.max(1, Number(item.sets || matchedLib?.defaultSets) || 3),
      reps: Math.max(1, Number(item.reps || matchedLib?.defaultReps) || 10),
      notes: item.notes || item.instructions || matchedLib?.instructions || '',
      trackerProfile: tracker,
    });
  }

  return draft;
}

export function applyAllotmentToPatient(patient, draft = [], libraryVideos = []) {
  const todayDate = new Date().toISOString().split('T')[0];
  const seenKeys = new Set();
  const nextRaw = [];

  for (const item of Array.isArray(draft) ? draft : []) {
    const targetVideoId = String(item?.videoId || item?.exerciseId || item?.id || '').trim();
    if (!targetVideoId) continue;

    const matchedLib =
      libraryVideos.find((v) => v.id === targetVideoId) ||
      libraryVideos.find((v) => v.trackerProfile === (item.trackerProfile || targetVideoId));
    const tracker =
      resolveVerifiedExercise(
        matchedLib?.trackerProfile || matchedLib?.trackingMode || item.trackerProfile || item.trackingMode || targetVideoId
      )?.id;
    if (!tracker || !VERIFIED_TRACKER_SET.has(tracker)) continue;

    const canonicalVideoId = matchedLib?.id || tracker;
    if (seenKeys.has(canonicalVideoId)) continue;
    seenKeys.add(canonicalVideoId);

    const existingMatch = (patient?.activeVideos || []).find(
      (av) => getExerciseDedupKey(av) === canonicalVideoId || av.videoId === canonicalVideoId
    );

    nextRaw.push({
      ...(matchedLib || {}),
      ...(existingMatch || {}),
      id: existingMatch?.id && String(existingMatch.id).startsWith('assign-') ? existingMatch.id : canonicalVideoId,
      videoId: canonicalVideoId,
      detectorKey: tracker,
      trackerProfile: tracker,
      trackingMode: tracker,
      exerciseKey: tracker,
      configId: tracker,
      trackingPreset: tracker,
      title: item.title || matchedLib?.title || existingMatch?.title || tracker,
      videoUrl: matchedLib?.videoUrl || existingMatch?.videoUrl || '',
      thumbnail: matchedLib?.thumbnail || existingMatch?.thumbnail || '',
      duration: matchedLib?.duration || existingMatch?.duration || '2:00',
      category: matchedLib?.category || existingMatch?.category || 'Upper-Body Rehabilitation',
      sets: Math.max(1, Number(item.sets || matchedLib?.defaultSets) || 3),
      reps: Math.max(1, Number(item.reps || matchedLib?.defaultReps) || 10),
      notes: item.notes !== undefined ? String(item.notes).trim() : (matchedLib?.instructions || ''),
      instructions: item.notes !== undefined ? String(item.notes).trim() : (matchedLib?.instructions || ''),
      dateAssigned: existingMatch?.dateAssigned || todayDate,
    });
  }

  return normalizeAssignedExercises(nextRaw, []);
}
