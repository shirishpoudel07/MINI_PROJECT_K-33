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

// Clean upper-body biomechanical edges (shoulder girdle, arms, torso posture lines)
const UPPER_BODY_EDGES = [
  [11, 12],
  [23, 24],
  [11, 13], [13, 15],
  [12, 14], [14, 16],
  [11, 23], [12, 24],
];

const UPPER_BODY_NODES = [11, 12, 13, 14, 15, 16, 23, 24];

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

function drawSleekBoneSegment(ctx, x1, y1, x2, y2, shineColor, lineThickness, scale, isActive = true) {
  ctx.save();
  if (isActive) {
    // 1) Subtle high-contrast dark border for visibility over bright rooms
    ctx.shadowColor = shineColor;
    ctx.shadowBlur = 8 * scale;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.lineWidth = Math.max(5.5, lineThickness * 1.45) * scale;
    ctx.stroke();

    // 2) Crisp clean white upper-body segment line
    ctx.shadowBlur = 0;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = Math.max(2.6, lineThickness * 0.72) * scale;
    ctx.stroke();
  } else {
    // Subtle translucent white reference line
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.55)';
    ctx.lineWidth = Math.max(3.0, lineThickness * 1.05) * scale;
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.58)';
    ctx.lineWidth = Math.max(1.5, lineThickness * 0.45) * scale;
    ctx.stroke();
  }
  ctx.restore();
}

function drawVerticalRangeGauge(ctx, width, height, evalResult, scale) {
  if (!evalResult) return;
  const gaugeW = 12 * scale;
  const gaugeX = width - 34 * scale;
  const topY = 74 * scale;
  const bottomY = height - 74 * scale;
  const gaugeH = Math.max(120 * scale, bottomY - topY);

  const minScale = evalResult.scaleMinDeg ?? 0;
  const maxScale = evalResult.scaleMaxDeg ?? 180;
  const span = Math.max(1, maxScale - minScale);
  const toY = (deg) => {
    const clamped = Math.max(minScale, Math.min(maxScale, deg));
    const ratio = (clamped - minScale) / span;
    return topY + gaugeH * (1 - ratio);
  };

  ctx.save();

  // Translucent dark track backdrop
  ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
  ctx.lineWidth = 1.2 * scale;
  ctx.beginPath();
  ctx.roundRect(gaugeX, topY, gaugeW, gaugeH, 6 * scale);
  ctx.fill();
  ctx.stroke();

  // Target therapeutic zone band (emerald)
  if (Number.isFinite(evalResult.targetMinDeg) && Number.isFinite(evalResult.targetMaxDeg)) {
    const zTop = toY(evalResult.targetMaxDeg);
    const zBot = toY(evalResult.targetMinDeg);
    const zH = Math.max(6 * scale, zBot - zTop);
    ctx.fillStyle = 'rgba(16, 185, 129, 0.42)';
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.85)';
    ctx.lineWidth = 1.2 * scale;
    ctx.beginPath();
    ctx.roundRect(gaugeX + 1.5 * scale, zTop, gaugeW - 3 * scale, zH, 4 * scale);
    ctx.fill();
    ctx.stroke();
  }

  // Degree scale ticks (top max / bottom min)
  ctx.font = `700 ${Math.round(9.5 * scale)}px ui-monospace, SFMono-Regular, monospace`;
  ctx.fillStyle = 'rgba(226, 232, 240, 0.85)';
  ctx.textAlign = 'center';
  ctx.fillText(`${maxScale}°`, gaugeX + gaugeW / 2, topY - 8 * scale);
  ctx.fillText(`${minScale}°`, gaugeX + gaugeW / 2, topY + gaugeH + 13 * scale);

  // Live moving needle & readout chip when angle is valid
  if (!evalResult.outOfFrame && Number.isFinite(evalResult.angle)) {
    const markerY = toY(evalResult.angle);
    const markerColor = !evalResult.gatePassed
      ? '#F59E0B'
      : evalResult.exceedsSafeRange
        ? '#F59E0B'
        : evalResult.inTargetZone
          ? '#10B981'
          : '#38BDF8';

    // Needle bar
    ctx.fillStyle = markerColor;
    ctx.shadowColor = markerColor;
    ctx.shadowBlur = 8 * scale;
    ctx.beginPath();
    ctx.roundRect(gaugeX - 4 * scale, markerY - 2.5 * scale, gaugeW + 8 * scale, 5 * scale, 2.5 * scale);
    ctx.fill();

    // Angle readout tag to the left of the gauge
    ctx.shadowBlur = 0;
    const label = `${evalResult.angle}°`;
    ctx.font = `800 ${Math.round(10.5 * scale)}px ui-monospace, SFMono-Regular, monospace`;
    const tagW = ctx.measureText(label).width + 12 * scale;
    const tagH = 20 * scale;
    const tagX = gaugeX - tagW - 8 * scale;
    const tagY = markerY - tagH / 2;

    ctx.fillStyle = 'rgba(15, 23, 42, 0.90)';
    ctx.strokeStyle = markerColor;
    ctx.lineWidth = 1.4 * scale;
    ctx.beginPath();
    ctx.roundRect(tagX, tagY, tagW, tagH, 6 * scale);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, tagX + tagW / 2, tagY + tagH / 2 + 0.5);
  }

  ctx.restore();
}

/**
 * Single-canvas synchronized mirrored clinical biomechanics renderer:
 * Draws mirrored webcam video + smoothed two-pass skeleton + target trajectory guide arc
 * in mirrored transform, then renders un-mirrored smart callout pills, vertical target range gauge,
 * and framing banner in screen coordinates.
 */
function drawClinicalCanvasOverlay(ctx, width, height, lm, config, evalResult, videoEl = null) {
  ctx.clearRect(0, 0, width, height);
  const scale = Math.max(0.75, width / 960);

  // PASS 1: Mirrored video + skeleton + joint trajectory arc
  ctx.save();
  ctx.translate(width, 0);
  ctx.scale(-1, 1);

  if (videoEl && videoEl.readyState >= 2) {
    ctx.drawImage(videoEl, 0, 0, width, height);
  }

  if (lm && lm.length > 0) {
    const { joints: activeJoints, connections: activeConnections } = getActiveRenderTopology(
      config,
      evalResult.activeSide
    );
    const activeJointSet = new Set(activeJoints);
    const activeEdgeSet = new Set(
      activeConnections.map(([a, b]) => (a < b ? `${a}-${b}` : `${b}-${a}`))
    );
    const brokenSet = new Set(evalResult.outOfFrame ? [] : (evalResult.brokenJoints || []));
    const actionColor = evalResult.outOfFrame
      ? HUD_COLORS.WARNING
      : (evalResult.actionColor || evalResult.statusColor || HUD_COLORS.GOOD);

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const lS = lm[11];
    const rS = lm[12];
    const lH = lm[23];
    const rH = lm[24];
    const hasShoulders = lS && rS && (lS.visibility ?? 0) > 0.25 && (rS.visibility ?? 0) > 0.25;
    const hasHips = lH && rH && (lH.visibility ?? 0) > 0.25 && (rH.visibility ?? 0) > 0.25;

    const isLowerBody =
      evalResult?.detectorKey === 'knee_extension' ||
      evalResult?.detectorKey === 'squat_sit_stand';
    const backgroundEdges = isLowerBody ? FULL_BODY_EDGES : UPPER_BODY_EDGES;
    const renderNodes = isLowerBody ? BODY_JOINT_NODES : UPPER_BODY_NODES;
    const passiveWhite = 'rgba(255, 255, 255, 0.38)';

    // Clean Upright Torso Posture Line (shoulder midpoint -> hip midpoint)
    if (hasShoulders && hasHips) {
      const midSX = ((lS.x + rS.x) / 2) * width;
      const midSY = ((lS.y + rS.y) / 2) * height;
      const midHX = ((lH.x + rH.x) / 2) * width;
      const midHY = ((lH.y + rH.y) / 2) * height;
      const hasPostureFault = brokenSet.has(11) || brokenSet.has(12) || brokenSet.has(23) || brokenSet.has(24);
      drawSleekBoneSegment(
        ctx,
        midSX,
        midSY,
        midHX,
        midHY,
        hasPostureFault ? '#F59E0B' : 'rgba(255, 255, 255, 0.65)',
        2.6,
        scale,
        true
      );
    }

    // Clutter-free Upper-Body Frame Edges (lower-body stays hidden for upper-body rehab)
    backgroundEdges.forEach(([i, j]) => {
      const p1 = lm[i];
      const p2 = lm[j];
      if (!p1 || !p2) return;
      if ((p1.visibility ?? 0) < 0.25 || (p2.visibility ?? 0) < 0.25) return;

      const edgeKey = i < j ? `${i}-${j}` : `${j}-${i}`;
      if (activeEdgeSet.has(edgeKey)) return;

      const isBrokenEdge = !evalResult.outOfFrame && (brokenSet.has(i) || brokenSet.has(j));
      const segmentColor = isBrokenEdge ? '#F59E0B' : passiveWhite;
      drawSleekBoneSegment(
        ctx,
        p1.x * width,
        p1.y * height,
        p2.x * width,
        p2.y * height,
        segmentColor,
        isBrokenEdge ? 2.8 : 1.9,
        scale,
        isBrokenEdge
      );
    });

    // Dynamic Goniometer Arc & Directional Motion Guide Arrow (stays away from face/eyes)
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

          const arcRadius = 34 * scale;
          const goalDeg =
            evalResult?.stage === 'UP'
              ? (evalResult?.repStartDeg ?? null)
              : (evalResult?.repPeakDeg ?? config?.thresholds?.peakAbove ?? config?.thresholds?.peakBelow ?? null);

          ctx.save();
          if (goalDeg !== null) {
            const targetRad = (goalDeg * Math.PI) / 180;
            const dir = anticlockwise ? -1 : 1;
            const goalAngle = a1 + dir * targetRad;
            const trajectoryRadius = arcRadius + 9 * scale;
            const isReturning = evalResult?.stage === 'UP';
            const guideColor = isReturning ? '#38BDF8' : '#34D399';

            // Subtle dashed target trajectory guide ray
            ctx.setLineDash([4 * scale, 4 * scale]);
            ctx.beginPath();
            ctx.moveTo(vx, vy);
            ctx.lineTo(
              vx + Math.cos(goalAngle) * (arcRadius + 16 * scale),
              vy + Math.sin(goalAngle) * (arcRadius + 16 * scale)
            );
            ctx.strokeStyle = isReturning ? 'rgba(56, 189, 248, 0.7)' : 'rgba(52, 211, 153, 0.72)';
            ctx.lineWidth = 1.5 * scale;
            ctx.stroke();

            // Directional arc from live angle a2 toward goalAngle
            let arcDelta = goalAngle - a2;
            while (arcDelta > Math.PI) arcDelta -= 2 * Math.PI;
            while (arcDelta < -Math.PI) arcDelta += 2 * Math.PI;
            if (Math.abs(arcDelta) > 0.08) {
              const sweepAnticlockwise = arcDelta < 0;
              ctx.setLineDash([4 * scale, 3 * scale]);
              ctx.beginPath();
              ctx.arc(vx, vy, trajectoryRadius, a2, goalAngle, sweepAnticlockwise);
              ctx.strokeStyle = guideColor;
              ctx.lineWidth = 2.0 * scale;
              ctx.stroke();

              // Directional arrowhead pointing in intended movement direction
              ctx.setLineDash([]);
              const tipX = vx + Math.cos(goalAngle) * trajectoryRadius;
              const tipY = vy + Math.sin(goalAngle) * trajectoryRadius;
              const tangent = goalAngle + (sweepAnticlockwise ? -Math.PI / 2 : Math.PI / 2);
              const headLen = 6 * scale;
              ctx.beginPath();
              ctx.moveTo(tipX, tipY);
              ctx.lineTo(tipX - Math.cos(tangent - 0.5) * headLen, tipY - Math.sin(tangent - 0.5) * headLen);
              ctx.lineTo(tipX - Math.cos(tangent + 0.5) * headLen, tipY - Math.sin(tangent + 0.5) * headLen);
              ctx.closePath();
              ctx.fillStyle = guideColor;
              ctx.fill();
            }
          }

          const grad = ctx.createRadialGradient(vx, vy, 4 * scale, vx, vy, arcRadius);
          grad.addColorStop(0, 'rgba(255, 255, 255, 0.08)');
          grad.addColorStop(1, actionColor);
          ctx.beginPath();
          ctx.moveTo(vx, vy);
          ctx.arc(vx, vy, arcRadius, a1, a2, anticlockwise);
          ctx.closePath();
          ctx.fillStyle = grad;
          ctx.globalAlpha = 0.22;
          ctx.fill();

          ctx.shadowColor = actionColor;
          ctx.shadowBlur = 8 * scale;
          ctx.beginPath();
          ctx.arc(vx, vy, arcRadius, a1, a2, anticlockwise);
          ctx.globalAlpha = 0.94;
          ctx.strokeStyle = actionColor;
          ctx.lineWidth = 2.5 * scale;
          ctx.stroke();
          ctx.restore();
        }
      }
    }

    // Active Upper-Body Kinetic Segments: Bold Dark & Shiny Obsidian Lines
    activeConnections.forEach(([i, j]) => {
      const p1 = lm[i];
      const p2 = lm[j];
      if (!p1 || !p2) return;
      if ((p1.visibility ?? 0) < 0.2 || (p2.visibility ?? 0) < 0.2) return;

      const isSegmentBroken = brokenSet.has(i) || brokenSet.has(j);
      const glowColor = isSegmentBroken ? '#F59E0B' : actionColor;
      drawSleekBoneSegment(ctx, p1.x * width, p1.y * height, p2.x * width, p2.y * height, glowColor, 4.2, scale, true);
    });

    // Red Double-Ring Active Joint Nodes (#EF4444 / #DC2626)
    renderNodes.forEach((idx) => {
      const pt = lm[idx];
      if (!pt || (pt.visibility ?? 0) < 0.25) return;

      const x = pt.x * width;
      const y = pt.y * height;
      const isAngleJoint = idx === evalResult.angleJointIdx;
      const isActiveJoint = activeJointSet.has(idx);
      const isBroken = brokenSet.has(idx);

      if (!isActiveJoint && !isAngleJoint && !isBroken) {
        return;
      }

      const outerR = (isAngleJoint ? 9.2 : 7.6) * scale;
      const innerR = (isAngleJoint ? 4.2 : 3.4) * scale;
      const ringColor = isBroken ? '#F59E0B' : '#EF4444';
      const coreColor = isBroken ? '#FBBF24' : '#DC2626';

      ctx.save();
      ctx.shadowColor = ringColor;
      ctx.shadowBlur = 10 * scale;

      // Dark backing circle for clean white-border contrast
      ctx.beginPath();
      ctx.arc(x, y, outerR, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
      ctx.fill();

      // Prominent outer red ring
      ctx.shadowBlur = 0;
      ctx.strokeStyle = ringColor;
      ctx.lineWidth = (isAngleJoint ? 2.5 : 2.1) * scale;
      ctx.stroke();

      // Thin crisp white inner separator ring
      ctx.beginPath();
      ctx.arc(x, y, outerR - 2.3 * scale, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
      ctx.lineWidth = 1.0 * scale;
      ctx.stroke();

      // Bright red center core dot
      ctx.beginPath();
      ctx.arc(x, y, innerR, 0, Math.PI * 2);
      ctx.fillStyle = coreColor;
      ctx.fill();
      ctx.restore();
    });
  }
  ctx.restore();

  // PASS 2: Minimal Crisp Live Angle Badge Next to Active Joint (No Cluttered Side Lines or Extra Gauges)
  if (lm && lm.length > 0 && !evalResult.outOfFrame && evalResult.angle !== null && evalResult.angleJointIdx !== null && lm[evalResult.angleJointIdx]) {
    const jointPt = lm[evalResult.angleJointIdx];
    const ax = (1 - jointPt.x) * width;
    const ay = jointPt.y * height;
    const label = `${evalResult.angle}°`;

    ctx.save();
    ctx.font = `800 ${Math.round(12 * scale)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    const textW = ctx.measureText(label).width;
    const boxW = textW + 16 * scale;
    const boxH = 22 * scale;
    const bx = Math.max(10 * scale, Math.min(width - boxW - 10 * scale, ax - boxW / 2));
    const by = Math.max(48 * scale, Math.min(height - boxH - 12 * scale, ay - 30 * scale));

    ctx.fillStyle = 'rgba(7, 11, 20, 0.88)';
    ctx.strokeStyle = evalResult.inTargetZone ? '#10B981' : 'rgba(255, 255, 255, 0.72)';
    ctx.lineWidth = 1.4 * scale;
    ctx.beginPath();
    ctx.roundRect(bx, by, boxW, boxH, 7 * scale);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = evalResult.inTargetZone ? '#6EE7B7' : '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, bx + boxW / 2, by + boxH / 2 + 0.5);
    ctx.restore();
  }

  // PASS 3: Vertical Target Range Gauge on right edge (no left-side clutter)
  drawVerticalRangeGauge(ctx, width, height, evalResult, scale);

  // PASS 4: Non-Blocking Top Banner for Out-of-Frame or Ready-Check Hold
  if (evalResult?.outOfFrame || (evalResult && !evalResult.gatePassed)) {
    ctx.save();
    const isOut = Boolean(evalResult.outOfFrame);
    const readyPct = Math.max(0, Math.min(100, evalResult.gateProgress ?? 0));
    const bannerText = isOut
      ? (evalResult.feedback || 'Adjusting / Out of frame — keep shoulders, elbows & wrists in view')
      : `Getting Ready — Hold starting position (${readyPct}%)`;
    ctx.font = `700 ${Math.round(11.5 * scale)}px Inter, system-ui, sans-serif`;
    const maxBannerW = Math.max(220, width - 120 * scale);
    const measuredW = Math.min(maxBannerW, ctx.measureText(bannerText).width + 32 * scale);
    const bannerH = isOut ? 32 * scale : 36 * scale;
    const bx = Math.max(12 * scale, (width - 64 * scale - measuredW) / 2);
    const by = 52 * scale;

    ctx.fillStyle = 'rgba(15, 23, 42, 0.90)';
    ctx.strokeStyle = isOut ? '#F59E0B' : '#38BDF8';
    ctx.lineWidth = 1.6 * scale;
    ctx.beginPath();
    ctx.roundRect(bx, by, measuredW, bannerH, 10 * scale);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = isOut ? '#FDE68A' : '#E0F2FE';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      bannerText,
      bx + measuredW / 2,
      by + (isOut ? bannerH / 2 : 14 * scale),
      measuredW - 18 * scale
    );

    if (!isOut) {
      const barW = measuredW - 28 * scale;
      const barH = 4 * scale;
      const barX = bx + 14 * scale;
      const barY = by + 25 * scale;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
      ctx.beginPath();
      ctx.roundRect(barX, barY, barW, barH, 2 * scale);
      ctx.fill();

      ctx.fillStyle = '#38BDF8';
      ctx.beginPath();
      ctx.roundRect(barX, barY, Math.max(4 * scale, (barW * readyPct) / 100), barH, 2 * scale);
      ctx.fill();
    }
    ctx.restore();
  }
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
    gatePassed: false,
    gateProgress: 0,
    trackingState: 'READY_CHECK',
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
      gatePassed: false,
      gateProgress: 0,
      trackingState: 'READY_CHECK',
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
              evalResult,
              videoEl
            );
          }

          if (!evalResult.gatePassed) {
            wasGatePassedRef.current = false;
          } else if (evalResult.trackingOk && !wasGatePassedRef.current) {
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
