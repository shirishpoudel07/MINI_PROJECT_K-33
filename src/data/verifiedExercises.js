/**
 * VirtuHeal Single Source of Truth: Verified Front-Facing Upper-Body Exercises
 *
 * Two-Tier Clinical Architecture:
 *   Tier 1 (Permanent Baseline - CORE_DEFAULT_EXERCISES):
 *     1. shoulder_abduction  - Seated Active Shoulder Abduction (isCoreDefault: true)
 *     2. elbow_flexion       - Seated Elbow Flexion (isCoreDefault: true)
 *
 *   All 4 Calibrated PoseLandmarker Webcam Detectors (VERIFIED_EXERCISES):
 *     1. shoulder_abduction  - Seated Active Shoulder Abduction (lateral arm raise 35° -> 80°+ -> 35°)
 *     2. elbow_flexion       - Seated Elbow Flexion (forearm curl 140° -> 55° -> 140°)
 *     3. overhead_reach      - Seated Overhead Reach (upward vertical extension 45° -> 140°+ -> 45°)
 *     4. shoulder_flexion    - Seated Forward Arm Raise (straight-arm front lift 35° -> 85°+ -> 35°)
 */

export const POSITIONING_GATE_MS = 900; // "Ready First" steady hold in starting pose (~0.8-1.2s)
export const VISIBILITY_THRESHOLD = 0.35; // Minimum landmark visibility confidence
export const EMA_ALPHA = 0.42; // Smooth angle tracking without sluggish lag
export const HYSTERESIS_FRAMES = 2; // Minimal frame dwell against micro-flicker
export const REP_COOLDOWN_MS = 250; // Debounce between consecutive reps
export const MIN_REP_DURATION_MS = 320; // Forgiving minimum rep duration
export const FRAME_MIN_BOUND = 0.02; // Strict camera frame margin (clipped edge = out of frame)
export const FRAME_MAX_BOUND = 0.98;

export const HUD_COLORS = {
  GOOD: '#10B981',       // Luminous Emerald Mint (Optimal alignment / Target reached)
  WARNING: '#F59E0B',    // Bright Golden Amber (Active lift transition / Hold caution)
  ERROR: '#F43F5E',      // Vivid Coral Red (Form compensation / Jerky tempo / Out of frame)
  PASSIVE: 'rgba(125, 211, 252, 0.52)', // Translucent Sky Cyan for passive body reference
  JOINT_DOT: '#FFFFFF',  // Clean Precision White core joint node
  NEUTRAL: '#94A3B8',    // Cool Slate
};

export const LEGACY_GYM_OR_DEPRECATED_YOUTUBE_IDS = new Set([
  'QBm72rJ9pnA',
  'poD_-zaG9hk',
  'YMytSEYr2yU',
  'ouRhQE2iOI8',
  '5TRgvD7mUd0',
  '6jHsraw2NIk',
  'Yddr7HQlvIU',
  'wT8gPa-6B-c',
]);

export const GYM_MEDIA_PATTERNS = [
  '9 shoulder',
  'shoulder workout',
  'chest workout',
  'arm workout',
  'dumbbell',
  'barbell',
  'bodybuild',
  'hypertrophy',
  'bench press',
  'gym workout',
  'fitness workout',
  'crossfit',
  'powerlifting',
  'muscle building',
  'ankle pump',
  'edema drainage',
  'quad set',
  'straight leg raise',
  'heel slide',
  'photo-1571019614242-c5c5dee9f50b',
];

export function isGymOrLegacyVideo(item) {
  if (!item) return false;
  const fields =
    typeof item === 'string'
      ? [item]
      : [
          item.title,
          item.exerciseTitle,
          item.videoUrl,
          item.thumbnail,
          item.youtubeId,
          item.text,
          item.message_text,
          item.message,
          item.notes,
        ];
  const joined = fields.filter(Boolean).join(' ').toLowerCase();
  if (!joined) return false;

  for (const deprecatedId of LEGACY_GYM_OR_DEPRECATED_YOUTUBE_IDS) {
    if (joined.includes(deprecatedId.toLowerCase())) {
      return true;
    }
  }
  return GYM_MEDIA_PATTERNS.some((kw) => joined.includes(kw));
}

export const VERIFIED_EXERCISES = [
  {
    id: 'shoulder_abduction',
    detectorKey: 'shoulder_abduction',
    exerciseKey: 'shoulder_abduction',
    trackingMode: 'shoulder_abduction',
    videoId: 'shoulder_abduction',
    configId: 'shoulder_abduction',
    trackingPreset: 'shoulder_abduction',
    isCoreDefault: true,
    isProtectedDefault: true,
    tier: 'default',
    isActive: true,
    legacyIds: [
      'seated_shoulder_abduction',
      'ex-cv-001',
      'seated-active-shoulder-abduction',
      'seated-shoulder-abduction',
    ],
    title: 'Seated Active Shoulder Abduction',
    clinicalMode: 'DYNAMIC_ROM',
    movementCue: 'lateral arm raise <42° → >72°',
    category: 'Shoulder Mobility',
    target: 'Hip (23/24) -> Shoulder (11/12) -> Elbow (13/14)',
    jointAngleSummary: 'Lateral Arm Raise (<42° → >72° → <42°)',
    instructions: 'Raise your arm smoothly out to the side past shoulder height (>72°), then lower back down (<42°).',
    sets: 2,
    reps: 10,
    defaultSets: 2,
    defaultReps: 10,
    youtubeId: 'F_e3U4-Hbr8',
    videoUrl: 'https://www.youtube.com/embed/F_e3U4-Hbr8',
    thumbnail: 'https://img.youtube.com/vi/F_e3U4-Hbr8/hqdefault.jpg',
    duration: '2:00',
    completionCount: 0,
    trackingJoints: ['hip', 'shoulder', 'elbow', 'wrist'],
    cvThresholds: { startBelow: 42, peakAbove: 72 },
    invertLogic: false,
    mode: 'rom_rep',
    view: 'front',
    setupPrompt: 'Keep shoulders, elbows, wrists, and hips in frame',
    requiredLandmarks: [11, 13, 15, 23],
    requiredLandmarkGroups: [
      [11, 13, 15, 23],
      [12, 14, 16, 24],
    ],
    sideSpecificRender: {
      left: {
        joints: [23, 11, 13, 15],
        connections: [[23, 11], [11, 13], [13, 15]],
      },
      right: {
        joints: [24, 12, 14, 16],
        connections: [[24, 12], [12, 14], [14, 16]],
      },
    },
    metricLabel: 'Abduction Angle',
    metricTriplets: {
      left: [23, 11, 13],
      right: [24, 12, 14],
    },
    inverted: false,
    thresholds: {
      startBelow: 48,
      peakAbove: 68,
      returnBelow: 48,
      minSweepDeg: 18,
      holdMs: 0,
      consecutiveFrames: 2,
      maxShoulderTiltNormalized: 0.14,
      maxShoulderTiltRatio: 0.42,
    },
  },

  {
    id: 'elbow_flexion',
    detectorKey: 'elbow_flexion',
    exerciseKey: 'elbow_flexion',
    trackingMode: 'elbow_flexion',
    videoId: 'elbow_flexion',
    configId: 'elbow_flexion',
    trackingPreset: 'elbow_flexion',
    isCoreDefault: true,
    isProtectedDefault: true,
    tier: 'default',
    isActive: true,
    legacyIds: ['seated_elbow_flexion', 'ex-cv-002', 'seated-elbow-flexion'],
    title: 'Seated Elbow Flexion',
    clinicalMode: 'DYNAMIC_ROM',
    movementCue: 'forearm curl >118° → <82° → >118°',
    category: 'Elbow Mobility',
    target: 'Shoulder (11/12) -> Elbow (13/14) -> Wrist (15/16)',
    jointAngleSummary: 'Forearm Curl (>118° → <82° → >118°)',
    instructions:
      'Keep upper arm steady; curl smoothly (<82°) and lower with control (>118°).',
    sets: 3,
    reps: 12,
    defaultSets: 3,
    defaultReps: 12,
    youtubeId: 'Hs6FQNoI2TM',
    videoUrl: 'https://www.youtube.com/embed/Hs6FQNoI2TM',
    thumbnail: 'https://img.youtube.com/vi/Hs6FQNoI2TM/hqdefault.jpg',
    duration: '1:45',
    completionCount: 0,
    trackingJoints: ['shoulder', 'elbow', 'wrist', 'hip'],
    cvThresholds: { startAbove: 118, peakBelow: 82 },
    invertLogic: true,
    mode: 'rom_rep',
    view: 'front_or_side',
    setupPrompt: 'Keep shoulders, elbows, wrists, and hips in frame',
    requiredLandmarks: [12, 14, 16, 24],
    requiredLandmarkGroups: [
      [11, 13, 15, 23],
      [12, 14, 16, 24],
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
      startAbove: 112,
      peakBelow: 88,
      returnAbove: 112,
      minSweepDeg: 20,
      holdMs: 0,
      consecutiveFrames: 2,
      maxShoulderAbductionDeg: 75,
    },
  },

  {
    id: 'overhead_reach',
    detectorKey: 'overhead_reach',
    exerciseKey: 'overhead_reach',
    trackingMode: 'overhead_reach',
    videoId: 'overhead_reach',
    configId: 'overhead_reach',
    trackingPreset: 'overhead_reach',
    isCoreDefault: false,
    isProtectedDefault: false,
    tier: 'admin_approved',
    isActive: true,
    legacyIds: ['seated_overhead_reach', 'ex-cv-003', 'seated-overhead-reach'],
    title: 'Seated Overhead Reach',
    clinicalMode: 'DYNAMIC_ROM',
    movementCue: 'upward vertical arm extension <42° → >125°',
    category: 'Shoulder Range of Motion',
    target: 'Hip (23/24) -> Shoulder (11/12) -> Wrist (15/16)',
    jointAngleSummary: 'Vertical Arm Extension (<42° → >125° → <42°)',
    instructions:
      'Start with your arm resting beside your torso (<42°). Reach smoothly upward with a straight arm until your wrist elevates overhead (>125°), then lower.',
    sets: 3,
    reps: 10,
    defaultSets: 3,
    defaultReps: 10,
    youtubeId: 'tsdUM3vtr0M',
    videoUrl: 'https://www.youtube.com/embed/tsdUM3vtr0M',
    thumbnail: 'https://img.youtube.com/vi/tsdUM3vtr0M/hqdefault.jpg',
    duration: '0:20',
    completionCount: 0,
    trackingJoints: ['hip', 'shoulder', 'wrist'],
    cvThresholds: { startBelow: 42, peakAbove: 125 },
    invertLogic: false,
    mode: 'rom_rep',
    view: 'front_or_side',
    setupPrompt: 'Keep arm in frame',
    requiredLandmarks: [12, 14, 16, 24],
    requiredLandmarkGroups: [
      [11, 13, 15],
      [12, 14, 16],
    ],
    sideSpecificRender: {
      left: {
        joints: [23, 11, 13, 15],
        connections: [[23, 11], [11, 13], [13, 15]],
      },
      right: {
        joints: [24, 12, 14, 16],
        connections: [[24, 12], [12, 14], [14, 16]],
      },
    },
    metricLabel: 'Overhead Extension',
    metricTriplets: {
      left: [23, 11, 15],
      right: [24, 12, 16],
    },
    inverted: false,
    thresholds: {
      startBelow: 42,
      peakAbove: 125,
      returnBelow: 44,
      minElbowExtDeg: 105,
      minSweepDeg: 65,
      requireWristAboveShoulder: true,
      holdMs: 0,
      consecutiveFrames: 3,
    },
  },

  {
    id: 'shoulder_flexion',
    detectorKey: 'shoulder_flexion',
    exerciseKey: 'shoulder_flexion',
    trackingMode: 'shoulder_flexion',
    videoId: 'shoulder_flexion',
    configId: 'shoulder_flexion',
    trackingPreset: 'shoulder_flexion',
    isCoreDefault: false,
    isProtectedDefault: false,
    tier: 'admin_approved',
    isActive: true,
    legacyIds: [
      'seated_shoulder_flexion',
      'seated-shoulder-flexion',
      'forward_arm_raise',
      'seated_forward_arm_raise',
      'seated-forward-arm-raise',
      'seated shoulder flexion',
      'seated forward arm raise',
      'seated shoulder flexion mobility',
    ],
    title: 'Seated Shoulder Flexion Mobility',
    movementCue: 'straight-arm front lift 35° → 85°+',
    category: 'Shoulder Mobility',
    target: 'Hip (23/24) -> Shoulder (11/12) -> Wrist (15/16)',
    jointAngleSummary: 'Straight-Arm Front Lift (35° → 85°+ → 35°)',
    instructions:
      'Sit upright facing your webcam with your arm relaxed at your side (<35°). Lift your straight arm forward up to shoulder level (85°+), then lower smoothly back down.',
    sets: 3,
    reps: 10,
    defaultSets: 3,
    defaultReps: 10,
    youtubeId: 'C-fWY9chaT8',
    videoUrl: 'https://www.youtube.com/embed/C-fWY9chaT8',
    thumbnail: 'https://img.youtube.com/vi/C-fWY9chaT8/hqdefault.jpg',
    duration: '0:17',
    completionCount: 0,
    trackingJoints: ['hip', 'shoulder', 'elbow', 'wrist'],
    cvThresholds: { startBelow: 40, peakAbove: 72 },
    invertLogic: false,
    mode: 'rom_rep',
    view: 'front_or_side',
    setupPrompt: 'Keep arm and shoulder visible in frame',
    requiredLandmarks: [12, 14, 16],
    requiredLandmarkGroups: [
      [11, 13, 15],
      [12, 14, 16],
    ],
    sideSpecificRender: {
      left: {
        joints: [23, 11, 13, 15],
        connections: [[23, 11], [11, 13], [13, 15]],
      },
      right: {
        joints: [24, 12, 14, 16],
        connections: [[24, 12], [12, 14], [14, 16]],
      },
    },
    metricLabel: 'Forward Flexion',
    metricTriplets: {
      left: [23, 11, 15],
      right: [24, 12, 16],
    },
    inverted: false,
    thresholds: {
      startBelow: 40,
      peakAbove: 72,
      returnBelow: 42,
      minStraightElbowDeg: 85,
      minSweepDeg: 34,
      holdMs: 0,
      consecutiveFrames: 3,
    },
  },

  {
    id: 'bilateral_arm_raise',
    detectorKey: 'bilateral_arm_raise',
    exerciseKey: 'bilateral_arm_raise',
    trackingMode: 'bilateral_arm_raise',
    videoId: 'bilateral_arm_raise',
    configId: 'bilateral_arm_raise',
    trackingPreset: 'bilateral_arm_raise',
    isCoreDefault: false,
    isProtectedDefault: false,
    tier: 'detector_profile',
    isActive: true,
    legacyIds: [
      'wall_slide',
      'wall_slides',
      'wall_angel',
      'wall_angels',
      'scapular_retraction',
      'scapular_retractions',
      'standing_scapular_retractions',
      'bilateral_shoulder_raise',
      'y_raise',
    ],
    title: 'Bilateral Arm Raise & Wall Slide',
    movementCue: 'both arms raise together 40° → 95°+',
    category: 'Posture & Scapular Control',
    target: 'Bilateral Shoulders (11/12) -> Elbows (13/14)',
    jointAngleSummary: 'Bilateral Arm Elevation (40° → 95°+ → 40°)',
    instructions:
      'Keep both arms visible in frame. Raise both arms smoothly together outward/upward past shoulder height (>95°), then lower under control (<40°).',
    sets: 3,
    reps: 10,
    defaultSets: 3,
    defaultReps: 10,
    youtubeId: 'tsdUM3vtr0M',
    videoUrl: 'https://www.youtube.com/embed/tsdUM3vtr0M',
    thumbnail: 'https://img.youtube.com/vi/tsdUM3vtr0M/hqdefault.jpg',
    duration: '1:30',
    completionCount: 0,
    trackingJoints: ['shoulder', 'elbow', 'wrist', 'hip'],
    cvThresholds: { startBelow: 42, peakAbove: 78 },
    invertLogic: false,
    mode: 'rom_rep',
    view: 'front',
    setupPrompt: 'Keep both shoulders and arms clearly visible',
    requiredLandmarks: [11, 12, 13, 14],
    requiredLandmarkGroups: [[11, 12, 13, 14]],
    metricLabel: 'Bilateral Raise',
    metricTriplets: { left: [23, 11, 13], right: [24, 12, 14] },
    inverted: false,
    thresholds: { startBelow: 42, peakAbove: 78, returnBelow: 42, minSweepDeg: 36, holdMs: 0, consecutiveFrames: 3 },
  },

  {
    id: 'shoulder_rotation',
    detectorKey: 'shoulder_rotation',
    exerciseKey: 'shoulder_rotation',
    trackingMode: 'shoulder_rotation',
    videoId: 'shoulder_rotation',
    configId: 'shoulder_rotation',
    trackingPreset: 'shoulder_rotation',
    isCoreDefault: false,
    isProtectedDefault: false,
    tier: 'detector_profile',
    isActive: true,
    legacyIds: ['external_rotation', 'internal_rotation', 'shoulder_external_rotation'],
    title: 'Shoulder External / Internal Rotation',
    movementCue: 'elbow bent 90°, forearm sweep outward',
    category: 'Rotator Cuff Rehab',
    target: 'Shoulder (11/12) -> Elbow (13/14) -> Wrist (15/16)',
    jointAngleSummary: 'Forearm Sweep Rotation (15% → 45%+)',
    instructions:
      'Keep your elbow bent at ~90° tucked comfortably near your side. Rotate your forearm smoothly outward away from your midline, then return inward.',
    sets: 3,
    reps: 12,
    defaultSets: 3,
    defaultReps: 12,
    youtubeId: 'F_e3U4-Hbr8',
    videoUrl: 'https://www.youtube.com/embed/F_e3U4-Hbr8',
    thumbnail: 'https://img.youtube.com/vi/F_e3U4-Hbr8/hqdefault.jpg',
    duration: '1:45',
    completionCount: 0,
    trackingJoints: ['shoulder', 'elbow', 'wrist'],
    cvThresholds: { startBelow: 18, peakAbove: 42 },
    invertLogic: false,
    mode: 'rom_rep',
    view: 'front',
    setupPrompt: 'Keep elbow bent near waist facing camera',
    requiredLandmarks: [12, 14, 16],
    requiredLandmarkGroups: [[11, 13, 15], [12, 14, 16]],
    metricLabel: 'Rotation Sweep',
    metricTriplets: { left: [11, 13, 15], right: [12, 14, 16] },
    inverted: false,
    thresholds: { startBelow: 18, peakAbove: 42, returnBelow: 18, holdMs: 0, consecutiveFrames: 3 },
  },

  {
    id: 'shoulder_press',
    detectorKey: 'shoulder_press',
    exerciseKey: 'shoulder_press',
    trackingMode: 'shoulder_press',
    videoId: 'shoulder_press',
    configId: 'shoulder_press',
    trackingPreset: 'shoulder_press',
    isCoreDefault: false,
    isProtectedDefault: false,
    tier: 'detector_profile',
    isActive: true,
    legacyIds: ['seated_shoulder_press', 'overhead_press', 'seated-shoulder-press'],
    title: 'Seated Shoulder Press',
    clinicalMode: 'DYNAMIC_ROM',
    movementCue: 'elbow <98° → extended >145° overhead',
    category: 'Shoulder Strengthening',
    target: 'Shoulder (11/12) -> Elbow (13/14) -> Wrist (15/16)',
    jointAngleSummary: 'Overhead Press (<98° → >145° → <98°)',
    instructions:
      'Start with elbows bent near shoulder height (<98°). Press upward smoothly until elbows extend overhead (>145°), then lower with control.',
    sets: 3,
    reps: 10,
    defaultSets: 3,
    defaultReps: 10,
    youtubeId: 'tsdUM3vtr0M',
    videoUrl: 'https://www.youtube.com/embed/tsdUM3vtr0M',
    thumbnail: 'https://img.youtube.com/vi/tsdUM3vtr0M/hqdefault.jpg',
    duration: '1:30',
    completionCount: 0,
    trackingJoints: ['shoulder', 'elbow', 'wrist'],
    cvThresholds: { startBelow: 105, peakAbove: 134 },
    invertLogic: false,
    mode: 'rom_rep',
    view: 'front',
    setupPrompt: 'Keep elbows and hands visible at shoulder height',
    requiredLandmarks: [12, 14, 16],
    requiredLandmarkGroups: [[11, 13, 15], [12, 14, 16]],
    metricLabel: 'Press Extension',
    metricTriplets: { left: [11, 13, 15], right: [12, 14, 16] },
    inverted: false,
    thresholds: { startBelow: 105, peakAbove: 134, returnBelow: 105, minSweepDeg: 32, holdMs: 0, consecutiveFrames: 3 },
  },

  {
    id: 'lateral_arm_hold',
    detectorKey: 'lateral_arm_hold',
    exerciseKey: 'lateral_arm_hold',
    trackingMode: 'lateral_arm_hold',
    videoId: 'lateral_arm_hold',
    configId: 'lateral_arm_hold',
    trackingPreset: 'lateral_arm_hold',
    isCoreDefault: false,
    isProtectedDefault: false,
    tier: 'detector_profile',
    isActive: true,
    legacyIds: ['seated_lateral_arm_hold', 'arm_hold_90'],
    title: 'Seated Lateral Arm Hold (90°)',
    clinicalMode: 'ISOMETRIC_HOLD',
    movementCue: 'Isometric Hold: keep arm steady 78°–105° for 10s',
    category: 'Isometric Endurance',
    target: 'Hip (23/24) -> Shoulder (11/12) -> Elbow (13/14)',
    jointAngleSummary: 'Static Hold Window (78°–105° • 10s)',
    instructions:
      'Raise your arm out to shoulder level between 78° and 105° and hold steady for 10 seconds per set without shrugging or leaning.',
    sets: 3,
    reps: 3,
    defaultSets: 3,
    defaultReps: 3,
    youtubeId: 'F_e3U4-Hbr8',
    videoUrl: 'https://www.youtube.com/embed/F_e3U4-Hbr8',
    thumbnail: 'https://img.youtube.com/vi/F_e3U4-Hbr8/hqdefault.jpg',
    duration: '1:30',
    completionCount: 0,
    trackingJoints: ['hip', 'shoulder', 'elbow'],
    cvThresholds: { minHoldDeg: 78, maxHoldDeg: 105 },
    invertLogic: false,
    mode: 'hold',
    view: 'front',
    setupPrompt: 'Keep shoulders and arm visible in frame',
    requiredLandmarks: [11, 13],
    requiredLandmarkGroups: [[11, 13], [12, 14]],
    metricLabel: 'Hold Angle',
    metricTriplets: { left: [23, 11, 13], right: [24, 12, 14] },
    inverted: false,
    thresholds: { minHoldDeg: 78, maxHoldDeg: 105, holdMs: 10000, consecutiveFrames: 3 },
  },

  {
    id: 'scapular_posture_hold',
    detectorKey: 'scapular_posture_hold',
    exerciseKey: 'scapular_posture_hold',
    trackingMode: 'scapular_posture_hold',
    videoId: 'scapular_posture_hold',
    configId: 'scapular_posture_hold',
    trackingPreset: 'scapular_posture_hold',
    isCoreDefault: false,
    isProtectedDefault: false,
    tier: 'detector_profile',
    isActive: true,
    legacyIds: ['seated_scapular_posture_hold', 'posture_hold'],
    title: 'Seated Scapular & Posture Hold',
    clinicalMode: 'ISOMETRIC_HOLD',
    movementCue: 'Isometric Hold: level shoulders & upright spine (±6°)',
    category: 'Postural Alignment',
    target: 'Shoulders (11/12) -> Hips (23/24)',
    jointAngleSummary: 'Postural Hold (±6° Alignment • 10s)',
    instructions:
      'Sit tall facing the webcam, relax both shoulders level, and keep your spine upright within ±6° for 10 seconds.',
    sets: 3,
    reps: 3,
    defaultSets: 3,
    defaultReps: 3,
    youtubeId: 'F_e3U4-Hbr8',
    videoUrl: 'https://www.youtube.com/embed/F_e3U4-Hbr8',
    thumbnail: 'https://img.youtube.com/vi/F_e3U4-Hbr8/hqdefault.jpg',
    duration: '1:30',
    completionCount: 0,
    trackingJoints: ['shoulder', 'hip'],
    cvThresholds: { maxTiltDeg: 6 },
    invertLogic: true,
    mode: 'hold',
    view: 'front',
    setupPrompt: 'Keep both shoulders visible facing camera',
    requiredLandmarks: [11, 12],
    requiredLandmarkGroups: [[11, 12]],
    metricLabel: 'Alignment Drift',
    metricTriplets: { left: [11, 12, 24], right: [11, 12, 24] },
    inverted: true,
    thresholds: { maxTiltDeg: 6, holdMs: 10000, consecutiveFrames: 3 },
  },

  {
    id: 'neck_mobility',
    detectorKey: 'neck_mobility',
    exerciseKey: 'neck_mobility',
    trackingMode: 'neck_mobility',
    videoId: 'neck_mobility',
    configId: 'neck_mobility',
    trackingPreset: 'neck_mobility',
    isCoreDefault: false,
    isProtectedDefault: false,
    tier: 'detector_profile',
    isActive: true,
    legacyIds: ['neck_tilt', 'cervical_stretch', 'chin_tuck', 'neck_stretch', 'cervical_mobility', 'seated_neck_lateral_tilt'],
    title: 'Seated Neck Lateral Tilt',
    clinicalMode: 'CERVICAL_MOBILITY',
    movementCue: 'ear 7–8 vs shoulder 11–12 tilt ≥20° + brief hold',
    category: 'Cervical & Posture',
    target: 'Ears (7/8) -> Shoulders (11/12)',
    jointAngleSummary: 'Cervical Tilt (<10° → ≥20° • brief hold)',
    instructions:
      'Keep shoulders level facing the camera. Gently tilt your ear toward your shoulder (≥20°), hold briefly at peak, and return smoothly to neutral (<10°).',
    sets: 2,
    reps: 10,
    defaultSets: 2,
    defaultReps: 10,
    youtubeId: 'F_e3U4-Hbr8',
    videoUrl: 'https://www.youtube.com/embed/F_e3U4-Hbr8',
    thumbnail: 'https://img.youtube.com/vi/F_e3U4-Hbr8/hqdefault.jpg',
    duration: '1:30',
    completionCount: 0,
    trackingJoints: ['nose', 'ear', 'shoulder'],
    cvThresholds: { startBelow: 10, peakAbove: 20 },
    invertLogic: false,
    mode: 'rom_rep',
    view: 'front',
    setupPrompt: 'Face camera directly with ears and both shoulders in frame',
    requiredLandmarks: [0, 11, 12],
    requiredLandmarkGroups: [[0, 11, 12]],
    metricLabel: 'Cervical Tilt',
    metricTriplets: { left: [7, 8, 12], right: [7, 8, 12] },
    inverted: false,
    thresholds: { startBelow: 10, peakAbove: 20, returnBelow: 10, peakHoldMs: 300, consecutiveFrames: 3 },
  },

  {
    id: 'knee_extension',
    detectorKey: 'knee_extension',
    exerciseKey: 'knee_extension',
    trackingMode: 'knee_extension',
    videoId: 'knee_extension',
    configId: 'knee_extension',
    trackingPreset: 'knee_extension',
    isCoreDefault: false,
    isProtectedDefault: false,
    tier: 'detector_profile',
    isActive: true,
    legacyIds: ['seated_knee_extension', 'leg_extension', 'knee_mobility'],
    title: 'Seated Knee Extension',
    movementCue: 'knee bent ≤120° → extended ≥155°',
    category: 'Lower-Body Mobility',
    target: 'Hip (23/24) -> Knee (25/26) -> Ankle (27/28)',
    jointAngleSummary: 'Knee Extension (≤120° → ≥155° → ≤120°)',
    instructions:
      'Angle or step back so hips, knees, and ankles appear in frame. Straighten your knee smoothly until extended (≥155°), then bend back down (≤120°).',
    sets: 3,
    reps: 12,
    defaultSets: 3,
    defaultReps: 12,
    youtubeId: 'Hs6FQNoI2TM',
    videoUrl: 'https://www.youtube.com/embed/Hs6FQNoI2TM',
    thumbnail: 'https://img.youtube.com/vi/Hs6FQNoI2TM/hqdefault.jpg',
    duration: '1:45',
    completionCount: 0,
    trackingJoints: ['hip', 'knee', 'ankle'],
    cvThresholds: { startBelow: 120, peakAbove: 155 },
    invertLogic: false,
    mode: 'rom_rep',
    view: 'front_or_side',
    setupPrompt: 'Step back so hip, knee, and ankle are visible',
    requiredLandmarks: [24, 26, 28],
    requiredLandmarkGroups: [[23, 25, 27], [24, 26, 28]],
    metricLabel: 'Knee Angle',
    metricTriplets: { left: [23, 25, 27], right: [24, 26, 28] },
    inverted: false,
    thresholds: { startBelow: 120, peakAbove: 155, returnBelow: 120, holdMs: 0, consecutiveFrames: 3 },
  },

  {
    id: 'squat_sit_stand',
    detectorKey: 'squat_sit_stand',
    exerciseKey: 'squat_sit_stand',
    trackingMode: 'squat_sit_stand',
    videoId: 'squat_sit_stand',
    configId: 'squat_sit_stand',
    trackingPreset: 'squat_sit_stand',
    isCoreDefault: false,
    isProtectedDefault: false,
    tier: 'detector_profile',
    isActive: true,
    legacyIds: ['sit_to_stand', 'mini_squat', 'squat', 'chair_squat'],
    title: 'Sit-to-Stand / Mini Squat',
    movementCue: 'knee extended ≥155° → flexed ≤122°',
    category: 'Functional Strength',
    target: 'Hip (23/24) -> Knee (25/26) -> Ankle (27/28)',
    jointAngleSummary: 'Knee Flexion (≥155° → ≤122° → ≥155°)',
    instructions:
      'Step back so your full body from shoulders to ankles is visible. Bend your knees smoothly into a squat/sit (≤122°), then stand tall (≥155°).',
    sets: 3,
    reps: 10,
    defaultSets: 3,
    defaultReps: 10,
    youtubeId: 'Hs6FQNoI2TM',
    videoUrl: 'https://www.youtube.com/embed/Hs6FQNoI2TM',
    thumbnail: 'https://img.youtube.com/vi/Hs6FQNoI2TM/hqdefault.jpg',
    duration: '1:45',
    completionCount: 0,
    trackingJoints: ['hip', 'knee', 'ankle'],
    cvThresholds: { startAbove: 155, peakBelow: 122 },
    invertLogic: true,
    mode: 'rom_rep',
    view: 'front_or_side',
    setupPrompt: 'Step back so hips, knees, and ankles fit in frame',
    requiredLandmarks: [24, 26, 28],
    requiredLandmarkGroups: [[23, 25, 27], [24, 26, 28]],
    metricLabel: 'Knee Bend',
    metricTriplets: { left: [23, 25, 27], right: [24, 26, 28] },
    inverted: true,
    thresholds: { startAbove: 155, peakBelow: 122, returnAbove: 155, holdMs: 0, consecutiveFrames: 3 },
  },

  {
    id: 'hand_finger_grip',
    detectorKey: 'hand_finger_grip',
    exerciseKey: 'hand_finger_grip',
    trackingMode: 'hand_finger_grip',
    videoId: 'hand_finger_grip',
    configId: 'hand_finger_grip',
    trackingPreset: 'hand_finger_grip',
    isCoreDefault: false,
    isProtectedDefault: false,
    tier: 'detector_profile',
    isActive: true,
    legacyIds: ['finger_extension', 'hand_grip', 'grip_squeeze', 'wrist_hand_mobility'],
    title: 'Hand Grip & Finger Extension',
    movementCue: 'HandLandmarker: Open Palm ↔ Closed Fist / Pinch',
    category: 'Hand & Wrist Mobility',
    target: '21-Point Hand & Finger Landmarks',
    jointAngleSummary: 'Open Palm ↔ Closed Fist / Pinch Reps',
    instructions:
      'Hold your hand facing the camera. Fully open and spread all fingers cleanly, then close smoothly into a gentle fist (or pinch) and reopen to count 1 rep.',
    sets: 3,
    reps: 12,
    defaultSets: 3,
    defaultReps: 12,
    youtubeId: 'Hs6FQNoI2TM',
    videoUrl: 'https://www.youtube.com/embed/Hs6FQNoI2TM',
    thumbnail: 'https://img.youtube.com/vi/Hs6FQNoI2TM/hqdefault.jpg',
    duration: '1:30',
    completionCount: 0,
    trackingJoints: ['wrist', 'hand', 'fingers'],
    cvThresholds: { startBelow: 20, peakAbove: 90 },
    invertLogic: false,
    mode: 'hand_rep',
    view: 'front',
    setupPrompt: 'Hold hand facing webcam clearly',
    requiredLandmarks: [0, 4, 8],
    requiredLandmarkGroups: [[0, 4, 8]],
    metricLabel: 'Grip Cycle',
    metricTriplets: { left: [0, 9, 12], right: [0, 9, 12] },
    inverted: false,
    thresholds: { consecutiveFrames: 2 },
  },
];

export const VERIFIED_EXERCISE_CONFIGS = Object.fromEntries(
  VERIFIED_EXERCISES.map((ex) => [ex.id, ex])
);

export const VERIFIED_EXERCISE_IDS = VERIFIED_EXERCISES.map((ex) => ex.id);

// Tier 1: Permanent, non-deletable clinical default baseline
export const CORE_DEFAULT_EXERCISES = [
  VERIFIED_EXERCISE_CONFIGS.shoulder_abduction,
  VERIFIED_EXERCISE_CONFIGS.elbow_flexion,
].map((ex) => ({
  ...ex,
  isCoreDefault: true,
  isProtectedDefault: true,
  tier: 'default',
  isActive: true,
}));

export const DEFAULT_CLINICAL_EXERCISES = CORE_DEFAULT_EXERCISES;

// Tier 2 Pre-Approved Verified Short Clinical Demos: visible in both Admin & Doctor Portal, manageable by Admin
export const VERIFIED_TIER2_SEED_EXERCISES = [
  VERIFIED_EXERCISE_CONFIGS.overhead_reach,
  VERIFIED_EXERCISE_CONFIGS.shoulder_flexion,
].map((ex) => ({
  ...ex,
  isCoreDefault: false,
  isProtectedDefault: false,
  isAdminApproved: true,
  tier: 'admin_approved',
  isActive: true,
}));

export const PROTECTED_DEFAULT_EXERCISE_IDS = new Set(
  CORE_DEFAULT_EXERCISES.map((ex) => ex.id)
);

export const VERIFIED_DETECTOR_PROFILES = VERIFIED_EXERCISES.map((ex) => ({
  detectorKey: ex.detectorKey || ex.id,
  id: ex.id,
  title: ex.title,
  movementCue: ex.movementCue || '',
  label: ex.movementCue ? `${ex.title} (${ex.id} — ${ex.movementCue})` : `${ex.title} (${ex.id})`,
  jointAngleSummary: ex.jointAngleSummary || ex.metricLabel,
  defaultSets: ex.defaultSets || ex.sets || 3,
  defaultReps: ex.defaultReps || ex.reps || 10,
}));

export const REHAB_EXERCISE_CONFIGS = VERIFIED_EXERCISE_CONFIGS;
export const REHAB_EXERCISE_LIST = VERIFIED_EXERCISES;

export const AI_TRACKING_PRESETS = VERIFIED_EXERCISES.map((ex) => ({
  value: ex.id,
  label: ex.title,
  configId: ex.id,
  detectorKey: ex.detectorKey || ex.id,
  trackingMode: ex.trackingMode,
  exerciseKey: ex.exerciseKey,
  jointAngleSummary: ex.jointAngleSummary,
}));

export const PRESET_TO_CONFIG_ID = Object.fromEntries(
  VERIFIED_EXERCISES.flatMap((ex) => [
    [ex.id, ex.id],
    ...(ex.legacyIds || []).map((alias) => [alias, ex.id]),
  ])
);

export const REMOVED_EXERCISE_IDENTIFIERS = new Set([
  'vid_1',
  'vid_2',
  'vid_3',
  'vid_4',
  'vid_5',
  'vid_6',
  'vid_7',
  'vid_8',
  'vid_9',
  'vid_10',
  'vid_12',
  'ex-cv-004',
  'ex-cv-005',
  'ex-cv-006',
  'ex-cv-007',
  'quad-sets',
  'straight-leg-raises',
]);

/**
 * Resolve an exercise object or identifier/title to one of the 11 verified MediaPipe tracking modes.
 * Returns null only if the input refers to a genuinely removed/unsupported legacy floor exercise.
 */
export function resolveVerifiedExercise(exerciseOrTitle) {
  if (!exerciseOrTitle) return null;

  const isObj = typeof exerciseOrTitle === 'object';
  const rawId = (
    isObj
      ? exerciseOrTitle.detectorKey ||
        exerciseOrTitle.trackingMode ||
        exerciseOrTitle.exerciseKey ||
        exerciseOrTitle.trackerProfile ||
        exerciseOrTitle.configId ||
        exerciseOrTitle.trackingPreset ||
        exerciseOrTitle.id ||
        ''
      : exerciseOrTitle
  ).trim();
  const rawVideoId = isObj ? String(exerciseOrTitle.videoId || '').trim() : '';
  const rawPreset = isObj
    ? String(
        exerciseOrTitle.detectorKey ||
          exerciseOrTitle.trackingMode ||
          exerciseOrTitle.exerciseKey ||
          exerciseOrTitle.trackerProfile ||
          exerciseOrTitle.trackingPreset ||
          ''
      ).trim()
    : '';
  const rawTitle = (isObj ? exerciseOrTitle.title || exerciseOrTitle.name || '' : exerciseOrTitle).trim();
  const rawYoutubeId = isObj ? String(exerciseOrTitle.youtubeId || '').trim() : '';

  const lowerId = rawId.toLowerCase();
  const lowerVideoId = rawVideoId.toLowerCase();
  const lowerTitle = rawTitle.toLowerCase();

  if (
    REMOVED_EXERCISE_IDENTIFIERS.has(lowerId) ||
    REMOVED_EXERCISE_IDENTIFIERS.has(lowerVideoId) ||
    lowerTitle.includes('quad set') ||
    lowerTitle.includes('straight leg') ||
    lowerTitle.includes('slr') ||
    lowerTitle.includes('heel slide') ||
    lowerTitle.includes('ankle pump') ||
    lowerTitle.includes('edema drainage')
  ) {
    return null;
  }

  // Exact match on canonical detectorKey / ID / trackingMode / exerciseKey
  if (rawPreset && VERIFIED_EXERCISE_CONFIGS[rawPreset]) {
    return VERIFIED_EXERCISE_CONFIGS[rawPreset];
  }
  if (rawId && VERIFIED_EXERCISE_CONFIGS[rawId]) {
    return VERIFIED_EXERCISE_CONFIGS[rawId];
  }

  // Legacy alias or known clinical YouTube ID match among verified configs
  const byKnownRef = VERIFIED_EXERCISES.find(
    (ex) =>
      ex.legacyIds.includes(lowerId) ||
      ex.legacyIds.includes(lowerVideoId) ||
      ex.legacyIds.includes(rawPreset.toLowerCase()) ||
      (rawYoutubeId && ex.youtubeId === rawYoutubeId) ||
      ex.title.toLowerCase() === lowerTitle
  );
  if (byKnownRef) return byKnownRef;

  if (isGymOrLegacyVideo(exerciseOrTitle)) {
    return null;
  }

  const inferred = inferBestDetectorKeyFromTitle(`${lowerId} ${lowerTitle}`);
  if (inferred && VERIFIED_EXERCISE_CONFIGS[inferred]) {
    return VERIFIED_EXERCISE_CONFIGS[inferred];
  }

  return null;
}

/**
 * Auto-suggest the closest real MediaPipe tracking mode from a clinical video title.
 */
export function inferBestDetectorKeyFromTitle(rawTitle = '') {
  const t = String(rawTitle || '').toLowerCase();
  if (!t) return '';
  if (t.includes('hand') || t.includes('finger') || t.includes('grip') || t.includes('pinch') || t.includes('fist')) {
    return 'hand_finger_grip';
  }
  if (t.includes('lateral arm hold') || t.includes('arm hold') || t.includes('isometric hold')) {
    return 'lateral_arm_hold';
  }
  if (t.includes('posture hold') || t.includes('scapular hold') || t.includes('upright posture')) {
    return 'scapular_posture_hold';
  }
  if (t.includes('neck') || t.includes('cervical') || t.includes('chin tuck') || t.includes('head tilt')) {
    return 'neck_mobility';
  }
  if (t.includes('squat') || t.includes('sit to stand') || t.includes('sit-to-stand') || t.includes('chair stand')) {
    return 'squat_sit_stand';
  }
  if (t.includes('knee') || t.includes('leg extension')) {
    return 'knee_extension';
  }
  if (t.includes('external rotation') || t.includes('internal rotation') || t.includes('rotator cuff')) {
    return 'shoulder_rotation';
  }
  if (t.includes('press')) {
    return 'shoulder_press';
  }
  if (t.includes('bilateral') || t.includes('both arm') || t.includes('wall slide') || t.includes('wall angel') || t.includes('scapular')) {
    return 'bilateral_arm_raise';
  }
  if (t.includes('elbow') || t.includes('bicep') || t.includes('forearm curl')) {
    return 'elbow_flexion';
  }
  if (t.includes('overhead reach')) {
    return 'overhead_reach';
  }
  if (t.includes('wall crawl') || t.includes('shoulder flexion') || t.includes('forward raise') || t.includes('anterior raise') || t.includes('front raise')) {
    return 'shoulder_flexion';
  }
  if (t.includes('abduction') || t.includes('scaption') || t.includes('lateral raise') || t.includes('shoulder')) {
    return 'shoulder_abduction';
  }
  return '';
}

export function resolveClinicalMediaForExercise(exerciseOrId, adminVideoLibrary = []) {
  const verified = resolveVerifiedExercise(exerciseOrId) || VERIFIED_EXERCISE_CONFIGS.shoulder_abduction;
  const isObj = typeof exerciseOrId === 'object' && exerciseOrId !== null;
  const targetVideoId = isObj ? String(exerciseOrId.videoId || exerciseOrId.id || '').trim() : String(exerciseOrId || '').trim();
  const rawId = isObj ? String(exerciseOrId.id || '').trim() : '';
  const isCustomVid = targetVideoId.startsWith('vid_') || rawId.startsWith('vid_');

  if (!isCustomVid && PROTECTED_DEFAULT_EXERCISE_IDS.has(verified.id)) {
    return {
      id: verified.id,
      detectorKey: verified.detectorKey || verified.id,
      trackingMode: verified.trackingMode,
      exerciseKey: verified.exerciseKey,
      title: verified.title,
      videoUrl: verified.videoUrl,
      thumbnail: `https://img.youtube.com/vi/${verified.youtubeId}/hqdefault.jpg`,
      youtubeId: verified.youtubeId,
      duration: verified.duration,
    };
  }

  const exactAdminMatch = Array.isArray(adminVideoLibrary) && targetVideoId
    ? adminVideoLibrary.find(
        (v) =>
          v &&
          v.isActive !== false &&
          !isGymOrLegacyVideo(v) &&
          (v.id === targetVideoId || v.videoId === targetVideoId)
      )
    : null;

  const ownCustomMedia =
    isObj && exerciseOrId.videoUrl && !isGymOrLegacyVideo(exerciseOrId) && !exactAdminMatch
      ? {
          title: exerciseOrId.title || verified.title,
          videoUrl: exerciseOrId.videoUrl,
          thumbnail: exerciseOrId.thumbnail || verified.thumbnail,
          youtubeId: exerciseOrId.youtubeId || verified.youtubeId,
          duration: exerciseOrId.duration || verified.duration,
        }
      : null;

  const canonicalAdminMatch =
    !exactAdminMatch && !ownCustomMedia && Array.isArray(adminVideoLibrary)
      ? adminVideoLibrary.find(
          (v) =>
            v &&
            v.isActive !== false &&
            !isGymOrLegacyVideo(v) &&
            (v.id === verified.id ||
              (!v.id?.startsWith('vid_') &&
                (v.detectorKey === verified.id ||
                  v.trackingMode === verified.id ||
                  v.exerciseKey === verified.id ||
                  v.trackerProfile === verified.id)))
        )
      : null;

  const chosen = exactAdminMatch || ownCustomMedia || canonicalAdminMatch;

  return {
    id: verified.id,
    detectorKey: verified.detectorKey || verified.id,
    trackingMode: verified.trackingMode,
    exerciseKey: verified.exerciseKey,
    title: chosen?.title || verified.title,
    videoUrl: chosen?.videoUrl || verified.videoUrl,
    thumbnail: chosen?.thumbnail || verified.thumbnail,
    youtubeId: chosen?.youtubeId || verified.youtubeId,
    duration: chosen?.duration || verified.duration,
  };
}

export function resolveExerciseConfig(exerciseOrTitle) {
  return resolveVerifiedExercise(exerciseOrTitle) || VERIFIED_EXERCISE_CONFIGS.shoulder_abduction;
}

export function extractYouTubeId(videoOrUrl) {
  if (!videoOrUrl) return null;
  if (typeof videoOrUrl === 'object' && videoOrUrl.youtubeId) {
    const cleanId = String(videoOrUrl.youtubeId).trim();
    if (/^[a-zA-Z0-9_-]{6,}$/.test(cleanId)) return cleanId;
  }
  const rawUrl =
    typeof videoOrUrl === 'string'
      ? videoOrUrl
      : String(videoOrUrl.videoUrl || videoOrUrl.embedUrl || '').trim();
  if (!rawUrl) return null;

  let videoId = null;
  if (rawUrl.includes('youtube.com/embed/')) {
    videoId = rawUrl.split('youtube.com/embed/')[1]?.split('?')[0]?.split('/')[0];
  } else if (rawUrl.includes('youtube.com/shorts/')) {
    videoId = rawUrl.split('youtube.com/shorts/')[1]?.split('?')[0]?.split('/')[0];
  } else if (rawUrl.includes('youtube.com/watch')) {
    try {
      const urlObj = new URL(rawUrl.startsWith('http') ? rawUrl : `https://${rawUrl}`);
      videoId = urlObj.searchParams.get('v');
    } catch {
      const m = rawUrl.match(/[?&]v=([^&]+)/);
      videoId = m?.[1] || null;
    }
  } else if (rawUrl.includes('youtu.be/')) {
    videoId = rawUrl.split('youtu.be/')[1]?.split('?')[0]?.split('/')[0];
  }
  return videoId && /^[a-zA-Z0-9_-]{6,}$/.test(videoId) ? videoId : null;
}

export function resolveClinicalThumbnail(videoOrUrl, adminVideoLibrary = []) {
  if (!videoOrUrl) return CORE_DEFAULT_EXERCISES[0].thumbnail;

  const isObj = typeof videoOrUrl === 'object' && videoOrUrl !== null;
  const rawId = isObj ? String(videoOrUrl.id || '').trim() : '';
  const rawVideoId = isObj ? String(videoOrUrl.videoId || '').trim() : '';
  const isCustomEntry = rawId.startsWith('vid_') || rawVideoId.startsWith('vid_');
  const verified = isObj ? resolveVerifiedExercise(videoOrUrl) : null;

  // Lock Core Defaults (shoulder_abduction & elbow_flexion) to exact clinical thumbnails
  if (!isCustomEntry && verified && PROTECTED_DEFAULT_EXERCISE_IDS.has(verified.id)) {
    return `https://img.youtube.com/vi/${verified.youtubeId}/hqdefault.jpg`;
  }

  let ytId = extractYouTubeId(videoOrUrl);
  if (ytId && LEGACY_GYM_OR_DEPRECATED_YOUTUBE_IDS.has(ytId)) {
    ytId = verified?.youtubeId || null;
  }
  if (ytId) {
    return `https://img.youtube.com/vi/${ytId}/hqdefault.jpg`;
  }

  if (isObj && isCustomEntry && String(videoOrUrl.videoUrl || '').startsWith('/uploads/') && videoOrUrl.thumbnail) {
    return videoOrUrl.thumbnail;
  }

  return resolveClinicalMediaForExercise(videoOrUrl, adminVideoLibrary)?.thumbnail || CORE_DEFAULT_EXERCISES[0].thumbnail;
}

export function resolveYouTubeEmbedUrl(videoOrUrl) {
  if (!videoOrUrl) return null;

  const rawUrl =
    typeof videoOrUrl === 'string'
      ? videoOrUrl
      : videoOrUrl.videoUrl ||
        videoOrUrl.embedUrl ||
        (videoOrUrl.youtubeId ? `https://www.youtube.com/embed/${videoOrUrl.youtubeId}` : '');

  if (!rawUrl || isGymOrLegacyVideo(videoOrUrl)) {
    const isVerifiedFallback = typeof videoOrUrl === 'object' && resolveVerifiedExercise(videoOrUrl);
    if (!isVerifiedFallback) return null;
    return `https://www.youtube.com/embed/${isVerifiedFallback.youtubeId}?rel=0&modestbranding=1&enablejsapi=1`;
  }

  let videoId = extractYouTubeId(rawUrl);

  if (videoId && LEGACY_GYM_OR_DEPRECATED_YOUTUBE_IDS.has(videoId)) {
    const matched = resolveVerifiedExercise(videoOrUrl);
    videoId = matched?.youtubeId || null;
  }

  return videoId ? `https://www.youtube.com/embed/${videoId}?rel=0&modestbranding=1&enablejsapi=1` : null;
}
