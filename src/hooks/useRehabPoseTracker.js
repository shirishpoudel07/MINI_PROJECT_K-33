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

// Full-body OpenCV anatomical skeleton frame matching reference stick-figure wireframe
const FULL_BODY_EDGES = [
  [11, 12],
  [23, 24],
  [11, 13], [13, 15], [15, 19],
  [12, 14], [14, 16], [16, 20],
  [23, 25], [25, 27], [27, 31], [27, 29], [29, 31],
  [24, 26], [26, 28], [28, 32], [28, 30], [30, 32],
];

const BODY_JOINT_NODES = [
  0, 11, 12, 13, 14, 15, 16, 19, 20, 23, 24, 25, 26, 27, 28, 31, 32,
];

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

function drawOpenCvBoneSegment(ctx, x1, y1, x2, y2, color, lineThickness, scale) {
  // Crisp dark casing underneath so dark green/yellow/red pops cleanly against any clothing
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.strokeStyle = 'rgba(9, 13, 22, 0.9)';
  ctx.lineWidth = (lineThickness + 3) * scale;
  ctx.stroke();

  // Solid OpenCV colored bone segment (Dark Green / Yellow / Red)
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.strokeStyle = color;
  ctx.lineWidth = lineThickness * scale;
  ctx.stroke();
}

/**
 * OpenCV-style human body skeleton overlay synchronized 1:1 with smoothed landmarks.
 * Uses bold dark-outlined Green, Yellow, and Red lines per live action + solid Red joint dots.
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
  const actionColor = evalResult.actionColor || evalResult.statusColor || HUD_COLORS.GOOD;
  const postureColor = evalResult.postureColor || (brokenSet.size > 0 ? HUD_COLORS.ERROR : HUD_COLORS.GOOD);
  const jointDotColor = HUD_COLORS.JOINT_DOT || '#EF4444';

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // 1. Vertical Spine Centerline (shoulder midpoint -> hip midpoint, solid OpenCV line)
  const lS = lm[11];
  const rS = lm[12];
  const lH = lm[23];
  const rH = lm[24];
  if (
    lS && rS && lH && rH &&
    (lS.visibility ?? 0) > 0.25 &&
    (rS.visibility ?? 0) > 0.25 &&
    (lH.visibility ?? 0) > 0.25 &&
    (rH.visibility ?? 0) > 0.25
  ) {
    const midSX = ((lS.x + rS.x) / 2) * width;
    const midSY = ((lS.y + rS.y) / 2) * height;
    const midHX = ((lH.x + rH.x) / 2) * width;
    const midHY = ((lH.y + rH.y) / 2) * height;
    drawOpenCvBoneSegment(ctx, midSX, midSY, midHX, midHY, postureColor, 4.6, scale);
  }

  // 2. Full-Body Anatomical Wireframe (Torso bars, Arms, Hands, Legs, Feet)
  FULL_BODY_EDGES.forEach(([i, j]) => {
    const p1 = lm[i];
    const p2 = lm[j];
    if (!p1 || !p2) return;
    if ((p1.visibility ?? 0) < 0.25 || (p2.visibility ?? 0) < 0.25) return;

    const edgeKey = i < j ? `${i}-${j}` : `${j}-${i}`;
    if (activeEdgeSet.has(edgeKey)) return;

    const isBrokenEdge = brokenSet.has(i) || brokenSet.has(j);
    const segmentColor = isBrokenEdge ? HUD_COLORS.ERROR : postureColor;
    drawOpenCvBoneSegment(ctx, p1.x * width, p1.y * height, p2.x * width, p2.y * height, segmentColor, 4.4, scale);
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
        ctx.fillStyle = actionColor;
        ctx.globalAlpha = 0.2;
        ctx.fill();

        ctx.beginPath();
        ctx.arc(vx, vy, arcRadius, a1, a2, anticlockwise);
        ctx.globalAlpha = 0.92;
        ctx.strokeStyle = actionColor;
        ctx.lineWidth = 2.2 * scale;
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  // 4. Active Exercise Limb Bones (Thick Green / Yellow / Red per live action)
  activeConnections.forEach(([i, j]) => {
    const p1 = lm[i];
    const p2 = lm[j];
    if (!p1 || !p2) return;
    if ((p1.visibility ?? 0) < 0.2 || (p2.visibility ?? 0) < 0.2) return;

    const isSegmentBroken = brokenSet.has(i) || brokenSet.has(j);
    const segmentColor = isSegmentBroken ? HUD_COLORS.ERROR : actionColor;
    drawOpenCvBoneSegment(ctx, p1.x * width, p1.y * height, p2.x * width, p2.y * height, segmentColor, 5.4, scale);
  });

  // 5. Solid Red Anatomical Joint Circles (matching OpenCV reference skeleton)
  BODY_JOINT_NODES.forEach((idx) => {
    const pt = lm[idx];
    if (!pt || (pt.visibility ?? 0) < 0.25) return;

    const x = pt.x * width;
    const y = pt.y * height;
    const isAngleJoint = idx === evalResult.angleJointIdx;
    const isActiveJoint = activeJointSet.has(idx);
    const isBroken = brokenSet.has(idx);
    const r = (isAngleJoint ? 7.2 : isActiveJoint ? 6.2 : 5.2) * scale;

    if (isBroken || isAngleJoint) {
      ctx.beginPath();
      ctx.arc(x, y, r + 4 * scale, 0, Math.PI * 2);
      ctx.strokeStyle = isBroken ? HUD_COLORS.ERROR : actionColor;
      ctx.globalAlpha = isBroken ? 0.9 : 0.45;
      ctx.lineWidth = 2 * scale;
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = jointDotColor;
    ctx.fill();
    ctx.strokeStyle = '#450A0A';
    ctx.lineWidth = 1.6 * scale;
    ctx.stroke();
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

      ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
      ctx.beginPath();
      ctx.roundRect(-boxW / 2, -boxH / 2, boxW, boxH, 7 * scale);
      ctx.fill();

      ctx.strokeStyle = actionColor;
      ctx.lineWidth = 2 * scale;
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
