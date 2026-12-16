/**
 * Client-Side Reference-Video Biomechanical Calibration Utility
 *
 * Samples frames from a clinician-provided HTML5 `<video>` source (local file or direct MP4/WebM URL)
 * using `@mediapipe/tasks-vision` PoseLandmarker locally in the browser, extracts observed
 * min/max therapeutic joint angles, and returns recommended targetMinDeg / targetMaxDeg / repPeakDeg.
 */

import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision';
import {
  calculateAngle,
  calculateElbowExtensionAngle,
  calculateForwardFlexionAngle,
  getHipOrVerticalFallback,
} from './biomechanicsEngine.js';
import { resolveUpperBodyExerciseConfig } from '../config/upperBodyRehabConfig.js';

const WASM_URLS = [
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision/wasm',
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3/wasm',
  'https://unpkg.com/@mediapipe/tasks-vision@1.2.3/wasm',
];

const POSE_MODEL_URL = '/models/pose_landmarker_lite.task';

let imageLandmarkerPromise = null;

async function getOrCreateImagePoseLandmarker() {
  if (imageLandmarkerPromise) return imageLandmarkerPromise;
  imageLandmarkerPromise = (async () => {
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
        return await PoseLandmarker.createFromOptions(vision, {
          baseOptions: { modelAssetPath: POSE_MODEL_URL, delegate },
          runningMode: 'IMAGE',
          numPoses: 1,
          minPoseDetectionConfidence: 0.45,
          minPosePresenceConfidence: 0.45,
        });
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr || new Error('Failed to initialize PoseLandmarker calibrator.');
  })();

  try {
    return await imageLandmarkerPromise;
  } catch (err) {
    imageLandmarkerPromise = null;
    throw err;
  }
}

function measureJointAngleForCalibrator(lm, jointType, aspectRatio = 1) {
  if (!lm || lm.length < 25) return null;
  const pickBestSide = () => {
    const lVis = ((lm[11]?.visibility ?? 0) + (lm[13]?.visibility ?? 0) + (lm[15]?.visibility ?? 0)) / 3;
    const rVis = ((lm[12]?.visibility ?? 0) + (lm[14]?.visibility ?? 0) + (lm[16]?.visibility ?? 0)) / 3;
    return lVis >= rVis ? 'left' : 'right';
  };
  const side = pickBestSide();
  const sIdx = side === 'left' ? 11 : 12;
  const eIdx = side === 'left' ? 13 : 14;
  const wIdx = side === 'left' ? 15 : 16;
  const hipPt = getHipOrVerticalFallback(lm, side);

  if (jointType === 'elbow_flexion') {
    return calculateElbowExtensionAngle(lm[sIdx], lm[eIdx], lm[wIdx], aspectRatio);
  }
  if (jointType === 'overhead_reach') {
    return calculateAngle(hipPt, lm[sIdx], lm[wIdx], aspectRatio);
  }
  if (jointType === 'shoulder_flexion') {
    return calculateForwardFlexionAngle(hipPt, lm[sIdx], lm[wIdx], aspectRatio);
  }
  if (jointType === 'scapular_retraction') {
    const leftAngle = calculateAngle(getHipOrVerticalFallback(lm, 'left'), lm[11], lm[13], aspectRatio);
    const rightAngle = calculateAngle(getHipOrVerticalFallback(lm, 'right'), lm[12], lm[14], aspectRatio);
    return Math.round(((leftAngle + rightAngle) / 2) * 10) / 10;
  }
  // shoulder_abduction / shoulder_rotation fallback
  return calculateAngle(hipPt, lm[sIdx], lm[eIdx], aspectRatio);
}

function seekVideoFrame(videoEl, timeSec) {
  return new Promise((resolve, reject) => {
    const onSeeked = () => {
      cleanup();
      resolve();
    };
    const onError = () => {
      cleanup();
      reject(new Error('Failed seeking reference video frame.'));
    };
    const cleanup = () => {
      videoEl.removeEventListener('seeked', onSeeked);
      videoEl.removeEventListener('error', onError);
    };
    videoEl.addEventListener('seeked', onSeeked);
    videoEl.addEventListener('error', onError);
    videoEl.currentTime = timeSec;
  });
}

/**
 * Sample frames across a playable reference video (`URL.createObjectURL(file)` or direct `<video>` URL)
 * and derive clinical threshold recommendations using PoseLandmarker.
 */
export async function calibrateFromReferenceVideo({
  videoSource,
  exerciseOrConfig,
  sampleCount = 16,
  onProgress = null,
}) {
  if (!videoSource) {
    throw new Error('Select a local MP4/WebM clinical video or provide a direct video URL.');
  }

  const baseConfig = resolveUpperBodyExerciseConfig(exerciseOrConfig);
  const landmarker = await getOrCreateImagePoseLandmarker();

  const videoEl = document.createElement('video');
  videoEl.crossOrigin = 'anonymous';
  videoEl.muted = true;
  videoEl.playsInline = true;
  videoEl.preload = 'auto';
  videoEl.src = videoSource;

  await new Promise((resolve, reject) => {
    const onReady = () => {
      cleanup();
      resolve();
    };
    const onErr = () => {
      cleanup();
      reject(new Error('Unable to decode video frames in browser (CORS or unsupported stream). Upload an MP4/WebM clip for local frame calibration.'));
    };
    const cleanup = () => {
      videoEl.removeEventListener('loadeddata', onReady);
      videoEl.removeEventListener('error', onErr);
    };
    videoEl.addEventListener('loadeddata', onReady);
    videoEl.addEventListener('error', onErr);
    videoEl.load();
  });

  const duration = Number.isFinite(videoEl.duration) && videoEl.duration > 0.2 ? videoEl.duration : 4;
  const aspectRatio = videoEl.videoWidth > 0 && videoEl.videoHeight > 0
    ? videoEl.videoWidth / videoEl.videoHeight
    : 16 / 9;

  const offscreen = document.createElement('canvas');
  offscreen.width = Math.min(640, videoEl.videoWidth || 640);
  offscreen.height = Math.round(offscreen.width / aspectRatio);
  const ctx = offscreen.getContext('2d');

  const angles = [];
  const totalSteps = Math.max(6, Math.min(30, sampleCount));

  for (let i = 0; i < totalSteps; i++) {
    const t = Math.min(duration - 0.05, Math.max(0.05, (duration * i) / (totalSteps - 1)));
    await seekVideoFrame(videoEl, t);
    if (ctx) {
      ctx.drawImage(videoEl, 0, 0, offscreen.width, offscreen.height);
      const res = landmarker.detect(offscreen);
      const lm = res?.landmarks?.[0];
      if (lm) {
        const angle = measureJointAngleForCalibrator(lm, baseConfig.jointType, aspectRatio);
        if (Number.isFinite(angle)) {
          angles.push(angle);
        }
      }
    }
    if (onProgress) {
      onProgress(Math.round(((i + 1) / totalSteps) * 100));
    }
  }

  videoEl.src = '';

  if (angles.length < 3) {
    throw new Error('Could not detect clear upper-body landmarks across enough frames. Ensure a single demonstrator is visible.');
  }

  const sorted = [...angles].sort((a, b) => a - b);
  const observedMinDeg = Math.round(sorted[Math.floor(sorted.length * 0.08)] ?? sorted[0]);
  const observedMaxDeg = Math.round(sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.92))] ?? sorted[sorted.length - 1]);

  let targetMinDeg;
  let targetMaxDeg;
  let repStartDeg;
  let repPeakDeg;

  if (baseConfig.inverted) {
    // Inverted ROM (e.g., elbow flexion curls down from ~145° toward ~45°)
    targetMinDeg = Math.max(25, Math.min(85, observedMinDeg));
    targetMaxDeg = Math.min(100, Math.max(targetMinDeg + 20, observedMinDeg + 28));
    repStartDeg = Math.min(165, Math.max(105, observedMaxDeg - 14));
    repPeakDeg = targetMaxDeg;
  } else {
    targetMinDeg = Math.max(45, Math.round(observedMaxDeg * 0.78));
    targetMaxDeg = Math.min(180, Math.max(targetMinDeg + 20, observedMaxDeg + 6));
    repStartDeg = Math.max(20, Math.min(targetMinDeg - 18, observedMinDeg + 12));
    repPeakDeg = targetMinDeg;
  }

  return {
    exerciseId: baseConfig.id,
    exerciseName: baseConfig.name,
    jointType: baseConfig.jointType,
    framesAnalyzed: angles.length,
    observedMinDeg,
    observedMaxDeg,
    targetMinDeg,
    targetMaxDeg,
    repStartDeg,
    repPeakDeg,
  };
}
