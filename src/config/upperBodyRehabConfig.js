/**
 * Clinical Upper-Body Rehabilitation Benchmark Configuration
 *
 * Defines therapeutic ROM bands, hysteresis thresholds, posture compensation limits,
 * required MediaPipe PoseLandmarker upper-body landmarks, and clinician calibration
 * overrides for camera-trackable upper-body physical therapy exercises.
 */

export const CALIBRATION_STORAGE_KEY = 'virtuheal_upper_body_calibrated_benchmarks';

export const UPPER_BODY_JOINT_TYPES = {
  SHOULDER_ABDUCTION: 'shoulder_abduction',
  SHOULDER_FLEXION: 'shoulder_flexion',
  ELBOW_FLEXION: 'elbow_flexion',
  OVERHEAD_REACH: 'overhead_reach',
  SCAPULAR_RETRACTION: 'scapular_retraction',
  SHOULDER_ROTATION: 'shoulder_rotation',
};

export const UPPER_BODY_REHAB_CONFIGS = {
  shoulder_abduction: {
    id: 'shoulder_abduction',
    name: 'Seated Active Shoulder Abduction',
    detectorKey: 'shoulder_abduction',
    jointType: UPPER_BODY_JOINT_TYPES.SHOULDER_ABDUCTION,
    jointLabel: 'Shoulder',
    inverted: false,
    scaleMinDeg: 0,
    scaleMaxDeg: 180,
    targetMinDeg: 68,
    targetMaxDeg: 135,
    repStartDeg: 48,
    repPeakDeg: 68,
    holdMs: 0,
    maxTorsoLeanDeg: 18,
    maxHeadForwardDeg: 22,
    primaryLandmarks: [11, 12, 13, 14, 15, 16, 23, 24, 0, 7, 8],
    cueText: 'Raise arm smoothly out to the side (<48° to >68°) while keeping torso upright.',
  },
  elbow_flexion: {
    id: 'elbow_flexion',
    name: 'Seated Elbow Flexion',
    detectorKey: 'elbow_flexion',
    jointType: UPPER_BODY_JOINT_TYPES.ELBOW_FLEXION,
    jointLabel: 'Elbow',
    inverted: true,
    scaleMinDeg: 0,
    scaleMaxDeg: 180,
    targetMinDeg: 45,
    targetMaxDeg: 88,
    repStartDeg: 112,
    repPeakDeg: 88,
    holdMs: 0,
    maxTorsoLeanDeg: 18,
    maxHeadForwardDeg: 22,
    primaryLandmarks: [11, 12, 13, 14, 15, 16, 23, 24, 0, 7, 8],
    cueText: 'Keep upper arm steady; curl smoothly (<88°) and lower with control (>112°).',
  },
  overhead_reach: {
    id: 'overhead_reach',
    name: 'Seated Overhead Reach',
    detectorKey: 'overhead_reach',
    jointType: UPPER_BODY_JOINT_TYPES.OVERHEAD_REACH,
    jointLabel: 'Shoulder',
    inverted: false,
    scaleMinDeg: 0,
    scaleMaxDeg: 180,
    targetMinDeg: 112,
    targetMaxDeg: 168,
    repStartDeg: 48,
    repPeakDeg: 112,
    holdMs: 0,
    maxTorsoLeanDeg: 18,
    maxHeadForwardDeg: 22,
    primaryLandmarks: [11, 12, 13, 14, 15, 16, 23, 24, 0, 7, 8],
    cueText: 'Reach smoothly overhead with a relaxed neck and lower back down.',
  },
  shoulder_flexion: {
    id: 'shoulder_flexion',
    name: 'Seated Shoulder Flexion Mobility',
    detectorKey: 'shoulder_flexion',
    jointType: UPPER_BODY_JOINT_TYPES.SHOULDER_FLEXION,
    jointLabel: 'Shoulder',
    inverted: false,
    scaleMinDeg: 0,
    scaleMaxDeg: 180,
    targetMinDeg: 68,
    targetMaxDeg: 145,
    repStartDeg: 48,
    repPeakDeg: 68,
    holdMs: 0,
    maxTorsoLeanDeg: 18,
    maxHeadForwardDeg: 22,
    primaryLandmarks: [11, 12, 13, 14, 15, 16, 23, 24, 0, 7, 8],
    cueText: 'Lift straight arm forward toward shoulder level without leaning back.',
  },
  shoulder_rotation: {
    id: 'shoulder_rotation',
    name: 'Seated Shoulder Internal/External Rotation',
    detectorKey: 'shoulder_rotation',
    jointType: UPPER_BODY_JOINT_TYPES.SHOULDER_ROTATION,
    jointLabel: 'Shoulder',
    inverted: false,
    scaleMinDeg: 0,
    scaleMaxDeg: 180,
    targetMinDeg: 38,
    targetMaxDeg: 85,
    repStartDeg: 18,
    repPeakDeg: 42,
    holdMs: 300,
    maxTorsoLeanDeg: 12,
    maxHeadForwardDeg: 18,
    primaryLandmarks: [11, 12, 13, 14, 15, 16, 23, 24, 0, 7, 8],
    cueText: 'Keep elbow bent at ~90° beside waist; rotate forearm smoothly without twisting trunk.',
  },
  scapular_retraction: {
    id: 'scapular_retraction',
    name: 'Standing Scapular Retractions',
    detectorKey: 'bilateral_arm_raise',
    jointType: UPPER_BODY_JOINT_TYPES.SCAPULAR_RETRACTION,
    jointLabel: 'Scapular',
    inverted: false,
    scaleMinDeg: 0,
    scaleMaxDeg: 180,
    targetMinDeg: 75,
    targetMaxDeg: 130,
    repStartDeg: 42,
    repPeakDeg: 78,
    holdMs: 300,
    maxTorsoLeanDeg: 12,
    maxHeadForwardDeg: 16,
    primaryLandmarks: [11, 12, 13, 14, 15, 16, 23, 24, 0, 7, 8],
    cueText: 'Draw shoulder blades gently back and down; elevate both arms evenly without leaning.',
  },
  shoulder_wall_crawls: {
    id: 'shoulder_wall_crawls',
    name: 'Shoulder Wall Crawls',
    detectorKey: 'shoulder_flexion',
    jointType: UPPER_BODY_JOINT_TYPES.SHOULDER_FLEXION,
    jointLabel: 'Shoulder',
    inverted: false,
    scaleMinDeg: 0,
    scaleMaxDeg: 180,
    targetMinDeg: 75,
    targetMaxDeg: 150,
    repStartDeg: 40,
    repPeakDeg: 75,
    holdMs: 300,
    maxTorsoLeanDeg: 14,
    maxHeadForwardDeg: 18,
    primaryLandmarks: [11, 12, 13, 14, 15, 16, 23, 24, 0, 7, 8],
    cueText: 'Walk arm smoothly up within comfort range; keep torso upright and shoulders relaxed.',
  },
};

export const UPPER_BODY_REHAB_LIST = Object.values(UPPER_BODY_REHAB_CONFIGS);

export function getCalibratedBenchmarks() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return {};
    const raw = window.localStorage.getItem(CALIBRATION_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveCalibratedBenchmark(exerciseId, patch) {
  if (!exerciseId || !patch || typeof patch !== 'object') return {};
  const existing = getCalibratedBenchmarks();
  const next = {
    ...existing,
    [exerciseId]: {
      ...(existing[exerciseId] || {}),
      ...patch,
      updatedAt: new Date().toISOString(),
    },
  };
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(CALIBRATION_STORAGE_KEY, JSON.stringify(next));
    }
  } catch {
    // Ignore storage quota restrictions
  }
  return next[exerciseId];
}

export function resetCalibratedBenchmark(exerciseId) {
  if (!exerciseId) return;
  const existing = getCalibratedBenchmarks();
  if (!(exerciseId in existing)) return;
  const next = { ...existing };
  delete next[exerciseId];
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(CALIBRATION_STORAGE_KEY, JSON.stringify(next));
    }
  } catch {
    // Ignore storage errors
  }
}

export function exportCalibrationProfileJson(exerciseOrId) {
  const resolved = resolveUpperBodyExerciseConfig(exerciseOrId);
  return JSON.stringify(resolved, null, 2);
}

/**
 * Resolve any exercise object, ID, or title into a merged Upper-Body Clinical Rehab config,
 * combining preset benchmarks, clinician reference-video calibration, and patient prescription overrides.
 */
export function resolveUpperBodyExerciseConfig(exerciseOrTitle) {
  const isObj = typeof exerciseOrTitle === 'object' && exerciseOrTitle !== null;
  const rawId = isObj
    ? String(
        exerciseOrTitle.configId ||
          exerciseOrTitle.detectorKey ||
          exerciseOrTitle.trackingMode ||
          exerciseOrTitle.exerciseKey ||
          exerciseOrTitle.id ||
          ''
      ).trim()
    : String(exerciseOrTitle || '').trim();
  const rawTitle = isObj
    ? String(exerciseOrTitle.title || exerciseOrTitle.name || '').toLowerCase()
    : String(exerciseOrTitle || '').toLowerCase();

  let base = UPPER_BODY_REHAB_CONFIGS[rawId] || null;
  if (!base) {
    if (rawTitle.includes('wall crawl') || rawId.includes('wall_crawl')) {
      base = UPPER_BODY_REHAB_CONFIGS.shoulder_wall_crawls;
    } else if (rawTitle.includes('scapular') || rawId.includes('scapular')) {
      base = UPPER_BODY_REHAB_CONFIGS.scapular_retraction;
    } else if (rawTitle.includes('rotation') || rawId.includes('rotation')) {
      base = UPPER_BODY_REHAB_CONFIGS.shoulder_rotation;
    } else if (rawTitle.includes('overhead') || rawId.includes('overhead')) {
      base = UPPER_BODY_REHAB_CONFIGS.overhead_reach;
    } else if (rawTitle.includes('flexion') && !rawTitle.includes('elbow')) {
      base = UPPER_BODY_REHAB_CONFIGS.shoulder_flexion;
    } else if (rawTitle.includes('elbow') || rawId.includes('elbow')) {
      base = UPPER_BODY_REHAB_CONFIGS.elbow_flexion;
    } else {
      base = UPPER_BODY_REHAB_CONFIGS.shoulder_abduction;
    }
  }

  const savedMap = getCalibratedBenchmarks();
  const saved = savedMap[base.id] || savedMap[rawId] || {};

  // Merge patient-level overrides if attached by clinician in Doctor Portal
  const customMin = isObj && Number.isFinite(Number(exerciseOrTitle.targetMinDeg))
    ? Number(exerciseOrTitle.targetMinDeg)
    : undefined;
  const customMax = isObj && Number.isFinite(Number(exerciseOrTitle.targetMaxDeg))
    ? Number(exerciseOrTitle.targetMaxDeg)
    : undefined;

  return {
    ...base,
    ...saved,
    ...(customMin !== undefined ? { targetMinDeg: customMin, repPeakDeg: customMin } : {}),
    ...(customMax !== undefined ? { targetMaxDeg: customMax } : {}),
  };
}
