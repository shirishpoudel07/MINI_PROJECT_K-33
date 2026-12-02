export const patientExercises = [
  {
    id: "ex-cv-001",
    title: "Seated Active Shoulder Abduction",
    category: "Shoulder Mobility",
    target: "Deltoids, Shoulder Joint",
    instructions: "Sit up straight facing the camera. Raise either arm smoothly out to the side until your wrist reaches shoulder level or higher, then lower back down.",
    sets: 2,
    reps: 10,
    youtubeId: "F_e3U4-Hbr8",
    videoUrl: "https://www.youtube.com/embed/F_e3U4-Hbr8",
    thumbnail: "https://img.youtube.com/vi/F_e3U4-Hbr8/hqdefault.jpg",
    duration: "2:00",
    completionCount: 0,
    trackingJoints: ["shoulder", "elbow", "wrist"],
    cvThresholds: { upWristRelShoulderY: 0.05, downWristRelShoulderY: 0.22 }
  },
  {
    id: "ex-cv-002",
    title: "Seated Elbow Flexion",
    category: "Elbow Mobility",
    target: "Shoulder-Elbow-Wrist angle (flexion <= 85°, extension >= 125°)",
    instructions: "Keep your upper arm steady at your side. Curl your hand up toward your shoulder (<= 85°), then extend smoothly back down (>= 125°).",
    sets: 3,
    reps: 12,
    youtubeId: "Hs6FQNoI2TM",
    videoUrl: "https://www.youtube.com/embed/Hs6FQNoI2TM",
    thumbnail: "https://img.youtube.com/vi/Hs6FQNoI2TM/hqdefault.jpg",
    duration: "1:45",
    completionCount: 0,
    trackingJoints: ["shoulder", "elbow", "wrist"],
    cvThresholds: { high: 85, low: 125 },
    invertLogic: true
  },
  {
    id: "ex-cv-003",
    title: "Seated Overhead Reach",
    category: "Shoulder Range of Motion",
    target: "Overhead wrist elevation above shoulder level",
    instructions: "Start with your hand at comfortable resting height. Reach smoothly upward past shoulder level, then lower back down with control.",
    sets: 3,
    reps: 10,
    youtubeId: "QBm72rJ9pnA",
    videoUrl: "https://www.youtube.com/embed/QBm72rJ9pnA",
    thumbnail: "https://img.youtube.com/vi/QBm72rJ9pnA/hqdefault.jpg",
    duration: "2:00",
    completionCount: 0,
    trackingJoints: ["shoulder", "elbow", "wrist"],
    cvThresholds: { upWristRelShoulderY: 0.05, downWristRelShoulderY: 0.22 }
  },
  {
    id: "ex-cv-005",
    title: "Seated Scapular Retraction",
    category: "Posture & Strengthening",
    target: "Upper-body posture & shoulder alignment hold",
    instructions: "Sit tall facing the camera. Gently squeeze your shoulder blades back and together while keeping shoulders relaxed, hold 2 seconds, then release.",
    sets: 3,
    reps: 10,
    youtubeId: "hJffqKmfnfA",
    videoUrl: "https://www.youtube.com/embed/hJffqKmfnfA",
    thumbnail: "https://img.youtube.com/vi/hJffqKmfnfA/hqdefault.jpg",
    duration: "2:15",
    completionCount: 0,
    trackingJoints: ["shoulder", "elbow", "hip"],
    cvThresholds: { high: 90, low: 45 }
  },
  {
    id: "ex-cv-004",
    title: "Shoulder Wall Crawls",
    category: "Range of Motion",
    target: "Controlled upward shoulder/wrist elevation",
    instructions: "Sit or stand angled to the camera/wall. Walk or elevate your hand smoothly upward past shoulder height, then lower slowly back down.",
    sets: 3,
    reps: 8,
    youtubeId: "kuJjYd-rdww",
    videoUrl: "https://www.youtube.com/embed/kuJjYd-rdww",
    thumbnail: "https://img.youtube.com/vi/kuJjYd-rdww/hqdefault.jpg",
    duration: "2:10",
    completionCount: 0,
    trackingJoints: ["shoulder", "elbow", "wrist"],
    cvThresholds: { upWristRelShoulderY: 0.05, downWristRelShoulderY: 0.22 }
  },
  {
    id: "vid_8",
    title: "Shoulder External Rotation Drill",
    category: "Rotator Cuff Stabilization",
    target: "Infraspinatus, Teres Minor, Rotator Cuff",
    instructions: "Keep elbow pinned at 90 degrees against ribs, rotate forearm outward smoothly, then return cleanly.",
    sets: 3,
    reps: 10,
    youtubeId: "MD-ddObx9QA",
    videoUrl: "https://www.youtube.com/embed/MD-ddObx9QA",
    thumbnail: "https://img.youtube.com/vi/MD-ddObx9QA/hqdefault.jpg",
    duration: "1:50",
    completionCount: 0,
    trackingJoints: ["shoulder", "elbow", "wrist"],
    cvThresholds: { high: 50, low: 25 }
  }
];

export const initialPatients = [
  {
    id: 'p1',
    name: 'Shirish Poudel',
    condition: 'Upper-Body Shoulder & Elbow Tele-Rehab',
    adherenceScore: 92,
    assignedDoctor: 'Dr. Alex Vance, PT, DPT, PhD',
    assignedDoctorId: 'doc_1',
    medicalReport: {
      fileName: 'Clinical_Prescription_Summary_Poudel_Shirish.pdf',
      fileSize: '2.8 MB',
      notes: 'Upper-body glenohumeral, elbow mobility, and scapular stabilization protocol optimized for webcam-guided tele-rehabilitation under Dr. Alex Vance.'
    },
    activeVideos: [...patientExercises],
    messages: [
      { id: 'm1', sender: 'doctor', text: 'Hi Shirish, welcome to your upper-body tele-rehab program. How are your shoulders and elbows feeling today?', timestamp: '09:00 AM' },
      { id: 'm2', sender: 'patient', text: 'Hi Dr. Vance, my shoulder mobility is improving and doing the seated scapular retractions has helped my posture.', timestamp: '10:15 AM' },
      {
        id: 'm3',
        sender: 'doctor',
        text: "Great progress Shirish! I've updated your upper-body routine starting with Seated Active Shoulder Abduction. Follow the video guide and real-time AI biomechanics coach.",
        youtubeId: 'F_e3U4-Hbr8',
        videoUrl: 'https://www.youtube.com/embed/F_e3U4-Hbr8',
        thumbnail: 'https://img.youtube.com/vi/F_e3U4-Hbr8/hqdefault.jpg',
        title: 'Seated Active Shoulder Abduction',
        timestamp: '10:30 AM'
      }
    ],
    consistencyStreak: 14,
    progressData: [
      { day: 'Mon', score: 78, date: 'Nov 12', completedExercises: 4 },
      { day: 'Tue', score: 82, date: 'Nov 13', completedExercises: 4 },
      { day: 'Wed', score: 85, date: 'Nov 14', completedExercises: 5 },
      { day: 'Thu', score: 88, date: 'Nov 15', completedExercises: 5 },
      { day: 'Fri', score: 90, date: 'Nov 16', completedExercises: 5 },
      { day: 'Sat', score: 94, date: 'Nov 17', completedExercises: 5 },
      { day: 'Sun', score: 92, date: 'Nov 18 (Today)', completedExercises: 5 }
    ],
    recoveryTimeline: [
      { phase: 'Phase 1: Shoulder & Scapular Activation', date: 'Oct 28', status: 'Completed', detail: 'Gentle upper-body range of motion and postural alignment.' },
      { phase: 'Phase 2: Scapulothoracic & Elbow Mobility', date: 'Nov 04', status: 'Completed', detail: 'Seated shoulder abduction, elbow flexion, and wall crawls.' },
      { phase: 'Phase 3: Active AI-Monitored Upper-Body ROM', date: 'Nov 12', status: 'In Progress', detail: 'Overhead reaches and scapular retractions with real-time pose tracking.' },
      { phase: 'Phase 4: Functional Upper-Body Endurance', date: 'Nov 24', status: 'Upcoming', detail: 'Controlled multi-planar shoulder & arm coordination.' }
    ]
  }
];

export const availableVideos = patientExercises.map((e) => ({ ...e }));

export const DEPRECATED_EXERCISE_IDS = new Set([
  'vid_1',
  'vid_2',
  'vid_4',
  'vid_5',
  'vid_6',
  'ex-cv-006',
]);

/**
 * Read strictly per-patient prescribed exercises from localStorage (`exercises_<patientId>`).
 * Returns [] for any new/unknown patient unless explicit fallback is supplied (e.g., Shirish demo).
 */
export function getStoredPatientExercises(patientId, fallback = []) {
  if (!patientId || typeof window === 'undefined') {
    return Array.isArray(fallback) ? fallback : [];
  }
  try {
    const raw = window.localStorage.getItem(`exercises_${patientId}`);
    if (raw !== null) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // Ignore storage read errors
  }
  return Array.isArray(fallback) ? fallback : [];
}

/**
 * Persist a patient's prescribed exercise list strictly scoped under `exercises_<patientId>`.
 */
export function saveStoredPatientExercises(patientId, exercises) {
  if (!patientId || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      `exercises_${patientId}`,
      JSON.stringify(Array.isArray(exercises) ? exercises : [])
    );
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Normalize a patient's assigned exercises list while preserving custom YouTube-prescribed exercises.
 * Strictly returns [] when the patient has no prescribed exercises (no global fallback).
 */
export function normalizeAssignedExercises(rawList, fallbackList = []) {
  const list = Array.isArray(rawList) ? rawList : fallbackList;
  if (!Array.isArray(list) || list.length === 0) return [];
  const mapped = list
    .map((v) => {
      if (!v) return null;
      if (DEPRECATED_EXERCISE_IDS.has(v.id) || DEPRECATED_EXERCISE_IDS.has(v.videoId)) {
        return null;
      }

      const cvDef = patientExercises.find(
        (e) =>
          e.id === v.id ||
          e.id === v.videoId ||
          e.title.toLowerCase() === (v.title || '').toLowerCase()
      );

      let youtubeId = v.youtubeId || cvDef?.youtubeId || '';
      const rawUrl = v.videoUrl || cvDef?.videoUrl || '';
      if (!youtubeId && rawUrl) {
        const match = rawUrl.match(/(?:embed\/|v=|vi\/|youtu\.be\/|\/v\/)([\w-]{11})/);
        if (match) youtubeId = match[1];
      }

      if (cvDef && !v.isCustomYoutube) {
        return {
          ...v,
          ...cvDef,
          id: v.id || cvDef.id,
          sets: Number(v.sets) || cvDef.sets,
          reps: Number(v.reps) || cvDef.reps,
          notes: v.notes || cvDef.instructions,
          ...(v.trackingPreset ? { trackingPreset: v.trackingPreset } : {}),
          ...(v.configId ? { configId: v.configId } : {}),
        };
      }

      // Preserve custom YouTube-prescribed exercise intact
      const embedUrl = resolveYouTubeEmbedUrl({ ...v, youtubeId, videoUrl: rawUrl }) || rawUrl;
      return {
        ...v,
        youtubeId,
        videoUrl: embedUrl,
        thumbnail:
          v.thumbnail ||
          (youtubeId ? `https://img.youtube.com/vi/${youtubeId}/hqdefault.jpg` : ''),
        sets: Number(v.sets) || 3,
        reps: Number(v.reps) || 10,
      };
    })
    .filter(Boolean);

  return mapped;
}

export function resolveYouTubeEmbedUrl(video) {
  if (!video) return '';
  if (typeof video.videoUrl === 'string' && video.videoUrl.includes('youtube.com/embed/')) {
    return video.videoUrl.split('?')[0];
  }
  if (video.youtubeId) {
    return `https://www.youtube.com/embed/${video.youtubeId}`;
  }
  return '';
}
