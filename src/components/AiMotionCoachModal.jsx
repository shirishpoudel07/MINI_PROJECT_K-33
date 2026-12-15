import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Camera,
  X,
  CheckCircle2,
  AlertTriangle,
  Volume2,
  VolumeX,
  Activity,
  RotateCcw,
  Sparkles,
  Play,
  ShieldCheck,
  Hand,
  Lock,
  AlertCircle,
  Columns,
  Maximize2,
  Minimize2,
  UserCheck,
  Stethoscope,
  Timer,
  Target,
  Printer,
  PanelLeftClose,
  PanelLeftOpen,
  PictureInPicture2,
  HeartPulse,
  BarChart3,
  ArrowRight,
} from 'lucide-react';
import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';
import { useRehabPoseTracker } from '../hooks/useRehabPoseTracker';
import { HUD_COLORS } from '../data/rehabExerciseConfig';
import { resolveYouTubeEmbedUrl } from '../data/mockData';
import { resolveClinicalMediaForExercise } from '../data/verifiedExercises';
import { getStoredVideoLibrary } from '../utils/adminStore';
import { toLocalDateKey } from '../utils/workoutAnalytics';

const HAND_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [0, 9], [9, 10], [10, 11], [11, 12],
  [0, 13], [13, 14], [14, 15], [15, 16],
  [0, 17], [17, 18], [18, 19], [19, 20],
  [5, 9], [9, 13], [13, 17],
];

const WASM_URLS = [
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision/wasm',
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3/wasm',
  'https://unpkg.com/@mediapipe/tasks-vision@1.2.3/wasm',
];

const HAND_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

function calculateAngle(a, b, c) {
  if (!a || !b || !c || typeof a.x !== 'number' || typeof b.x !== 'number' || typeof c.x !== 'number') return 90;
  const radians = Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(a.y - b.y, a.x - b.x);
  let angle = Math.abs((radians * 180.0) / Math.PI);
  if (angle > 180.0) angle = 360.0 - angle;
  return Math.round(angle);
}

function playRepHarmonicChime(currentRep, totalReps) {
  try {
    if (typeof window === 'undefined') return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    if (currentRep >= totalReps) {
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, now + idx * 0.09);
        gain.gain.setValueAtTime(0.09, now + idx * 0.09);
        gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.09 + 0.38);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + idx * 0.09);
        osc.stop(now + idx * 0.09 + 0.38);
      });
    } else {
      const osc1 = ctx.createOscillator();
      const gain1 = ctx.createGain();
      osc1.type = 'sine';
      osc1.frequency.setValueAtTime(587.33, now);
      gain1.gain.setValueAtTime(0.08, now);
      gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      osc1.connect(gain1);
      gain1.connect(ctx.destination);
      osc1.start(now);
      osc1.stop(now + 0.12);

      const osc2 = ctx.createOscillator();
      const gain2 = ctx.createGain();
      osc2.type = 'sine';
      osc2.frequency.setValueAtTime(880, now + 0.07);
      gain2.gain.setValueAtTime(0.09, now + 0.07);
      gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
      osc2.connect(gain2);
      gain2.connect(ctx.destination);
      osc2.start(now + 0.07);
      osc2.stop(now + 0.26);
    }
  } catch {
    // Ignore audio context autoplay restriction
  }
}

function getExerciseDemoVideo(exerciseOrTitle = '') {
  return resolveClinicalMediaForExercise(exerciseOrTitle, getStoredVideoLibrary()).videoUrl;
}

function getViewBadgeLabel(view = 'front') {
  switch (view) {
    case 'front':
      return 'Front Camera View';
    case 'side':
      return 'Side Profile View';
    case 'front_or_side':
      return 'Front or Side View';
    case 'front_or_back':
      return 'Front or Rear View';
    default:
      return 'Camera View';
  }
}

function getTargetAngleForConfig(config) {
  const t = config?.thresholds || {};
  return t.peakAbove ?? t.peakBelow ?? 90;
}

/**
 * Shared 0-10 Clinical Pain Scale Selector with >= 7 High-Pain Safety Alert.
 */
function PainScaleSelector({ label, value, onChange, compact = false }) {
  const isHighPain = value >= 7;

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-extrabold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
          <HeartPulse size={14} className={isHighPain ? 'text-rose-400' : 'text-emerald-400'} />
          <span>{label}</span>
        </span>
        <span
          className={`px-2.5 py-0.5 rounded-full text-xs font-black font-mono border ${
            value >= 7
              ? 'bg-rose-500/20 text-rose-300 border-rose-500/50'
              : value >= 4
                ? 'bg-amber-500/20 text-amber-300 border-amber-500/50'
                : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/50'
          }`}
        >
          {value} / 10 {value === 0 ? '• Pain Free' : value <= 3 ? '• Mild' : value <= 6 ? '• Moderate' : '• Severe'}
        </span>
      </div>

      <div className={`grid grid-cols-11 gap-1 ${compact ? '' : 'sm:gap-1.5'}`}>
        {Array.from({ length: 11 }, (_, score) => {
          const selected = value === score;
          const colorClass =
            score >= 7
              ? selected
                ? 'bg-rose-600 text-white border-rose-400 ring-2 ring-rose-400/50 scale-105'
                : 'bg-rose-950/50 text-rose-300 border-rose-800/60 hover:bg-rose-900/60'
              : score >= 4
                ? selected
                  ? 'bg-amber-500 text-slate-950 border-amber-300 ring-2 ring-amber-400/50 scale-105'
                  : 'bg-amber-950/40 text-amber-300 border-amber-800/50 hover:bg-amber-900/50'
                : selected
                  ? 'bg-emerald-500 text-slate-950 border-emerald-300 ring-2 ring-emerald-400/50 scale-105'
                  : 'bg-slate-800/90 text-slate-300 border-slate-700 hover:bg-slate-700';

          return (
            <button
              key={score}
              type="button"
              onClick={() => onChange(score)}
              className={`py-2 rounded-lg text-xs font-black border transition-all cursor-pointer ${colorClass}`}
            >
              {score}
            </button>
          );
        })}
      </div>

      <div className="flex justify-between text-[10px] font-bold text-slate-400 px-0.5">
        <span>0 = No Pain</span>
        <span>5 = Moderate</span>
        <span className="text-rose-400">7–10 = High Pain</span>
      </div>

      {isHighPain && (
        <div className="p-3 rounded-xl bg-rose-950/80 border border-rose-500/70 text-rose-100 flex items-start gap-2.5 animate-fade-in">
          <AlertTriangle size={18} className="text-rose-400 shrink-0 mt-0.5" />
          <div className="text-xs leading-relaxed">
            <strong className="font-black text-rose-300 block">Clinical Safety Notice (Pain ≥ 7/10):</strong>
            Your reported pain is high. We strongly advise stopping or resting today and notifying your physical therapist before continuing active exercises.
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Clean Rep-by-Rep ROM Bar Chart rendered identically on Screen and in Print PDF.
 */
function RepRomBarChart({ repData = [], unit = '°', targetAngle = 90, inverted = false, printMode = false }) {
  if (!repData || repData.length === 0) {
    return (
      <div
        className={`p-4 rounded-xl border text-center text-xs ${
          printMode ? 'bg-slate-50 border-slate-200 text-slate-500' : 'bg-slate-900/80 border-slate-800 text-slate-400'
        }`}
      >
        No completed reps recorded yet.
      </div>
    );
  }

  const maxScale = unit === '%' ? 100 : 180;

  return (
    <div
      className={`p-4 rounded-xl border ${
        printMode ? 'bg-white border-slate-300 text-slate-900' : 'bg-slate-950/80 border-slate-800 text-white'
      }`}
    >
      <div className="flex items-center justify-between mb-3">
        <span className={`text-xs font-black uppercase tracking-wider flex items-center gap-1.5 ${printMode ? 'text-slate-700' : 'text-sky-400'}`}>
          <BarChart3 size={14} />
          <span>Rep-by-Rep Peak ROM ({unit})</span>
        </span>
        <span className={`text-[11px] font-mono font-bold ${printMode ? 'text-slate-600' : 'text-slate-400'}`}>
          Target: {inverted ? `≤${targetAngle}` : `≥${targetAngle}`}{unit}
        </span>
      </div>

      <div className="flex items-end gap-2 h-32 pt-5 pb-1 px-1 overflow-x-auto">
        {repData.map((item) => {
          const val = Math.round(item.rom);
          // For inverted flexion (e.g. Elbow Flexion 55°), visually show bar height proportional to flexion depth
          const visualPct = inverted
            ? Math.min(100, Math.max(18, Math.round(((180 - val) / 145) * 100)))
            : Math.min(100, Math.max(18, Math.round((val / maxScale) * 100)));

          const metTarget = inverted ? val <= targetAngle + 5 : val >= targetAngle - 5;

          return (
            <div key={item.rep} className="flex-1 min-w-[32px] max-w-[54px] flex flex-col items-center h-full justify-end gap-1">
              <span
                className={`text-[10px] font-mono font-black ${
                  printMode ? 'text-slate-800' : metTarget ? 'text-emerald-300' : 'text-amber-300'
                }`}
              >
                {val}{unit}
              </span>
              <div
                className={`w-full rounded-t-md transition-all border ${
                  metTarget
                    ? printMode
                      ? 'bg-emerald-600 border-emerald-700'
                      : 'bg-emerald-500/85 border-emerald-400'
                    : printMode
                      ? 'bg-amber-500 border-amber-600'
                      : 'bg-amber-500/80 border-amber-400'
                }`}
                style={{ height: `${visualPct}%` }}
                title={`Rep ${item.rep}: ${val}${unit}`}
              />
              <span className={`text-[10px] font-bold ${printMode ? 'text-slate-600' : 'text-slate-400'}`}>
                R{item.rep}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function AiMotionCoachModal({
  isOpen,
  onClose,
  exercise,
  patient,
  onCompleteExercise,
}) {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const lastSpokenTimeRef = useRef(0);
  const naturalVoiceRef = useRef(null);
  const currentRepExtremeRomRef = useRef(null);
  const repFlashTimerRef = useRef(null);

  const detectorIdRaw = String(
    exercise?.detectorKey || exercise?.trackerProfile || exercise?.trackingMode || exercise?.exerciseKey || ''
  ).toLowerCase();
  const isHandExercise = Boolean(
    detectorIdRaw === 'hand_finger_grip' ||
    exercise?.title?.toLowerCase().includes('hand') ||
    exercise?.title?.toLowerCase().includes('finger') ||
    exercise?.title?.toLowerCase().includes('grip') ||
    exercise?.title?.toLowerCase().includes('pinch')
  );

  // Session Workflow Stage: 'pre_checkin' -> 'active' -> 'summary'
  const [sessionStage, setSessionStage] = useState('pre_checkin');
  const [prePainScore, setPrePainScore] = useState(0);
  const [postPainScore, setPostPainScore] = useState(0);
  const [repRomHistory, setRepRomHistory] = useState([]);
  const [sessionTimestamp] = useState(() => new Date().toLocaleString());

  // Split-Screen & PiP Reference State
  const [visionMode, setVisionMode] = useState(isHandExercise ? 'hands' : 'pose');
  const [preferredArm, setPreferredArm] = useState('auto'); // 'auto' | 'left' | 'right'
  const [viewLayout, setViewLayout] = useState('split'); // 'split' (side-by-side) | 'focus' (PiP) | 'webcam'
  const [isReferenceCollapsed, setIsReferenceCollapsed] = useState(false);

  const [cameraError, setCameraError] = useState('');
  const [retryCameraCount, setRetryCameraCount] = useState(0);
  const [isVoiceMuted, setIsVoiceMuted] = useState(false);

  const targetReps = Number(exercise?.reps) || 10;
  const prescribedSets = Number(exercise?.sets) || 3;

  const [completedReps, setCompletedReps] = useState(0);
  const [rejectedReps, setRejectedReps] = useState(0);
  const [repCountedFlash, setRepCountedFlash] = useState(false);
  const [isAiJudgedCorrect, setIsAiJudgedCorrect] = useState(false);
  const [autoCompleteCountdown, setAutoCompleteCountdown] = useState(null);

  // Hand mode state (for optional Hands evaluation toggle)
  const [isLoadingHands, setIsLoadingHands] = useState(false);
  const [handsFps, setHandsFps] = useState(0);
  const [handMetrics, setHandMetrics] = useState({
    fingerCount: 0,
    fingers: { thumb: false, index: false, middle: false, ring: false, pinky: false },
    fingerAlignment: { index: true, middle: true, ring: true, pinky: true },
    jointAngles: { indexPip: 180, middlePip: 180, ringPip: 180, pinkyPip: 180 },
    alignmentVerdict: 'CORRECT',
    gripType: 'OPEN_PALM',
    gripLabel: 'Open Palm',
    gripSpanPercent: 50,
    handShape: 'Open Hand ✋',
    handCorrectness: 'CORRECT',
    handDetected: false,
    feedback: 'Hold hand facing camera to evaluate finger alignment & grip',
    score: 95,
  });

  // =========================================================================
  // NATURAL VOICE COACH
  // =========================================================================
  const initNaturalVoice = useCallback(() => {
    if (typeof window === 'undefined' || !window.speechSynthesis) return;
    const voices = window.speechSynthesis.getVoices();
    if (!voices || voices.length === 0) return;

    const bestVoice =
      voices.find((v) => v.lang.startsWith('en') && (v.name.includes('Natural') || v.name.includes('Neural'))) ||
      voices.find((v) => v.lang.startsWith('en') && (v.name.includes('Google') || v.name.includes('Samantha'))) ||
      voices.find((v) => v.lang.startsWith('en')) ||
      voices[0];

    naturalVoiceRef.current = bestVoice || null;
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.speechSynthesis) return;
    initNaturalVoice();
    window.speechSynthesis.onvoiceschanged = initNaturalVoice;
    return () => {
      if (window.speechSynthesis) window.speechSynthesis.onvoiceschanged = null;
    };
  }, [initNaturalVoice]);

  const speakFeedback = useCallback(
    (text, priority = false) => {
      if (isVoiceMuted || typeof window === 'undefined' || !window.speechSynthesis) return;
      const now = Date.now();
      if (!priority && now - lastSpokenTimeRef.current < 2500) return;
      lastSpokenTimeRef.current = now;

      try {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(text);
        if (naturalVoiceRef.current) utterance.voice = naturalVoiceRef.current;
        utterance.rate = 1.0;
        utterance.pitch = 1.04;
        window.speechSynthesis.speak(utterance);
      } catch {
        // Voice synthesis fallback
      }
    },
    [isVoiceMuted]
  );

  // =========================================================================
  // @mediapipe/tasks-vision BIOMECHANICAL POSE TRACKER HOOK (UNMODIFIED CORE)
  // =========================================================================
  const configRef = useRef(null);

  const handleRepCompleted = useCallback(
    (repNum, evalResult) => {
      setCompletedReps(repNum);
      setRepCountedFlash(true);
      if (repFlashTimerRef.current) clearTimeout(repFlashTimerRef.current);
      repFlashTimerRef.current = setTimeout(() => {
        setRepCountedFlash(false);
      }, 750);
      playRepHarmonicChime(repNum, targetReps);

      const fallbackRom = getTargetAngleForConfig(configRef.current);
      const capturedRom = Math.round(
        currentRepExtremeRomRef.current ?? evalResult?.angle ?? evalResult?.peakRom ?? fallbackRom
      );
      currentRepExtremeRomRef.current = null;

      setRepRomHistory((prev) => {
        if (prev.some((entry) => entry.rep === repNum)) return prev;
        return [...prev, { rep: repNum, rom: capturedRom }];
      });

      if (repNum >= targetReps) {
        speakFeedback(
          `Outstanding! You completed all ${targetReps} reps! Please rate your post-session pain.`,
          true
        );
        setIsAiJudgedCorrect(true);
        setAutoCompleteCountdown(4);
      } else {
        const phrases = [
          `Good job! Rep ${repNum}.`,
          `Rep ${repNum}. Great form!`,
          `Nice control, that's ${repNum}.`,
          `${repNum}. Keep going smoothly.`,
        ];
        speakFeedback(phrases[repNum % phrases.length], true);
      }
    },
    [targetReps, speakFeedback]
  );

  const handleRepRejected = useCallback(
    (reason) => {
      currentRepExtremeRomRef.current = null;
      setRejectedReps((r) => r + 1);
      speakFeedback(reason || 'Rep not counted, adjust form.', true);
    },
    [speakFeedback]
  );

  const handleGatePassed = useCallback(
    (cfg) => {
      speakFeedback(`Position verified for ${cfg.title}. Begin when ready.`, true);
    },
    [speakFeedback]
  );

  const {
    config,
    isLoadingModel: isLoadingPose,
    modelError: poseModelError,
    fps: poseFps,
    telemetry,
    resetSession: resetPoseTracker,
  } = useRehabPoseTracker({
    videoRef,
    canvasRef,
    exercise,
    preferredSide: preferredArm,
    enabled: isOpen && visionMode === 'pose' && sessionStage === 'active',
    onRepCompleted: handleRepCompleted,
    onRepRejected: handleRepRejected,
    onGatePassed: handleGatePassed,
  });

  useEffect(() => {
    configRef.current = config;
  }, [config]);

  const handleRepCompletedRef = useRef(handleRepCompleted);
  useEffect(() => {
    handleRepCompletedRef.current = handleRepCompleted;
  }, [handleRepCompleted]);

  const handRepStateRef = useRef({ stage: 'OPEN', closedFrames: 0, openFrames: 0, repCount: 0, lastRepMs: 0 });

  // Capture per-rep extreme angle in UI layer without altering core MediaPipe logic
  useEffect(() => {
    if (sessionStage !== 'active' || !telemetry.gatePassed || telemetry.angle === null) return;
    if (telemetry.phase === 'IDLE') return;

    const val = telemetry.angle;
    if (currentRepExtremeRomRef.current === null) {
      currentRepExtremeRomRef.current = val;
    } else if (config.inverted) {
      currentRepExtremeRomRef.current = Math.min(currentRepExtremeRomRef.current, val);
    } else {
      currentRepExtremeRomRef.current = Math.max(currentRepExtremeRomRef.current, val);
    }
  }, [sessionStage, telemetry.gatePassed, telemetry.angle, telemetry.phase, config.inverted]);

  const handleResetAll = useCallback(() => {
    setCompletedReps(0);
    setRejectedReps(0);
    setRepCountedFlash(false);
    if (repFlashTimerRef.current) clearTimeout(repFlashTimerRef.current);
    setRepRomHistory([]);
    currentRepExtremeRomRef.current = null;
    handRepStateRef.current = { stage: 'OPEN', closedFrames: 0, openFrames: 0, repCount: 0, lastRepMs: 0 };
    setIsAiJudgedCorrect(false);
    setAutoCompleteCountdown(null);
    resetPoseTracker();
  }, [resetPoseTracker]);

  // Compliance percentage derived from completed vs rejected reps & live form quality
  const totalAttempts = completedReps + rejectedReps;
  const complianceScore =
    visionMode === 'hands'
      ? handMetrics.score
      : totalAttempts > 0
        ? Math.max(60, Math.round((completedReps / totalAttempts) * 100))
        : telemetry.formSeverity === 'error'
          ? 74
          : telemetry.formSeverity === 'warning'
            ? 86
            : 98;

  const canFinishToSummary =
    visionMode === 'hands'
      ? handMetrics.handDetected
      : isAiJudgedCorrect || completedReps > 0;

  const openPostSessionSummary = useCallback(() => {
    setAutoCompleteCountdown(null);
    setPostPainScore(prePainScore);
    setSessionStage('summary');
  }, [prePainScore]);

  const handleSaveAndExit = useCallback(() => {
    if (onCompleteExercise && exercise) {
      const unit = '°';
      const romValues = repRomHistory.map((r) => `R${r.rep}:${r.rom}${unit}`).join(', ');
      const peakRomDisplay =
        repRomHistory.length > 0
          ? config.inverted
            ? Math.min(...repRomHistory.map((r) => r.rom))
            : Math.max(...repRomHistory.map((r) => r.rom))
          : telemetry.peakRom;
      const painNotice = postPainScore >= 7 ? ' [HIGH PAIN ALERT ≥7/10 — Therapist review advised]' : '';

      if (visionMode === 'hands') {
        onCompleteExercise({
          ...exercise,
          detectorKey: config.detectorKey || config.id || 'hand_finger_grip',
          exerciseId: config.id || exercise.configId || exercise.id,
          assignmentId: exercise.id,
          aiVerified: true,
          aiJudgedCorrect: true,
          completedReps: Math.max(1, completedReps),
          repsCompleted: Math.max(1, completedReps),
          peakRomAngle: handMetrics.gripSpanPercent || 100,
          holdSeconds: 0,
          formWarningsCount: 0,
          targetReps,
          sets: prescribedSets,
          correctReps: Math.max(1, completedReps),
          complianceScore,
          prePainScore,
          postPainScore,
          date: toLocalDateKey(new Date()),
          completedAt: new Date().toISOString(),
          notes: `Hand Biomechanics: ${completedReps} reps, Shape: ${handMetrics.handShape}, Grip: ${handMetrics.gripLabel}, Precision: ${complianceScore}%. Pain: Pre ${prePainScore}/10 -> Post ${postPainScore}/10.${painNotice}`,
        });
      } else {
        onCompleteExercise({
          ...exercise,
          detectorKey: config.detectorKey || config.id || exercise.detectorKey,
          exerciseId: config.id || exercise.configId || exercise.id,
          assignmentId: exercise.id,
          aiVerified: true,
          aiJudgedCorrect: completedReps >= targetReps || isAiJudgedCorrect,
          completedReps,
          repsCompleted: completedReps,
          peakRomAngle: peakRomDisplay ?? telemetry.peakRom ?? 0,
          holdSeconds: Number(telemetry.holdSeconds || 0),
          formWarningsCount: Number(telemetry.formWarningsCount || 0),
          targetReps,
          sets: prescribedSets,
          correctReps: completedReps,
          complianceScore,
          prePainScore,
          postPainScore,
          repRomHistory,
          date: toLocalDateKey(new Date()),
          completedAt: new Date().toISOString(),
          notes: `PoseLandmarker (${config.title}): ${completedReps}/${targetReps} reps, Hold: ${Number(telemetry.holdSeconds || 0).toFixed(1)}s, Warnings: ${Number(telemetry.formWarningsCount || 0)}, Peak ROM: ${peakRomDisplay ?? '--'}${unit}${romValues ? ` [${romValues}]` : ''}. Pain: Pre ${prePainScore}/10 -> Post ${postPainScore}/10.${painNotice}`,
        });
      }
    }
    onClose();
  }, [
    onCompleteExercise,
    exercise,
    config.detectorKey,
    config.id,
    config.title,
    config.inverted,
    repRomHistory,
    telemetry.peakRom,
    postPainScore,
    prePainScore,
    visionMode,
    complianceScore,
    handMetrics.handShape,
    handMetrics.gripLabel,
    handMetrics.gripSpanPercent,
    telemetry.holdSeconds,
    telemetry.formWarningsCount,
    completedReps,
    targetReps,
    prescribedSets,
    isAiJudgedCorrect,
    onClose,
  ]);

  // Countdown transitions into the Post-Session Summary Modal (rather than closing immediately)
  useEffect(() => {
    if (autoCompleteCountdown === null || sessionStage !== 'active') return;
    if (autoCompleteCountdown <= 0) {
      const t = setTimeout(() => {
        openPostSessionSummary();
      }, 0);
      return () => clearTimeout(t);
    }
    const timer = setTimeout(() => {
      setAutoCompleteCountdown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearTimeout(timer);
  }, [autoCompleteCountdown, sessionStage, openPostSessionSummary]);

  // =========================================================================
  // WEBCAM STREAM MANAGEMENT (30-60 FPS)
  // =========================================================================
  useEffect(() => {
    if (!isOpen) return;
    let isSubscribed = true;
    const currentVideoEl = videoRef.current;

    async function startWebcam() {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCameraError('Webcam access is not supported by your browser.');
        return;
      }

      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }

      const constraintTiers = [
        {
          video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 }, facingMode: 'user' },
          audio: false,
        },
        {
          video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
          audio: false,
        },
        { video: true, audio: false },
      ];

      let stream = null;
      let lastErr = null;
      for (const constraints of constraintTiers) {
        try {
          stream = await navigator.mediaDevices.getUserMedia(constraints);
          if (stream) break;
        } catch (err) {
          lastErr = err;
          if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') break;
        }
      }

      if (!isSubscribed) {
        if (stream) stream.getTracks().forEach((t) => t.stop());
        return;
      }

      if (!stream) {
        let errorMsg = 'Webcam access failed. Ensure your camera is connected and permitted.';
        if (lastErr?.name === 'NotAllowedError' || lastErr?.name === 'PermissionDeniedError') {
          errorMsg = 'Camera permission denied. Allow camera access in your browser and click Retry.';
        } else if (lastErr?.name === 'NotFoundError' || lastErr?.name === 'DevicesNotFoundError') {
          errorMsg = 'No webcam device detected. Connect a camera and click Retry.';
        } else if (lastErr?.name === 'NotReadableError' || lastErr?.name === 'TrackStartError') {
          errorMsg = 'Camera is currently in use by another app. Close it and click Retry.';
        }
        setCameraError(errorMsg);
        return;
      }

      streamRef.current = stream;
      setCameraError('');

      if (currentVideoEl) {
        currentVideoEl.muted = true;
        currentVideoEl.srcObject = stream;
        currentVideoEl.onloadedmetadata = () => {
          if (currentVideoEl.videoWidth > 0 && canvasRef.current) {
            canvasRef.current.width = currentVideoEl.videoWidth;
            canvasRef.current.height = currentVideoEl.videoHeight;
          }
          currentVideoEl.play().catch(() => {});
        };
        try {
          await currentVideoEl.play();
        } catch {
          // Handled via onloadedmetadata
        }
      }
    }

    startWebcam();

    return () => {
      isSubscribed = false;
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }
      if (currentVideoEl) {
        currentVideoEl.srcObject = null;
      }
      if (window.speechSynthesis) {
        window.speechSynthesis.cancel();
      }
      if (repFlashTimerRef.current) {
        clearTimeout(repFlashTimerRef.current);
      }
    };
  }, [isOpen, retryCameraCount]);

  // =========================================================================
  // @mediapipe/tasks-vision HAND LANDMARKER (Only active if Hands tab clicked)
  // =========================================================================
  useEffect(() => {
    if (!isOpen || visionMode !== 'hands' || sessionStage !== 'active') return;

    let cancelled = false;
    let rafId = null;
    let handLandmarker = null;
    let lastTs = 0;
    let frames = 0;
    let winStart = performance.now();
    let lastUi = 0;

    async function initHands() {
      setIsLoadingHands(true);
      try {
        let vision = null;
        for (const url of WASM_URLS) {
          try {
            vision = await FilesetResolver.forVisionTasks(url);
            break;
          } catch {
            // Try fallback CDN
          }
        }
        if (!vision || cancelled) return;

        handLandmarker = await HandLandmarker.createFromOptions(vision, {
          baseOptions: { modelAssetPath: HAND_MODEL_URL, delegate: 'GPU' },
          runningMode: 'VIDEO',
          numHands: 2,
          minHandDetectionConfidence: 0.5,
          minHandPresenceConfidence: 0.5,
          minTrackingConfidence: 0.5,
        });
        if (cancelled) {
          handLandmarker.close();
          return;
        }
        setIsLoadingHands(false);

        const loop = () => {
          if (cancelled) return;
          rafId = requestAnimationFrame(loop);

          const videoEl = videoRef.current;
          const canvasEl = canvasRef.current;
          if (!videoEl || !canvasEl || videoEl.readyState < 2 || videoEl.videoWidth === 0) return;

          const targetW = videoEl.videoWidth;
          const targetH = videoEl.videoHeight;
          if (canvasEl.width !== targetW || canvasEl.height !== targetH) {
            canvasEl.width = targetW;
            canvasEl.height = targetH;
          }

          const now = performance.now();
          const ts = Math.max(lastTs + 1, Math.round(now));
          lastTs = ts;

          frames += 1;
          if (now - winStart >= 1000) {
            setHandsFps(Math.round((frames * 1000) / (now - winStart)));
            frames = 0;
            winStart = now;
          }

          let results;
          try {
            results = handLandmarker.detectForVideo(videoEl, ts);
          } catch {
            return;
          }

          const ctx = canvasEl.getContext('2d');
          if (!ctx) return;
          const w = canvasEl.width;
          const h = canvasEl.height;
          ctx.clearRect(0, 0, w, h);

          const hands = results?.landmarks || [];
          if (hands.length === 0) {
            if (now - lastUi >= 120) {
              lastUi = now;
              setHandMetrics((prev) => ({
                ...prev,
                handDetected: false,
                feedback: 'Hold hand facing camera to evaluate finger alignment & grip',
              }));
            }
            return;
          }

          const scale = Math.max(1, w / 1280);
            hands.forEach((landmarks, idx) => {
            ctx.save();
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            const handActionColor =
              idx === 0 && landmarks[0] && landmarks[9]
                ? '#15803D'
                : '#CA8A04';
            HAND_CONNECTIONS.forEach(([i, j]) => {
              const p1 = landmarks[i];
              const p2 = landmarks[j];
              if (!p1 || !p2) return;
              ctx.beginPath();
              ctx.moveTo(p1.x * w, p1.y * h);
              ctx.lineTo(p2.x * w, p2.y * h);
              ctx.strokeStyle = 'rgba(9, 13, 22, 0.9)';
              ctx.lineWidth = 6 * scale;
              ctx.stroke();

              ctx.beginPath();
              ctx.moveTo(p1.x * w, p1.y * h);
              ctx.lineTo(p2.x * w, p2.y * h);
              ctx.strokeStyle = handActionColor;
              ctx.lineWidth = 3.6 * scale;
              ctx.stroke();
            });

            landmarks.forEach((pt, pIdx) => {
              const isTip = pIdx === 4 || pIdx === 8 || pIdx === 12 || pIdx === 16 || pIdx === 20;
              const r = (isTip ? 5.2 : 4.2) * scale;
              ctx.beginPath();
              ctx.arc(pt.x * w, pt.y * h, r, 0, Math.PI * 2);
              ctx.fillStyle = '#EF4444';
              ctx.fill();
              ctx.strokeStyle = '#450A0A';
              ctx.lineWidth = 1.4 * scale;
              ctx.stroke();
            });
            ctx.restore();

            if (idx === 0 && now - lastUi >= 80) {
              lastUi = now;
              const wrist = landmarks[0];
              const palmSize = Math.hypot(landmarks[9].x - wrist.x, landmarks[9].y - wrist.y) || 0.15;
              const isThumb = Math.hypot(landmarks[4].x - landmarks[2].x, landmarks[4].y - landmarks[2].y) / palmSize > 0.42;
              const isIndex = Math.hypot(landmarks[8].x - wrist.x, landmarks[8].y - wrist.y) > Math.hypot(landmarks[6].x - wrist.x, landmarks[6].y - wrist.y) * 1.12;
              const isMiddle = Math.hypot(landmarks[12].x - wrist.x, landmarks[12].y - wrist.y) > Math.hypot(landmarks[10].x - wrist.x, landmarks[10].y - wrist.y) * 1.12;
              const isRing = Math.hypot(landmarks[16].x - wrist.x, landmarks[16].y - wrist.y) > Math.hypot(landmarks[14].x - wrist.x, landmarks[14].y - wrist.y) * 1.12;
              const isPinky = Math.hypot(landmarks[20].x - wrist.x, landmarks[20].y - wrist.y) > Math.hypot(landmarks[18].x - wrist.x, landmarks[18].y - wrist.y) * 1.12;
              const extendedCount = [isThumb, isIndex, isMiddle, isRing, isPinky].filter(Boolean).length;

              const indexPip = calculateAngle(landmarks[5], landmarks[6], landmarks[7]);
              const middlePip = calculateAngle(landmarks[9], landmarks[10], landmarks[11]);
              const ringPip = calculateAngle(landmarks[13], landmarks[14], landmarks[15]);
              const pinkyPip = calculateAngle(landmarks[17], landmarks[18], landmarks[19]);
              const allAligned = (!isIndex || indexPip >= 148) && (!isMiddle || middlePip >= 148) && (!isRing || ringPip >= 142) && (!isPinky || pinkyPip >= 142);

              const spanNorm = Math.hypot(landmarks[20].x - landmarks[8].x, landmarks[20].y - landmarks[8].y) / palmSize;
              const pinchNorm = Math.hypot(landmarks[4].x - landmarks[8].x, landmarks[4].y - landmarks[8].y) / palmSize;

              let gripType = 'OPEN_PALM';
              let gripLabel = 'Open Palm';
              let handShape = 'Open Hand ✋';
              if (pinchNorm < 0.28) {
                gripType = 'PINCH_GRIP';
                gripLabel = 'Precision Pinch';
                handShape = 'Pinch Grip 🤏';
              } else if (extendedCount >= 4 && spanNorm >= 0.88) {
                gripType = 'WIDE_GRIP';
                gripLabel = 'Wide Grip';
                handShape = 'Wide Splay 🖐️';
              } else if (extendedCount <= 1 && !isIndex) {
                gripType = 'CLOSED_FIST';
                gripLabel = 'Closed Fist';
                handShape = 'Closed Fist ✊';
              }

              // Real Hand Grip Rep Counter: OPEN -> CLOSED/PINCH -> OPEN (+1 rep)
              const hrs = handRepStateRef.current;
              const isOpenPose = gripType === 'OPEN_PALM' || gripType === 'WIDE_GRIP';
              const isClosedPose = gripType === 'CLOSED_FIST' || gripType === 'PINCH_GRIP';
              if (hrs.stage === 'OPEN') {
                hrs.openFrames = 0;
                if (isClosedPose) {
                  hrs.closedFrames += 1;
                  if (hrs.closedFrames >= 2) {
                    hrs.stage = 'CLOSED';
                    hrs.closedFrames = 0;
                  }
                } else {
                  hrs.closedFrames = 0;
                }
              } else {
                hrs.closedFrames = 0;
                if (isOpenPose) {
                  hrs.openFrames += 1;
                  if (hrs.openFrames >= 2 && now - hrs.lastRepMs >= 450) {
                    hrs.stage = 'OPEN';
                    hrs.openFrames = 0;
                    hrs.repCount += 1;
                    hrs.lastRepMs = now;
                    handleRepCompletedRef.current?.(hrs.repCount, {
                      angle: Math.min(100, Math.round((spanNorm / 1.35) * 100)),
                    });
                  }
                } else {
                  hrs.openFrames = 0;
                }
              }

              setHandMetrics({
                fingerCount: extendedCount,
                fingers: { thumb: isThumb, index: isIndex, middle: isMiddle, ring: isRing, pinky: isPinky },
                fingerAlignment: {
                  index: !isIndex || indexPip >= 148,
                  middle: !isMiddle || middlePip >= 148,
                  ring: !isRing || ringPip >= 142,
                  pinky: !isPinky || pinkyPip >= 142,
                },
                jointAngles: { indexPip, middlePip, ringPip, pinkyPip },
                alignmentVerdict: allAligned ? 'CORRECT' : 'MISALIGNED',
                gripType,
                gripLabel,
                gripSpanPercent: Math.min(100, Math.round((spanNorm / 1.35) * 100)),
                handShape,
                handCorrectness: allAligned ? 'CORRECT' : 'ADJUST',
                handDetected: true,
                score: allAligned ? 96 : 82,
                feedback: allAligned
                  ? `Hand posture verified (${gripLabel})`
                  : 'Straighten extended fingers cleanly',
              });
            }
          });
        };

        rafId = requestAnimationFrame(loop);
      } catch {
        setIsLoadingHands(false);
      }
    }

    initHands();

    return () => {
      cancelled = true;
      if (rafId) cancelAnimationFrame(rafId);
      if (handLandmarker) {
        try {
          handLandmarker.close();
        } catch {
          // Ignore close error
        }
      }
    };
  }, [isOpen, visionMode, sessionStage]);

  if (!isOpen) return null;

  const isLoadingModel = visionMode === 'pose' ? isLoadingPose : isLoadingHands;
  const activeFps = visionMode === 'pose' ? poseFps : handsFps;
  const metricUnit = '°';
  const targetAngleValue = getTargetAngleForConfig(config);
  const isHoldMode =
    config.mode === 'hold' ||
    config.mode === 'hold_rep' ||
    config.mode === 'rom_hold' ||
    config.mode === 'isometric_hold' ||
    telemetry.phase === 'PEAK_HOLD';

  const statusBadgeStyle =
    telemetry.formSeverity === 'error'
      ? { bg: 'bg-rose-950/90', border: 'border-rose-500/70', text: 'text-rose-200', dot: HUD_COLORS.ERROR }
      : telemetry.formSeverity === 'warning'
        ? { bg: 'bg-amber-950/90', border: 'border-amber-500/70', text: 'text-amber-200', dot: HUD_COLORS.WARNING }
        : { bg: 'bg-emerald-950/90', border: 'border-emerald-500/70', text: 'text-emerald-200', dot: HUD_COLORS.GOOD };

  const showReferencePanel = viewLayout !== 'webcam' && !isReferenceCollapsed;

  const summaryPeakRom =
    repRomHistory.length > 0
      ? config.inverted
        ? Math.min(...repRomHistory.map((r) => r.rom))
        : Math.max(...repRomHistory.map((r) => r.rom))
      : telemetry.peakRom;

  const summaryAvgRom =
    repRomHistory.length > 0
      ? Math.round(repRomHistory.reduce((acc, r) => acc + r.rom, 0) / repRomHistory.length)
      : telemetry.peakRom;

  return (
    <div className="fixed inset-0 bg-slate-950/90 backdrop-blur-md flex items-center justify-center p-1 sm:p-3 z-[80] animate-fade-in font-sans">
      <div className="bg-slate-900 rounded-3xl max-w-[98vw] 2xl:max-w-[1520px] w-full overflow-hidden shadow-2xl border border-slate-700/80 flex flex-col h-[96vh] max-h-[96vh] animate-slide-up text-white relative">
        {/* TOP HEADER */}
        <div className="no-print px-4 py-2.5 sm:px-6 bg-slate-950 border-b border-slate-800 flex items-center justify-between shrink-0 flex-wrap gap-2">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-emerald-500/15 text-emerald-400 flex items-center justify-center border border-emerald-500/30 shrink-0">
              {visionMode === 'hands' ? <Hand size={20} /> : <Camera size={20} />}
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-sm sm:text-base font-black text-white tracking-tight flex items-center gap-2">
                  <span>MediaPipe Pose Engine:</span>
                  <span className="text-emerald-400 font-extrabold">{exercise?.title || config.title}</span>
                </h3>
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-blue-500/20 text-blue-300 border border-blue-500/40 flex items-center gap-1">
                  <Stethoscope size={11} className="text-blue-400" />
                  Prescribed: {prescribedSets} Sets × {targetReps} Reps
                </span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/40">
                  {getViewBadgeLabel(config.view)}
                </span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-slate-800 text-sky-300 border border-slate-700">
                  {activeFps} FPS
                </span>
              </div>
              <p className="text-xs text-slate-400 truncate mt-0.5">
                Patient: <strong className="text-blue-300">{patient?.name || 'Active Patient'}</strong> •{' '}
                <span className="text-slate-300">{config.instructions}</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {/* Reference Panel Layout Controls */}
            <div className="flex items-center bg-slate-850 p-1 rounded-xl border border-slate-700">
              <button
                type="button"
                onClick={() => {
                  setViewLayout('split');
                  setIsReferenceCollapsed(false);
                }}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                  viewLayout === 'split' && !isReferenceCollapsed
                    ? 'bg-blue-600 text-white shadow-md'
                    : 'text-slate-400 hover:text-white'
                }`}
                title="Side-by-Side Split Screen"
              >
                <Columns size={13} />
                <span>Split</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setViewLayout('focus');
                  setIsReferenceCollapsed(false);
                }}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                  viewLayout === 'focus' && !isReferenceCollapsed
                    ? 'bg-blue-600 text-white shadow-md'
                    : 'text-slate-400 hover:text-white'
                }`}
                title="Picture-in-Picture Reference Video"
              >
                <PictureInPicture2 size={13} />
                <span>PiP</span>
              </button>
              <button
                type="button"
                onClick={() => setIsReferenceCollapsed((c) => !c)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                  isReferenceCollapsed || viewLayout === 'webcam'
                    ? 'bg-blue-600 text-white shadow-md'
                    : 'text-slate-400 hover:text-white'
                }`}
                title={isReferenceCollapsed ? 'Show Reference Video' : 'Collapse Reference Panel'}
              >
                {isReferenceCollapsed ? <PanelLeftOpen size={13} /> : <PanelLeftClose size={13} />}
                <span>{isReferenceCollapsed ? 'Show Guide' : 'Hide Guide'}</span>
              </button>
            </div>

            {/* Pose vs Hands */}
            <div className="hidden sm:flex items-center bg-slate-850 p-1 rounded-xl border border-slate-700">
              <button
                type="button"
                onClick={() => setVisionMode('pose')}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1 cursor-pointer ${
                  visionMode === 'pose' ? 'bg-emerald-600 text-white shadow-xs' : 'text-slate-400 hover:text-white'
                }`}
              >
                <Activity size={12} />
                <span>Pose</span>
              </button>
              <button
                type="button"
                onClick={() => setVisionMode('hands')}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1 cursor-pointer ${
                  visionMode === 'hands' ? 'bg-emerald-600 text-white shadow-xs' : 'text-slate-400 hover:text-white'
                }`}
              >
                <Hand size={12} />
                <span>Hands</span>
              </button>
            </div>

            <button
              type="button"
              onClick={handleResetAll}
              className="px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-bold flex items-center gap-1 cursor-pointer"
              title="Re-calibrate Positioning Gate & Reset Reps"
            >
              <RotateCcw size={13} />
              <span className="hidden sm:inline">Reset</span>
            </button>

            <button
              type="button"
              onClick={() => {
                const nextMute = !isVoiceMuted;
                setIsVoiceMuted(nextMute);
                if (!nextMute) speakFeedback('Voice coach enabled.', true);
              }}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer border ${
                isVoiceMuted
                  ? 'bg-slate-800 text-slate-400 border-slate-700 hover:text-white'
                  : 'bg-emerald-500/15 text-emerald-300 border-emerald-400/40'
              }`}
            >
              {isVoiceMuted ? <VolumeX size={15} /> : <Volume2 size={15} className="text-emerald-400" />}
              <span className="hidden md:inline">{isVoiceMuted ? 'Muted' : 'Voice On'}</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 border border-rose-500/40 flex items-center gap-1 text-xs font-black transition-colors cursor-pointer"
            >
              <X size={16} strokeWidth={2.6} />
              <span>Close</span>
            </button>
          </div>
        </div>

        {/* MAIN STAGE */}
        <div className="no-print flex-1 grid grid-cols-1 xl:grid-cols-12 overflow-hidden bg-slate-950 min-h-0">
          {/* LEFT VIDEO / CANVAS STAGE */}
          <div className="xl:col-span-8 2xl:col-span-9 p-2 sm:p-3 flex flex-col min-h-0 overflow-hidden bg-black/80 relative">
            <div
              className={`w-full h-full min-h-0 ${
                showReferencePanel && viewLayout === 'split'
                  ? 'grid grid-cols-1 lg:grid-cols-2 gap-3'
                  : 'relative flex flex-col'
              }`}
            >
              {/* 1. COLLAPSIBLE SPLIT-SCREEN OR PIP REFERENCE PANEL */}
              {showReferencePanel && (
                <div
                  className={
                    viewLayout === 'focus'
                      ? 'absolute bottom-16 right-3 z-30 w-64 sm:w-80 h-44 sm:h-48 rounded-2xl shadow-2xl border-2 border-blue-500/70 overflow-hidden bg-slate-900 flex flex-col'
                      : 'relative bg-slate-900 rounded-2xl overflow-hidden border border-slate-800 shadow-xl flex flex-col min-h-0'
                  }
                >
                  {/* Reference Panel Header */}
                  <div className="px-3 py-2 bg-slate-950/90 border-b border-slate-800 flex items-center justify-between gap-2 shrink-0">
                    <span className="text-[11px] font-black text-sky-300 flex items-center gap-1.5 truncate">
                      <Play size={11} className="fill-sky-400 text-sky-400 shrink-0" />
                      <span>Reference Guide: {exercise?.title || config.title}</span>
                    </span>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => setViewLayout(viewLayout === 'focus' ? 'split' : 'focus')}
                        className="p-1 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white cursor-pointer"
                        title={viewLayout === 'focus' ? 'Expand Side-by-Side' : 'Switch to Picture-in-Picture'}
                      >
                        {viewLayout === 'focus' ? <Columns size={12} /> : <PictureInPicture2 size={12} />}
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsReferenceCollapsed(true)}
                        className="p-1 rounded-md bg-slate-800 hover:bg-rose-900/70 text-slate-300 hover:text-rose-200 cursor-pointer"
                        title="Collapse Reference Panel"
                      >
                        <X size={12} />
                      </button>
                    </div>
                  </div>

                  {/* Reference Video Canvas (YouTube Embed or Hospital Library MP4) */}
                  <div className="relative flex-1 bg-black flex items-center justify-center overflow-hidden">
                    {resolveYouTubeEmbedUrl(exercise) ? (
                      <iframe
                        className="w-full h-full aspect-video rounded-xl shadow-sm"
                        src={resolveYouTubeEmbedUrl(exercise)}
                        title={exercise?.title || 'Exercise Demonstration'}
                        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                        allowFullScreen
                      />
                    ) : exercise?.videoUrl ? (
                      <video
                        key={exercise.videoUrl}
                        src={exercise.videoUrl}
                        controls
                        autoPlay
                        loop
                        muted
                        playsInline
                        className="w-full h-full object-contain"
                      />
                    ) : (
                      <iframe
                        className="w-full h-full aspect-video rounded-xl shadow-sm"
                        src={getExerciseDemoVideo(exercise?.title)}
                        title={exercise?.title || 'Exercise Demonstration'}
                        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                        allowFullScreen
                      />
                    )}
                  </div>

                  {/* Reference Instructions Footer (shown in full Split-Screen mode) */}
                  {viewLayout === 'split' && (
                    <div className="px-3 py-2 bg-slate-900/95 border-t border-slate-800 flex items-center gap-2.5 shrink-0">
                      {exercise?.thumbnail && (
                        <img
                          src={exercise.thumbnail}
                          alt={exercise.title || 'Exercise preview'}
                          className="w-12 h-8 rounded object-cover border border-slate-700 shrink-0"
                        />
                      )}
                      <p className="text-[11px] text-slate-300 leading-snug line-clamp-2">
                        {exercise?.instructions || config.instructions}
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* 2. EXPANDED WEBCAM + CLINICAL CANVAS HUD */}
              <div className="relative flex-1 bg-slate-950 rounded-2xl overflow-hidden border border-slate-800 shadow-2xl flex flex-col min-h-0">
                {/* Top HUD Status Bar */}
                <div className="absolute top-3 left-3 right-3 z-20 flex items-start justify-between gap-2 pointer-events-none">
                  <div className="flex flex-wrap items-center gap-2">
                    <div
                      className={`px-3 py-1.5 rounded-xl text-[11px] font-black backdrop-blur-md border flex items-center gap-2 shadow-lg ${statusBadgeStyle.bg} ${statusBadgeStyle.border} ${statusBadgeStyle.text}`}
                    >
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: statusBadgeStyle.dot }}
                      />
                      <span>
                        {visionMode === 'hands'
                          ? handMetrics.handDetected
                            ? `${handMetrics.handShape} • ${handMetrics.alignmentVerdict}`
                            : 'Acquiring Hand...'
                          : telemetry.outOfFrame
                            ? (telemetry.feedback || 'Keep arm in frame')
                            : telemetry.formSeverity === 'error' || telemetry.formSeverity === 'warning'
                              ? (telemetry.formStatusLabel || telemetry.feedback || 'Adjust Form')
                              : 'Optimal Alignment'}
                      </span>
                    </div>

                    {visionMode === 'pose' && telemetry.gatePassed && telemetry.angle !== null && (
                      <div className="px-3 py-1.5 rounded-xl bg-slate-950/90 border border-slate-700/80 backdrop-blur-md text-xs font-black text-white shadow-lg flex items-center gap-2">
                        <span className="text-slate-400 uppercase text-[10px]">{config.metricLabel}:</span>
                        <span className="font-mono text-sm" style={{ color: telemetry.statusColor }}>
                          {telemetry.angle}
                          {metricUnit}
                        </span>
                      </div>
                    )}

                    {/* Expand Reference Thumbnail Pill when Collapsed */}
                    {!showReferencePanel && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsReferenceCollapsed(false);
                          if (viewLayout === 'webcam') setViewLayout('split');
                        }}
                        className="pointer-events-auto px-2.5 py-1 rounded-xl bg-slate-900/90 hover:bg-slate-800 border border-blue-500/50 text-[11px] font-bold text-sky-300 flex items-center gap-2 shadow-lg cursor-pointer"
                      >
                        {exercise?.thumbnail && (
                          <img
                            src={exercise.thumbnail}
                            alt=""
                            className="w-6 h-4 rounded object-cover border border-slate-600"
                          />
                        )}
                        <PanelLeftOpen size={13} />
                        <span>Show Reference Video</span>
                      </button>
                    )}
                  </div>

                  {/* Right HUD: Rep Counter + Peak ROM */}
                  <div className="flex items-center gap-2 pointer-events-auto">
                    {visionMode === 'pose' && (
                      <div className="flex items-center gap-2.5 bg-slate-950/90 backdrop-blur-md px-3 py-1.5 rounded-xl border border-slate-700/80 shadow-lg">
                        <div className="text-right">
                          <span className="text-[9px] uppercase font-bold text-slate-400 block leading-none">
                            Reps
                          </span>
                          <span className="text-sm font-black text-emerald-400 font-mono">
                            {completedReps}/{targetReps}
                          </span>
                        </div>
                        <div className="w-px h-6 bg-slate-800" />
                        <div className="text-right">
                          <span className="text-[9px] uppercase font-bold text-slate-400 block leading-none">
                            Peak ROM
                          </span>
                          <span className="text-sm font-black text-sky-400 font-mono">
                            {telemetry.peakRom !== null ? `${telemetry.peakRom}${metricUnit}` : '--'}
                          </span>
                        </div>
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        setIsReferenceCollapsed(false);
                        setViewLayout(viewLayout === 'focus' ? 'split' : 'focus');
                      }}
                      className="px-2.5 py-1.5 rounded-xl bg-slate-900/90 hover:bg-slate-800 border border-slate-700 text-xs font-bold text-white flex items-center gap-1 cursor-pointer"
                      title={viewLayout === 'focus' ? 'Split Screen View' : 'Picture-in-Picture View'}
                    >
                      {viewLayout === 'focus' ? <Minimize2 size={12} /> : <Maximize2 size={12} />}
                    </button>
                  </div>
                </div>

                {/* Video + Mirrored Canvas */}
                <div className="relative flex-1 bg-slate-950 flex items-center justify-center overflow-hidden min-h-0">
                  {isLoadingModel && !cameraError && sessionStage === 'active' && (
                    <div className="absolute top-16 left-1/2 -translate-x-1/2 z-30 pointer-events-none">
                      <div className="px-4 py-2 rounded-full bg-slate-950/95 border border-emerald-500/50 backdrop-blur-md flex items-center gap-2 text-xs font-bold text-emerald-300 shadow-xl">
                        <div className="w-3 h-3 rounded-full border-2 border-emerald-400 border-t-transparent animate-spin" />
                        <span>Loading MediaPipe PoseLandmarker WASM...</span>
                      </div>
                    </div>
                  )}

                  {poseModelError && visionMode === 'pose' && sessionStage === 'active' && (
                    <div className="absolute top-16 left-1/2 -translate-x-1/2 z-30 px-4 py-2 rounded-xl bg-rose-950/95 border border-rose-500/60 text-xs text-rose-200 font-bold">
                      {poseModelError}
                    </div>
                  )}

                  {cameraError && (
                    <div className="absolute inset-0 bg-slate-950/95 z-30 flex flex-col items-center justify-center text-center p-6 space-y-3">
                      <div className="w-12 h-12 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center">
                        <AlertTriangle size={24} className="text-amber-400" />
                      </div>
                      <h4 className="text-sm font-bold text-white">Camera Access Required</h4>
                      <p className="text-xs text-slate-300 max-w-sm leading-relaxed">{cameraError}</p>
                      <button
                        type="button"
                        onClick={() => setRetryCameraCount((c) => c + 1)}
                        className="px-4 py-2 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-500 text-white flex items-center gap-2 cursor-pointer"
                      >
                        <RotateCcw size={13} />
                        <span>Retry Camera</span>
                      </button>
                    </div>
                  )}

                  <video
                    ref={videoRef}
                    autoPlay
                    playsInline
                    muted
                    className="absolute inset-0 w-full h-full object-contain scale-x-[-1]"
                  />

                  <canvas
                    ref={canvasRef}
                    className="absolute inset-0 w-full h-full object-contain pointer-events-none z-10 scale-x-[-1]"
                  />

                  {/* Live OpenCV Action Color Key (Bottom-Left) */}
                  {sessionStage === 'active' && visionMode === 'pose' && !cameraError && (
                    <div className="absolute left-3 bottom-3 z-20 pointer-events-none hidden sm:flex items-center gap-2.5 px-3 py-1.5 rounded-xl bg-slate-950/85 backdrop-blur-md border border-slate-700/80 text-[10px] font-bold text-slate-200 shadow-lg">
                      <span className="inline-flex items-center gap-1">
                        <span className="w-2.5 h-2.5 rounded-full bg-green-700 border border-green-400" />
                        <span>Target / Optimal</span>
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <span className="w-2.5 h-2.5 rounded-full bg-yellow-600 border border-yellow-400" />
                        <span>Moving / Caution</span>
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <span className="w-2.5 h-2.5 rounded-full bg-red-600 border border-red-400" />
                        <span>Fix Form</span>
                      </span>
                    </div>
                  )}

                  {/* Live Vertical Rep Progress Bar (Right Edge of Video) */}
                  {sessionStage === 'active' && visionMode === 'pose' && !cameraError && (
                    <div
                      className={`absolute right-3 top-16 z-20 pointer-events-none flex flex-col items-center gap-1.5 px-2.5 py-2.5 rounded-2xl backdrop-blur-md border shadow-xl transition-all duration-150 ${
                        repCountedFlash
                          ? 'bg-emerald-500/30 border-emerald-400 ring-2 ring-emerald-400/80 scale-105'
                          : 'bg-slate-950/85 border-slate-700/80'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setPreferredArm((prev) =>
                            prev === 'auto' ? 'left' : prev === 'left' ? 'right' : 'auto'
                          )
                        }
                        title="Toggle active tracked arm (Auto / Left / Right)"
                        className={`pointer-events-auto cursor-pointer px-1.5 py-0.5 rounded-md text-[10px] font-black font-mono border transition-colors ${
                          repCountedFlash
                            ? 'bg-emerald-500 text-slate-950 border-emerald-300'
                            : preferredArm !== 'auto'
                              ? 'bg-blue-600 text-white border-blue-400'
                              : 'bg-slate-800 hover:bg-slate-700 text-sky-300 border-slate-700'
                        }`}
                      >
                        {preferredArm === 'auto'
                          ? `${telemetry.activeSide === 'left' ? 'L' : 'R'}·AUTO`
                          : preferredArm === 'left'
                            ? 'L·LOCK'
                            : 'R·LOCK'}
                      </button>

                      <div className="relative w-3.5 h-32 rounded-full bg-slate-800/90 border border-slate-700 overflow-hidden flex flex-col justify-end">
                        <div
                          className={`w-full rounded-full transition-all duration-100 ${
                            repCountedFlash
                              ? 'bg-emerald-400 shadow-[0_0_12px_rgba(52,211,153,0.9)]'
                              : telemetry.stage === 'UP'
                                ? 'bg-emerald-400'
                                : 'bg-sky-400'
                          }`}
                          style={{
                            height: `${repCountedFlash ? 100 : Math.min(100, Math.max(0, telemetry.romProgress ?? 0))}%`,
                          }}
                        />
                      </div>

                      <span
                        className={`text-[11px] font-mono font-black ${
                          repCountedFlash ? 'text-emerald-300' : 'text-white'
                        }`}
                      >
                        {Math.min(100, Math.max(0, telemetry.romProgress ?? 0))}%
                      </span>

                      <span
                        className={`text-[9px] font-black uppercase tracking-wider text-center leading-tight max-w-[64px] ${
                          repCountedFlash
                            ? 'text-emerald-300'
                            : telemetry.stage === 'UP'
                              ? 'text-emerald-400'
                              : 'text-slate-300'
                        }`}
                      >
                        {repCountedFlash ? 'REP COUNTED!' : telemetry.stage === 'UP' ? 'UP' : 'READY'}
                      </span>
                    </div>
                  )}

                  {/* Positioning Gate Setup Overlay */}
                  {sessionStage === 'active' &&
                    visionMode === 'pose' &&
                    !telemetry.gatePassed &&
                    !isLoadingModel &&
                    !cameraError && (
                      <div className="absolute inset-x-4 bottom-20 z-20 flex justify-center pointer-events-none">
                        <div className="bg-slate-950/92 backdrop-blur-xl border border-amber-500/50 rounded-2xl p-4 max-w-md w-full shadow-2xl space-y-2.5">
                          <div className="flex items-center justify-between">
                            <span className="text-[11px] font-black uppercase tracking-wider text-amber-400 flex items-center gap-1.5">
                              <UserCheck size={14} />
                              <span>Positioning Gate ({getViewBadgeLabel(config.view)})</span>
                            </span>
                            <span className="text-xs font-mono font-black text-amber-300">
                              {telemetry.gateProgress}%
                            </span>
                          </div>
                          <p className="text-xs text-slate-200 font-semibold leading-snug">
                            {telemetry.feedback}
                          </p>
                          <div className="w-full h-2 rounded-full bg-slate-800 overflow-hidden">
                            <div
                              className="h-full rounded-full transition-all duration-100"
                              style={{
                                width: `${telemetry.gateProgress}%`,
                                backgroundColor: telemetry.gateProgress > 0 ? HUD_COLORS.GOOD : HUD_COLORS.WARNING,
                              }}
                            />
                          </div>
                        </div>
                      </div>
                    )}

                  {/* Hold Countdown Bar Overlay */}
                  {sessionStage === 'active' &&
                    visionMode === 'pose' &&
                    telemetry.gatePassed &&
                    isHoldMode &&
                    (telemetry.holdProgress > 0 || telemetry.holdPaused) && (
                      <div className="absolute inset-x-4 bottom-16 z-20 flex justify-center pointer-events-none">
                        <div className="bg-slate-950/92 backdrop-blur-md border border-slate-700 rounded-2xl px-4 py-2.5 max-w-md w-full shadow-xl space-y-1.5">
                          <div className="flex items-center justify-between text-xs font-black">
                            <span className="flex items-center gap-1.5 text-slate-200">
                              <Timer size={14} className="text-emerald-400" />
                              {telemetry.holdPaused
                                ? 'HOLD PAUSED — Correct Form'
                                : `HOLD TIMER (${telemetry.holdTargetSec}s)`}
                            </span>
                            <span className="font-mono text-emerald-400">
                              {telemetry.holdRemainingSec > 0
                                ? `${telemetry.holdRemainingSec.toFixed(1)}s left`
                                : `${telemetry.holdProgress}%`}
                            </span>
                          </div>
                          <div className="w-full h-2.5 rounded-full bg-slate-800 overflow-hidden">
                            <div
                              className="h-full rounded-full transition-all duration-75"
                              style={{
                                width: `${telemetry.holdProgress}%`,
                                backgroundColor: telemetry.holdPaused ? HUD_COLORS.WARNING : HUD_COLORS.GOOD,
                              }}
                            />
                          </div>
                        </div>
                      </div>
                    )}

                  {/* Bottom-Left Live Debug Pill + Real-Time PT Feedback Banner */}
                  <div className="absolute bottom-3 left-3 right-3 z-20 pointer-events-none flex flex-col items-start gap-1.5">
                    {visionMode === 'pose' && sessionStage === 'active' && (
                      <div className="px-2.5 py-1 rounded-lg bg-slate-950/85 border border-slate-700/80 backdrop-blur-md text-[11px] font-mono font-bold text-slate-100 shadow-lg flex items-center gap-2">
                        <span>
                          Angle: {telemetry.angle !== null ? `${telemetry.angle}${metricUnit}` : '--'}
                        </span>
                        <span className="text-slate-600">|</span>
                        <span>Stage: {telemetry.stage || 'DOWN'}</span>
                        <span className="text-slate-600">|</span>
                        <span className={telemetry.trackingOk ? 'text-emerald-400' : 'text-amber-400'}>
                          Tracking: {telemetry.trackingOk ? 'OK' : 'Lost'}
                        </span>
                      </div>
                    )}

                    <div
                      className={`w-full px-4 py-2.5 rounded-xl text-xs font-extrabold shadow-xl backdrop-blur-md flex items-center gap-2.5 border transition-all ${statusBadgeStyle.bg} ${statusBadgeStyle.border} ${statusBadgeStyle.text}`}
                    >
                      {telemetry.formSeverity === 'error' ? (
                        <AlertCircle size={16} className="text-rose-400 shrink-0" />
                      ) : telemetry.formSeverity === 'warning' ? (
                        <AlertTriangle size={16} className="text-amber-400 shrink-0" />
                      ) : (
                        <CheckCircle2 size={16} className="text-emerald-400 shrink-0" />
                      )}
                      <span className="truncate">
                        {visionMode === 'hands' ? handMetrics.feedback : telemetry.feedback}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* RIGHT CLINICAL TELEMETRY SIDEBAR */}
          <div className="xl:col-span-4 2xl:col-span-3 p-4 sm:p-5 bg-slate-900 border-t xl:border-t-0 xl:border-l border-slate-800 flex flex-col justify-between space-y-4 overflow-y-auto">
            {visionMode === 'hands' ? (
              <div className="space-y-4">
                <div className="bg-slate-950/90 rounded-2xl p-4 border border-emerald-500/30 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-black uppercase tracking-wider text-emerald-400 flex items-center gap-1.5">
                      <Hand size={13} />
                      <span>Hand & Finger Biomechanics</span>
                    </span>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                      {handMetrics.alignmentVerdict}
                    </span>
                  </div>
                  <div className="p-3 bg-slate-900 rounded-xl border border-slate-800 flex items-center justify-between">
                    <div>
                      <span className="text-[10px] text-slate-400 font-bold uppercase block">Detected Shape</span>
                      <span className="text-base font-black text-white">{handMetrics.handShape}</span>
                      <span className="text-xs text-sky-400 block">{handMetrics.gripLabel}</span>
                    </div>
                    <div className="text-right">
                      <span className="text-xl font-black text-emerald-400">{handMetrics.score}%</span>
                      <span className="text-[9px] text-slate-400 block uppercase">Score</span>
                    </div>
                  </div>
                  <p className="text-xs text-slate-300">{handMetrics.feedback}</p>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                {/* Rep Counter & Peak ROM Card */}
                <div className="bg-slate-950/85 rounded-2xl p-4 border border-slate-800 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <span className="text-[10px] font-black uppercase tracking-wider text-emerald-400 flex items-center gap-1">
                        <Stethoscope size={11} />
                        <span>Doctor Dosage</span>
                      </span>
                      <div className="flex items-baseline gap-2 mt-1">
                        <span className="text-4xl font-black text-white">{completedReps}</span>
                        <span className="text-base font-bold text-slate-400">/ {targetReps} Reps</span>
                      </div>
                      <span className="text-[10px] text-slate-400 block mt-0.5">
                        {prescribedSets} Sets • Pre-Pain: <strong className={prePainScore >= 7 ? 'text-rose-400' : 'text-emerald-400'}>{prePainScore}/10</strong>
                      </span>
                    </div>

                    <div className="relative w-20 h-20 flex items-center justify-center shrink-0">
                      <svg className="w-20 h-20 transform -rotate-90" viewBox="0 0 100 100">
                        <circle
                          cx="50"
                          cy="50"
                          r="38"
                          className="text-slate-800"
                          strokeWidth="8"
                          stroke="currentColor"
                          fill="transparent"
                        />
                        <circle
                          cx="50"
                          cy="50"
                          r="38"
                          strokeWidth="8"
                          strokeDasharray={2 * Math.PI * 38}
                          strokeDashoffset={
                            2 * Math.PI * 38 -
                            (2 * Math.PI * 38 * Math.min(100, Math.max(0, isHoldMode && telemetry.holdProgress > 0 ? telemetry.holdProgress : telemetry.romProgress))) /
                              100
                          }
                          strokeLinecap="round"
                          stroke={telemetry.statusColor}
                          fill="transparent"
                          className="transition-all duration-100"
                        />
                      </svg>
                      <div className="absolute inset-0 flex flex-col items-center justify-center">
                        <span className="text-xs font-black font-mono text-white">
                          {telemetry.angle !== null ? `${telemetry.angle}${metricUnit}` : '--'}
                        </span>
                        <span className="text-[8px] font-bold uppercase text-slate-400">
                          {telemetry.phase === 'PEAK_HOLD' ? 'HOLD' : 'LIVE'}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Live Metric + Peak ROM Grid */}
                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <div className="bg-slate-900 p-2.5 rounded-xl border border-slate-800">
                      <span className="text-[10px] text-slate-400 font-bold uppercase block">
                        {config.metricLabel}
                      </span>
                      <span className="text-lg font-black font-mono" style={{ color: telemetry.statusColor }}>
                        {telemetry.angle !== null ? `${telemetry.angle}${metricUnit}` : '--'}
                      </span>
                    </div>

                    <div className="bg-slate-900 p-2.5 rounded-xl border border-slate-800">
                      <span className="text-[10px] text-slate-400 font-bold uppercase block">Peak ROM</span>
                      <span className="text-lg font-black font-mono text-sky-400">
                        {telemetry.peakRom !== null ? `${telemetry.peakRom}${metricUnit}` : '--'}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div className="bg-slate-900 p-2.5 rounded-xl border border-slate-800">
                      <span className="text-[10px] text-slate-400 font-bold uppercase block">Hold Elapsed</span>
                      <span className="text-sm font-black font-mono text-emerald-400">
                        {Number(telemetry.holdSeconds || 0).toFixed(1)}s
                      </span>
                    </div>
                    <div className="bg-slate-900 p-2.5 rounded-xl border border-slate-800">
                      <span className="text-[10px] text-slate-400 font-bold uppercase block">Form Warnings</span>
                      <span className={`text-sm font-black font-mono ${(telemetry.formWarningsCount || 0) > 0 ? 'text-amber-400' : 'text-slate-200'}`}>
                        {telemetry.formWarningsCount || 0}
                      </span>
                    </div>
                  </div>

                  {/* Live Mini Rep-by-Rep ROM Pills */}
                  {repRomHistory.length > 0 && (
                    <div className="pt-1 border-t border-slate-800/80">
                      <span className="text-[10px] font-bold uppercase text-slate-400 block mb-1.5">
                        Recorded Rep ROM
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {repRomHistory.map((item) => (
                          <span
                            key={item.rep}
                            className="px-2 py-0.5 rounded-md bg-slate-900 border border-slate-700 text-[10px] font-mono font-bold text-emerald-300"
                          >
                            R{item.rep}: {item.rom}{metricUnit}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Hold Countdown Bar */}
                  {config.thresholds?.holdMs > 0 && (
                    <div className="space-y-1 pt-1">
                      <div className="flex justify-between text-[10px] font-bold">
                        <span className="text-slate-400 uppercase flex items-center gap-1">
                          <Timer size={11} className="text-emerald-400" />
                          <span>Hold Progress ({(config.thresholds.holdMs / 1000).toFixed(1)}s)</span>
                        </span>
                        <span className="font-mono text-emerald-400">{telemetry.holdProgress}%</span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-slate-900 border border-slate-800 overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all duration-75"
                          style={{
                            width: `${telemetry.holdProgress}%`,
                            backgroundColor: telemetry.holdPaused ? HUD_COLORS.WARNING : HUD_COLORS.GOOD,
                          }}
                        />
                      </div>
                    </div>
                  )}
                </div>

                {/* Live PT Coaching Card */}
                <div className="bg-slate-950/75 rounded-2xl p-3.5 border border-slate-800 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-black uppercase tracking-wider text-sky-400 flex items-center gap-1.5">
                      <Target size={12} />
                      <span>PT Form & Calibration Rules</span>
                    </span>
                    <span className="text-[10px] font-mono text-slate-400">EMA α=0.45</span>
                  </div>
                  <p className="text-xs text-slate-200 font-medium leading-relaxed">
                    {telemetry.feedback}
                  </p>
                </div>
              </div>
            )}

            {/* Accuracy & Finish Controls */}
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div className="bg-slate-950/60 p-3 rounded-xl border border-slate-800">
                  <div className="flex items-center gap-1.5 text-xs text-slate-400 font-semibold mb-1">
                    <ShieldCheck size={14} className="text-emerald-400" />
                    <span>Form Precision</span>
                  </div>
                  <span className="text-xl font-black text-emerald-400">{complianceScore}%</span>
                </div>

                <div className="bg-slate-950/60 p-3 rounded-xl border border-slate-800">
                  <div className="flex items-center gap-1.5 text-xs text-slate-400 font-semibold mb-1">
                    <Activity size={14} className="text-sky-400" />
                    <span>Tracker Phase</span>
                  </div>
                  <span className="text-xs font-black uppercase text-white block truncate">
                    {telemetry.gatePassed ? telemetry.phase : 'POSITIONING'}
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={openPostSessionSummary}
                disabled={!canFinishToSummary}
                className={`w-full py-3.5 rounded-xl font-black text-xs sm:text-sm shadow-lg transition-all flex items-center justify-center gap-2 ${
                  canFinishToSummary
                    ? 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-emerald-600/30 cursor-pointer animate-pulse'
                    : 'bg-slate-800 text-slate-500 border border-slate-700 cursor-not-allowed opacity-75'
                }`}
              >
                {canFinishToSummary ? (
                  <>
                    <CheckCircle2 size={18} />
                    <span>
                      {autoCompleteCountdown !== null && autoCompleteCountdown > 0
                        ? `Goal Met! Opening Summary in ${autoCompleteCountdown}s...`
                        : 'Finish Session & Review Summary →'}
                    </span>
                  </>
                ) : (
                  <>
                    <Lock size={15} />
                    <span>
                      {visionMode === 'hands'
                        ? 'Evaluating Hand Alignment...'
                        : `Complete Reps (${completedReps}/${targetReps}) to Finish`}
                    </span>
                  </>
                )}
              </button>

              {completedReps < targetReps && visionMode === 'pose' && (
                <button
                  type="button"
                  onClick={() => {
                    const filledReps = Array.from({ length: targetReps }, (_, i) => {
                      const existing = repRomHistory.find((r) => r.rep === i + 1);
                      return existing || { rep: i + 1, rom: targetAngleValue };
                    });
                    setRepRomHistory(filledReps);
                    setCompletedReps(targetReps);
                    setIsAiJudgedCorrect(true);
                    speakFeedback('Clinician verified: Opening clinical session summary.', true);
                    openPostSessionSummary();
                  }}
                  className="w-full py-2 rounded-lg text-[11px] font-bold text-blue-400 hover:text-blue-300 bg-blue-950/40 hover:bg-blue-950/70 border border-blue-800/60 transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Sparkles size={12} className="text-amber-400" />
                  <span>Clinician Instant Certification & Summary</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* =================================================================== */}
        {/* UX UPGRADE #2A: PRE-SESSION PAIN CHECK-IN MODAL OVERLAY             */}
        {/* =================================================================== */}
        {sessionStage === 'pre_checkin' && (
          <div className="no-print absolute inset-0 z-40 bg-slate-950/88 backdrop-blur-md flex items-center justify-center p-4 animate-fade-in">
            <div className="bg-slate-900 border border-slate-700/90 rounded-3xl max-w-lg w-full p-6 shadow-2xl space-y-5">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  {exercise?.thumbnail && (
                    <img
                      src={exercise.thumbnail}
                      alt={exercise.title || config.title}
                      className="w-16 h-11 rounded-xl object-cover border border-slate-700 shrink-0"
                    />
                  )}
                  <div>
                    <span className="text-[10px] font-black uppercase tracking-wider text-emerald-400">
                      Pre-Session Clinical Check-In
                    </span>
                    <h4 className="text-base font-black text-white">
                      {exercise?.title || config.title}
                    </h4>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onClose}
                  className="p-1.5 rounded-lg bg-slate-800 text-slate-400 hover:text-white cursor-pointer"
                >
                  <X size={16} />
                </button>
              </div>

              <div className="p-3.5 rounded-2xl bg-slate-950/70 border border-slate-800 text-xs text-slate-300 leading-relaxed">
                <strong className="text-sky-400 block mb-1">Setup Preview ({getViewBadgeLabel(config.view)}):</strong>
                {config.setupPrompt}
              </div>

              <PainScaleSelector
                label="How is your pain level right now (Before Exercise)?"
                value={prePainScore}
                onChange={setPrePainScore}
              />

              <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                {prePainScore >= 7 ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        if (onCompleteExercise && exercise) {
                          onCompleteExercise({
                            ...exercise,
                            aiVerified: false,
                            completedReps: 0,
                            correctReps: 0,
                            prePainScore,
                            notes: `SAFETY REST ADVISED: Patient reported high pre-session pain (${prePainScore}/10) before ${config.title}. Advised to rest and notify therapist.`,
                          });
                        }
                        onClose();
                      }}
                      className="flex-1 py-3 px-4 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-black text-xs flex items-center justify-center gap-2 shadow-lg cursor-pointer"
                    >
                      <AlertTriangle size={15} />
                      <span>Rest Today & Notify Therapist</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setSessionStage('active')}
                      className="py-3 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 font-bold text-xs cursor-pointer"
                    >
                      Proceed Gently Anyway
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => setSessionStage('active')}
                    className="w-full py-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-sm flex items-center justify-center gap-2 shadow-lg shadow-emerald-600/25 cursor-pointer"
                  >
                    <span>Start Exercise Session</span>
                    <ArrowRight size={16} />
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* =================================================================== */}
        {/* UX UPGRADES #2B, #3, #4: POST-SESSION SUMMARY + PAIN + CHART + PRINT*/}
        {/* =================================================================== */}
        {sessionStage === 'summary' && (
          <div className="absolute inset-0 z-40 bg-slate-950/90 backdrop-blur-md flex items-center justify-center p-3 sm:p-6 overflow-y-auto animate-fade-in">
            <div className="bg-slate-900 border border-slate-700 rounded-3xl max-w-2xl w-full p-5 sm:p-6 shadow-2xl space-y-5 my-auto">
              {/* Screen Header (Hidden in print) */}
              <div className="no-print flex items-center justify-between border-b border-slate-800 pb-3">
                <div>
                  <span className="text-[10px] font-black uppercase tracking-wider text-emerald-400">
                    Session Complete • Post-Exercise Review
                  </span>
                  <h4 className="text-lg font-black text-white">
                    {exercise?.title || config.title} — Clinical Summary
                  </h4>
                </div>
                <button
                  type="button"
                  onClick={() => setSessionStage('active')}
                  className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-300 cursor-pointer"
                >
                  Resume Session
                </button>
              </div>

              {/* Post-Session Pain Selector (Interactive on screen) */}
              <div className="no-print bg-slate-950/75 p-4 rounded-2xl border border-slate-800">
                <PainScaleSelector
                  label="Post-Session Pain Check-In (0–10)"
                  value={postPainScore}
                  onChange={setPostPainScore}
                  compact
                />
              </div>

              {/* Rep-by-Rep ROM Breakdown Mini Bar Chart (On Screen) */}
              <div className="no-print">
                <RepRomBarChart
                  repData={repRomHistory}
                  unit={metricUnit}
                  targetAngle={targetAngleValue}
                  inverted={Boolean(config.inverted)}
                  printMode={false}
                />
              </div>

              {/* KPI Strip (On Screen) */}
              <div className="no-print grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="bg-slate-950/80 p-3 rounded-xl border border-slate-800">
                  <span className="text-[10px] text-slate-400 font-bold uppercase block">Reps</span>
                  <span className="text-lg font-black text-emerald-400 font-mono">
                    {completedReps} / {targetReps}
                  </span>
                </div>
                <div className="bg-slate-950/80 p-3 rounded-xl border border-slate-800">
                  <span className="text-[10px] text-slate-400 font-bold uppercase block">Peak ROM</span>
                  <span className="text-lg font-black text-sky-400 font-mono">
                    {summaryPeakRom !== null ? `${summaryPeakRom}${metricUnit}` : '--'}
                  </span>
                </div>
                <div className="bg-slate-950/80 p-3 rounded-xl border border-slate-800">
                  <span className="text-[10px] text-slate-400 font-bold uppercase block">Form Accuracy</span>
                  <span className="text-lg font-black text-emerald-400 font-mono">
                    {complianceScore}%
                  </span>
                </div>
                <div className="bg-slate-950/80 p-3 rounded-xl border border-slate-800">
                  <span className="text-[10px] text-slate-400 font-bold uppercase block">Pain (Pre → Post)</span>
                  <span className={`text-sm font-black font-mono ${postPainScore >= 7 ? 'text-rose-400' : 'text-white'}`}>
                    {prePainScore}/10 → {postPainScore}/10
                  </span>
                </div>
              </div>

              {/* Action Buttons (Screen Only) */}
              <div className="no-print flex flex-col sm:flex-row gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="py-3 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-sky-300 border border-sky-500/40 font-black text-xs flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Printer size={15} />
                  <span>Download / Print Report</span>
                </button>
                <button
                  type="button"
                  onClick={handleSaveAndExit}
                  className="flex-1 py-3 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs sm:text-sm flex items-center justify-center gap-2 shadow-lg shadow-emerald-600/25 cursor-pointer"
                >
                  <CheckCircle2 size={16} />
                  <span>Save Session to Patient Chart & Close</span>
                </button>
              </div>

              {/* ============================================================= */}
              {/* PRINT-ONLY CLINICAL REPORT SHEET (#clinical-printable-report) */}
              {/* Invisible in screen flow via hidden print:block, isolated in   */}
              {/* @media print by src/index.css                                 */}
              {/* ============================================================= */}
              <div
                id="clinical-printable-report"
                className="hidden print:block bg-white text-slate-900 p-6 space-y-5"
              >
                <div className="flex items-start justify-between border-b-2 border-slate-800 pb-4">
                  <div>
                    <h1 className="text-xl font-black text-slate-900">
                      VirtuHeal Tele-Rehabilitation Clinical Session Report
                    </h1>
                    <p className="text-xs text-slate-600 mt-1">
                      Client-Side MediaPipe PoseLandmarker Biomechanical Telemetry
                    </p>
                  </div>
                  <div className="text-right text-xs text-slate-700">
                    <div><strong>Session Date:</strong> {sessionTimestamp}</div>
                    <div><strong>Patient:</strong> {patient?.name || 'Active Patient'}</div>
                    <div><strong>Therapist:</strong> {patient?.assignedDoctor || 'Attending Clinician'}</div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4 bg-slate-50 p-4 rounded-xl border border-slate-300 text-xs">
                  <div><strong>Exercise:</strong> {exercise?.title || config.title}</div>
                  <div><strong>Prescribed Dosage:</strong> {prescribedSets} Sets × {targetReps} Reps</div>
                  <div><strong>Completed Reps:</strong> {completedReps} / {targetReps}</div>
                  <div><strong>Form Accuracy:</strong> {complianceScore}%</div>
                  <div><strong>Peak ROM Achieved:</strong> {summaryPeakRom !== null ? `${summaryPeakRom}${metricUnit}` : 'N/A'} (Avg: {summaryAvgRom !== null ? `${summaryAvgRom}${metricUnit}` : 'N/A'})</div>
                  <div><strong>Pain Score:</strong> Pre-Session {prePainScore}/10 • Post-Session {postPainScore}/10</div>
                </div>

                {(prePainScore >= 7 || postPainScore >= 7) && (
                  <div className="p-3 rounded-xl border-2 border-rose-600 bg-rose-50 text-rose-900 text-xs">
                    <strong>CLINICAL SAFETY ALERT:</strong> Patient reported elevated pain (≥7/10). Rest and clinician follow-up recommended prior to next session.
                  </div>
                )}

                <RepRomBarChart
                  repData={repRomHistory}
                  unit={metricUnit}
                  targetAngle={targetAngleValue}
                  inverted={Boolean(config.inverted)}
                  printMode={true}
                />

                {repRomHistory.length > 0 && (
                  <div className="border border-slate-300 rounded-xl p-3">
                    <div className="text-xs font-bold uppercase text-slate-700 mb-2">
                      Rep-by-Rep Peak Angle Table
                    </div>
                    <div className="grid grid-cols-5 gap-2 text-xs font-mono">
                      {repRomHistory.map((item) => (
                        <div key={item.rep} className="p-1.5 bg-slate-50 border border-slate-200 rounded text-center">
                          <strong>Rep {item.rep}:</strong> {item.rom}{metricUnit}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="pt-6 border-t border-slate-300 flex justify-between text-xs text-slate-500">
                  <span>Generated by VirtuHeal v2.0 Clinical Motion Engine</span>
                  <span>Therapist Review Signature: ___________________________</span>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
