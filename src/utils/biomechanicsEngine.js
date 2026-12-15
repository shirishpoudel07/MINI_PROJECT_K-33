import {
  EMA_ALPHA,
  FRAME_MAX_BOUND,
  FRAME_MIN_BOUND,
  HUD_COLORS,
  HYSTERESIS_FRAMES,
  REP_COOLDOWN_MS,
  VISIBILITY_THRESHOLD,
} from '../data/verifiedExercises.js';

export const CLINICAL_MODES = {
  DYNAMIC_ROM: 'DYNAMIC_ROM',
  ISOMETRIC_HOLD: 'ISOMETRIC_HOLD',
  CERVICAL_MOBILITY: 'CERVICAL_MOBILITY',
};

export const MIN_CONTROLLED_REP_MS = 500; // >= 0.50s rep prevents glitch spikes while counting natural human reps
export const CERVICAL_PEAK_HOLD_MS = 220; // brief hold at >= 20° tilt
export const WARNING_DEBOUNCE_MS = 3500;
export const EFFECTIVE_VISIBILITY_MIN = Math.max(0.4, VISIBILITY_THRESHOLD);

/**
 * Exact 2D interior angle (in degrees, [0, 180]) at vertex b formed by points a-b-c.
 */
export function calculateAngle(a, b, c, aspectRatio = 1) {
  if (!a || !b || !c) return 0;
  const ax = a.x * aspectRatio;
  const bx = b.x * aspectRatio;
  const cx = c.x * aspectRatio;
  const radians = Math.atan2(c.y - b.y, cx - bx) - Math.atan2(a.y - b.y, ax - bx);
  let angle = Math.abs((radians * 180.0) / Math.PI);
  if (angle > 180.0) angle = 360.0 - angle;
  return Math.round(angle * 10) / 10;
}

export const calculateAngle2D = calculateAngle;

export function distance2D(a, b, aspectRatio = 1) {
  if (!a || !b) return 0;
  return Math.hypot((a.x - b.x) * aspectRatio, a.y - b.y);
}

export function distance3D(a, b, aspectRatio = 1) {
  if (!a || !b) return 0;
  return Math.hypot((a.x - b.x) * aspectRatio, a.y - b.y, (a.z ?? 0) - (b.z ?? 0));
}

/**
 * 3D-aware straight-arm front elevation angle for front-facing laptop webcams.
 */
export function calculateForwardFlexionAngle(hipPt, shoulder, wrist, aspectRatio = 1) {
  if (!shoulder || !wrist) return 0;
  const dz = (wrist.z ?? 0) - (shoulder.z ?? 0);
  if (Math.abs(dz) > 0.04) {
    const dx = (wrist.x - shoulder.x) * aspectRatio;
    const dy = wrist.y - shoulder.y;
    const armLen = Math.hypot(dx, dy, dz);
    if (armLen < 0.02) return 0;
    const cosTheta = Math.min(1, Math.max(-1, dy / armLen));
    const deg = (Math.acos(cosTheta) * 180.0) / Math.PI;
    return Math.round(deg * 10) / 10;
  }
  return calculateAngle(hipPt, shoulder, wrist, aspectRatio);
}

/**
 * 3D-aware interior elbow extension angle (handles depth foreshortening toward camera).
 */
export function calculateElbowExtensionAngle(shoulder, elbow, wrist, aspectRatio = 1) {
  if (!shoulder || !elbow || !wrist) return 0;
  const dz1 = (shoulder.z ?? 0) - (elbow.z ?? 0);
  const dz2 = (wrist.z ?? 0) - (elbow.z ?? 0);
  if (Math.abs(dz1) > 0.02 || Math.abs(dz2) > 0.02) {
    const v1x = (shoulder.x - elbow.x) * aspectRatio;
    const v1y = shoulder.y - elbow.y;
    const v2x = (wrist.x - elbow.x) * aspectRatio;
    const v2y = wrist.y - elbow.y;
    const mag1 = Math.hypot(v1x, v1y, dz1);
    const mag2 = Math.hypot(v2x, v2y, dz2);
    if (mag1 < 0.01 || mag2 < 0.01) return 180;
    const dot = v1x * v2x + v1y * v2y + dz1 * dz2;
    const cosTheta = Math.min(1, Math.max(-1, dot / (mag1 * mag2)));
    const deg = (Math.acos(cosTheta) * 180.0) / Math.PI;
    return Math.round(deg * 10) / 10;
  }
  return calculateAngle(shoulder, elbow, wrist, aspectRatio);
}

/**
 * Strict visibility check (visibility >= 0.6) inside normalized frame bounds.
 */
export function isLandmarkInCameraFrame(pt, minVis = EFFECTIVE_VISIBILITY_MIN) {
  if (!pt || typeof pt.x !== 'number' || typeof pt.y !== 'number') return false;
  const vis = pt.visibility ?? 0;
  if (vis < minVis) return false;
  return (
    pt.x >= FRAME_MIN_BOUND &&
    pt.x <= FRAME_MAX_BOUND &&
    pt.y >= FRAME_MIN_BOUND &&
    pt.y <= FRAME_MAX_BOUND
  );
}

/**
 * Use real Hip (23/24) when visibility >= 0.6, or vertical torso fallback directly below Shoulder (11/12).
 */
export function getHipOrVerticalFallback(lm, side = 'right') {
  const hIdx = side === 'left' ? 23 : 24;
  const sIdx = side === 'left' ? 11 : 12;
  if (isLandmarkInCameraFrame(lm[hIdx], EFFECTIVE_VISIBILITY_MIN)) {
    return lm[hIdx];
  }
  const shoulder = lm[sIdx];
  if (!shoulder) return { x: 0.5, y: 0.8, z: 0, visibility: 0.95 };
  return { x: shoulder.x, y: shoulder.y + 0.3, z: shoulder.z ?? 0, visibility: 0.95 };
}

/**
 * Velocity-adaptive Exponential Moving Average (EMA) smoothing across pose landmarks.
 * Smooths strongly when still to remove angle jitter, and reacts quickly during active arm motion.
 */
export function smoothLandmarksEMA(rawLandmarks, prevSmoothed, alpha = EMA_ALPHA) {
  if (!rawLandmarks || rawLandmarks.length === 0) return null;
  if (!prevSmoothed || prevSmoothed.length !== rawLandmarks.length) {
    return rawLandmarks.map((lm) => ({
      x: lm.x,
      y: lm.y,
      z: lm.z ?? 0,
      visibility: lm.visibility ?? 0,
    }));
  }

  return rawLandmarks.map((lm, i) => {
    const prev = prevSmoothed[i];
    const delta = Math.hypot(lm.x - prev.x, lm.y - prev.y);
    // Low speed -> heavy anti-jitter smoothing; fast arm sweep -> snappy tracking
    const adaptiveAlpha =
      delta < 0.008
        ? Math.min(0.28, alpha * 0.65)
        : delta > 0.032
          ? Math.max(0.68, alpha)
          : alpha;
    return {
      x: adaptiveAlpha * lm.x + (1 - adaptiveAlpha) * prev.x,
      y: adaptiveAlpha * lm.y + (1 - adaptiveAlpha) * prev.y,
      z: adaptiveAlpha * (lm.z ?? 0) + (1 - adaptiveAlpha) * (prev.z ?? 0),
      visibility: lm.visibility ?? 0,
    };
  });
}

export function createEvaluatorState() {
  return {
    gatePassed: true,
    gateStartMs: null,
    gateProgress: 100,
    activeSide: 'right',
    stage: 'DOWN', // 'DOWN' | 'UP'
    phase: 'IDLE', // 'IDLE' | 'MOVING' | 'PEAK_HOLD'
    armed: true,
    baselineFrames: 1,
    baselineSamples: [],
    calibratedRestAngle: null,
    repStartMs: null,
    peakEnteredMs: null,
    upFrames: 0,
    downFrames: 0,
    leftMetricHistory: [],
    rightMetricHistory: [],
    lastRepCountedMs: -10000,
    holdElapsedMs: 0,
    totalHoldMs: 0,
    holdMissMs: 0,
    holdPaused: false,
    repFailed: false,
    failureReason: null,
    repCount: 0,
    peakRom: null,
    lastFrameMs: null,
    formWarningsCount: 0,
    activeWarningKey: null,
    lastWarningCountedMs: -10000,
    tempoHintUntilMs: 0,
  };
}

function pushMetricSample(history, val) {
  history.push(val);
  if (history.length > 10) {
    history.shift();
  }
}

function getMetricRange(history) {
  if (!history || history.length < 2) return 0;
  let min = history[0];
  let max = history[0];
  for (let i = 1; i < history.length; i++) {
    if (history[i] < min) min = history[i];
    if (history[i] > max) max = history[i];
  }
  return max - min;
}

export function resolveCanonicalModeId(config) {
  const raw =
    config?.detectorKey ||
    config?.exerciseKey ||
    config?.trackingMode ||
    config?.id ||
    '';
  if (raw === 'seated_elbow_flexion') return 'elbow_flexion';
  if (raw === 'seated_shoulder_abduction') return 'shoulder_abduction';
  if (raw === 'seated_overhead_reach') return 'overhead_reach';
  if (raw === 'seated_shoulder_flexion' || raw === 'forward_arm_raise' || raw === 'seated_forward_arm_raise') {
    return 'shoulder_flexion';
  }
  if (raw === 'seated_shoulder_press' || raw === 'overhead_press') return 'shoulder_press';
  if (raw === 'seated_knee_extension' || raw === 'leg_extension') return 'knee_extension';
  if (raw === 'sit_to_stand' || raw === 'mini_squat' || raw === 'squat') return 'squat_sit_stand';
  if (raw === 'wall_slide' || raw === 'wall_angel' || raw === 'scapular_retraction' || raw === 'scapular_retractions') {
    return 'bilateral_arm_raise';
  }
  if (raw === 'external_rotation' || raw === 'internal_rotation' || raw === 'shoulder_external_rotation') {
    return 'shoulder_rotation';
  }
  if (raw === 'neck_tilt' || raw === 'cervical_stretch' || raw === 'chin_tuck' || raw === 'cervical_mobility') {
    return 'neck_mobility';
  }
  if (raw === 'seated_lateral_arm_hold' || raw === 'arm_hold_90') return 'lateral_arm_hold';
  if (raw === 'seated_scapular_posture_hold' || raw === 'posture_hold') return 'scapular_posture_hold';
  return raw || 'shoulder_abduction';
}

export function resolveClinicalTrackingCategory(configOrModeId) {
  const modeId = typeof configOrModeId === 'string' ? configOrModeId : resolveCanonicalModeId(configOrModeId);
  if (modeId === 'lateral_arm_hold' || modeId === 'scapular_posture_hold') {
    return CLINICAL_MODES.ISOMETRIC_HOLD;
  }
  if (modeId === 'neck_mobility') {
    return CLINICAL_MODES.CERVICAL_MOBILITY;
  }
  return CLINICAL_MODES.DYNAMIC_ROM;
}

function recordDebouncedWarning(state, warningKey, nowMs) {
  if (!warningKey) {
    state.activeWarningKey = null;
    return;
  }
  const isNewKey = state.activeWarningKey !== warningKey;
  const cooldownElapsed = nowMs - state.lastWarningCountedMs >= WARNING_DEBOUNCE_MS;
  if (isNewKey || cooldownElapsed) {
    state.formWarningsCount += 1;
    state.activeWarningKey = warningKey;
    state.lastWarningCountedMs = nowMs;
  }
}

/**
 * Evaluate live compensatory movement patterns:
 * - Shoulder Hike / Shrug Check (left vs right vertical shoulder diff relative to torso width/scale)
 * - Torso Lean Check (> 12° lean of shoulder midpoint -> hip midpoint relative to vertical)
 */
export function evaluateFormCompensations(lm, modeId, activeSide, aspectRatio = 1) {
  const hasLeftS = isLandmarkInCameraFrame(lm[11], EFFECTIVE_VISIBILITY_MIN);
  const hasRightS = isLandmarkInCameraFrame(lm[12], EFFECTIVE_VISIBILITY_MIN);
  if (!hasLeftS || !hasRightS) {
    return { warningKey: null, cue: null, brokenJoints: [], torsoLeanDeg: 0, shoulderDiffDeg: 0 };
  }

  const lS = lm[11];
  const rS = lm[12];
  const shoulderWidth = Math.max(0.08, Math.abs(lS.x - rS.x) * aspectRatio);
  const shoulderRollDeg = Math.round(
    (Math.abs(Math.atan2(lS.y - rS.y, (lS.x - rS.x) * aspectRatio)) * 180) / Math.PI
  );
  const normalizedRollDeg = shoulderRollDeg > 90 ? 180 - shoulderRollDeg : shoulderRollDeg;

  const hasLeftH = isLandmarkInCameraFrame(lm[23], EFFECTIVE_VISIBILITY_MIN);
  const hasRightH = isLandmarkInCameraFrame(lm[24], EFFECTIVE_VISIBILITY_MIN);

  let torsoLeanDeg = 0;
  if (hasLeftH && hasRightH) {
    const midS = { x: (lS.x + rS.x) / 2, y: (lS.y + rS.y) / 2 };
    const midH = { x: (lm[23].x + lm[24].x) / 2, y: (lm[23].y + lm[24].y) / 2 };
    const refUp = { x: midH.x, y: midH.y - 0.3 };
    torsoLeanDeg = calculateAngle(refUp, midH, midS, aspectRatio);
  }

  // Skip arm compensation alerts on neck/lower-body/posture modes that evaluate these directly
  const isArmMode =
    modeId === 'shoulder_abduction' ||
    modeId === 'elbow_flexion' ||
    modeId === 'overhead_reach' ||
    modeId === 'shoulder_flexion' ||
    modeId === 'shoulder_press' ||
    modeId === 'shoulder_rotation' ||
    modeId === 'bilateral_arm_raise' ||
    modeId === 'lateral_arm_hold';

  if (isArmMode) {
    // 1. Torso Lean Check (> 20° clear sideways/forward lean)
    if (hasLeftH && hasRightH && torsoLeanDeg > 20) {
      return {
        warningKey: 'torso_lean',
        cue: 'Keep torso upright — avoid leaning',
        brokenJoints: [11, 12, 23, 24],
        torsoLeanDeg,
        shoulderDiffDeg: normalizedRollDeg,
      };
    }

    // 2. Shoulder Hike / Shrug Check (skip overhead movements where natural scapular elevation occurs)
    const allowOverheadElevation =
      modeId === 'overhead_reach' ||
      modeId === 'shoulder_press' ||
      modeId === 'bilateral_arm_raise';
    const verticalDiff = Math.abs(lS.y - rS.y);
    const activeHiked =
      activeSide === 'left'
        ? lS.y < rS.y - 0.045
        : activeSide === 'right'
          ? rS.y < lS.y - 0.045
          : true;
    const torsoHeight =
      hasLeftH && hasRightH
        ? Math.max(0.18, Math.abs(((lS.y + rS.y) / 2) - ((lm[23].y + lm[24].y) / 2)))
        : shoulderWidth * 1.4;
    const hikeRatio = verticalDiff / Math.max(shoulderWidth, torsoHeight * 0.7);
    if (!allowOverheadElevation && activeHiked && verticalDiff > 0.06 && hikeRatio > 0.25) {
      return {
        warningKey: 'shoulder_hike',
        cue: 'Relax shoulder — avoid shrugging',
        brokenJoints: [11, 12],
        torsoLeanDeg,
        shoulderDiffDeg: normalizedRollDeg,
      };
    }
  }

  return {
    warningKey: null,
    cue: null,
    brokenJoints: [],
    torsoLeanDeg,
    shoulderDiffDeg: normalizedRollDeg,
  };
}

function buildMissingFrameResult({ modeId, state, preferredSide, outLabel, brokenJoints = [], config }) {
  return {
    gatePassed: true,
    gateProgress: 100,
    trackingOk: false,
    outOfFrame: true,
    detectorKey: modeId,
    trackingCategory: resolveClinicalTrackingCategory(config || modeId),
    activeSide: preferredSide === 'left' ? 'left' : preferredSide === 'right' ? 'right' : state.activeSide,
    stage: state.stage,
    phase: state.phase,
    repCount: state.repCount,
    justCountedRep: false,
    repRejected: false,
    angle: null,
    peakRom: state.peakRom,
    peakRomAngle: state.peakRom,
    calibratedRestAngle: state.calibratedRestAngle,
    holdSeconds: Math.round((state.totalHoldMs / 1000) * 10) / 10,
    holdProgress: 0,
    holdRemainingSec: 0,
    holdTargetSec: Math.round((config?.thresholds?.holdMs || 0) / 1000),
    holdPaused: true,
    romProgress: 0,
    formWarningsCount: state.formWarningsCount,
    statusColor: HUD_COLORS.WARNING,
    postureColor: HUD_COLORS.GOOD,
    actionColor: HUD_COLORS.WARNING,
    formSeverity: 'warning',
    formStatusLabel: outLabel,
    brokenJoints: [],
    missingJoints: brokenJoints,
    angleJointIdx: null,
    feedback: outLabel,
  };
}

/**
 * Hysteresis state machine with >= 1.2s controlled rep tempo check + optional peak hold duration.
 */
function updateHysteresisRepState({
  state,
  isUp,
  isDown,
  nowMs,
  requiredFrames = HYSTERESIS_FRAMES,
  minRepDurationMs = MIN_CONTROLLED_REP_MS,
  peakHoldMs = 0,
}) {
  let justCountedRep = false;
  let repRejected = false;
  const inCooldown = nowMs - state.lastRepCountedMs < REP_COOLDOWN_MS;

  if (state.stage === 'DOWN') {
    state.downFrames = 0;
    state.armed = true;

    if (inCooldown) {
      state.upFrames = 0;
      state.repStartMs = null;
      state.peakEnteredMs = null;
      state.phase = 'IDLE';
    } else if (isUp) {
      if (state.repStartMs === null) state.repStartMs = nowMs;
      state.upFrames += 1;
      if (state.upFrames >= requiredFrames) {
        if (peakHoldMs > 0) {
          if (state.peakEnteredMs === null) state.peakEnteredMs = nowMs;
          if (nowMs - state.peakEnteredMs >= peakHoldMs) {
            state.stage = 'UP';
            state.phase = 'PEAK_HOLD';
            state.upFrames = 0;
          } else {
            state.phase = 'PEAK_HOLD';
          }
        } else {
          state.stage = 'UP';
          state.phase = 'PEAK_HOLD';
          state.upFrames = 0;
        }
      } else {
        state.phase = 'MOVING';
      }
    } else {
      state.upFrames = 0;
      state.peakEnteredMs = null;
      if (!isDown && state.repStartMs === null) {
        state.repStartMs = nowMs;
      }
      state.phase = isDown ? 'IDLE' : 'MOVING';
    }
  } else {
    state.upFrames = 0;
    state.phase = 'PEAK_HOLD';
    if (isDown) {
      state.downFrames += 1;
      if (state.downFrames >= requiredFrames) {
        const repDurationMs = state.repStartMs !== null ? nowMs - state.repStartMs : minRepDurationMs;
        const durationOk = repDurationMs >= minRepDurationMs;

        state.stage = 'DOWN';
        state.phase = 'IDLE';
        state.downFrames = 0;
        state.armed = true;
        state.baselineFrames = requiredFrames;
        state.repStartMs = null;
        state.peakEnteredMs = null;

        if (durationOk) {
          state.repCount += 1;
          state.lastRepCountedMs = nowMs;
          justCountedRep = true;
        } else {
          repRejected = true;
          recordDebouncedWarning(state, 'too_fast', nowMs);
        }
        state.repFailed = false;
      }
    } else {
      state.downFrames = 0;
    }
  }

  return { justCountedRep, repRejected };
}

function finalizeDynamicResult({
  modeId,
  config,
  state,
  lm,
  nowMs,
  aspectRatio,
  activeSide,
  angle,
  angleJointIdx,
  romProgress,
  isUp,
  isDown,
  warningText = null,
  brokenJoints = [],
  trackingVerb = 'Tracking',
}) {
  if (config.inverted) {
    if (state.peakRom === null || angle < state.peakRom) {
      state.peakRom = Math.round(angle);
    }
  } else if (state.peakRom === null || angle > state.peakRom) {
    state.peakRom = Math.round(angle);
  }

  const comp = evaluateFormCompensations(lm, modeId, activeSide, aspectRatio);
  let formSeverity = 'good';
  let combinedBroken = [...brokenJoints];
  let feedback = config.instructions;
  let formStatusLabel = 'Optimal Alignment';

  if (warningText) {
    formSeverity = 'error';
    feedback = warningText;
    formStatusLabel = warningText;
    recordDebouncedWarning(state, `exercise_${modeId}`, nowMs);
  } else if (comp.warningKey) {
    formSeverity = 'error';
    combinedBroken = [...new Set([...combinedBroken, ...comp.brokenJoints])];
    feedback = comp.cue;
    formStatusLabel = comp.cue;
    recordDebouncedWarning(state, comp.warningKey, nowMs);
  } else {
    state.activeWarningKey = null;
  }

  // Adaptive personal resting baseline learning over first 8 visible resting frames
  let adaptiveIsDown = isDown;
  if (state.baselineSamples && state.baselineSamples.length < 8) {
    const t = config.thresholds || {};
    const nearRestZone = config.inverted
      ? angle >= (t.startAbove ?? 135) - 18
      : angle <= (t.startBelow ?? 35) + 18;
    if (nearRestZone) {
      state.baselineSamples.push(angle);
      if (state.baselineSamples.length >= 6) {
        const sum = state.baselineSamples.reduce((acc, v) => acc + v, 0);
        state.calibratedRestAngle = Math.round((sum / state.baselineSamples.length) * 10) / 10;
      }
    }
  }
  if (!adaptiveIsDown && state.calibratedRestAngle !== null && !isUp) {
    if (config.inverted) {
      if (angle >= state.calibratedRestAngle - 6) adaptiveIsDown = true;
    } else if (angle <= state.calibratedRestAngle + 6) {
      adaptiveIsDown = true;
    }
  }

  const res = updateHysteresisRepState({
    state,
    isUp,
    isDown: adaptiveIsDown,
    nowMs,
    requiredFrames: config.thresholds?.consecutiveFrames || HYSTERESIS_FRAMES,
    minRepDurationMs: config.thresholds?.minRepDurationMs ?? MIN_CONTROLLED_REP_MS,
    peakHoldMs: modeId === 'neck_mobility' ? (config.thresholds?.peakHoldMs ?? CERVICAL_PEAK_HOLD_MS) : 0,
  });

  if (romProgress > 15 && state.stage === 'DOWN') {
    state.phase = 'MOVING';
  }

  if (res.repRejected) {
    state.tempoHintUntilMs = nowMs + 1600;
    formSeverity = 'error';
    feedback = 'Slow down — control the rep';
    formStatusLabel = 'Slow down — control the rep';
  } else if (res.justCountedRep) {
    state.tempoHintUntilMs = 0;
    feedback = `Rep ${state.repCount} counted!`;
  } else if (state.tempoHintUntilMs && nowMs < state.tempoHintUntilMs && formSeverity === 'good') {
    formSeverity = 'warning';
    feedback = 'Slow down — control the rep';
    formStatusLabel = 'Slow down — control the rep';
  } else if (formSeverity === 'good') {
    if (romProgress >= 15 && romProgress < 80 && state.stage !== 'UP') {
      formSeverity = 'warning';
    }
    feedback =
      state.stage === 'UP' || romProgress >= 80
        ? `Target reached (${romProgress}%) — Return slowly to start`
        : `${trackingVerb} (${Math.round(angle)}° • ${romProgress}%)`;
  }

  const statusColor = formSeverity === 'error'
    ? HUD_COLORS.ERROR
    : formSeverity === 'warning'
      ? HUD_COLORS.WARNING
      : HUD_COLORS.GOOD;

  const postureColor = comp.warningKey
    ? HUD_COLORS.ERROR
    : formSeverity === 'error'
      ? HUD_COLORS.ERROR
      : HUD_COLORS.GOOD;

  const actionColor = statusColor;

  return {
    gatePassed: true,
    gateProgress: 100,
    trackingOk: true,
    outOfFrame: false,
    detectorKey: modeId,
    trackingCategory: resolveClinicalTrackingCategory(modeId),
    activeSide,
    stage: state.stage,
    phase: state.phase,
    repCount: state.repCount,
    justCountedRep: res.justCountedRep,
    repRejected: res.repRejected,
    angle: Math.round(angle),
    peakRom: state.peakRom,
    peakRomAngle: state.peakRom,
    calibratedRestAngle: state.calibratedRestAngle,
    holdSeconds: Math.round((state.totalHoldMs / 1000) * 10) / 10,
    holdProgress: 0,
    holdRemainingSec: 0,
    holdTargetSec: 0,
    holdPaused: false,
    romProgress,
    formWarningsCount: state.formWarningsCount,
    statusColor,
    postureColor,
    actionColor,
    formSeverity,
    formStatusLabel,
    brokenJoints: combinedBroken,
    angleJointIdx,
    feedback,
  };
}

/**
 * Evaluate single-arm DYNAMIC_ROM metrics for Left or Right side.
 */
function evaluateArmSideMetrics(lm, side, config, aspectRatio) {
  const modeId = resolveCanonicalModeId(config);
  const sIdx = side === 'left' ? 11 : 12;
  const eIdx = side === 'left' ? 13 : 14;
  const wIdx = side === 'left' ? 15 : 16;

  const requiredIndices =
    modeId === 'shoulder_abduction' || modeId === 'lateral_arm_hold'
      ? [sIdx, eIdx]
      : [sIdx, eIdx, wIdx];

  const valid = requiredIndices.every((idx) =>
    isLandmarkInCameraFrame(lm[idx], idx === wIdx ? 0.25 : EFFECTIVE_VISIBILITY_MIN)
  );
  const shoulder = lm[sIdx];
  const elbow = lm[eIdx];
  const wrist = lm[wIdx];
  const segLen =
    modeId === 'shoulder_flexion' || modeId === 'shoulder_rotation'
      ? distance3D
      : distance2D;

  const armSegmentValid =
    shoulder &&
    elbow &&
    segLen(shoulder, elbow, aspectRatio) >= 0.02 &&
    (!requiredIndices.includes(wIdx) || (wrist && segLen(elbow, wrist, aspectRatio) >= 0.02));

  if (!valid || !armSegmentValid) {
    return {
      valid: false,
      side,
      indices: requiredIndices,
      broken: requiredIndices.filter((i) => !isLandmarkInCameraFrame(lm[i], EFFECTIVE_VISIBILITY_MIN)),
      avgVis: 0,
      progress: 0,
    };
  }

  const visSum = requiredIndices.reduce((sum, idx) => sum + (lm[idx]?.visibility ?? 0), 0);
  const avgVis = visSum / requiredIndices.length;
  const t = config.thresholds || {};

  // 1. Seated Elbow Flexion (extended > 118°, flexed < 82°)
  if (modeId === 'elbow_flexion') {
    const elbowAngle = calculateElbowExtensionAngle(shoulder, elbow, wrist, aspectRatio);
    const hipPt = getHipOrVerticalFallback(lm, side);
    const shoulderAbd = calculateAngle(hipPt, shoulder, elbow, aspectRatio);
    const upperArmRaisedOverhead = shoulderAbd > (t.maxShoulderAbductionDeg ?? 95);

    const startDeg = t.startAbove ?? 118;
    const peakDeg = t.peakBelow ?? 82;

    const isUp = !upperArmRaisedOverhead && elbowAngle <= peakDeg;
    const isDown = elbowAngle >= startDeg;
    const progress = upperArmRaisedOverhead
      ? 0
      : isUp
        ? 100
        : isDown
          ? 0
          : Math.round(Math.min(100, Math.max(0, ((startDeg - elbowAngle) / (startDeg - peakDeg)) * 100)));

    return {
      valid: true,
      side,
      indices: requiredIndices,
      broken: upperArmRaisedOverhead ? [sIdx, eIdx] : [],
      avgVis,
      angle: elbowAngle,
      angleJointIdx: eIdx,
      isUp,
      isDown,
      progress,
      warningText: upperArmRaisedOverhead
        ? 'Keep your upper arm lowered at your side — bend only at the elbow'
        : null,
    };
  }

  // 2. Seated Active Shoulder Abduction (rest < 42°, peak > 72°) OR Lateral Hold (78°-105°)
  if (modeId === 'shoulder_abduction' || modeId === 'lateral_arm_hold') {
    const hipPt = getHipOrVerticalFallback(lm, side);
    const abdAngle = calculateAngle(hipPt, shoulder, elbow, aspectRatio);

    const startDeg = t.startBelow ?? 42;
    const peakDeg = t.peakAbove ?? 72;

    const isUp = abdAngle >= peakDeg;
    const isDown = abdAngle <= startDeg;
    const progress = isUp
      ? 100
      : isDown
        ? 0
        : Math.round(Math.min(100, Math.max(0, ((abdAngle - startDeg) / (peakDeg - startDeg)) * 100)));

    return {
      valid: true,
      side,
      indices: requiredIndices,
      broken: [],
      avgVis,
      angle: abdAngle,
      angleJointIdx: sIdx,
      isUp,
      isDown,
      progress,
      warningText: null,
    };
  }

  // 3. Seated Shoulder Press (start < 110°, press > 128°)
  if (modeId === 'shoulder_press') {
    const elbowAngle = calculateElbowExtensionAngle(shoulder, elbow, wrist, aspectRatio);
    const wristAboveShoulder = wrist.y < shoulder.y + 0.08;
    const startDeg = t.startBelow ?? 110;
    const peakDeg = t.peakAbove ?? 128;

    const isUp = elbowAngle >= peakDeg && wristAboveShoulder;
    const isDown = elbowAngle <= startDeg;
    const rawProgress = Math.round(
      Math.min(100, Math.max(0, ((elbowAngle - startDeg) / (peakDeg - startDeg)) * 100))
    );
    const progress =
      elbowAngle >= peakDeg && !wristAboveShoulder
        ? Math.min(88, rawProgress)
        : isUp
          ? 100
          : isDown
            ? 0
            : rawProgress;

    return {
      valid: true,
      side,
      indices: requiredIndices,
      broken: elbowAngle >= peakDeg && !wristAboveShoulder ? [wIdx] : [],
      avgVis,
      angle: elbowAngle,
      angleJointIdx: eIdx,
      isUp,
      isDown,
      progress,
      warningText:
        elbowAngle >= peakDeg && !wristAboveShoulder
          ? 'Press your hands upward above shoulder height'
          : null,
    };
  }

  // 4. Shoulder External / Internal Rotation
  if (modeId === 'shoulder_rotation') {
    const elbowAngle = calculateElbowExtensionAngle(shoulder, elbow, wrist, aspectRatio);
    const lS = lm[11];
    const rS = lm[12];
    const shoulderWidth = lS && rS ? Math.max(0.08, Math.abs(lS.x - rS.x)) : 0.22;
    const sweepPct = Math.round((Math.abs(wrist.x - elbow.x) / shoulderWidth) * 100);
    const rotationDeg = Math.min(90, Math.round(sweepPct * 0.95));
    const elbowBentOk = elbowAngle >= 50 && elbowAngle <= 145;

    const startBelow = t.startBelow ?? 18;
    const peakAbove = t.peakAbove ?? 42;
    const isUp = sweepPct >= peakAbove && elbowBentOk;
    const isDown = sweepPct <= startBelow;
    const rawProgress = Math.round(
      Math.min(100, Math.max(0, ((sweepPct - startBelow) / (peakAbove - startBelow)) * 100))
    );
    const progress = !elbowBentOk ? Math.min(60, rawProgress) : isUp ? 100 : isDown ? 0 : rawProgress;

    return {
      valid: true,
      side,
      indices: requiredIndices,
      broken: !elbowBentOk ? [eIdx] : [],
      avgVis,
      angle: rotationDeg,
      angleJointIdx: eIdx,
      isUp,
      isDown,
      progress,
      warningText: !elbowBentOk
        ? 'Keep your elbow bent ~90° tucked comfortably near your side'
        : null,
    };
  }

  // 5. Seated Forward Arm Raise (shoulder_flexion)
  if (modeId === 'shoulder_flexion') {
    const hipPt = getHipOrVerticalFallback(lm, side);
    const flexAngle = calculateForwardFlexionAngle(hipPt, shoulder, wrist, aspectRatio);
    const elbowExtDeg = calculateElbowExtensionAngle(shoulder, elbow, wrist, aspectRatio);
    const minStraightElbowDeg = t.minStraightElbowDeg ?? 65;
    const armStraightOk = elbowExtDeg >= minStraightElbowDeg || wrist.y <= shoulder.y + 0.12;

    const startDeg = t.startBelow ?? 42;
    const peakDeg = t.peakAbove ?? 68;

    const isUp = flexAngle >= peakDeg && armStraightOk;
    const isDown = flexAngle <= startDeg;
    const rawProgress = Math.round(
      Math.min(100, Math.max(0, ((flexAngle - startDeg) / (peakDeg - startDeg)) * 100))
    );
    const progress = !armStraightOk && flexAngle > 45 ? Math.min(85, rawProgress) : isUp ? 100 : isDown ? 0 : rawProgress;

    return {
      valid: true,
      side,
      indices: requiredIndices,
      broken: !armStraightOk && flexAngle > 45 ? [eIdx] : [],
      avgVis,
      angle: flexAngle,
      angleJointIdx: sIdx,
      isUp,
      isDown,
      progress,
      warningText:
        !armStraightOk && flexAngle > 45
          ? 'Keep your arm straight as you lift forward'
          : null,
    };
  }

  // 6. Seated Overhead Reach (rest < 45°, peak > 115° + wrist elevated)
  const hipPt = getHipOrVerticalFallback(lm, side);
  const elevAngle = calculateAngle(hipPt, shoulder, wrist, aspectRatio);
  const wristAboveShoulder = wrist.y < shoulder.y + 0.08;

  const startDeg = t.startBelow ?? 45;
  const peakDeg = t.peakAbove ?? 115;

  const isUp = elevAngle >= peakDeg && wristAboveShoulder;
  const isDown = elevAngle <= startDeg;
  const rawProgress = Math.round(
    Math.min(100, Math.max(0, ((elevAngle - startDeg) / (peakDeg - startDeg)) * 100))
  );
  const progress =
    elevAngle >= peakDeg && !wristAboveShoulder
      ? Math.min(90, rawProgress)
      : isUp
        ? 100
        : isDown
          ? 0
          : rawProgress;

  return {
    valid: true,
    side,
    indices: requiredIndices,
    broken: elevAngle >= peakDeg && !wristAboveShoulder ? [wIdx] : [],
    avgVis,
    angle: elevAngle,
    angleJointIdx: sIdx,
    isUp,
    isDown,
    progress,
    warningText:
      elevAngle >= peakDeg && !wristAboveShoulder
        ? 'Reach your wrist higher above shoulder height'
        : null,
  };
}

/**
 * Compute ear-line vs shoulder-line relative lateral tilt angle in degrees for CERVICAL_MOBILITY.
 */
function calculateNeckTiltAngle(lm, aspectRatio = 1) {
  const hasEars =
    isLandmarkInCameraFrame(lm[7], EFFECTIVE_VISIBILITY_MIN) &&
    isLandmarkInCameraFrame(lm[8], EFFECTIVE_VISIBILITY_MIN);
  const lS = lm[11];
  const rS = lm[12];
  const shoulderRad = Math.atan2(rS.y - lS.y, (rS.x - lS.x) * aspectRatio);

  let earDeltaDeg = 0;
  if (hasEars) {
    const earRad = Math.atan2(lm[8].y - lm[7].y, (lm[8].x - lm[7].x) * aspectRatio);
    let diffDeg = Math.abs(((earRad - shoulderRad) * 180) / Math.PI);
    if (diffDeg > 180) diffDeg = 360 - diffDeg;
    if (diffDeg > 90) diffDeg = 180 - diffDeg;
    earDeltaDeg = Math.round(diffDeg * 10) / 10;
  }

  let noseDeltaDeg = 0;
  if (isLandmarkInCameraFrame(lm[0], EFFECTIVE_VISIBILITY_MIN)) {
    const midS = { x: (lS.x + rS.x) / 2, y: (lS.y + rS.y) / 2 };
    const refUp = { x: midS.x, y: midS.y - 0.3 };
    noseDeltaDeg = calculateAngle(refUp, midS, lm[0], aspectRatio);
  }

  return hasEars ? earDeltaDeg : noseDeltaDeg;
}

/**
 * Evaluate a single frame against DYNAMIC_ROM, ISOMETRIC_HOLD, or CERVICAL_MOBILITY clinical modes.
 */
export function evaluateRehabFrame(
  lm,
  config,
  state,
  nowMs = performance.now(),
  aspectRatio = 1,
  preferredSide = 'auto'
) {
  const modeId = resolveCanonicalModeId(config);
  const prevFrameMs = state.lastFrameMs;
  const dtMs = prevFrameMs !== null ? Math.min(250, Math.max(0, nowMs - prevFrameMs)) : 0;
  state.lastFrameMs = nowMs;

  const outLabel =
    preferredSide === 'left'
      ? 'Keep left side in frame'
      : preferredSide === 'right'
        ? 'Keep right side in frame'
        : 'Keep upper body clearly in frame';

  if (!lm || lm.length === 0) {
    state.upFrames = 0;
    state.downFrames = 0;
    return buildMissingFrameResult({ modeId, state, preferredSide, outLabel, config });
  }

  // =========================================================================
  // MODE A: CERVICAL_MOBILITY (Ear 7-8 vs Shoulder 11-12 Lateral Tilt >= 20°)
  // =========================================================================
  if (modeId === 'neck_mobility') {
    const hasShoulders =
      isLandmarkInCameraFrame(lm[11], EFFECTIVE_VISIBILITY_MIN) &&
      isLandmarkInCameraFrame(lm[12], EFFECTIVE_VISIBILITY_MIN);
    const hasHead =
      (isLandmarkInCameraFrame(lm[7], EFFECTIVE_VISIBILITY_MIN) &&
        isLandmarkInCameraFrame(lm[8], EFFECTIVE_VISIBILITY_MIN)) ||
      isLandmarkInCameraFrame(lm[0], EFFECTIVE_VISIBILITY_MIN);

    if (!hasShoulders || !hasHead) {
      state.upFrames = 0;
      state.downFrames = 0;
      return buildMissingFrameResult({
        modeId,
        state,
        preferredSide,
        outLabel: 'Face camera with ears and both shoulders visible',
        brokenJoints: [7, 8, 11, 12].filter((idx) => !isLandmarkInCameraFrame(lm[idx], EFFECTIVE_VISIBILITY_MIN)),
        config,
      });
    }

    const neckDeg = calculateNeckTiltAngle(lm, aspectRatio);
    const t = config.thresholds || {};
    const startDeg = t.startBelow ?? 10;
    const peakDeg = t.peakAbove ?? 20;
    const isUp = neckDeg >= peakDeg;
    const isDown = neckDeg <= startDeg;
    const progress = isUp
      ? 100
      : isDown
        ? 0
        : Math.round(Math.min(100, Math.max(0, ((neckDeg - startDeg) / (peakDeg - startDeg)) * 100)));

    return finalizeDynamicResult({
      modeId,
      config,
      state,
      lm,
      nowMs,
      aspectRatio,
      activeSide: 'center',
      angle: neckDeg,
      angleJointIdx: 0,
      romProgress: progress,
      isUp,
      isDown,
      trackingVerb: 'Tracking cervical tilt',
    });
  }

  // =========================================================================
  // MODE B1: ISOMETRIC_HOLD — Seated Lateral Arm Hold (78° to 105°)
  // =========================================================================
  if (modeId === 'lateral_arm_hold') {
    const leftData = evaluateArmSideMetrics(lm, 'left', config, aspectRatio);
    const rightData = evaluateArmSideMetrics(lm, 'right', config, aspectRatio);
    let chosen = null;
    if (preferredSide === 'left') chosen = leftData.valid ? leftData : null;
    else if (preferredSide === 'right') chosen = rightData.valid ? rightData : null;
    else if (leftData.valid && rightData.valid) {
      chosen = leftData.angle > rightData.angle + 10 ? leftData : rightData;
    } else {
      chosen = leftData.valid ? leftData : rightData.valid ? rightData : null;
    }

    if (!chosen) {
      state.holdPaused = true;
      return buildMissingFrameResult({
        modeId,
        state,
        preferredSide,
        outLabel: 'Keep shoulders and elbow visible in frame',
        config,
      });
    }

    state.activeSide = chosen.side;
    const t = config.thresholds || {};
    const minHoldDeg = t.minHoldDeg ?? 78;
    const maxHoldDeg = t.maxHoldDeg ?? 105;
    const targetHoldMs = t.holdMs ?? 10000;
    const angle = chosen.angle;

    if (state.peakRom === null || angle > state.peakRom) {
      state.peakRom = Math.round(angle);
    }

    const insideZone = angle >= minHoldDeg && angle <= maxHoldDeg;
    const comp = evaluateFormCompensations(lm, modeId, chosen.side, aspectRatio);
    let justCountedRep = false;
    let formSeverity = insideZone ? 'good' : 'warning';
    let formStatusLabel = insideZone ? 'Optimal Alignment' : 'Hold steady inside target zone';
    let feedback = insideZone
      ? `Holding ${Math.round(angle)}° in zone (${(state.holdElapsedMs / 1000).toFixed(1)}s / ${(targetHoldMs / 1000).toFixed(0)}s)`
      : 'Hold steady inside target zone';

    if (comp.warningKey) {
      formSeverity = 'error';
      formStatusLabel = comp.cue;
      feedback = comp.cue;
      recordDebouncedWarning(state, comp.warningKey, nowMs);
    } else if (!insideZone) {
      state.activeWarningKey = null;
    } else {
      state.activeWarningKey = null;
    }

    if (insideZone) {
      state.holdPaused = false;
      state.phase = 'PEAK_HOLD';
      state.holdElapsedMs += dtMs;
      state.totalHoldMs += dtMs;
      if (state.holdElapsedMs >= targetHoldMs) {
        state.repCount += 1;
        state.holdElapsedMs = 0;
        state.lastRepCountedMs = nowMs;
        justCountedRep = true;
        feedback = `Hold set ${state.repCount} completed!`;
      }
    } else {
      state.holdPaused = true;
      state.phase = 'MOVING';
    }

    const holdProgress = Math.min(100, Math.round((state.holdElapsedMs / targetHoldMs) * 100));
    const holdRemainingSec = Math.max(0, Math.round(((targetHoldMs - state.holdElapsedMs) / 1000) * 10) / 10);

    return {
      gatePassed: true,
      gateProgress: 100,
      trackingOk: true,
      outOfFrame: false,
      detectorKey: modeId,
      trackingCategory: CLINICAL_MODES.ISOMETRIC_HOLD,
      activeSide: chosen.side,
      stage: insideZone ? 'UP' : 'DOWN',
      phase: state.phase,
      repCount: state.repCount,
      justCountedRep,
      repRejected: false,
      angle: Math.round(angle),
      peakRom: state.peakRom,
      peakRomAngle: state.peakRom,
      holdSeconds: Math.round((state.totalHoldMs / 1000) * 10) / 10,
      holdProgress,
      holdRemainingSec,
      holdTargetSec: Math.round(targetHoldMs / 1000),
      holdPaused: state.holdPaused,
      romProgress: holdProgress,
      formWarningsCount: state.formWarningsCount,
      statusColor: formSeverity === 'error' ? HUD_COLORS.ERROR : formSeverity === 'good' ? HUD_COLORS.GOOD : HUD_COLORS.WARNING,
      postureColor: comp.warningKey ? HUD_COLORS.ERROR : HUD_COLORS.GOOD,
      actionColor: formSeverity === 'error' ? HUD_COLORS.ERROR : formSeverity === 'good' ? HUD_COLORS.GOOD : HUD_COLORS.WARNING,
      formSeverity,
      formStatusLabel,
      brokenJoints: comp.brokenJoints,
      angleJointIdx: chosen.angleJointIdx,
      feedback,
    };
  }

  // =========================================================================
  // MODE B2: ISOMETRIC_HOLD — Seated Scapular & Posture Hold (±6°)
  // =========================================================================
  if (modeId === 'scapular_posture_hold') {
    const hasShoulders =
      isLandmarkInCameraFrame(lm[11], EFFECTIVE_VISIBILITY_MIN) &&
      isLandmarkInCameraFrame(lm[12], EFFECTIVE_VISIBILITY_MIN);
    if (!hasShoulders) {
      state.holdPaused = true;
      return buildMissingFrameResult({
        modeId,
        state,
        preferredSide,
        outLabel: 'Keep both shoulders visible in frame',
        config,
      });
    }

    const comp = evaluateFormCompensations(lm, modeId, 'center', aspectRatio);
    const t = config.thresholds || {};
    const maxTiltDeg = t.maxTiltDeg ?? 6;
    const targetHoldMs = t.holdMs ?? 10000;
    const alignmentDeviation = Math.max(comp.torsoLeanDeg || 0, comp.shoulderDiffDeg || 0);
    const insideZone = alignmentDeviation <= maxTiltDeg;

    if (state.peakRom === null || alignmentDeviation < state.peakRom) {
      state.peakRom = Math.round(alignmentDeviation);
    }

    let justCountedRep = false;
    let feedback = insideZone
      ? `Posture steady (±${alignmentDeviation}° • ${(state.holdElapsedMs / 1000).toFixed(1)}s / ${(targetHoldMs / 1000).toFixed(0)}s)`
      : 'Hold steady inside target zone';
    const formSeverity = insideZone ? 'good' : 'warning';
    const formStatusLabel = insideZone ? 'Optimal Alignment' : 'Hold steady inside target zone';

    if (insideZone) {
      state.holdPaused = false;
      state.phase = 'PEAK_HOLD';
      state.holdElapsedMs += dtMs;
      state.totalHoldMs += dtMs;
      state.activeWarningKey = null;
      if (state.holdElapsedMs >= targetHoldMs) {
        state.repCount += 1;
        state.holdElapsedMs = 0;
        state.lastRepCountedMs = nowMs;
        justCountedRep = true;
        feedback = `Posture hold ${state.repCount} completed!`;
      }
    } else {
      state.holdPaused = true;
      state.phase = 'MOVING';
      recordDebouncedWarning(state, 'posture_drift', nowMs);
    }

    const holdProgress = Math.min(100, Math.round((state.holdElapsedMs / targetHoldMs) * 100));
    const holdRemainingSec = Math.max(0, Math.round(((targetHoldMs - state.holdElapsedMs) / 1000) * 10) / 10);

    return {
      gatePassed: true,
      gateProgress: 100,
      trackingOk: true,
      outOfFrame: false,
      detectorKey: modeId,
      trackingCategory: CLINICAL_MODES.ISOMETRIC_HOLD,
      activeSide: 'center',
      stage: insideZone ? 'UP' : 'DOWN',
      phase: state.phase,
      repCount: state.repCount,
      justCountedRep,
      repRejected: false,
      angle: Math.round(alignmentDeviation),
      peakRom: state.peakRom,
      peakRomAngle: state.peakRom,
      holdSeconds: Math.round((state.totalHoldMs / 1000) * 10) / 10,
      holdProgress,
      holdRemainingSec,
      holdTargetSec: Math.round(targetHoldMs / 1000),
      holdPaused: state.holdPaused,
      romProgress: holdProgress,
      formWarningsCount: state.formWarningsCount,
      statusColor: formSeverity === 'error' ? HUD_COLORS.ERROR : formSeverity === 'good' ? HUD_COLORS.GOOD : HUD_COLORS.WARNING,
      postureColor: comp.warningKey ? HUD_COLORS.ERROR : HUD_COLORS.GOOD,
      actionColor: formSeverity === 'error' ? HUD_COLORS.ERROR : formSeverity === 'good' ? HUD_COLORS.GOOD : HUD_COLORS.WARNING,
      formSeverity,
      formStatusLabel,
      brokenJoints: insideZone ? [] : [11, 12],
      angleJointIdx: 11,
      feedback,
    };
  }

  // =========================================================================
  // MODE C: BILATERAL ARM RAISE / WALL SLIDE (DYNAMIC_ROM)
  // =========================================================================
  if (modeId === 'bilateral_arm_raise') {
    const req = [11, 12, 13, 14];
    const broken = req.filter((idx) => !isLandmarkInCameraFrame(lm[idx], EFFECTIVE_VISIBILITY_MIN));
    if (broken.length > 0) {
      state.upFrames = 0;
      state.downFrames = 0;
      return buildMissingFrameResult({
        modeId,
        state,
        preferredSide,
        outLabel: 'Keep both shoulders and elbows clearly in frame',
        brokenJoints: broken,
        config,
      });
    }
    const leftAbd = calculateAngle(getHipOrVerticalFallback(lm, 'left'), lm[11], lm[13], aspectRatio);
    const rightAbd = calculateAngle(getHipOrVerticalFallback(lm, 'right'), lm[12], lm[14], aspectRatio);
    const avgAbd = Math.round(((leftAbd + rightAbd) / 2) * 10) / 10;
    const t = config.thresholds || {};
    const startDeg = t.startBelow ?? 40;
    const peakDeg = t.peakAbove ?? 95;
    const isUp = leftAbd >= peakDeg - 10 && rightAbd >= peakDeg - 10 && avgAbd >= peakDeg;
    const isDown = avgAbd <= startDeg;
    const progress = isUp
      ? 100
      : isDown
        ? 0
        : Math.round(Math.min(100, Math.max(0, ((avgAbd - startDeg) / (peakDeg - startDeg)) * 100)));

    return finalizeDynamicResult({
      modeId,
      config,
      state,
      lm,
      nowMs,
      aspectRatio,
      activeSide: 'both',
      angle: avgAbd,
      angleJointIdx: 11,
      romProgress: progress,
      isUp,
      isDown,
      trackingVerb: 'Tracking both arms',
    });
  }

  // =========================================================================
  // MODE D: LOWER-BODY DYNAMIC_ROM (Seated Knee Extension & Squat / Sit-to-Stand)
  // =========================================================================
  if (modeId === 'knee_extension' || modeId === 'squat_sit_stand') {
    const evalLeg = (sSide) => {
      const h = sSide === 'left' ? 23 : 24;
      const k = sSide === 'left' ? 25 : 26;
      const a = sSide === 'left' ? 27 : 28;
      const req = [h, k, a];
      const ok = req.every((idx) => isLandmarkInCameraFrame(lm[idx], EFFECTIVE_VISIBILITY_MIN));
      if (!ok) {
        return {
          valid: false,
          side: sSide,
          broken: req.filter((idx) => !isLandmarkInCameraFrame(lm[idx], EFFECTIVE_VISIBILITY_MIN)),
          avgVis: 0,
        };
      }
      const kneeAngle = calculateAngle(lm[h], lm[k], lm[a], aspectRatio);
      const avgVis = (lm[h].visibility + lm[k].visibility + lm[a].visibility) / 3;
      return { valid: true, side: sSide, kIdx: k, angle: kneeAngle, avgVis };
    };

    const leftLeg = evalLeg('left');
    const rightLeg = evalLeg('right');
    let picked = null;
    if (preferredSide === 'left') picked = leftLeg.valid ? leftLeg : null;
    else if (preferredSide === 'right') picked = rightLeg.valid ? rightLeg : null;
    else if (leftLeg.valid && rightLeg.valid) picked = leftLeg.avgVis > rightLeg.avgVis ? leftLeg : rightLeg;
    else picked = leftLeg.valid ? leftLeg : rightLeg.valid ? rightLeg : null;

    if (!picked) {
      state.upFrames = 0;
      state.downFrames = 0;
      const broken = state.activeSide === 'left' ? leftLeg.broken : rightLeg.broken;
      return buildMissingFrameResult({
        modeId,
        state,
        preferredSide,
        outLabel: 'Step back so hip, knee, and ankle are clearly in frame',
        brokenJoints: broken || [],
        config,
      });
    }

    state.activeSide = picked.side;
    const t = config.thresholds || {};
    let isUp = false;
    let isDown = false;
    let progress = 0;

    if (modeId === 'knee_extension') {
      const startBelow = t.startBelow ?? 120;
      const peakAbove = t.peakAbove ?? 155;
      isUp = picked.angle >= peakAbove;
      isDown = picked.angle <= startBelow;
      progress = isUp
        ? 100
        : isDown
          ? 0
          : Math.round(Math.min(100, Math.max(0, ((picked.angle - startBelow) / (peakAbove - startBelow)) * 100)));
    } else {
      const startAbove = t.startAbove ?? 155;
      const peakBelow = t.peakBelow ?? 122;
      isUp = picked.angle <= peakBelow;
      isDown = picked.angle >= startAbove;
      progress = isUp
        ? 100
        : isDown
          ? 0
          : Math.round(Math.min(100, Math.max(0, ((startAbove - picked.angle) / (startAbove - peakBelow)) * 100)));
    }

    return finalizeDynamicResult({
      modeId,
      config,
      state,
      lm,
      nowMs,
      aspectRatio,
      activeSide: picked.side,
      angle: picked.angle,
      angleJointIdx: picked.kIdx,
      romProgress: progress,
      isUp,
      isDown,
      trackingVerb: `Tracking ${picked.side.toUpperCase()} leg`,
    });
  }

  // =========================================================================
  // MODE E: SINGLE-ARM DYNAMIC_ROM (Elbow Flexion, Abduction, Reach, Press, Flexion, Rotation)
  // =========================================================================
  const leftData = evaluateArmSideMetrics(lm, 'left', config, aspectRatio);
  const rightData = evaluateArmSideMetrics(lm, 'right', config, aspectRatio);

  if (leftData.valid) pushMetricSample(state.leftMetricHistory, leftData.progress);
  else state.leftMetricHistory = [];

  if (rightData.valid) pushMetricSample(state.rightMetricHistory, rightData.progress);
  else state.rightMetricHistory = [];

  let chosen = null;

  if (preferredSide === 'left') {
    if (leftData.valid) chosen = leftData;
    else {
      state.activeSide = 'left';
      state.upFrames = 0;
      state.downFrames = 0;
      return buildMissingFrameResult({ modeId, state, preferredSide: 'left', outLabel, brokenJoints: leftData.broken, config });
    }
  } else if (preferredSide === 'right') {
    if (rightData.valid) chosen = rightData;
    else {
      state.activeSide = 'right';
      state.upFrames = 0;
      state.downFrames = 0;
      return buildMissingFrameResult({ modeId, state, preferredSide: 'right', outLabel, brokenJoints: rightData.broken, config });
    }
  } else {
    if (!leftData.valid && !rightData.valid) {
      state.upFrames = 0;
      state.downFrames = 0;
      return buildMissingFrameResult({
        modeId,
        state,
        preferredSide,
        outLabel,
        brokenJoints: state.activeSide === 'left' ? leftData.broken : rightData.broken,
        config,
      });
    }

    if (state.stage === 'UP') {
      if (state.activeSide === 'left' && leftData.valid) {
        chosen = leftData;
      } else if (state.activeSide === 'right' && rightData.valid) {
        chosen = rightData;
      } else {
        state.upFrames = 0;
        state.downFrames = 0;
        return buildMissingFrameResult({
          modeId,
          state,
          preferredSide,
          outLabel,
          brokenJoints: state.activeSide === 'left' ? leftData.broken : rightData.broken,
          config,
        });
      }
    } else if (leftData.valid && rightData.valid) {
      const leftRange = getMetricRange(state.leftMetricHistory);
      const rightRange = getMetricRange(state.rightMetricHistory);

      if ((leftRange >= 12 && leftRange > rightRange + 8) || (leftData.progress >= 35 && rightData.progress < 15)) {
        chosen = leftData;
      } else if ((rightRange >= 12 && rightRange > leftRange + 8) || (rightData.progress >= 35 && leftData.progress < 15)) {
        chosen = rightData;
      } else if (Math.abs(leftData.avgVis - rightData.avgVis) >= 0.03) {
        chosen = leftData.avgVis > rightData.avgVis ? leftData : rightData;
      } else {
        chosen = state.activeSide === 'left' ? leftData : rightData;
      }
    } else {
      chosen = leftData.valid ? leftData : rightData;
    }
  }

  state.activeSide = chosen.side;

  return finalizeDynamicResult({
    modeId,
    config,
    state,
    lm,
    nowMs,
    aspectRatio,
    activeSide: chosen.side,
    angle: chosen.angle,
    angleJointIdx: chosen.angleJointIdx,
    romProgress: chosen.progress,
    isUp: chosen.isUp,
    isDown: chosen.isDown,
    warningText: chosen.warningText,
    brokenJoints: chosen.broken,
    trackingVerb: `Tracking ${chosen.side.toUpperCase()} arm`,
  });
}

export function getActiveRenderTopology(config, activeSide = 'right') {
  const modeId = resolveCanonicalModeId(config);
  const sIdx = activeSide === 'left' ? 11 : 12;
  const eIdx = activeSide === 'left' ? 13 : 14;
  const wIdx = activeSide === 'left' ? 15 : 16;
  const hIdx = activeSide === 'left' ? 23 : 24;
  const kIdx = activeSide === 'left' ? 25 : 26;
  const aIdx = activeSide === 'left' ? 27 : 28;

  if (modeId === 'bilateral_arm_raise' || modeId === 'scapular_posture_hold') {
    return {
      joints: [11, 13, 15, 12, 14, 16, 23, 24],
      connections: [
        [11, 12],
        [11, 13],
        [13, 15],
        [12, 14],
        [14, 16],
        [11, 23],
        [12, 24],
      ],
    };
  }
  if (modeId === 'neck_mobility') {
    return {
      joints: [0, 7, 8, 11, 12],
      connections: [
        [7, 8],
        [7, 0],
        [0, 8],
        [11, 12],
      ],
    };
  }
  if (modeId === 'knee_extension' || modeId === 'squat_sit_stand') {
    return {
      joints: [hIdx, kIdx, aIdx],
      connections: [
        [hIdx, kIdx],
        [kIdx, aIdx],
      ],
    };
  }
  if (modeId === 'elbow_flexion' || modeId === 'shoulder_press' || modeId === 'shoulder_rotation') {
    return {
      joints: [sIdx, eIdx, wIdx],
      connections: [
        [sIdx, eIdx],
        [eIdx, wIdx],
      ],
    };
  }
  return {
    joints: [hIdx, sIdx, eIdx, wIdx],
    connections: [
      [hIdx, sIdx],
      [sIdx, eIdx],
      [eIdx, wIdx],
    ],
  };
}
