import {
  EMA_ALPHA,
  FRAME_MAX_BOUND,
  FRAME_MIN_BOUND,
  HUD_COLORS,
  HYSTERESIS_FRAMES,
  MIN_REP_DURATION_MS,
  REP_COOLDOWN_MS,
  VISIBILITY_THRESHOLD,
} from '../data/rehabExerciseConfig.js';

/**
 * Compute aspect-corrected 2D interior angle (in degrees, [0, 180]) at vertex b formed by points a-b-c.
 */
export function calculateAngle2D(a, b, c, aspectRatio = 1) {
  if (!a || !b || !c) return 0;
  const ax = a.x * aspectRatio;
  const bx = b.x * aspectRatio;
  const cx = c.x * aspectRatio;
  const radians = Math.atan2(c.y - b.y, cx - bx) - Math.atan2(a.y - b.y, ax - bx);
  let angle = Math.abs((radians * 180.0) / Math.PI);
  if (angle > 180.0) angle = 360.0 - angle;
  return Math.round(angle * 10) / 10;
}

/**
 * Compute 2D Euclidean distance between two normalized landmarks.
 */
export function distance2D(a, b, aspectRatio = 1) {
  if (!a || !b) return 0;
  return Math.hypot((a.x - b.x) * aspectRatio, a.y - b.y);
}

/**
 * Check whether a landmark has sufficient confidence (visibility >= 0.4)
 * and lies strictly inside [0.02, 0.98] in normalized video coordinates.
 */
export function isLandmarkInCameraFrame(pt, minVis = VISIBILITY_THRESHOLD) {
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
 * Fallback virtual hip straight down from shoulder: (shoulder.x, shoulder.y + 0.3)
 * when the hip is cropped out in seated webcam framing.
 */
function getHipOrVerticalFallback(lm, side = 'right') {
  const hIdx = side === 'left' ? 23 : 24;
  const sIdx = side === 'left' ? 11 : 12;
  if (isLandmarkInCameraFrame(lm[hIdx], VISIBILITY_THRESHOLD)) {
    return lm[hIdx];
  }
  const shoulder = lm[sIdx];
  if (!shoulder) return { x: 0.5, y: 0.8, visibility: 0.9 };
  return { x: shoulder.x, y: shoulder.y + 0.3, visibility: 0.9 };
}

/**
 * Apply Exponential Moving Average (EMA, default alpha = 0.45) to landmark coordinates.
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
    return {
      x: alpha * lm.x + (1 - alpha) * prev.x,
      y: alpha * lm.y + (1 - alpha) * prev.y,
      z: alpha * (lm.z ?? 0) + (1 - alpha) * (prev.z ?? 0),
      visibility: lm.visibility ?? 0,
    };
  });
}

/**
 * Initial evaluator state starting in stage = "DOWN".
 */
export function createEvaluatorState() {
  return {
    gatePassed: true,
    gateStartMs: null,
    gateProgress: 100,
    calibrationSamples: [],
    baseline: null,
    activeSide: 'right',
    stage: 'DOWN', // 'DOWN' | 'UP'
    phase: 'IDLE', // 'IDLE' | 'MOVING' | 'PEAK_HOLD'
    armed: false,
    baselineFrames: 0,
    repStartMs: null,
    upFrames: 0,
    downFrames: 0,
    leftMetricHistory: [],
    rightMetricHistory: [],
    lastRepCountedMs: -10000,
    holdElapsedMs: 0,
    holdMissMs: 0,
    holdPaused: false,
    repFailed: false,
    failureReason: null,
    repCount: 0,
    peakRom: null,
    prevAngle: null,
    prevAngleMs: null,
    lastFrameMs: null,
    restUntilMs: 0,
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

function collectCalibrationSample(lm, state) {
  const lShoulder = lm[11];
  const rShoulder = lm[12];
  if (!lShoulder || !rShoulder) return;

  const lEar = lm[7] && (lm[7].visibility ?? 0) >= 0.4 ? lm[7] : { x: lShoulder.x, y: lShoulder.y - 0.14 };
  const rEar = lm[8] && (lm[8].visibility ?? 0) >= 0.4 ? lm[8] : { x: rShoulder.x, y: rShoulder.y - 0.14 };

  state.calibrationSamples.push({
    shoulderSpan: distance2D(lShoulder, rShoulder),
    earShoulderDist: ((lShoulder.y - lEar.y) + (rShoulder.y - rEar.y)) / 2,
    avgShoulderY: (lShoulder.y + rShoulder.y) / 2,
  });

  if (state.calibrationSamples.length > 15) {
    state.calibrationSamples.shift();
  }
  const n = state.calibrationSamples.length;
  state.baseline = {
    shoulderSpan: state.calibrationSamples.reduce((s, x) => s + x.shoulderSpan, 0) / n,
    earShoulderDist: state.calibrationSamples.reduce((s, x) => s + x.earShoulderDist, 0) / n,
    avgShoulderY: state.calibrationSamples.reduce((s, x) => s + x.avgShoulderY, 0) / n,
  };
}

export function getActiveRenderTopology(config, activeSide = 'right') {
  if (config.renderJoints && config.renderConnections) {
    return {
      joints: config.renderJoints,
      connections: config.renderConnections,
    };
  }
  const sideMap = config.sideSpecificRender;
  if (sideMap) {
    const chosen = sideMap[activeSide] || sideMap.right || sideMap.left;
    if (chosen) return chosen;
  }
  return {
    joints: config.requiredLandmarks || [],
    connections: [],
  };
}

function getOutOfFrameLabel(config) {
  if (config.id === 'straight-leg-raises' || config.id === 'quad-sets') {
    return 'Keep leg in frame';
  }
  if (config.id === 'standing-scapular-retractions') {
    return 'Keep shoulders in frame';
  }
  return 'Keep arm in frame';
}

function isUpperArmExercise(config) {
  return (
    config.id === 'seated-elbow-flexion' ||
    config.id === 'seated-active-shoulder-abduction' ||
    config.id === 'seated-overhead-reach' ||
    config.id === 'shoulder-wall-crawls' ||
    config.id === 'shoulder-external-rotation'
  );
}

/**
 * Compute per-side metrics for BOTH left (11,13,15) and right (12,14,16) arms
 * to auto-select whichever side has greater movement range or higher average visibility.
 */
function evaluateArmSideMetrics(lm, side, config, aspectRatio) {
  const sIdx = side === 'left' ? 11 : 12;
  const eIdx = side === 'left' ? 13 : 14;
  const wIdx = side === 'left' ? 15 : 16;
  const indices = [sIdx, eIdx, wIdx];

  const valid = indices.every((idx) => isLandmarkInCameraFrame(lm[idx], VISIBILITY_THRESHOLD));
  const shoulder = lm[sIdx];
  const elbow = lm[eIdx];
  const wrist = lm[wIdx];

  if (!valid || !shoulder || !elbow || !wrist) {
    return {
      valid: false,
      side,
      indices,
      broken: indices.filter((i) => !isLandmarkInCameraFrame(lm[i], VISIBILITY_THRESHOLD)),
      avgVis: 0,
      progress: 0,
    };
  }

  const avgVis = ((shoulder.visibility ?? 0) + (elbow.visibility ?? 0) + (wrist.visibility ?? 0)) / 3;
  const t = config.thresholds;

  if (config.id === 'seated-elbow-flexion') {
    const elbowAngle = calculateAngle2D(shoulder, elbow, wrist, aspectRatio);
    const upperArmLen = Math.max(0.05, distance2D(shoulder, elbow, aspectRatio));
    const heightDiff = elbow.y - wrist.y; // > 0 when wrist is above elbow
    const heightRatioThreshold = (t.wristAboveElbowUpperArmRatio ?? 0.25) * upperArmLen;

    const hipPt = getHipOrVerticalFallback(lm, side);
    const elbowHorizontalDrift = Math.abs(elbow.x - shoulder.x) / upperArmLen;
    const shoulderAbd = calculateAngle2D(hipPt, shoulder, elbow, aspectRatio);
    const upperArmRaised = shoulderAbd > (t.maxShoulderAbductionDeg ?? 62) || elbow.y <= shoulder.y + 0.04;
    const elbowDrifting = upperArmRaised || elbowHorizontalDrift > (t.maxElbowDriftRatio ?? 0.78);

    // Prevent shoulder waves / arm raises / straight-arm gestures from counting as elbow curls
    const flexByAngle = elbowAngle <= (t.peakBelow ?? 80);
    const flexByForeshortenedHeight =
      elbowAngle <= (t.maxAngleForHeightFallback ?? 100) && heightDiff >= heightRatioThreshold;
    const isUp = !upperArmRaised && (flexByAngle || flexByForeshortenedHeight);
    const isDown = elbowAngle >= t.returnAbove && wrist.y >= elbow.y - 0.05 * upperArmLen;

    const angleProg = Math.min(100, Math.max(0, ((t.returnAbove - elbowAngle) / (t.returnAbove - t.peakBelow)) * 100));
    const heightProg =
      elbowAngle <= (t.maxAngleForHeightFallback ?? 100)
        ? Math.min(100, Math.max(0, (heightDiff / heightRatioThreshold) * 100))
        : 0;
    const progress = upperArmRaised ? 0 : isUp ? 100 : isDown ? 0 : Math.round(Math.max(angleProg, heightProg));

    return {
      valid: true,
      side,
      indices,
      broken: elbowDrifting ? [eIdx] : [],
      avgVis,
      angle: elbowAngle,
      angleJointIdx: eIdx,
      isUp,
      isDown,
      progress,
      warningText: upperArmRaised
        ? 'Keep upper arm down at your side — bend only the elbow'
        : elbowDrifting
          ? 'Tip: Keep your elbow steady near your side'
          : null,
    };
  }

  if (config.id === 'shoulder-external-rotation') {
    const forearmLen = Math.max(0.05, distance2D(elbow, wrist, aspectRatio));
    const lateralSweep = Math.abs(wrist.x - elbow.x) * aspectRatio;
    const rotDeg = Math.round(Math.min(90, (lateralSweep / forearmLen) * 90));
    const isUp = rotDeg >= (t.peakAbove ?? 50);
    const isDown = rotDeg <= (t.returnBelow ?? 25);
    const low = t.returnBelow ?? 25;
    const high = t.peakAbove ?? 50;
    const progress = Math.round(Math.min(100, Math.max(0, ((rotDeg - low) / (high - low)) * 100)));

    return {
      valid: true,
      side,
      indices,
      broken: [],
      avgVis,
      angle: rotDeg,
      angleJointIdx: eIdx,
      isUp,
      isDown,
      progress,
      warningText: null,
    };
  }

  // Shoulder Abduction / Overhead Reach / Wall Crawls:
  // Measure wrist.y relative to shoulder.y normalized gently by torso/shoulder width
  const hasBothShoulders =
    isLandmarkInCameraFrame(lm[11], VISIBILITY_THRESHOLD) &&
    isLandmarkInCameraFrame(lm[12], VISIBILITY_THRESHOLD) &&
    Math.abs(lm[11].x - lm[12].x) >= 0.1;

  const torsoScale = hasBothShoulders
    ? Math.min(1.4, Math.max(0.75, distance2D(lm[11], lm[12]) / 0.24))
    : 1;

  const relY = (wrist.y - shoulder.y) / torsoScale;
  const upY = t.upWristRelShoulderY ?? 0.05;
  const downY = t.downWristRelShoulderY ?? 0.22;

  const isUp = relY <= upY;
  const isDown = relY >= downY;
  const progress = Math.round(Math.min(100, Math.max(0, ((downY - relY) / (downY - upY)) * 100)));

  const hipPt = getHipOrVerticalFallback(lm, side);
  const elevAngle = calculateAngle2D(hipPt, shoulder, elbow, aspectRatio);

  return {
    valid: true,
    side,
    indices,
    broken: [],
    avgVis,
    angle: elevAngle,
    angleJointIdx: sIdx,
    isUp,
    isDown,
    progress,
    warningText: null,
  };
}

/**
 * Lower-body/scapular visibility + side selector.
 */
function selectLowerOrPostureSide(lm, config, prevSide) {
  if (config.id === 'standing-scapular-retractions') {
    const valid = [11, 12].every((i) => isLandmarkInCameraFrame(lm[i], VISIBILITY_THRESHOLD));
    return { valid, side: 'both', indices: [11, 12] };
  }

  const leftIdx = [23, 25, 27];
  const rightIdx = [24, 26, 28];
  const leftOk = leftIdx.every((i) => isLandmarkInCameraFrame(lm[i], VISIBILITY_THRESHOLD));
  const rightOk = rightIdx.every((i) => isLandmarkInCameraFrame(lm[i], VISIBILITY_THRESHOLD));

  if (leftOk && rightOk) {
    const lVis = (lm[23].visibility + lm[25].visibility + lm[27].visibility) / 3;
    const rVis = (lm[24].visibility + lm[26].visibility + lm[28].visibility) / 3;
    const side = lVis > rVis + 0.03 ? 'left' : rVis > lVis + 0.03 ? 'right' : (prevSide === 'left' ? 'left' : 'right');
    return { valid: true, side, indices: side === 'left' ? leftIdx : rightIdx };
  }
  if (rightOk) return { valid: true, side: 'right', indices: rightIdx };
  if (leftOk) return { valid: true, side: 'left', indices: leftIdx };
  return { valid: false, side: prevSide || 'right', indices: prevSide === 'left' ? leftIdx : rightIdx };
}

/**
 * Shared 2-frame debounce hysteresis state machine with 400ms post-rep cooldown:
 * - Starts in stage = "DOWN".
 * - DOWN -> UP after >= 2 consecutive valid frames past UP threshold (respecting cooldown).
 * - UP -> DOWN (+1 rep if form valid) after >= 2 consecutive valid frames past DOWN threshold.
 */
function updateHysteresisRepState({
  state,
  isUp,
  isDown,
  nowMs,
  requiredFrames = HYSTERESIS_FRAMES,
  canCountRep = true,
}) {
  let justCountedRep = false;
  let repRejected = false;
  const inCooldown = nowMs - state.lastRepCountedMs < REP_COOLDOWN_MS;

  if (state.stage === 'DOWN') {
    state.downFrames = 0;

    // Require genuine resting extension ("DOWN") first before arming next rep
    if (isDown && !inCooldown) {
      state.baselineFrames += 1;
      if (state.baselineFrames >= 2) {
        state.armed = true;
      }
    } else if (!isDown) {
      state.baselineFrames = 0;
    }

    if (inCooldown || !state.armed) {
      state.upFrames = 0;
      state.repStartMs = null;
      state.phase = 'IDLE';
    } else if (isUp) {
      if (state.repStartMs === null) state.repStartMs = nowMs;
      state.upFrames += 1;
      if (state.upFrames >= requiredFrames) {
        state.stage = 'UP';
        state.phase = 'PEAK_HOLD';
        state.upFrames = 0;
      } else {
        state.phase = 'MOVING';
      }
    } else {
      state.upFrames = 0;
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
        const repDurationMs = state.repStartMs !== null ? nowMs - state.repStartMs : 0;
        const durationOk = repDurationMs >= MIN_REP_DURATION_MS;

        state.stage = 'DOWN';
        state.phase = 'IDLE';
        state.downFrames = 0;
        state.armed = true;
        state.baselineFrames = requiredFrames;
        state.repStartMs = null;

        if (canCountRep && !state.repFailed && durationOk) {
          state.repCount += 1;
          state.lastRepCountedMs = nowMs;
          justCountedRep = true;
        } else if (state.repFailed) {
          repRejected = true;
        }
        state.repFailed = false;
      }
    } else {
      state.downFrames = 0;
    }
  }

  return { justCountedRep, repRejected };
}

/**
 * Evaluate a single frame against the calibrated config.
 */
export function evaluateRehabFrame(lm, config, state, nowMs = performance.now(), aspectRatio = 1) {
  const dt = state.lastFrameMs ? Math.min(120, Math.max(0, nowMs - state.lastFrameMs)) : 16;
  state.lastFrameMs = nowMs;

  const outLabel = getOutOfFrameLabel(config);

  if (!lm || lm.length === 0) {
    state.upFrames = 0;
    state.downFrames = 0;
    return {
      gatePassed: true,
      gateProgress: 100,
      trackingOk: false,
      outOfFrame: true,
      activeSide: state.activeSide,
      stage: state.stage,
      phase: state.phase,
      repCount: state.repCount,
      justCountedRep: false,
      repRejected: false,
      angle: null,
      peakRom: state.peakRom,
      holdProgress: 0,
      holdRemainingSec: 0,
      holdTargetSec: (config.thresholds?.holdMs || 0) / 1000,
      holdPaused: state.stage === 'UP' && Boolean(config.thresholds?.holdMs),
      romProgress: 0,
      statusColor: HUD_COLORS.WARNING,
      formSeverity: 'warning',
      brokenJoints: [],
      angleJointIdx: null,
      feedback: outLabel,
    };
  }

  let angle = 0;
  let angleJointIdx = null;
  let formSeverity = 'good';
  let feedback = config.instructions;
  let brokenJoints = [];
  let justCountedRep = false;
  let repRejected = false;
  let romProgress = 0;
  let holdProgress = 0;
  let holdRemainingSec = 0;
  const holdTargetMs = config.thresholds?.holdMs || 0;
  const holdTargetSec = holdTargetMs / 1000;
  let holdPaused = false;

  // -------------------------------------------------------------------------
  // UPPER-BODY ARM EXERCISES (Auto-detect Left OR Right on every frame)
  // -------------------------------------------------------------------------
  if (isUpperArmExercise(config)) {
    const leftData = evaluateArmSideMetrics(lm, 'left', config, aspectRatio);
    const rightData = evaluateArmSideMetrics(lm, 'right', config, aspectRatio);

    if (leftData.valid) pushMetricSample(state.leftMetricHistory, leftData.progress);
    else state.leftMetricHistory = [];

    if (rightData.valid) pushMetricSample(state.rightMetricHistory, rightData.progress);
    else state.rightMetricHistory = [];

    if (!leftData.valid && !rightData.valid) {
      state.upFrames = 0;
      state.downFrames = 0;
      const missingIndices = state.activeSide === 'left' ? leftData.broken : rightData.broken;
      return {
        gatePassed: true,
        gateProgress: 100,
        trackingOk: false,
        outOfFrame: true,
        activeSide: state.activeSide,
        stage: state.stage,
        phase: state.phase,
        repCount: state.repCount,
        justCountedRep: false,
        repRejected: false,
        angle: null,
        peakRom: state.peakRom,
        holdProgress: 0,
        holdRemainingSec: 0,
        holdTargetSec,
        holdPaused: true,
        romProgress: 0,
        statusColor: HUD_COLORS.WARNING,
        formSeverity: 'warning',
        brokenJoints: missingIndices,
        angleJointIdx: null,
        feedback: outLabel,
      };
    }

    let chosen;
    // Lock active arm while stage === 'UP' so the idle arm never falsely finishes the rep
    if (state.stage === 'UP') {
      if (state.activeSide === 'left' && leftData.valid) {
        chosen = leftData;
      } else if (state.activeSide === 'right' && rightData.valid) {
        chosen = rightData;
      } else {
        state.upFrames = 0;
        state.downFrames = 0;
        return {
          gatePassed: true,
          gateProgress: 100,
          trackingOk: false,
          outOfFrame: true,
          activeSide: state.activeSide,
          stage: state.stage,
          phase: state.phase,
          repCount: state.repCount,
          justCountedRep: false,
          repRejected: false,
          angle: null,
          peakRom: state.peakRom,
          holdProgress: 0,
          holdRemainingSec: 0,
          holdTargetSec,
          holdPaused: true,
          romProgress: 0,
          statusColor: HUD_COLORS.WARNING,
          formSeverity: 'warning',
          brokenJoints: state.activeSide === 'left' ? leftData.broken : rightData.broken,
          angleJointIdx: null,
          feedback: outLabel,
        };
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

    state.activeSide = chosen.side;
    angle = chosen.angle;
    angleJointIdx = chosen.angleJointIdx;
    romProgress = chosen.progress;

    if (config.id === 'seated-elbow-flexion') {
      if (state.peakRom === null || angle < state.peakRom) {
        state.peakRom = Math.round(angle);
      }
    } else {
      if (state.peakRom === null || angle > state.peakRom) {
        state.peakRom = Math.round(angle);
      }
    }

    if (chosen.warningText) {
      formSeverity = 'warning';
      brokenJoints = chosen.broken;
      feedback = chosen.warningText;
    }

    // Gentle tilt tip for shoulder abduction when both shoulders visible
    if (
      config.id === 'seated-active-shoulder-abduction' &&
      isLandmarkInCameraFrame(lm[11]) &&
      isLandmarkInCameraFrame(lm[12])
    ) {
      const t = config.thresholds;
      const shoulderYDelta = Math.abs(lm[11].y - lm[12].y);
      const shoulderWidth = Math.max(0.08, Math.abs(lm[11].x - lm[12].x));
      if (shoulderYDelta > t.maxShoulderTiltNormalized && shoulderYDelta / shoulderWidth > t.maxShoulderTiltRatio) {
        formSeverity = 'warning';
        brokenJoints = [11, 12];
        feedback = 'Tip: Keep your shoulders relaxed and level';
      }
    }

    const res = updateHysteresisRepState({
      state,
      isUp: chosen.isUp,
      isDown: chosen.isDown,
      nowMs,
      requiredFrames: config.thresholds?.consecutiveFrames || HYSTERESIS_FRAMES,
    });
    justCountedRep = res.justCountedRep;
    if (romProgress > 15 && state.stage === 'DOWN') {
      state.phase = 'MOVING';
    }

    if (justCountedRep) {
      feedback = `Rep ${state.repCount} counted!`;
    } else if (formSeverity === 'good') {
      feedback =
        state.stage === 'UP'
          ? `Peak reached (${romProgress}%) — Lower comfortably to finish rep.`
          : `Tracking ${chosen.side.toUpperCase()} arm (${Math.round(angle)}° • ${romProgress}%)`;
    }
  } else {
    // -----------------------------------------------------------------------
    // SCAPULAR RETRACTIONS / STRAIGHT LEG RAISES / QUAD SETS
    // -----------------------------------------------------------------------
    const visCheck = selectLowerOrPostureSide(lm, config, state.activeSide);
    if (!visCheck.valid) {
      state.upFrames = 0;
      state.downFrames = 0;
      return {
        gatePassed: true,
        gateProgress: 100,
        trackingOk: false,
        outOfFrame: true,
        activeSide: state.activeSide,
        stage: state.stage,
        phase: state.phase,
        repCount: state.repCount,
        justCountedRep: false,
        repRejected: false,
        angle: null,
        peakRom: state.peakRom,
        holdProgress: 0,
        holdRemainingSec: 0,
        holdTargetSec,
        holdPaused: true,
        romProgress: 0,
        statusColor: HUD_COLORS.WARNING,
        formSeverity: 'warning',
        brokenJoints: visCheck.indices.filter((i) => !isLandmarkInCameraFrame(lm[i], VISIBILITY_THRESHOLD)),
        angleJointIdx: null,
        feedback: outLabel,
      };
    }

    state.activeSide = visCheck.side;

    if (config.id === 'standing-scapular-retractions') {
      const t = config.thresholds;
      if (!state.baseline || state.calibrationSamples.length < 5) {
        collectCalibrationSample(lm, state);
      }
      const base = state.baseline || {
        shoulderSpan: distance2D(lm[11], lm[12]),
        earShoulderDist: 0.14,
        avgShoulderY: (lm[11].y + lm[12].y) / 2,
      };

      const currentSpan = distance2D(lm[11], lm[12]);
      const hasEars = isLandmarkInCameraFrame(lm[7], 0.4) && isLandmarkInCameraFrame(lm[8], 0.4);
      const currentEarDist = hasEars
        ? ((lm[11].y - lm[7].y) + (lm[12].y - lm[8].y)) / 2
        : base.earShoulderDist;
      const currentShoulderY = (lm[11].y + lm[12].y) / 2;

      const spanRatio = base.shoulderSpan > 0.01 ? currentSpan / base.shoulderSpan : 1;
      const earRatio = base.earShoulderDist > 0.01 ? currentEarDist / base.earShoulderDist : 1;
      const shoulderLift = base.avgShoulderY - currentShoulderY;

      const squeezePct = Math.min(100, Math.max(0, Math.round(((1 - spanRatio) / (1 - t.spanNarrowRatio)) * 100)));
      angle = squeezePct;
      angleJointIdx = 12;
      romProgress = squeezePct;

      if (state.peakRom === null || squeezePct > state.peakRom) {
        state.peakRom = squeezePct;
      }

      const shruggingUp = earRatio < t.maxShrugReductionRatio || shoulderLift > t.maxShrugRiseNormalized;
      const isSqueezing = state.stage === 'UP'
        ? spanRatio <= t.spanNarrowRatio + 0.025
        : spanRatio <= t.spanNarrowRatio;

      if (shruggingUp) {
        formSeverity = 'warning';
        brokenJoints = [11, 12];
        holdPaused = true;
        feedback = 'Relax your shoulders down, squeeze shoulder blades together.';
      }

      if (state.stage === 'DOWN') {
        if (isSqueezing && !shruggingUp) {
          state.phase = 'PEAK_HOLD';
          state.holdElapsedMs += dt;
          holdProgress = Math.min(100, Math.round((state.holdElapsedMs / t.holdMs) * 100));
          holdRemainingSec = Math.max(0, Math.ceil(((t.holdMs - state.holdElapsedMs) / 1000) * 10) / 10);
          if (state.holdElapsedMs >= t.holdMs) {
            state.stage = 'UP';
            state.holdMissMs = 0;
          } else {
            feedback = `Good squeeze! Hold ${holdRemainingSec.toFixed(1)}s...`;
          }
        } else {
          state.holdMissMs += dt;
          if (state.holdMissMs > 350) {
            state.holdElapsedMs = 0;
            state.holdMissMs = 0;
            state.phase = 'IDLE';
          }
          if (!shruggingUp) {
            feedback = 'Squeeze shoulder blades gently together to begin 2s hold.';
          }
        }
      } else {
        holdProgress = 100;
        if (spanRatio >= t.releaseSpanRatio) {
          state.downFrames += 1;
          if (state.downFrames >= HYSTERESIS_FRAMES) {
            state.repCount += 1;
            state.lastRepCountedMs = nowMs;
            justCountedRep = true;
            state.stage = 'DOWN';
            state.phase = 'IDLE';
            state.holdElapsedMs = 0;
            state.downFrames = 0;
            feedback = `Rep ${state.repCount} counted! Great scapular squeeze.`;
          }
        } else {
          state.downFrames = 0;
          feedback = 'Hold complete! Relax shoulders forward to count rep.';
        }
      }
    } else if (config.id === 'straight-leg-raises') {
      const t = config.thresholds;
      const isLeft = state.activeSide === 'left';
      const [sIdx, hIdx, aIdx] = isLeft ? config.metricTriplets.left : config.metricTriplets.right;
      const kIdx = isLeft ? 25 : 26;

      const shoulderPt = isLandmarkInCameraFrame(lm[sIdx], 0.4)
        ? lm[sIdx]
        : { x: lm[hIdx].x - 0.35, y: lm[hIdx].y };

      const hipLineAngle = calculateAngle2D(shoulderPt, lm[hIdx], lm[aIdx], aspectRatio);
      angle = Math.max(0, Math.round((180 - hipLineAngle) * 10) / 10);
      angleJointIdx = hIdx;

      const kneeAngle = calculateAngle2D(lm[hIdx], lm[kIdx], lm[aIdx], aspectRatio);
      const mildKneeBend = kneeAngle < t.minKneeAngle && kneeAngle >= t.strictFailKneeAngle;
      const severeKneeBend = kneeAngle < t.strictFailKneeAngle;

      if (state.peakRom === null || angle > state.peakRom) {
        state.peakRom = Math.round(angle);
      }
      romProgress = Math.min(100, Math.max(0, Math.round(((angle - t.startBelow) / (t.peakAbove - t.startBelow)) * 100)));

      if (severeKneeBend) {
        formSeverity = 'error';
        brokenJoints = [kIdx];
        feedback = 'Keep your knee locked straight';
        if (state.stage === 'UP' || state.phase === 'MOVING') {
          state.repFailed = true;
        }
      } else if (mildKneeBend) {
        formSeverity = 'warning';
        brokenJoints = [kIdx];
        feedback = 'Tip: Straighten your knee a bit more if comfortable';
      }

      const res = updateHysteresisRepState({
        state,
        isUp: angle >= t.peakAbove && !severeKneeBend,
        isDown: angle <= t.returnBelow,
        nowMs,
        requiredFrames: HYSTERESIS_FRAMES,
        canCountRep: !severeKneeBend,
      });
      justCountedRep = res.justCountedRep;
      repRejected = res.repRejected;

      if (justCountedRep) {
        feedback = `Rep ${state.repCount} counted! Great straight leg raise.`;
      } else if (repRejected) {
        formSeverity = 'error';
        feedback = 'Rep not counted — Keep your knee straighter';
      } else if (formSeverity === 'good') {
        feedback =
          state.stage === 'UP'
            ? `Peak lift (${Math.round(angle)}°). Lower leg smoothly below ${t.returnBelow}°.`
            : `Live ${Math.round(angle)}° — Lift straight leg toward ≥${t.peakAbove}°.`;
      }
    } else if (config.id === 'quad-sets') {
      const t = config.thresholds;
      const isLeft = state.activeSide === 'left';
      const [hIdx, kIdx, aIdx] = isLeft ? config.metricTriplets.left : config.metricTriplets.right;
      const sIdx = isLeft ? 11 : 12;

      angle = calculateAngle2D(lm[hIdx], lm[kIdx], lm[aIdx], aspectRatio);
      angleJointIdx = kIdx;

      const elevationAngle = isLandmarkInCameraFrame(lm[sIdx], 0.4)
        ? Math.max(0, 180 - calculateAngle2D(lm[sIdx], lm[hIdx], lm[aIdx], aspectRatio))
        : 0;

      if (state.peakRom === null || angle > state.peakRom) {
        state.peakRom = Math.round(angle);
      }

      const kneeBent = angle < t.minKneeAngle;
      const legLifted = elevationAngle >= t.maxElevationAngle;

      if (nowMs < state.restUntilMs) {
        state.stage = 'DOWN';
        state.phase = 'IDLE';
        feedback = 'Nice quad squeeze! Relax briefly before next hold.';
        romProgress = 100;
      } else if (kneeBent) {
        formSeverity = 'warning';
        brokenJoints = [kIdx];
        holdPaused = true;
        state.stage = 'DOWN';
        feedback = `Straighten knee gently toward ≥${t.minKneeAngle}° (currently ${Math.round(angle)}°)`;
        holdProgress = Math.min(100, Math.round((state.holdElapsedMs / t.holdMs) * 100));
        holdRemainingSec = Math.max(0, Math.ceil(((t.holdMs - state.holdElapsedMs) / 1000) * 10) / 10);
      } else if (legLifted) {
        formSeverity = 'warning';
        brokenJoints = [aIdx];
        holdPaused = true;
        state.stage = 'DOWN';
        feedback = 'Rest heel flat on the mat while squeezing thigh.';
        holdProgress = Math.min(100, Math.round((state.holdElapsedMs / t.holdMs) * 100));
        holdRemainingSec = Math.max(0, Math.ceil(((t.holdMs - state.holdElapsedMs) / 1000) * 10) / 10);
      } else {
        state.stage = 'UP';
        state.phase = 'PEAK_HOLD';
        state.holdElapsedMs += dt;
        holdProgress = Math.min(100, Math.round((state.holdElapsedMs / t.holdMs) * 100));
        romProgress = holdProgress;
        holdRemainingSec = Math.max(0, Math.ceil(((t.holdMs - state.holdElapsedMs) / 1000) * 10) / 10);

        if (state.holdElapsedMs >= t.holdMs) {
          state.repCount += 1;
          justCountedRep = true;
          state.lastRepCountedMs = nowMs;
          state.holdElapsedMs = 0;
          state.restUntilMs = nowMs + (t.restBetweenRepsMs || 1000);
          state.stage = 'DOWN';
          state.phase = 'IDLE';
          feedback = `Rep ${state.repCount} counted! 3s Quad Set complete.`;
        } else {
          feedback = `Tighten thigh and press knee down — Hold ${holdRemainingSec.toFixed(1)}s`;
        }
      }
    }
  }

  const statusColor = formSeverity === 'error'
    ? HUD_COLORS.ERROR
    : formSeverity === 'warning'
      ? HUD_COLORS.WARNING
      : HUD_COLORS.GOOD;

  return {
    gatePassed: true,
    gateProgress: 100,
    trackingOk: true,
    outOfFrame: false,
    activeSide: state.activeSide,
    stage: state.stage,
    phase: state.phase,
    repCount: state.repCount,
    justCountedRep,
    repRejected,
    angle: Math.round(angle),
    peakRom: state.peakRom,
    holdProgress,
    holdRemainingSec,
    holdTargetSec,
    holdPaused,
    romProgress,
    statusColor,
    formSeverity,
    brokenJoints,
    angleJointIdx,
    feedback,
  };
}
