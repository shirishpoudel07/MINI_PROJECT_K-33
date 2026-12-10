import { useEffect, useRef, useState, useCallback } from 'react';
import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision';
import { EMA_ALPHA, HUD_COLORS, resolveExerciseConfig } from '../data/verifiedExercises';
import {
  createEvaluatorState,
  evaluateRehabFrame,
  getActiveRenderTopology,
  getHipOrVerticalFallback,
  smoothLandmarksEMA,
} from '../utils/rehabExerciseEvaluator';

const WASM_URLS = [
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision/wasm',
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3/wasm',
  'https://unpkg.com/@mediapipe/tasks-vision@1.2.3/wasm',
];

const POSE_MODEL_URL = '/models/pose_landmarker_lite.task';

// Clean full-body anatomical frame
const SECONDARY_POSTURE_EDGES = [
  [11, 12], [11, 23], [12, 24], [23, 24],
  [11, 13], [13, 15],
  [12, 14], [14, 16],
  [23, 25], [25, 27],
  [24, 26], [26, 28],
];

const HAND_POINTER_EDGES = [
  [15, 19], [15, 21],
  [16, 20], [16, 22],
];

const SECONDARY_JOINTS = [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];
const HAND_TIP_JOINTS = [19, 20, 21, 22];

let sharedLandmarkerPromise = null;

async function getOrCreatePoseLandmarker() {
  if (sharedLandmarkerPromise) return sharedLandmarkerPromise;

  sharedLandmarkerPromise = (async () => {
    let vision = null;
    let lastErr = null;
    for (const wasmBase of WASM_URLS) {
      try {
        vision = await FilesetResolver.forVisionTasks(wasmBase);
        break;
      } catch (err) {
        lastErr = err;
      }
    }
    if (!vision) {
      throw lastErr || new Error('Failed to load MediaPipe Tasks Vision WASM runtime.');
    }

    for (const delegate of ['GPU', 'CPU']) {
      try {
        const landmarker = await PoseLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: POSE_MODEL_URL,
            delegate,
          },
          runningMode: 'VIDEO',
          numPoses: 1,
          minPoseDetectionConfidence: 0.45,
          minPosePresenceConfidence: 0.45,
          minTrackingConfidence: 0.45,
        });
        return landmarker;
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr || new Error('Failed to initialize MediaPipe PoseLandmarker.');
  })();

  try {
    return await sharedLandmarkerPromise;
  } catch (err) {
    sharedLandmarkerPromise = null;
    throw err;
  }
}

/**
 * Resolve the 3 points [A, Vertex, C] for drawing the live AR goniometer arc for each detector mode.
 */
function getGoniometerTriplet(lm, config, evalResult) {
  const side = evalResult.activeSide === 'left' ? 'left' : 'right';
  const sIdx = side === 'left' ? 11 : 12;
  const eIdx = side === 'left' ? 13 : 14;
  const wIdx = side === 'left' ? 15 : 16;
  const hIdx = side === 'left' ? 23 : 24;
  const kIdx = side === 'left' ? 25 : 26;
  const aIdx = side === 'left' ? 27 : 28;
  const modeId = config?.detectorKey || config?.trackingMode || config?.exerciseKey || config?.id || '';

  if (
    modeId === 'elbow_flexion' ||
    modeId === 'seated_elbow_flexion' ||
    modeId === 'shoulder_press' ||
    modeId === 'shoulder_rotation'
  ) {
    return [lm[sIdx], lm[eIdx], lm[wIdx]];
  }
  if (
    modeId === 'shoulder_abduction' ||
    modeId === 'seated_shoulder_abduction' ||
    modeId === 'bilateral_arm_raise' ||
    modeId === 'lateral_arm_hold' ||
    modeId === 'seated_lateral_arm_hold'
  ) {
    const hipPt = getHipOrVerticalFallback(lm, side);
    return [hipPt, lm[sIdx], lm[eIdx]];
  }
  if ((modeId === 'scapular_posture_hold' || modeId === 'seated_scapular_posture_hold') && lm[11] && lm[12] && lm[23] && lm[24]) {
    const midS = { x: (lm[11].x + lm[12].x) / 2, y: (lm[11].y + lm[12].y) / 2, visibility: 0.9 };
    const midH = { x: (lm[23].x + lm[24].x) / 2, y: (lm[23].y + lm[24].y) / 2, visibility: 0.9 };
    const refUp = { x: midH.x, y: midH.y - 0.3, visibility: 0.9 };
    return [refUp, midH, midS];
  }
  if (modeId === 'knee_extension' || modeId === 'squat_sit_stand') {
    return [lm[hIdx], lm[kIdx], lm[aIdx]];
  }
  if (modeId === 'neck_mobility' && lm[11] && lm[12] && lm[0]) {
    const midS = { x: (lm[11].x + lm[12].x) / 2, y: (lm[11].y + lm[12].y) / 2, visibility: 0.9 };
    const refUp = { x: midS.x, y: midS.y - 0.3, visibility: 0.9 };
    return [refUp, midS, lm[0]];
  }
  if (
    modeId === 'overhead_reach' ||
    modeId === 'seated_overhead_reach' ||
    modeId === 'shoulder_flexion' ||
    modeId === 'seated_shoulder_flexion'
  ) {
    const hipPt = getHipOrVerticalFallback(lm, side);
    return [hipPt, lm[sIdx], lm[wIdx]];
  }
  return null;
}

/**
 * Sleek clinical biomechanics AR overlay synchronized 1:1 with the smoothed landmarks.
 */
function drawClinicalCanvasOverlay(ctx, width, height, lm, config, evalResult) {
  ctx.clearRect(0, 0, width, height);
  if (!lm || lm.length === 0) return;

  const scale = Math.max(0.75, width / 1280);
  const { joints: activeJoints, connections: activeConnections } = getActiveRenderTopology(
    config,
    evalResult.activeSide
  );
  const activeJointSet = new Set(activeJoints);
  const activeEdgeSet = new Set(
    activeConnections.map(([a, b]) => (a < b ? `${a}-${b}` : `${b}-${a}`))
  );
  const brokenSet = new Set(evalResult.brokenJoints || []);
  const baseColor = evalResult.statusColor || HUD_COLORS.GOOD;

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // 1. Subtle Dashed Spine Centerline
  const lS = lm[11];
  const rS = lm[12];
  const lH = lm[23];
  const rH = lm[24];
  if (lS && rS && lH && rH && (lS.visibility ?? 0) > 0.3 && (rS.visibility ?? 0) > 0.3 && (lH.visibility ?? 0) > 0.3 && (rH.visibility ?? 0) > 0.3) {
    const midSX = ((lS.x + rS.x) / 2) * width;
    const midSY = ((lS.y + rS.y) / 2) * height;
    const midHX = ((lH.x + rH.x) / 2) * width;
    const midHY = ((lH.y + rH.y) / 2) * height;

    ctx.save();
    ctx.setLineDash([5 * scale, 5 * scale]);
    ctx.beginPath();
    ctx.moveTo(midSX, midSY);
    ctx.lineTo(midHX, midHY);
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.35)';
    ctx.lineWidth = 1.4 * scale;
    ctx.stroke();
    ctx.restore();
  }

  // 2. Clean Secondary Upper-Body Frame
  SECONDARY_POSTURE_EDGES.forEach(([i, j]) => {
    const p1 = lm[i];
    const p2 = lm[j];
    if (!p1 || !p2) return;
    if ((p1.visibility ?? 0) < 0.25 || (p2.visibility ?? 0) < 0.25) return;

    const edgeKey = i < j ? `${i}-${j}` : `${j}-${i}`;
    if (activeEdgeSet.has(edgeKey)) return;

    ctx.beginPath();
    ctx.moveTo(p1.x * width, p1.y * height);
    ctx.lineTo(p2.x * width, p2.y * height);
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.45)';
    ctx.lineWidth = 1.8 * scale;
    ctx.stroke();
  });

  // Subtle wrist-to-finger precision rays
  HAND_POINTER_EDGES.forEach(([i, j]) => {
    const p1 = lm[i];
    const p2 = lm[j];
    if (!p1 || !p2) return;
    if ((p1.visibility ?? 0) < 0.25 || (p2.visibility ?? 0) < 0.25) return;

    ctx.beginPath();
    ctx.moveTo(p1.x * width, p1.y * height);
    ctx.lineTo(p2.x * width, p2.y * height);
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.55)';
    ctx.lineWidth = 1.5 * scale;
    ctx.stroke();
  });

  SECONDARY_JOINTS.forEach((idx) => {
    if (activeJointSet.has(idx)) return;
    const pt = lm[idx];
    if (!pt || (pt.visibility ?? 0) < 0.25) return;

    ctx.beginPath();
    ctx.arc(pt.x * width, pt.y * height, 3.2 * scale, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.65)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.75)';
    ctx.lineWidth = 1.3 * scale;
    ctx.stroke();
  });

  HAND_TIP_JOINTS.forEach((idx) => {
    const pt = lm[idx];
    if (!pt || (pt.visibility ?? 0) < 0.25) return;
    ctx.beginPath();
    ctx.arc(pt.x * width, pt.y * height, 2.5 * scale, 0, Math.PI * 2);
    ctx.fillStyle = '#38bdf8';
    ctx.fill();
  });

  // 3. Live Dynamic Goniometer Arc at Active Joint
  if (evalResult.angle !== null) {
    const triplet = getGoniometerTriplet(lm, config, evalResult);
    if (triplet && triplet[0] && triplet[1] && triplet[2]) {
      const [pA, pB, pC] = triplet;
      if ((pB.visibility ?? 0) > 0.25 && (pC.visibility ?? 0) > 0.25) {
        const vx = pB.x * width;
        const vy = pB.y * height;
        const a1 = Math.atan2(pA.y * height - vy, pA.x * width - vx);
        const a2 = Math.atan2(pC.y * height - vy, pC.x * width - vx);

        let diff = a2 - a1;
        while (diff > Math.PI) diff -= 2 * Math.PI;
        while (diff < -Math.PI) diff += 2 * Math.PI;
        const anticlockwise = diff < 0;

        const arcRadius = 30 * scale;
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(vx, vy);
        ctx.arc(vx, vy, arcRadius, a1, a2, anticlockwise);
        ctx.closePath();
        ctx.fillStyle = baseColor;
        ctx.globalAlpha = 0.16;
        ctx.fill();

        ctx.beginPath();
        ctx.arc(vx, vy, arcRadius, a1, a2, anticlockwise);
        ctx.globalAlpha = 0.85;
        ctx.strokeStyle = baseColor;
        ctx.lineWidth = 1.8 * scale;
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  // 4. Active Exercise Bones
  activeConnections.forEach(([i, j]) => {
    const p1 = lm[i];
    const p2 = lm[j];
    if (!p1 || !p2) return;
    if ((p1.visibility ?? 0) < 0.2 || (p2.visibility ?? 0) < 0.2) return;

    const isSegmentBroken = brokenSet.has(i) || brokenSet.has(j);
    const segmentColor = isSegmentBroken
      ? (evalResult.formSeverity === 'warning' ? HUD_COLORS.WARNING : HUD_COLORS.ERROR)
      : baseColor;

    ctx.beginPath();
    ctx.moveTo(p1.x * width, p1.y * height);
    ctx.lineTo(p2.x * width, p2.y * height);
    ctx.strokeStyle = segmentColor;
    ctx.globalAlpha = 0.22;
    ctx.lineWidth = (isSegmentBroken ? 8 : 6.5) * scale;
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(p1.x * width, p1.y * height);
    ctx.lineTo(p2.x * width, p2.y * height);
    ctx.globalAlpha = 0.95;
    ctx.strokeStyle = segmentColor;
    ctx.lineWidth = (isSegmentBroken ? 3.2 : 2.6) * scale;
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(p1.x * width, p1.y * height);
    ctx.lineTo(p2.x * width, p2.y * height);
    ctx.globalAlpha = 0.65;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 0.9 * scale;
    ctx.stroke();
    ctx.globalAlpha = 1;
  });

  // 5. Clinical Telemetry Reticles
  activeJoints.forEach((idx) => {
    const pt = lm[idx];
    if (!pt || (pt.visibility ?? 0) < 0.2) return;

    const x = pt.x * width;
    const y = pt.y * height;
    const isBroken = brokenSet.has(idx);
    const isAngleJoint = idx === evalResult.angleJointIdx;
    const nodeColor = isBroken
      ? (evalResult.formSeverity === 'warning' ? HUD_COLORS.WARNING : HUD_COLORS.ERROR)
      : baseColor;
    const outerR = (isBroken ? 8 : isAngleJoint ? 7 : 5.2) * scale;

    if (isBroken || isAngleJoint) {
      ctx.beginPath();
      ctx.arc(x, y, outerR + 4.5 * scale, 0, Math.PI * 2);
      ctx.strokeStyle = nodeColor;
      ctx.globalAlpha = isBroken ? 0.85 : 0.35;
      ctx.lineWidth = (isBroken ? 1.8 : 1.2) * scale;
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    ctx.beginPath();
    ctx.arc(x, y, outerR, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.82)';
    ctx.fill();

    ctx.strokeStyle = nodeColor;
    ctx.lineWidth = 2.2 * scale;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(x, y, 2 * scale, 0, Math.PI * 2);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
  });

  // 6. Upright Angle Telemetry Pill (un-mirrored relative to mirrored canvas)
  if (evalResult.angle !== null && evalResult.angleJointIdx !== null) {
    const anchor = lm[evalResult.angleJointIdx];
    if (anchor && (anchor.visibility ?? 0) > 0.25) {
      const label = `${evalResult.angle}°`;
      const ax = anchor.x * width;
      const ay = anchor.y * height;

      ctx.save();
      ctx.font = `700 ${Math.round(13 * scale)}px Inter, system-ui, sans-serif`;
      const textW = ctx.measureText(label).width;
      const boxW = textW + 16 * scale;
      const boxH = 24 * scale;

      ctx.translate(ax, ay - 30 * scale);
      ctx.scale(-1, 1);

      ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
      ctx.beginPath();
      ctx.roundRect(-boxW / 2, -boxH / 2, boxW, boxH, 7 * scale);
      ctx.fill();

      ctx.strokeStyle = baseColor;
      ctx.lineWidth = 1.6 * scale;
      ctx.stroke();

      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, 0, 0);
      ctx.restore();
    }
  }

  ctx.restore();
}

/**
 * Client-side @mediapipe/tasks-vision PoseLandmarker biomechanical tracker hook.
 */
export function useRehabPoseTracker({
  videoRef,
  canvasRef,
  exercise,
  preferredSide = 'auto',
  enabled = true,
  onRepCompleted,
  onRepRejected,
  onGatePassed,
}) {
  const config = resolveExerciseConfig(exercise);

  const evaluatorStateRef = useRef(createEvaluatorState());
  const smoothedLandmarksRef = useRef(null);
  const lastVideoTsRef = useRef(0);
  const fpsFramesRef = useRef(0);
  const fpsWindowStartRef = useRef(0);
  const lastUiSyncRef = useRef(0);
  const wasGatePassedRef = useRef(false);
  const preferredSideRef = useRef(preferredSide);

  const onRepCompletedRef = useRef(onRepCompleted);
  const onRepRejectedRef = useRef(onRepRejected);
  const onGatePassedRef = useRef(onGatePassed);
  useEffect(() => {
    preferredSideRef.current = preferredSide;
    onRepCompletedRef.current = onRepCompleted;
    onRepRejectedRef.current = onRepRejected;
    onGatePassedRef.current = onGatePassed;
  });

  const [isLoadingModel, setIsLoadingModel] = useState(true);
  const [modelError, setModelError] = useState('');
  const [fps, setFps] = useState(0);
  const [telemetry, setTelemetry] = useState(() => ({
    gatePassed: true,
    gateProgress: 100,
    trackingOk: false,
    outOfFrame: true,
    activeSide: preferredSide === 'left' ? 'left' : 'right',
    stage: 'DOWN',
    phase: 'IDLE',
    repCount: 0,
    angle: null,
    peakRom: null,
    peakRomAngle: null,
    holdSeconds: 0,
    holdProgress: 0,
    holdRemainingSec: 0,
    holdTargetSec: 0,
    holdPaused: false,
    romProgress: 0,
    formWarningsCount: 0,
    formStatusLabel: 'Optimal Alignment',
    statusColor: HUD_COLORS.WARNING,
    formSeverity: 'warning',
    feedback: config.setupPrompt,
  }));

  const resetSession = useCallback(() => {
    evaluatorStateRef.current = createEvaluatorState();
    smoothedLandmarksRef.current = null;
    wasGatePassedRef.current = false;
    setTelemetry({
      gatePassed: true,
      gateProgress: 100,
      trackingOk: false,
      outOfFrame: true,
      activeSide: preferredSideRef.current === 'left' ? 'left' : 'right',
      stage: 'DOWN',
      phase: 'IDLE',
      repCount: 0,
      angle: null,
      peakRom: null,
      peakRomAngle: null,
      holdSeconds: 0,
      holdProgress: 0,
      holdRemainingSec: 0,
      holdTargetSec: 0,
      holdPaused: false,
      romProgress: 0,
      formWarningsCount: 0,
      formStatusLabel: 'Optimal Alignment',
      statusColor: HUD_COLORS.WARNING,
      formSeverity: 'warning',
      feedback: config.setupPrompt,
    });
  }, [config]);

  useEffect(() => {
    evaluatorStateRef.current = createEvaluatorState();
    smoothedLandmarksRef.current = null;
    wasGatePassedRef.current = false;
  }, [config.id]);

  useEffect(() => {
    if (!enabled) return;

    let cancelled = false;
    let rafId = null;
    let poseLandmarker = null;

    async function startEngine() {
      setIsLoadingModel(true);
      setModelError('');

      try {
        poseLandmarker = await getOrCreatePoseLandmarker();
        if (cancelled) return;
        setIsLoadingModel(false);

        const processFrame = () => {
          if (cancelled) return;

          const videoEl = videoRef.current;
          const canvasEl = canvasRef.current;
          if (
            !videoEl ||
            !canvasEl ||
            videoEl.readyState < 2 ||
            videoEl.paused ||
            videoEl.ended ||
            videoEl.videoWidth === 0 ||
            videoEl.videoHeight === 0
          ) {
            rafId = requestAnimationFrame(processFrame);
            return;
          }

          if (canvasEl.width !== videoEl.videoWidth || canvasEl.height !== videoEl.videoHeight) {
            canvasEl.width = videoEl.videoWidth;
            canvasEl.height = videoEl.videoHeight;
          }

          const now = performance.now();
          const detectTs = Math.max(lastVideoTsRef.current + 1, Math.round(now));
          lastVideoTsRef.current = detectTs;

          fpsFramesRef.current += 1;
          if (!fpsWindowStartRef.current) {
            fpsWindowStartRef.current = now;
          } else if (now - fpsWindowStartRef.current >= 1000) {
            const measuredFps = Math.round((fpsFramesRef.current * 1000) / (now - fpsWindowStartRef.current));
            setFps(measuredFps);
            fpsFramesRef.current = 0;
            fpsWindowStartRef.current = now;
          }

          let result;
          try {
            result = poseLandmarker.detectForVideo(videoEl, detectTs);
          } catch {
            rafId = requestAnimationFrame(processFrame);
            return;
          }

          const rawLm = result?.landmarks?.[0] || null;
          if (rawLm) {
            smoothedLandmarksRef.current = smoothLandmarksEMA(rawLm, smoothedLandmarksRef.current, EMA_ALPHA);
          } else {
            smoothedLandmarksRef.current = null;
          }

          const aspectRatio = videoEl.videoWidth / videoEl.videoHeight;
          const evalResult = evaluateRehabFrame(
            smoothedLandmarksRef.current,
            config,
            evaluatorStateRef.current,
            now,
            aspectRatio,
            preferredSideRef.current
          );

          const ctx = canvasEl.getContext('2d');
          if (ctx) {
            drawClinicalCanvasOverlay(
              ctx,
              canvasEl.width,
              canvasEl.height,
              smoothedLandmarksRef.current,
              config,
              evalResult
            );
          }

          if (evalResult.trackingOk && !wasGatePassedRef.current) {
            wasGatePassedRef.current = true;
            if (onGatePassedRef.current) onGatePassedRef.current(config);
          }
          if (evalResult.justCountedRep && onRepCompletedRef.current) {
            onRepCompletedRef.current(evalResult.repCount, evalResult);
          }
          if (evalResult.repRejected && onRepRejectedRef.current) {
            onRepRejectedRef.current(evalResult.feedback, evalResult);
          }

          if (
            now - lastUiSyncRef.current >= 65 ||
            evalResult.justCountedRep ||
            evalResult.repRejected
          ) {
            lastUiSyncRef.current = now;
            setTelemetry(evalResult);
          }

          rafId = requestAnimationFrame(processFrame);
        };

        rafId = requestAnimationFrame(processFrame);
      } catch (err) {
        if (!cancelled) {
          console.error('PoseLandmarker initialization failed:', err);
          setModelError(err?.message || 'Unable to load MediaPipe PoseLandmarker.');
          setIsLoadingModel(false);
        }
      }
    }

    startEngine();

    return () => {
      cancelled = true;
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [enabled, config, videoRef, canvasRef]);

  return {
    config,
    isLoadingModel,
    modelError,
    fps,
    telemetry,
    resetSession,
  };
}
