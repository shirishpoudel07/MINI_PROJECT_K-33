/**
 * VirtuHeal Client-Side Biomechanical Exercise Configuration
 *
 * Calibrated for comfortable, natural MediaPipe PoseLandmarker tracking
 * across real laptop/phone webcams (desk-seated & full-body side views).
 */

export const POSITIONING_GATE_MS = 0;
export const VISIBILITY_THRESHOLD = 0.4;
export const EMA_ALPHA = 0.45;
export const HYSTERESIS_FRAMES = 3;
export const REP_COOLDOWN_MS = 400;
export const MIN_REP_DURATION_MS = 450;
export const FRAME_MIN_BOUND = 0.02;
export const FRAME_MAX_BOUND = 0.98;

export const HUD_COLORS = {
  GOOD: '#10B981',    // Mint/Teal
  WARNING: '#F59E0B', // Amber
  ERROR: '#EF4444',   // Coral/Red
  NEUTRAL: '#94A3B8', // Slate
};

export const REHAB_EXERCISE_CONFIGS = {
  'seated-active-shoulder-abduction': {
    id: 'seated-active-shoulder-abduction',
    legacyIds: ['ex-cv-001', 'seated-shoulder-abduction'],
    title: 'Seated Active Shoulder Abduction',
    category: 'Shoulder Mobility',
    mode: 'rom_rep',
    view: 'front',
    setupPrompt: 'Keep arm in frame',
    requiredLandmarks: [11, 13, 15],
    requiredLandmarkGroups: [
      [11, 13, 15],
      [12, 14, 16],
    ],
    renderJoints: [11, 12, 13, 14, 15, 16, 23, 24],
    renderConnections: [
      [11, 12],
      [11, 23],
      [12, 24],
      [23, 24],
      [11, 13],
      [13, 15],
      [12, 14],
      [14, 16],
    ],
    metricLabel: 'Abduction Angle',
    metricTriplets: {
      left: [23, 11, 13],
      right: [24, 12, 14],
    },
    thresholds: {
      startBelow: 45,
      peakAbove: 90,
      upWristRelShoulderY: 0.05,
      downWristRelShoulderY: 0.22,
      holdMs: 0,
      returnBelow: 45,
      consecutiveFrames: 2,
      maxShoulderTiltNormalized: 0.085,
      maxShoulderTiltRatio: 0.32,
    },
    instructions: 'Raise either arm up to shoulder height or higher, then lower comfortably back down.',
  },

  'seated-elbow-flexion': {
    id: 'seated-elbow-flexion',
    legacyIds: ['ex-cv-002'],
    title: 'Seated Elbow Flexion',
    category: 'Elbow Mobility',
    mode: 'rom_rep',
    view: 'front_or_side',
    setupPrompt: 'Keep arm in frame',
    requiredLandmarks: [12, 14, 16],
    requiredLandmarkGroups: [
      [11, 13, 15],
      [12, 14, 16],
    ],
    sideSpecificRender: {
      left: {
        joints: [11, 13, 15, 23],
        connections: [[11, 13], [13, 15], [11, 23]],
      },
      right: {
        joints: [12, 14, 16, 24],
        connections: [[12, 14], [14, 16], [12, 24]],
      },
    },
    metricLabel: 'Elbow Flexion',
    metricTriplets: {
      left: [11, 13, 15],
      right: [12, 14, 16],
    },
    inverted: true,
    thresholds: {
      startAbove: 125,
      peakBelow: 80,
      maxAngleForHeightFallback: 100,
      returnAbove: 125,
      wristAboveElbowUpperArmRatio: 0.25,
      holdMs: 0,
      consecutiveFrames: 3,
      maxElbowDriftRatio: 0.78,
      maxShoulderAbductionDeg: 62,
    },
    instructions: 'Keep your upper arm steady at your side. Curl hand smoothly up (≤80°), then extend back down (≥125°).',
  },

  'seated-overhead-reach': {
    id: 'seated-overhead-reach',
    legacyIds: ['ex-cv-003'],
    title: 'Seated Overhead Reach',
    category: 'Shoulder Range of Motion',
    mode: 'rom_rep',
    view: 'front_or_side',
    setupPrompt: 'Keep arm in frame',
    requiredLandmarks: [12, 14, 16],
    requiredLandmarkGroups: [
      [11, 13, 15],
      [12, 14, 16],
    ],
    sideSpecificRender: {
      left: {
        joints: [11, 13, 15, 23],
        connections: [[23, 11], [11, 13], [13, 15]],
      },
      right: {
        joints: [12, 14, 16, 24],
        connections: [[24, 12], [12, 14], [14, 16]],
      },
    },
    metricLabel: 'Overhead Reach',
    metricTriplets: {
      left: [23, 11, 13],
      right: [24, 12, 14],
    },
    thresholds: {
      startBelow: 45,
      peakAbove: 95,
      upWristRelShoulderY: 0.05,
      downWristRelShoulderY: 0.22,
      holdMs: 0,
      returnBelow: 45,
      consecutiveFrames: 2,
      minElbowStraightDeg: 110,
      requireWristAboveEar: false,
    },
    instructions: 'Reach either hand up past shoulder height, then lower comfortably back down.',
  },

  'shoulder-wall-crawls': {
    id: 'shoulder-wall-crawls',
    legacyIds: ['ex-cv-004', 'ex-001'],
    title: 'Shoulder Wall Crawls',
    category: 'Range of Motion',
    mode: 'rom_rep',
    view: 'side',
    setupPrompt: 'Keep arm in frame',
    requiredLandmarks: [12, 14, 16],
    requiredLandmarkGroups: [
      [11, 13, 15],
      [12, 14, 16],
    ],
    sideSpecificRender: {
      left: {
        joints: [11, 13, 15, 23],
        connections: [[23, 11], [11, 13], [13, 15]],
      },
      right: {
        joints: [12, 14, 16, 24],
        connections: [[24, 12], [12, 14], [14, 16]],
      },
    },
    metricLabel: 'Climb Elevation',
    metricTriplets: {
      left: [23, 11, 13],
      right: [24, 12, 14],
    },
    thresholds: {
      startBelow: 45,
      peakAbove: 95,
      upWristRelShoulderY: 0.05,
      downWristRelShoulderY: 0.22,
      holdMs: 0,
      returnBelow: 45,
      consecutiveFrames: 2,
      requireWristAboveShoulder: false,
      maxClimbDegPerSec: 120,
    },
    instructions: 'Walk/raise either hand past shoulder level, then lower comfortably back down.',
  },

  'standing-scapular-retractions': {
    id: 'standing-scapular-retractions',
    legacyIds: ['ex-cv-005', 'ex-003', 'seated-scapular-retraction'],
    title: 'Seated Scapular Retraction',
    category: 'Posture & Strengthening',
    mode: 'hold',
    view: 'front_or_back',
    setupPrompt: 'Keep shoulders in frame',
    requiredLandmarks: [11, 12],
    requiredLandmarkGroups: [
      [7, 8, 11, 12, 13, 14],
      [11, 12, 13, 14],
      [11, 12],
    ],
    renderJoints: [7, 8, 11, 12, 13, 14, 23, 24],
    renderConnections: [
      [11, 12],
      [11, 13],
      [12, 14],
      [11, 23],
      [12, 24],
      [23, 24],
    ],
    metricLabel: 'Scapular Squeeze',
    thresholds: {
      holdMs: 2000,
      spanNarrowRatio: 0.96,
      releaseSpanRatio: 0.985,
      maxShrugReductionRatio: 0.78,
      maxShrugRiseNormalized: 0.045,
    },
    instructions: 'Gently squeeze your shoulder blades back for 2 seconds, then relax.',
  },

  'shoulder-external-rotation': {
    id: 'shoulder-external-rotation',
    legacyIds: ['vid_8', 'external-rotation'],
    title: 'Shoulder External Rotation Drill',
    category: 'Rotator Cuff Stabilization',
    mode: 'rom_rep',
    view: 'front',
    setupPrompt: 'Keep arm in frame',
    requiredLandmarks: [11, 13, 15],
    requiredLandmarkGroups: [
      [11, 13, 15],
      [12, 14, 16],
    ],
    sideSpecificRender: {
      left: {
        joints: [11, 13, 15, 23],
        connections: [[11, 13], [13, 15], [11, 23]],
      },
      right: {
        joints: [12, 14, 16, 24],
        connections: [[12, 14], [14, 16], [12, 24]],
      },
    },
    metricLabel: 'External Rotation',
    metricTriplets: {
      left: [11, 13, 15],
      right: [12, 14, 16],
    },
    thresholds: {
      startBelow: 25,
      peakAbove: 50,
      returnBelow: 25,
      holdMs: 0,
      consecutiveFrames: 2,
    },
    instructions: 'Keep elbow bent 90° near your ribs, rotate forearm outward (≥50°), then return smoothly (≤25°).',
  },
};

export const REHAB_EXERCISE_LIST = Object.values(REHAB_EXERCISE_CONFIGS);

export const AI_TRACKING_PRESETS = [
  { value: 'elbow_flexion', label: 'Seated Elbow Flexion', configId: 'seated-elbow-flexion' },
  { value: 'shoulder_abduction', label: 'Seated Shoulder Abduction', configId: 'seated-active-shoulder-abduction' },
  { value: 'overhead_reach', label: 'Seated Overhead Reach', configId: 'seated-overhead-reach' },
  { value: 'posture_hold', label: 'Scapular Retraction / Posture Hold', configId: 'standing-scapular-retractions' },
];

export const PRESET_TO_CONFIG_ID = {
  elbow_flexion: 'seated-elbow-flexion',
  shoulder_abduction: 'seated-active-shoulder-abduction',
  overhead_reach: 'seated-overhead-reach',
  posture_hold: 'standing-scapular-retractions',
};

/**
 * Resolve any VirtuHeal exercise object or title string to one of the calibrated configs.
 * @param {Object|string} exerciseOrTitle
 * @returns {Object}
 */
export function resolveExerciseConfig(exerciseOrTitle) {
  if (!exerciseOrTitle) {
    return REHAB_EXERCISE_CONFIGS['seated-active-shoulder-abduction'];
  }

  if (typeof exerciseOrTitle === 'object') {
    const presetKey = exerciseOrTitle.trackingPreset;
    if (presetKey && PRESET_TO_CONFIG_ID[presetKey]) {
      return REHAB_EXERCISE_CONFIGS[PRESET_TO_CONFIG_ID[presetKey]];
    }
  }

  const rawId = typeof exerciseOrTitle === 'string'
    ? exerciseOrTitle
    : (exerciseOrTitle.configId || exerciseOrTitle.id || '');
  const rawVideoId = typeof exerciseOrTitle === 'object' ? (exerciseOrTitle.videoId || '') : '';
  const rawTitle = typeof exerciseOrTitle === 'string'
    ? exerciseOrTitle
    : (exerciseOrTitle.title || exerciseOrTitle.name || '');

  if (rawId && REHAB_EXERCISE_CONFIGS[rawId]) {
    return REHAB_EXERCISE_CONFIGS[rawId];
  }

  const byLegacy = REHAB_EXERCISE_LIST.find(
    (cfg) => cfg.legacyIds.includes(rawId) || (rawVideoId && cfg.legacyIds.includes(rawVideoId))
  );
  if (byLegacy) return byLegacy;

  const t = `${rawId} ${rawTitle}`.toLowerCase();

  if (t.includes('abduction') || t.includes('lateral')) {
    return REHAB_EXERCISE_CONFIGS['seated-active-shoulder-abduction'];
  }
  if (t.includes('flexion') || t.includes('curl') || t.includes('bicep') || (t.includes('elbow') && !t.includes('extension'))) {
    return REHAB_EXERCISE_CONFIGS['seated-elbow-flexion'];
  }
  if (t.includes('overhead') || t.includes('reach') || t.includes('press')) {
    return REHAB_EXERCISE_CONFIGS['seated-overhead-reach'];
  }
  if (t.includes('crawl') || (t.includes('wall') && !t.includes('sit'))) {
    return REHAB_EXERCISE_CONFIGS['shoulder-wall-crawls'];
  }
  if (t.includes('scapular') || t.includes('retraction') || t.includes('rhomboid')) {
    return REHAB_EXERCISE_CONFIGS['standing-scapular-retractions'];
  }
  if (t.includes('external') || t.includes('rotation') || t.includes('rotator')) {
    return REHAB_EXERCISE_CONFIGS['shoulder-external-rotation'];
  }

  return REHAB_EXERCISE_CONFIGS['seated-active-shoulder-abduction'];
}
