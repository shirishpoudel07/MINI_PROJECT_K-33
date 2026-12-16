import {
  EMA_ALPHA,
  FRAME_MAX_BOUND,
  FRAME_MIN_BOUND,
  HUD_COLORS,
  HYSTERESIS_FRAMES,
  POSITIONING_GATE_MS,
  REP_COOLDOWN_MS,
  VISIBILITY_THRESHOLD,
} from '../data/verifiedExercises.js';
import { resolveUpperBodyExerciseConfig } from '../config/upperBodyRehabConfig.js';

export const CLINICAL_MODES = {
  DYNAMIC_ROM: 'DYNAMIC_ROM',
  ISOMETRIC_HOLD: 'ISOMETRIC_HOLD',
  CERVICAL_MOBILITY: 'CERVICAL_MOBILITY',
};

export const MIN_CONTROLLED_REP_MS = 320; // natural controlled tempo while rejecting instant flickers
export const DYNAMIC_PEAK_HOLD_MS = 0; // immediate peak confirmation on hysteresis frames
export const CERVICAL_PEAK_HOLD_MS = 180;
export const WARNING_DEBOUNCE_MS = 3500;
export const EFFECTIVE_VISIBILITY_MIN = Math.max(0.32, VISIBILITY_THRESHOLD);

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
 * Strict visibility check inside normalized camera frame margins.
 */
export function isLandmarkInCameraFrame(
  pt,
  minVis = EFFECTIVE_VISIBILITY_MIN,
  minBound = FRAME_MIN_BOUND,
  maxBound = FRAME_MAX_BOUND,
  maxYBound = maxBound
) {
  if (!pt || typeof pt.x !== 'number' || typeof pt.y !== 'number') return false;
  const vis = pt.visibility ?? 0;
  if (vis < minVis) return false;
  return pt.x >= minBound && pt.x <= maxBound && pt.y >= minBound && pt.y <= maxYBound;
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
    gatePassed: false,
    gateStartMs: null,
    gateProgress: 0,
    trackingState: 'READY_CHECK', // 'READY_CHECK' | 'ACTIVE_TRACKING' | 'OUT_OF_FRAME'
    readyPrevPoints: null,
    activeSide: 'right',
    stage: 'DOWN', // 'DOWN' | 'UP'
    phase: 'IDLE', // 'IDLE' | 'MOVING' | 'PEAK_HOLD'
    armed: false,
    baselineFrames: 0,
    baselineSamples: [],
    calibratedRestAngle: null,
    minRomInCycle: null,
    maxRomInCycle: null,
    prevArmPoints: {},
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
    smoothedAngle: null,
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
 * Compute head/neck deviation angle (signed degrees) relative to torso/vertical.
 */
export function calculateHeadAlignmentDeg(lm, aspectRatio = 1) {
  if (!lm || !lm[11] || !lm[12]) return 0;
  const midS = { x: (lm[11].x + lm[12].x) / 2, y: (lm[11].y + lm[12].y) / 2 };
  const hasEars =
    isLandmarkInCameraFrame(lm[7], 0.28) && isLandmarkInCameraFrame(lm[8], 0.28);
  const headPt = hasEars
    ? { x: (lm[7].x + lm[8].x) / 2, y: (lm[7].y + lm[8].y) / 2 }
    : isLandmarkInCameraFrame(lm[0], 0.3)
      ? lm[0]
      : null;
  if (!headPt) return 0;

  const dx = (headPt.x - midS.x) * aspectRatio;
  const dy = midS.y - headPt.y; // positive upward
  if (Math.hypot(dx, dy) < 0.02) return 0;
  const headFromVerticalDeg = (Math.atan2(dx, Math.max(0.01, dy)) * 180) / Math.PI;

  const hasHips =
    isLandmarkInCameraFrame(lm[23], 0.3) && isLandmarkInCameraFrame(lm[24], 0.3);
  if (!hasHips) {
    return Math.round(headFromVerticalDeg);
  }
  const midH = { x: (lm[23].x + lm[24].x) / 2, y: (lm[23].y + lm[24].y) / 2 };
  const tDx = (midS.x - midH.x) * aspectRatio;
  const tDy = midH.y - midS.y;
  const torsoFromVerticalDeg = (Math.atan2(tDx, Math.max(0.01, tDy)) * 180) / Math.PI;
  return Math.round(headFromVerticalDeg - torsoFromVerticalDeg);
}

/**
 * Evaluate live compensatory movement patterns:
 * - Torso alignment vs vertical (> maxTorsoLeanDeg triggers posture cue)
 * - Head/neck posture vs torso (> maxHeadForwardDeg triggers neck alignment cue)
 * - Shoulder Hike / Shrug Check
 */
export function evaluateFormCompensations(lm, modeId, activeSide, aspectRatio = 1, upperConfig = null) {
  const hasLeftS = isLandmarkInCameraFrame(lm[11], EFFECTIVE_VISIBILITY_MIN);
  const hasRightS = isLandmarkInCameraFrame(lm[12], EFFECTIVE_VISIBILITY_MIN);
  if (!hasLeftS || !hasRightS) {
    return {
      warningKey: null,
      cue: null,
      brokenJoints: [],
      torsoLeanDeg: 0,
      headForwardDeg: 0,
      shoulderDiffDeg: 0,
    };
  }

  const lS = lm[11];
  const rS = lm[12];
  const shoulderWidth = Math.max(0.08, Math.abs(lS.x - rS.x) * aspectRatio);
  const shoulderRollDeg = Math.round(
    (Math.abs(Math.atan2(lS.y - rS.y, (lS.x - rS.x) * aspectRatio)) * 180) / Math.PI
  );
  const normalizedRollDeg = shoulderRollDeg > 90 ? 180 - shoulderRollDeg : shoulderRollDeg;

  const hasLeftH = isLandmarkInCameraFrame(lm[23], 0.32);
  const hasRightH = isLandmarkInCameraFrame(lm[24], 0.32);

  let torsoLeanDeg = 0;
  if (hasLeftH && hasRightH) {
    const midS = { x: (lS.x + rS.x) / 2, y: (lS.y + rS.y) / 2 };
    const midH = { x: (lm[23].x + lm[24].x) / 2, y: (lm[23].y + lm[24].y) / 2 };
    const refUp = { x: midH.x, y: midH.y - 0.3 };
    torsoLeanDeg = Math.round(calculateAngle(refUp, midH, midS, aspectRatio));
  }

  const headForwardDeg = calculateHeadAlignmentDeg(lm, aspectRatio);
  const maxTorsoLeanDeg = upperConfig?.maxTorsoLeanDeg ?? 14;
  const maxHeadForwardDeg = upperConfig?.maxHeadForwardDeg ?? 18;

  const isArmMode =
    modeId === 'shoulder_abduction' ||
    modeId === 'elbow_flexion' ||
    modeId === 'overhead_reach' ||
    modeId === 'shoulder_flexion' ||
    modeId === 'shoulder_press' ||
    modeId === 'shoulder_rotation' ||
    modeId === 'bilateral_arm_raise' ||
    modeId === 'lateral_arm_hold' ||
    modeId === 'scapular_retraction';

  if (isArmMode) {
    // 1. Torso Lean Check vs vertical
    if (hasLeftH && hasRightH && torsoLeanDeg > maxTorsoLeanDeg) {
      return {
        warningKey: 'torso_lean',
        cue: `Keep torso upright (${torsoLeanDeg}° lean > ${maxTorsoLeanDeg}° limit)`,
        brokenJoints: [11, 12, 23, 24],
        torsoLeanDeg,
        headForwardDeg,
        shoulderDiffDeg: normalizedRollDeg,
      };
    }

    // 2. Head / Neck Alignment Check
    if (Math.abs(headForwardDeg) > maxHeadForwardDeg) {
      return {
        warningKey: 'head_forward',
        cue: `Align head gently over shoulders (${headForwardDeg > 0 ? '+' : ''}${headForwardDeg}°)`,
        brokenJoints: [0, 11, 12],
        torsoLeanDeg,
        headForwardDeg,
        shoulderDiffDeg: normalizedRollDeg,
      };
    }

    // 3. Shoulder Hike / Shrug Check (skip overhead movements where natural scapular elevation occurs)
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
        headForwardDeg,
        shoulderDiffDeg: normalizedRollDeg,
      };
    }
  }

  return {
    warningKey: null,
    cue: null,
    brokenJoints: [],
    torsoLeanDeg,
    headForwardDeg,
    shoulderDiffDeg: normalizedRollDeg,
  };
}

function buildMissingFrameResult({ modeId, state, preferredSide, outLabel, brokenJoints = [], config, upperConfig = null }) {
  // Reset any partial uncompleted rep AND re-enter READY_CHECK so re-entering frame never counts a phantom rep
  state.stage = 'DOWN';
  state.phase = 'IDLE';
  state.upFrames = 0;
  state.downFrames = 0;
  state.repStartMs = null;
  state.peakEnteredMs = null;
  state.minRomInCycle = null;
  state.maxRomInCycle = null;
  state.repFailed = false;
  state.smoothedAngle = null;
  state.gatePassed = false;
  state.gateStartMs = null;
  state.gateProgress = 0;
  state.armed = false;
  state.baselineFrames = 0;
  state.readyPrevPoints = null;
  state.prevArmPoints = {};
  state.trackingState = 'OUT_OF_FRAME';

  const uc = upperConfig || resolveUpperBodyExerciseConfig(config);
  return {
    gatePassed: false,
    gateProgress: 0,
    trackingOk: false,
    outOfFrame: true,
    trackingState: 'OUT_OF_FRAME',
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
    torsoLeanDeg: 0,
    headForwardDeg: 0,
    maxTorsoLeanDeg: uc?.maxTorsoLeanDeg ?? 14,
    maxHeadForwardDeg: uc?.maxHeadForwardDeg ?? 18,
    targetMinDeg: uc?.targetMinDeg ?? 72,
    targetMaxDeg: uc?.targetMaxDeg ?? 135,
    repStartDeg: uc?.repStartDeg ?? 42,
    repPeakDeg: uc?.repPeakDeg ?? 72,
    inverted: Boolean(uc?.inverted ?? config?.inverted),
    phaseLabel: 'Out of Frame',
    jointLabel: uc?.jointLabel || 'Joint',
    inTargetZone: false,
    exceedsSafeRange: false,
    scaleMinDeg: uc?.scaleMinDeg ?? 0,
    scaleMaxDeg: uc?.scaleMaxDeg ?? 180,
  };
}

/**
 * Hysteresis state machine with >= 1.2s controlled rep tempo check + optional peak hold duration.
 */
function updateHysteresisRepState({
  state,
  isUp,
  isDown,
  angle,
  nowMs,
  requiredFrames = HYSTERESIS_FRAMES,
  minRepDurationMs = MIN_CONTROLLED_REP_MS,
  peakHoldMs = DYNAMIC_PEAK_HOLD_MS,
  minSweepDeg = 32,
  wrongMotion = false,
  velocitySpike = false,
}) {
  let justCountedRep = false;
  let repRejected = false;
  const inCooldown = nowMs - state.lastRepCountedMs < REP_COOLDOWN_MS;

  if (velocitySpike) {
    return { justCountedRep: false, repRejected: false };
  }

  if (Number.isFinite(angle) && state.armed) {
    if (state.minRomInCycle === null || angle < state.minRomInCycle) {
      state.minRomInCycle = angle;
    }
    if (state.maxRomInCycle === null || angle > state.maxRomInCycle) {
      state.maxRomInCycle = angle;
    }
  }

  if (wrongMotion && state.phase !== 'IDLE') {
    state.repFailed = true;
  }

  if (state.stage === 'DOWN') {
    state.downFrames = 0;

    if (isDown && !inCooldown && !wrongMotion) {
      state.baselineFrames += 1;
      if (state.baselineFrames >= 2) {
        state.armed = true;
      }
      state.repFailed = false;
      if (Number.isFinite(angle)) {
        state.minRomInCycle = angle;
        state.maxRomInCycle = angle;
      }
    } else if (!isDown) {
      state.baselineFrames = 0;
    }

    if (inCooldown || !state.armed) {
      state.upFrames = 0;
      state.repStartMs = null;
      state.peakEnteredMs = null;
      state.phase = 'IDLE';
    } else if (isUp && !wrongMotion) {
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
        const romTravel =
          state.minRomInCycle !== null && state.maxRomInCycle !== null
            ? state.maxRomInCycle - state.minRomInCycle
            : minSweepDeg;
        const sweepOk = romTravel >= minSweepDeg;

        state.stage = 'DOWN';
        state.phase = 'IDLE';
        state.downFrames = 0;
        state.armed = true;
        state.baselineFrames = requiredFrames;
        state.repStartMs = null;
        state.peakEnteredMs = null;
        state.minRomInCycle = Number.isFinite(angle) ? angle : null;
        state.maxRomInCycle = Number.isFinite(angle) ? angle : null;

        if (!state.repFailed && durationOk && sweepOk) {
          state.repCount += 1;
          state.lastRepCountedMs = nowMs;
          justCountedRep = true;
        } else if (!durationOk || state.repFailed || !sweepOk) {
          repRejected = true;
          recordDebouncedWarning(state, state.repFailed ? 'wrong_motion' : 'too_fast', nowMs);
        }
        state.repFailed = false;
      }
    } else {
      state.downFrames = 0;
    }
  }

  return { justCountedRep, repRejected };
}

const READY_STEADY_THRESHOLD = 0.055; // Max normalized per-frame landmark travel during Ready Check

function getReadyCheckJointIndices(activeSide, modeId) {
  if (modeId === 'neck_mobility') return [0, 11, 12];
  if (modeId === 'knee_extension' || modeId === 'squat_sit_stand') {
    const h = activeSide === 'left' ? 23 : 24;
    const k = activeSide === 'left' ? 25 : 26;
    const a = activeSide === 'left' ? 27 : 28;
    return [h, k, a];
  }
  if (activeSide === 'both' || activeSide === 'center') return [11, 12, 13, 14, 15, 16];
  const eIdx = activeSide === 'left' ? 13 : 14;
  const wIdx = activeSide === 'left' ? 15 : 16;
  return [11, 12, eIdx, wIdx];
}

/**
 * Shared "Ready First" gate (READY_CHECK -> ACTIVE_TRACKING).
 * Ensures the patient stays steadily in starting position inside camera margins before counting reps.
 */
function evaluateReadyFirstGate({ state, lm, nowMs, isReadyPose, activeSide, modeId }) {
  if (state.gatePassed) {
    state.trackingState = 'ACTIVE_TRACKING';
    return { ready: true, gateProgress: 100 };
  }

  const indices = getReadyCheckJointIndices(activeSide, modeId);
  let maxDelta = 0;
  if (state.readyPrevPoints) {
    for (const idx of indices) {
      const curr = lm?.[idx];
      const prev = state.readyPrevPoints[idx];
      if (curr && prev) {
        const d = Math.hypot(curr.x - prev.x, curr.y - prev.y);
        if (d > maxDelta) maxDelta = d;
      }
    }
  }

  const nextSnapshot = {};
  for (const idx of indices) {
    if (lm?.[idx]) nextSnapshot[idx] = { x: lm[idx].x, y: lm[idx].y };
  }
  state.readyPrevPoints = nextSnapshot;

  const isSteady = maxDelta <= READY_STEADY_THRESHOLD;
  if (isSteady && isReadyPose) {
    if (state.gateStartMs === null) {
      state.gateStartMs = nowMs;
    }
    const elapsed = Math.max(0, nowMs - state.gateStartMs);
    const gateProgress =
      POSITIONING_GATE_MS > 0
        ? Math.min(100, Math.round((elapsed / POSITIONING_GATE_MS) * 100))
        : 100;

    if (elapsed >= POSITIONING_GATE_MS) {
      state.gatePassed = true;
      state.gateProgress = 100;
      state.armed = true;
      state.trackingState = 'ACTIVE_TRACKING';
      state.stage = 'DOWN';
      state.phase = 'IDLE';
      state.upFrames = 0;
      state.downFrames = 0;
      state.repStartMs = null;
      state.peakEnteredMs = null;
      state.minRomInCycle = null;
      state.maxRomInCycle = null;
      state.repFailed = false;
      state.baselineFrames = 1;
      return { ready: true, gateProgress: 100 };
    }

    state.gateProgress = gateProgress;
    state.trackingState = 'READY_CHECK';
    return { ready: false, gateProgress, reason: 'holding' };
  }

  state.gateStartMs = null;
  state.gateProgress = 0;
  state.trackingState = 'READY_CHECK';
  return { ready: false, gateProgress: 0, reason: !isReadyPose ? 'pose' : 'moving' };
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
  blockRep = false,
  brokenJoints = [],
  trackingVerb = 'Tracking',
}) {
  // Exponential Moving Average (EMA) smoothing on computed joint angle to remove +/-1° jitter
  const ANGLE_EMA_ALPHA = 0.55;
  const smoothedAngle =
    state.smoothedAngle === null
      ? angle
      : ANGLE_EMA_ALPHA * angle + (1 - ANGLE_EMA_ALPHA) * state.smoothedAngle;
  state.smoothedAngle = smoothedAngle;
  const roundedAngle = Math.round(smoothedAngle);

  const upperConfig = resolveUpperBodyExerciseConfig(config);
  const comp = evaluateFormCompensations(lm, modeId, activeSide, aspectRatio, upperConfig);
  const tMin = upperConfig?.targetMinDeg ?? 72;
  const tMax = upperConfig?.targetMaxDeg ?? 135;
  const inTargetZone = roundedAngle >= tMin && roundedAngle <= tMax;
  const exceedsSafeRange = Boolean(
    upperConfig?.inverted ? roundedAngle < tMin - 12 : roundedAngle > tMax + 10
  );

  // Ready-First Setup Gate: hold starting position steadily before arming live rep counter
  const isReadyPose = (isDown || romProgress <= 25) && !blockRep;
  const readyGate = evaluateReadyFirstGate({
    state,
    lm,
    nowMs,
    isReadyPose,
    activeSide,
    modeId,
  });

  if (!readyGate.ready) {
    const readyFeedback =
      readyGate.reason === 'pose'
        ? 'Getting Ready — Relax into starting position'
        : 'Getting Ready — Hold starting position';
    return {
      gatePassed: false,
      gateProgress: readyGate.gateProgress,
      trackingOk: false,
      outOfFrame: false,
      trackingState: 'READY_CHECK',
      detectorKey: modeId,
      trackingCategory: resolveClinicalTrackingCategory(modeId),
      activeSide,
      stage: 'DOWN',
      phase: 'IDLE',
      repCount: state.repCount,
      justCountedRep: false,
      repRejected: false,
      angle: roundedAngle,
      peakRom: state.peakRom,
      peakRomAngle: state.peakRom,
      calibratedRestAngle: state.calibratedRestAngle,
      holdSeconds: Math.round((state.totalHoldMs / 1000) * 10) / 10,
      holdProgress: 0,
      holdRemainingSec: 0,
      holdTargetSec: 0,
      holdPaused: true,
      romProgress,
      formWarningsCount: state.formWarningsCount,
      statusColor: HUD_COLORS.WARNING,
      postureColor: HUD_COLORS.GOOD,
      actionColor: HUD_COLORS.WARNING,
      formSeverity: 'warning',
      formStatusLabel: 'Getting Ready — Hold starting position',
      brokenJoints: [],
      angleJointIdx,
      feedback: readyFeedback,
      torsoLeanDeg: comp.torsoLeanDeg ?? 0,
      headForwardDeg: comp.headForwardDeg ?? 0,
      maxTorsoLeanDeg: upperConfig?.maxTorsoLeanDeg ?? 14,
      maxHeadForwardDeg: upperConfig?.maxHeadForwardDeg ?? 18,
      targetMinDeg: tMin,
      targetMaxDeg: tMax,
      repStartDeg: upperConfig?.repStartDeg ?? 42,
      repPeakDeg: upperConfig?.repPeakDeg ?? 72,
      inverted: Boolean(upperConfig?.inverted ?? config?.inverted),
      phaseLabel: 'Getting Ready',
      jointLabel: upperConfig?.jointLabel || 'Joint',
      inTargetZone: false,
      exceedsSafeRange: false,
      scaleMinDeg: upperConfig?.scaleMinDeg ?? 0,
      scaleMaxDeg: upperConfig?.scaleMaxDeg ?? 180,
    };
  }

  if (config.inverted) {
    if (state.peakRom === null || roundedAngle < state.peakRom) {
      state.peakRom = roundedAngle;
    }
  } else if (state.peakRom === null || roundedAngle > state.peakRom) {
    state.peakRom = roundedAngle;
  }

  let formSeverity = 'good';
  let combinedBroken = [...brokenJoints];
  let feedback = config.instructions || upperConfig?.cueText;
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
  } else if (exceedsSafeRange) {
    formSeverity = 'warning';
    feedback = `Caution — keep within safe ${tMin}°–${tMax}° range`;
    formStatusLabel = `Exceeding ${tMax}° safe range`;
    state.activeWarningKey = null;
  } else {
    state.activeWarningKey = null;
  }

  // Anti-glitch jump check: skip erratic 1-frame landmark teleports (> 0.22 normalized units)
  let velocitySpike = false;
  const activeWrist = lm?.[activeSide === 'left' ? 15 : 16];
  const activeElbow = lm?.[activeSide === 'left' ? 13 : 14];
  if (activeWrist && activeElbow && state.prevArmPoints?.[activeSide]) {
    const prevPts = state.prevArmPoints[activeSide];
    const wristJump = Math.hypot(activeWrist.x - prevPts.wx, activeWrist.y - prevPts.wy);
    const elbowJump = Math.hypot(activeElbow.x - prevPts.ex, activeElbow.y - prevPts.ey);
    if (wristJump > 0.24 || elbowJump > 0.22) {
      velocitySpike = true;
    }
  }
  if (activeWrist && activeElbow) {
    state.prevArmPoints[activeSide] = {
      wx: activeWrist.x,
      wy: activeWrist.y,
      ex: activeElbow.x,
      ey: activeElbow.y,
    };
  }

  // Adaptive personal resting baseline learning over first 8 visible resting frames
  let adaptiveIsDown = isDown;
  if (state.baselineSamples && state.baselineSamples.length < 8) {
    const t = config.thresholds || {};
    const nearRestZone = config.inverted
      ? angle >= (t.startAbove ?? 118) - 14
      : angle <= (t.startBelow ?? 42) + 14;
    if (nearRestZone && !warningText) {
      state.baselineSamples.push(angle);
      if (state.baselineSamples.length >= 6) {
        const sum = state.baselineSamples.reduce((acc, v) => acc + v, 0);
        state.calibratedRestAngle = Math.round((sum / state.baselineSamples.length) * 10) / 10;
      }
    }
  }
  if (!adaptiveIsDown && state.calibratedRestAngle !== null && !isUp && !blockRep) {
    if (config.inverted) {
      if (angle >= state.calibratedRestAngle - 6) adaptiveIsDown = true;
    } else if (angle <= state.calibratedRestAngle + 6) {
      adaptiveIsDown = true;
    }
  }

  const wrongMotion = Boolean(blockRep);
  const res = updateHysteresisRepState({
    state,
    isUp,
    isDown: adaptiveIsDown,
    angle,
    nowMs,
    requiredFrames: config.thresholds?.consecutiveFrames || HYSTERESIS_FRAMES,
    minRepDurationMs: config.thresholds?.minRepDurationMs ?? MIN_CONTROLLED_REP_MS,
    peakHoldMs:
      modeId === 'neck_mobility'
        ? (config.thresholds?.peakHoldMs ?? CERVICAL_PEAK_HOLD_MS)
        : (config.thresholds?.peakHoldMs ?? DYNAMIC_PEAK_HOLD_MS),
    minSweepDeg: config.thresholds?.minSweepDeg ?? 18,
    wrongMotion,
    velocitySpike,
  });

  if (romProgress > 15 && state.stage === 'DOWN') {
    state.phase = 'MOVING';
  }

  const phaseLabel =
    state.stage === 'UP' && (isUp || state.phase === 'PEAK_HOLD')
      ? 'Target Reached'
      : state.stage === 'UP'
        ? 'Returning'
        : romProgress >= 15 || state.phase === 'MOVING'
          ? 'Lifting / Flexing'
          : 'Ready / Extended';

  if (res.repRejected) {
    state.tempoHintUntilMs = nowMs + 1600;
    formSeverity = 'error';
    const rejectCue = warningText || 'Slow down — control the full movement';
    feedback = rejectCue;
    formStatusLabel = rejectCue;
  } else if (res.justCountedRep) {
    state.tempoHintUntilMs = 0;
    feedback = `Rep ${state.repCount} counted!`;
  } else if (state.tempoHintUntilMs && nowMs < state.tempoHintUntilMs && formSeverity === 'good') {
    formSeverity = 'warning';
    feedback = 'Move steadily through full range of motion';
    formStatusLabel = 'Control the movement';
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
    trackingState: 'ACTIVE_TRACKING',
    detectorKey: modeId,
    trackingCategory: resolveClinicalTrackingCategory(modeId),
    activeSide,
    stage: state.stage,
    phase: state.phase,
    repCount: state.repCount,
    justCountedRep: res.justCountedRep,
    repRejected: res.repRejected,
    angle: roundedAngle,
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
    torsoLeanDeg: comp.torsoLeanDeg ?? 0,
    headForwardDeg: comp.headForwardDeg ?? 0,
    maxTorsoLeanDeg: upperConfig?.maxTorsoLeanDeg ?? 14,
    maxHeadForwardDeg: upperConfig?.maxHeadForwardDeg ?? 18,
    targetMinDeg: tMin,
    targetMaxDeg: tMax,
    repStartDeg: upperConfig?.repStartDeg ?? 42,
    repPeakDeg: upperConfig?.repPeakDeg ?? 72,
    inverted: Boolean(upperConfig?.inverted ?? config?.inverted),
    phaseLabel,
    jointLabel: upperConfig?.jointLabel || 'Joint',
    inTargetZone,
    exceedsSafeRange,
    scaleMinDeg: upperConfig?.scaleMinDeg ?? 0,
    scaleMaxDeg: upperConfig?.scaleMaxDeg ?? 180,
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
  const hIdx = side === 'left' ? 23 : 24;

  // Strict upper-body framing gate: both shoulders, active elbow, active wrist, and torso/hip reference inside frame
  const requiredUpperIndices = [11, 12, eIdx, wIdx];
  const validUpper = requiredUpperIndices.every((idx) =>
    isLandmarkInCameraFrame(
      lm[idx],
      idx === wIdx ? Math.max(0.25, EFFECTIVE_VISIBILITY_MIN - 0.08) : EFFECTIVE_VISIBILITY_MIN
    )
  );
  const hasTorsoHipRef =
    isLandmarkInCameraFrame(lm[hIdx], 0.22, FRAME_MIN_BOUND, FRAME_MAX_BOUND, 0.995) ||
    isLandmarkInCameraFrame(lm[23], 0.22, FRAME_MIN_BOUND, FRAME_MAX_BOUND, 0.995) ||
    isLandmarkInCameraFrame(lm[24], 0.22, FRAME_MIN_BOUND, FRAME_MAX_BOUND, 0.995);

  const valid = validUpper && hasTorsoHipRef;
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
    wrist &&
    segLen(shoulder, elbow, aspectRatio) >= 0.02 &&
    segLen(elbow, wrist, aspectRatio) >= 0.02;

  if (!valid || !armSegmentValid) {
    const broken = requiredUpperIndices.filter(
      (i) => !isLandmarkInCameraFrame(lm[i], i === wIdx ? 0.25 : EFFECTIVE_VISIBILITY_MIN)
    );
    if (!hasTorsoHipRef) broken.push(hIdx);
    return {
      valid: false,
      side,
      indices: requiredUpperIndices,
      broken,
      avgVis: 0,
      progress: 0,
    };
  }

  const requiredIndices = requiredUpperIndices;

  const visSum = requiredIndices.reduce((sum, idx) => sum + (lm[idx]?.visibility ?? 0), 0);
  const avgVis = visSum / requiredIndices.length;
  const t = config.thresholds || {};

  // 1. Seated Elbow Flexion (extended > 112°, flexed < 88° -> returned > 112°)
  if (modeId === 'elbow_flexion') {
    const elbowAngle = calculateElbowExtensionAngle(shoulder, elbow, wrist, aspectRatio);
    const hipPt = lm[hIdx] || getHipOrVerticalFallback(lm, side);
    const shoulderAbd = calculateAngle(hipPt, shoulder, elbow, aspectRatio);
    const upperArmElevated = shoulderAbd > (t.maxShoulderAbductionDeg ?? 75);
    const severeOverhead = shoulderAbd > 110;

    const startDeg = t.startAbove ?? 112;
    const peakDeg = t.peakBelow ?? 88;

    const isUp = !severeOverhead && elbowAngle <= peakDeg;
    const isDown = !severeOverhead && elbowAngle >= startDeg;
    const progress = severeOverhead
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
      broken: upperArmElevated ? [sIdx, eIdx] : [],
      avgVis,
      angle: elbowAngle,
      angleJointIdx: eIdx,
      isUp,
      isDown,
      progress,
      blockRep: severeOverhead,
      warningText: upperArmElevated
        ? 'Keep upper arm tucked steady — avoid lifting shoulder too high'
        : null,
    };
  }

  // 2. Seated Active Shoulder Abduction (resting < 48°, abducted > 68° -> returned < 48°) OR Lateral Hold (78°-105°)
  if (modeId === 'shoulder_abduction' || modeId === 'lateral_arm_hold') {
    const hipPt = lm[hIdx] || getHipOrVerticalFallback(lm, side);
    const abdAngle = calculateAngle(hipPt, shoulder, elbow, aspectRatio);

    const startDeg = t.startBelow ?? 48;
    const peakDeg = t.peakAbove ?? 68;

    const lateralDelta = Math.abs(elbow.x - shoulder.x) * aspectRatio;
    const verticalSpan = Math.abs(shoulder.y - elbow.y);
    const depthDelta = Math.abs((elbow.z ?? 0) - (shoulder.z ?? 0));
    const isLateralPlane =
      modeId === 'lateral_arm_hold' ||
      abdAngle < 55 ||
      (lateralDelta >= verticalSpan * 0.22 && lateralDelta >= depthDelta * 0.45);

    const isUp = abdAngle >= peakDeg && isLateralPlane;
    const isDown = abdAngle <= startDeg;
    const rawProgress = Math.round(
      Math.min(100, Math.max(0, ((abdAngle - startDeg) / (peakDeg - startDeg)) * 100))
    );
    const progress = !isLateralPlane ? Math.min(60, rawProgress) : isUp ? 100 : isDown ? 0 : rawProgress;

    return {
      valid: true,
      side,
      indices: requiredIndices,
      broken: !isLateralPlane ? [eIdx] : [],
      avgVis,
      angle: abdAngle,
      angleJointIdx: sIdx,
      isUp,
      isDown,
      progress,
      blockRep: false,
      warningText: !isLateralPlane
        ? 'Raise arm out to the side'
        : null,
    };
  }

  // 3. Seated Shoulder Press (start < 105° near shoulder height, press > 134° overhead)
  if (modeId === 'shoulder_press') {
    const elbowAngle = calculateElbowExtensionAngle(shoulder, elbow, wrist, aspectRatio);
    const wristAboveShoulder = wrist.y < shoulder.y - 0.05;
    const elbowRaisedReady = elbow.y <= shoulder.y + 0.24;
    const startDeg = t.startBelow ?? 105;
    const peakDeg = t.peakAbove ?? 134;

    const isUp = elbowAngle >= peakDeg && wristAboveShoulder && elbowRaisedReady;
    const isDown = elbowAngle <= startDeg && elbowRaisedReady;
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
    const minStraightElbowDeg = t.minStraightElbowDeg ?? 85;
    const armStraightOk = elbowExtDeg >= minStraightElbowDeg || wrist.y <= shoulder.y + 0.08;
    const lateralFlare = Math.abs(wrist.x - shoulder.x) * aspectRatio;
    const armReachLen = Math.max(0.08, distance3D(shoulder, wrist, aspectRatio));
    const inForwardPlane = flexAngle < 48 || lateralFlare <= armReachLen * 0.72;

    const startDeg = t.startBelow ?? 40;
    const peakDeg = t.peakAbove ?? 72;

    const isUp = flexAngle >= peakDeg && armStraightOk && inForwardPlane;
    const isDown = flexAngle <= startDeg;
    const rawProgress = Math.round(
      Math.min(100, Math.max(0, ((flexAngle - startDeg) / (peakDeg - startDeg)) * 100))
    );
    const progress =
      (!armStraightOk || !inForwardPlane) && flexAngle > 45
        ? Math.min(75, rawProgress)
        : isUp
          ? 100
          : isDown
            ? 0
            : rawProgress;

    return {
      valid: true,
      side,
      indices: requiredIndices,
      broken: (!armStraightOk || !inForwardPlane) && flexAngle > 45 ? [eIdx] : [],
      avgVis,
      angle: flexAngle,
      angleJointIdx: sIdx,
      isUp,
      isDown,
      progress,
      warningText:
        !inForwardPlane && flexAngle > 45
          ? 'Lift straight forward in front of you (not sideways)'
          : !armStraightOk && flexAngle > 45
            ? 'Keep your arm straight as you lift forward'
            : null,
    };
  }

  // 6. Seated Overhead Reach (rest < 42°, peak > 125° + straight arm wrist clearly above shoulder & elbow)
  const hipPt = getHipOrVerticalFallback(lm, side);
  const elevAngle = calculateAngle(hipPt, shoulder, wrist, aspectRatio);
  const elbowExtDeg = calculateElbowExtensionAngle(shoulder, elbow, wrist, aspectRatio);
  const minElbowExt = t.minElbowExtDeg ?? 105;
  const wristAboveShoulder = wrist.y < shoulder.y - 0.04 && wrist.y < elbow.y;
  const elbowStraightOk = elevAngle < 65 || elbowExtDeg >= minElbowExt;

  const startDeg = t.startBelow ?? 42;
  const peakDeg = t.peakAbove ?? 125;

  const isUp = elevAngle >= peakDeg && wristAboveShoulder && elbowStraightOk;
  const isDown = elevAngle <= startDeg;
  const rawProgress = Math.round(
    Math.min(100, Math.max(0, ((elevAngle - startDeg) / (peakDeg - startDeg)) * 100))
  );
  const progress =
    (elevAngle >= peakDeg && !wristAboveShoulder) || !elbowStraightOk
      ? Math.min(82, rawProgress)
      : isUp
        ? 100
        : isDown
          ? 0
          : rawProgress;

  return {
    valid: true,
    side,
    indices: requiredIndices,
    broken: !elbowStraightOk ? [eIdx] : elevAngle >= peakDeg && !wristAboveShoulder ? [wIdx] : [],
    avgVis,
    angle: elevAngle,
    angleJointIdx: sIdx,
    isUp,
    isDown,
    progress,
    warningText: !elbowStraightOk
      ? 'Straighten your arm as you reach upward'
      : elevAngle >= peakDeg && !wristAboveShoulder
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

  const upperConfig = resolveUpperBodyExerciseConfig(config);
  const preserveNonBenchmarkMode = [
    'lateral_arm_hold',
    'scapular_posture_hold',
    'neck_mobility',
    'shoulder_press',
    'knee_extension',
    'squat_sit_stand',
  ].includes(modeId);

  const mergedConfig =
    upperConfig && !preserveNonBenchmarkMode
      ? {
          ...config,
          thresholds: {
            ...(config?.thresholds || {}),
            ...(upperConfig.inverted
              ? {
                  startAbove: upperConfig.repStartDeg,
                  peakBelow: upperConfig.repPeakDeg,
                }
              : {
                  startBelow: upperConfig.repStartDeg,
                  peakAbove: upperConfig.repPeakDeg,
                }),
            peakHoldMs: upperConfig.holdMs ?? DYNAMIC_PEAK_HOLD_MS,
          },
        }
      : config;
  config = mergedConfig;

  const outLabel = 'Adjusting / Out of frame — keep shoulders, elbows & wrists in view';

  if (!lm || lm.length === 0) {
    state.upFrames = 0;
    state.downFrames = 0;
    return buildMissingFrameResult({ modeId, state, preferredSide, outLabel, config, upperConfig });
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
    const readyGate = evaluateReadyFirstGate({
      state,
      lm,
      nowMs,
      isReadyPose: true,
      activeSide: chosen.side,
      modeId,
    });
    const t = config.thresholds || {};
    const minHoldDeg = t.minHoldDeg ?? 78;
    const maxHoldDeg = t.maxHoldDeg ?? 105;
    const targetHoldMs = t.holdMs ?? 10000;
    const angle = chosen.angle;

    if (!readyGate.ready) {
      return {
        gatePassed: false,
        gateProgress: readyGate.gateProgress,
        trackingOk: false,
        outOfFrame: false,
        trackingState: 'READY_CHECK',
        detectorKey: modeId,
        trackingCategory: CLINICAL_MODES.ISOMETRIC_HOLD,
        activeSide: chosen.side,
        stage: 'DOWN',
        phase: 'IDLE',
        repCount: state.repCount,
        justCountedRep: false,
        repRejected: false,
        angle: Math.round(angle),
        peakRom: state.peakRom,
        peakRomAngle: state.peakRom,
        holdSeconds: Math.round((state.totalHoldMs / 1000) * 10) / 10,
        holdProgress: 0,
        holdRemainingSec: Math.round(targetHoldMs / 1000),
        holdTargetSec: Math.round(targetHoldMs / 1000),
        holdPaused: true,
        romProgress: 0,
        formWarningsCount: state.formWarningsCount,
        statusColor: HUD_COLORS.WARNING,
        postureColor: HUD_COLORS.GOOD,
        actionColor: HUD_COLORS.WARNING,
        formSeverity: 'warning',
        formStatusLabel: 'Getting Ready — Hold starting position',
        brokenJoints: [],
        angleJointIdx: chosen.angleJointIdx,
        feedback: 'Getting Ready — Hold starting position',
        phaseLabel: 'Getting Ready',
        targetMinDeg: minHoldDeg,
        targetMaxDeg: maxHoldDeg,
        scaleMinDeg: 0,
        scaleMaxDeg: 180,
      };
    }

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
      trackingState: 'ACTIVE_TRACKING',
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
      trackingState: 'ACTIVE_TRACKING',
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

    // Lock active arm mid-rep so waving the opposite hand cannot mix left/right phases
    if (state.stage === 'UP' || state.phase !== 'IDLE') {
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
    blockRep: chosen.blockRep !== undefined ? chosen.blockRep : Boolean(chosen.warningText),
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
