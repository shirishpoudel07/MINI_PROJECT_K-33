import prisma from '../prisma.js';
import { isDbConnectionError } from '../utils/dbFallback.js';
import { readLocalStore } from '../utils/localStore.js';

export const VERIFIED_TRACKER_PROFILES = [
  'shoulder_abduction',
  'elbow_flexion',
  'overhead_reach',
  'shoulder_flexion',
  'bilateral_arm_raise',
  'shoulder_rotation',
  'shoulder_press',
  'lateral_arm_hold',
  'scapular_posture_hold',
  'neck_mobility',
  'knee_extension',
  'squat_sit_stand',
  'hand_finger_grip',
];

export const VERIFIED_TRACKER_PROFILE_SET = new Set(VERIFIED_TRACKER_PROFILES);

const LEGACY_TRACKER_ALIAS_MAP = {
  shoulder_abduction: 'shoulder_abduction',
  seated_shoulder_abduction: 'shoulder_abduction',
  'seated-shoulder-abduction': 'shoulder_abduction',
  'ex-cv-001': 'shoulder_abduction',
  elbow_flexion: 'elbow_flexion',
  seated_elbow_flexion: 'elbow_flexion',
  'seated-elbow-flexion': 'elbow_flexion',
  'ex-cv-002': 'elbow_flexion',
  overhead_reach: 'overhead_reach',
  seated_overhead_reach: 'overhead_reach',
  'seated-overhead-reach': 'overhead_reach',
  'ex-cv-003': 'overhead_reach',
  shoulder_flexion: 'shoulder_flexion',
  seated_shoulder_flexion: 'shoulder_flexion',
  'seated-shoulder-flexion': 'shoulder_flexion',
  forward_arm_raise: 'shoulder_flexion',
  seated_forward_arm_raise: 'shoulder_flexion',
  'seated-forward-arm-raise': 'shoulder_flexion',
  'seated shoulder flexion mobility': 'shoulder_flexion',
  bilateral_arm_raise: 'bilateral_arm_raise',
  wall_slide: 'bilateral_arm_raise',
  wall_slides: 'bilateral_arm_raise',
  wall_angel: 'bilateral_arm_raise',
  scapular_retraction: 'bilateral_arm_raise',
  scapular_retractions: 'bilateral_arm_raise',
  standing_scapular_retractions: 'bilateral_arm_raise',
  shoulder_rotation: 'shoulder_rotation',
  external_rotation: 'shoulder_rotation',
  internal_rotation: 'shoulder_rotation',
  shoulder_external_rotation: 'shoulder_rotation',
  shoulder_press: 'shoulder_press',
  seated_shoulder_press: 'shoulder_press',
  overhead_press: 'shoulder_press',
  lateral_arm_hold: 'lateral_arm_hold',
  seated_lateral_arm_hold: 'lateral_arm_hold',
  arm_hold_90: 'lateral_arm_hold',
  scapular_posture_hold: 'scapular_posture_hold',
  seated_scapular_posture_hold: 'scapular_posture_hold',
  posture_hold: 'scapular_posture_hold',
  neck_mobility: 'neck_mobility',
  neck_tilt: 'neck_mobility',
  cervical_stretch: 'neck_mobility',
  chin_tuck: 'neck_mobility',
  seated_neck_lateral_tilt: 'neck_mobility',
  knee_extension: 'knee_extension',
  seated_knee_extension: 'knee_extension',
  leg_extension: 'knee_extension',
  squat_sit_stand: 'squat_sit_stand',
  sit_to_stand: 'squat_sit_stand',
  mini_squat: 'squat_sit_stand',
  squat: 'squat_sit_stand',
  hand_finger_grip: 'hand_finger_grip',
  finger_extension: 'hand_finger_grip',
  hand_grip: 'hand_finger_grip',
};

const REMOVED_TRACKER_IDENTIFIERS = new Set([
  'quad_sets',
  'slr',
  'straight_leg_raises',
  'wall_crawls',
  'shoulder_wall_crawls',
]);

export function canonicalizeTrackerProfile(raw) {
  if (!raw) return null;
  const trimmed = String(raw).trim().toLowerCase();
  const underscored = trimmed.replace(/[\s-]+/g, '_');
  if (REMOVED_TRACKER_IDENTIFIERS.has(underscored) || REMOVED_TRACKER_IDENTIFIERS.has(trimmed)) {
    return null;
  }
  return LEGACY_TRACKER_ALIAS_MAP[underscored] || LEGACY_TRACKER_ALIAS_MAP[trimmed] || null;
}

export const LEGACY_DEPRECATED_YOUTUBE_IDS = [
  'QBm72rJ9pnA',
  'poD_-zaG9hk',
  'YMytSEYr2yU',
  'ouRhQE2iOI8',
  '5TRgvD7mUd0',
  '6jHsraw2NIk',
  'Yddr7HQlvIU',
  'wT8gPa-6B-c',
];

const GYM_KEYWORDS = [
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
  'quad set',
  'straight leg raise',
  'wall crawl',
  'ankle pump',
  'edema drainage',
  'photo-1571019614242-c5c5dee9f50b',
];

export function isGymOrLegacyMedia(item) {
  if (!item) return false;
  const raw =
    typeof item === 'string'
      ? item
      : [item.title, item.videoUrl, item.thumbnail, item.youtubeId, item.message, item.text, item.notes]
          .filter(Boolean)
          .join(' ');
  const lower = raw.toLowerCase();
  if (!lower) return false;
  if (LEGACY_DEPRECATED_YOUTUBE_IDS.some((id) => lower.includes(id.toLowerCase()))) return true;
  return GYM_KEYWORDS.some((kw) => lower.includes(kw));
}

export const CORE_DEFAULT_EXERCISES = [
  {
    id: 'shoulder_abduction',
    title: 'Seated Active Shoulder Abduction',
    duration: '2:00',
    thumbnail: 'https://img.youtube.com/vi/F_e3U4-Hbr8/hqdefault.jpg',
    videoUrl: 'https://www.youtube.com/embed/F_e3U4-Hbr8',
    sourceType: 'embed',
    trackerProfile: 'shoulder_abduction',
    defaultSets: 2,
    defaultReps: 10,
    instructions: 'Perform controlled repetitions within comfort range.',
    isActive: true,
    category: 'Shoulder Mobility',
    description: 'shoulder_abduction',
  },
  {
    id: 'elbow_flexion',
    title: 'Seated Elbow Flexion',
    duration: '1:45',
    thumbnail: 'https://img.youtube.com/vi/Hs6FQNoI2TM/hqdefault.jpg',
    videoUrl: 'https://www.youtube.com/embed/Hs6FQNoI2TM',
    sourceType: 'embed',
    trackerProfile: 'elbow_flexion',
    defaultSets: 3,
    defaultReps: 12,
    instructions:
      'Keep your upper arm steady at your side. Perform controlled elbow flexion and extension (~140° extended to <55° flexed) within comfort range.',
    isActive: true,
    category: 'Elbow Mobility',
    description: 'elbow_flexion',
  },
];

export const DEFAULT_CLINICAL_EXERCISES = CORE_DEFAULT_EXERCISES;

export const PROTECTED_DEFAULT_EXERCISE_IDS = new Set(
  CORE_DEFAULT_EXERCISES.map((ex) => ex.id)
);

export const VERIFIED_VIDEO_CATALOG = [
  ...CORE_DEFAULT_EXERCISES,
  {
    id: 'overhead_reach',
    title: 'Seated Overhead Reach',
    duration: '0:20',
    thumbnail: 'https://img.youtube.com/vi/tsdUM3vtr0M/hqdefault.jpg',
    videoUrl: 'https://www.youtube.com/embed/tsdUM3vtr0M',
    sourceType: 'embed',
    trackerProfile: 'overhead_reach',
    defaultSets: 3,
    defaultReps: 10,
    instructions:
      'Start with your arm resting near your side (<45°). Reach smoothly upward until vertical extension exceeds 140° with your wrist above shoulder height, then lower down.',
    isActive: true,
    category: 'Shoulder Range of Motion',
    description: 'overhead_reach',
  },
  {
    id: 'shoulder_flexion',
    title: 'Seated Shoulder Flexion Mobility',
    duration: '0:17',
    thumbnail: 'https://img.youtube.com/vi/C-fWY9chaT8/hqdefault.jpg',
    videoUrl: 'https://www.youtube.com/embed/C-fWY9chaT8',
    sourceType: 'embed',
    trackerProfile: 'shoulder_flexion',
    defaultSets: 3,
    defaultReps: 10,
    instructions:
      'Sit upright facing your webcam with your arm relaxed at your side (<35°). Lift your straight arm forward up to shoulder level (85°+), then lower smoothly back down.',
    isActive: true,
    category: 'Shoulder Mobility',
    description: 'shoulder_flexion',
  },
];

const JOINT_SUMMARY_BY_PROFILE = {
  shoulder_abduction: 'Lateral Arm Raise (<25° → >120° → <25°)',
  elbow_flexion: 'Forearm Curl (>150° → <55° → >150°)',
  overhead_reach: 'Vertical Arm Extension (<35° → >155° → <35°)',
  shoulder_flexion: 'Straight-Arm Front Lift (35° → 85°+ → 35°)',
  bilateral_arm_raise: 'Bilateral Arm Elevation (40° → 95°+ → 40°)',
  shoulder_rotation: 'Forearm Sweep Rotation (15% → 45%+)',
  shoulder_press: 'Overhead Press (<85° → >160° → <85°)',
  lateral_arm_hold: 'Static Lateral Hold (78°–105° • 10s)',
  scapular_posture_hold: 'Postural Hold (±6° Alignment • 10s)',
  neck_mobility: 'Cervical Tilt (<10° → ≥20° • brief hold)',
  knee_extension: 'Knee Extension (≤120° → ≥155° → ≤120°)',
  squat_sit_stand: 'Knee Flexion (≥155° → ≤122° → ≥155°)',
  hand_finger_grip: 'Open Palm ↔ Closed Fist / Pinch Reps',
};

export function sortLibraryTwoTier(videos = []) {
  const tier1Order = ['shoulder_abduction', 'elbow_flexion'];
  const tier1 = [];
  const tier2 = [];

  for (const defId of tier1Order) {
    const found = videos.find((v) => v.id === defId && PROTECTED_DEFAULT_EXERCISE_IDS.has(v.id));
    if (found) tier1.push(found);
  }
  for (const v of videos) {
    if (!PROTECTED_DEFAULT_EXERCISE_IDS.has(v.id)) {
      tier2.push(v);
    }
  }
  return [...tier1, ...tier2];
}

export function getClinicalCatalog(adminAddedVideos = []) {
  const formattedCore = CORE_DEFAULT_EXERCISES.map((ex) => formatLibraryVideo(ex));
  const coreById = new Set(formattedCore.map((ex) => ex.id));
  const extras = [];
  for (const raw of Array.isArray(adminAddedVideos) ? adminAddedVideos : []) {
    if (!raw || coreById.has(raw.id) || isGymOrLegacyMedia(raw)) continue;
    const formatted = formatLibraryVideo(raw);
    if (!formatted || coreById.has(formatted.id)) continue;
    coreById.add(formatted.id);
    extras.push(formatted);
  }
  return [...formattedCore, ...extras];
}

export function extractYouTubeIdFromUrl(videoOrUrl) {
  if (!videoOrUrl) return null;
  const raw =
    typeof videoOrUrl === 'string'
      ? videoOrUrl
      : String(videoOrUrl.youtubeId || videoOrUrl.videoUrl || videoOrUrl.embedUrl || '').trim();
  if (!raw) return null;
  if (/^[a-zA-Z0-9_-]{6,}$/.test(raw) && !raw.includes('/') && !raw.includes('.')) return raw;
  const match = raw.match(/(?:embed\/|shorts\/|[?&]v=|youtu\.be\/)([a-zA-Z0-9_-]{6,})/);
  return match?.[1] || null;
}

export function deriveYouTubeThumbnail(videoOrUrl, fallback = '') {
  const ytId = extractYouTubeIdFromUrl(videoOrUrl);
  if (ytId && !LEGACY_DEPRECATED_YOUTUBE_IDS.includes(ytId)) {
    return `https://img.youtube.com/vi/${ytId}/hqdefault.jpg`;
  }
  return fallback || CORE_DEFAULT_EXERCISES[0].thumbnail;
}

export function parseVideoMetaDescription(rawDescription) {
  if (!rawDescription || typeof rawDescription !== 'string') {
    return { tracker: null, allocatedDoctorIds: [] };
  }
  const trimmed = rawDescription.trim();
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed);
      const allocated = Array.isArray(parsed.allocatedDoctorIds)
        ? [...new Set(parsed.allocatedDoctorIds.map((id) => String(id).trim()).filter(Boolean))]
        : [];
      return {
        tracker: canonicalizeTrackerProfile(parsed.tracker),
        allocatedDoctorIds: allocated,
      };
    } catch {
      return { tracker: canonicalizeTrackerProfile(trimmed), allocatedDoctorIds: [] };
    }
  }
  return {
    tracker: canonicalizeTrackerProfile(trimmed),
    allocatedDoctorIds: [],
  };
}

export function serializeVideoMetaDescription(trackerProfile, allocatedDoctorIds = []) {
  const cleanIds = Array.isArray(allocatedDoctorIds)
    ? [...new Set(allocatedDoctorIds.map((id) => String(id).trim()).filter(Boolean))]
    : [];
  if (cleanIds.length > 0) {
    return JSON.stringify({ tracker: trackerProfile, allocatedDoctorIds: cleanIds });
  }
  return trackerProfile;
}

export function formatLibraryVideo(video) {
  if (!video) return video;
  const meta = parseVideoMetaDescription(video.description);
  const tracker =
    canonicalizeTrackerProfile(video.trackerProfile) ||
    meta.tracker ||
    canonicalizeTrackerProfile(video.id) ||
    'elbow_flexion';
  const isCoreDefault = PROTECTED_DEFAULT_EXERCISE_IDS.has(video.id) && video.id === tracker;
  const coreDefault = isCoreDefault ? CORE_DEFAULT_EXERCISES.find((c) => c.id === video.id) : null;
  const resolvedVideoUrl = coreDefault ? coreDefault.videoUrl : video.videoUrl;
  const resolvedThumbnail = coreDefault
    ? coreDefault.thumbnail
    : deriveYouTubeThumbnail({ videoUrl: resolvedVideoUrl }, video.thumbnail);
  const allocatedDoctorIds = isCoreDefault
    ? []
    : Array.isArray(video.allocatedDoctorIds)
      ? [...new Set(video.allocatedDoctorIds.map((id) => String(id).trim()).filter(Boolean))]
      : meta.allocatedDoctorIds;
  return {
    ...video,
    title: coreDefault ? coreDefault.title : video.title,
    duration: coreDefault ? coreDefault.duration : video.duration,
    videoUrl: resolvedVideoUrl,
    thumbnail: resolvedThumbnail,
    detectorKey: tracker,
    trackerProfile: tracker,
    trackingMode: tracker,
    exerciseKey: tracker,
    configId: tracker,
    trackingPreset: tracker,
    jointAngleSummary: JOINT_SUMMARY_BY_PROFILE[tracker] || '',
    sets: Number(video.defaultSets) || 3,
    reps: Number(video.defaultReps) || 10,
    instructions: video.instructions || coreDefault?.instructions || '',
    allocatedDoctorIds,
    isCoreDefault,
    isProtectedDefault: isCoreDefault,
    isAdminApproved: !isCoreDefault,
    tier: isCoreDefault ? 'default' : 'admin_approved',
    isActive: isCoreDefault ? true : video.isActive !== false,
  };
}

const deletedSeededVideoIds = new Set();

export function markSeededVideoDeleted(id) {
  if (id) deletedSeededVideoIds.add(id);
}

let videoSeedPromise = null;

export async function ensureInitialVideoLibrarySeeded() {
  if (videoSeedPromise) return videoSeedPromise;

  videoSeedPromise = (async () => {
    const existing = await prisma.exerciseVideo.findMany({
      select: {
        id: true,
        title: true,
        duration: true,
        thumbnail: true,
        videoUrl: true,
        sourceType: true,
        trackerProfile: true,
        defaultSets: true,
        defaultReps: true,
        instructions: true,
        isActive: true,
        category: true,
        description: true,
      },
      orderBy: { createdAt: 'asc' },
    });

    const catalogById = new Map(VERIFIED_VIDEO_CATALOG.map((v) => [v.id, v]));
    const existingIds = new Set();
    const existingTrackers = new Set();

    // Migrate legacy IDs (seated_*) -> canonical IDs, and purge gym / shoulder press / scapular items
    for (const row of existing) {
      const canonicalProfile = canonicalizeTrackerProfile(row.trackerProfile || row.id);
      const isDeprecatedOrGym = !canonicalProfile || (isGymOrLegacyMedia(row) && !catalogById.has(canonicalProfile));

      if (isDeprecatedOrGym) {
        await prisma.assignment.deleteMany({ where: { videoId: row.id } }).catch(() => {});
        await prisma.exerciseVideo.delete({ where: { id: row.id } }).catch(() => {});
        continue;
      }

      const cleanCatalog = catalogById.get(canonicalProfile);
      const isLegacyAliasRow = row.id !== canonicalProfile && Boolean(LEGACY_TRACKER_ALIAS_MAP[row.id]);

      if (isLegacyAliasRow && cleanCatalog) {
        const useCleanMedia = isGymOrLegacyMedia(row);
        await prisma.exerciseVideo.upsert({
          where: { id: canonicalProfile },
          update: {
            trackerProfile: canonicalProfile,
            description: canonicalProfile,
          },
          create: {
            ...cleanCatalog,
            title: useCleanMedia ? cleanCatalog.title : (row.title || cleanCatalog.title),
            videoUrl: useCleanMedia ? cleanCatalog.videoUrl : (row.videoUrl || cleanCatalog.videoUrl),
            thumbnail: useCleanMedia ? cleanCatalog.thumbnail : (row.thumbnail || cleanCatalog.thumbnail),
            defaultSets: row.defaultSets || cleanCatalog.defaultSets,
            defaultReps: row.defaultReps || cleanCatalog.defaultReps,
            instructions: useCleanMedia ? cleanCatalog.instructions : (row.instructions || cleanCatalog.instructions),
            isActive: row.isActive !== false,
          },
        });
        await prisma.assignment.updateMany({
          where: { videoId: row.id },
          data: { videoId: canonicalProfile },
        }).catch(() => {});
        await prisma.exerciseVideo.delete({ where: { id: row.id } }).catch(() => {});
        existingIds.add(canonicalProfile);
        existingTrackers.add(canonicalProfile);
        continue;
      }

      const isProtectedDefaultRow = PROTECTED_DEFAULT_EXERCISE_IDS.has(canonicalProfile) && row.id === canonicalProfile;
      const isStaleShoulderFlexionRow =
        row.id === 'shoulder_flexion' &&
        (String(row.videoUrl || '').includes('wT8gPa-6B-c') || row.title === 'Seated Forward Arm Raise');
      const protectedMismatch =
        isProtectedDefaultRow &&
        cleanCatalog &&
        (row.isActive === false ||
          row.videoUrl !== cleanCatalog.videoUrl ||
          row.thumbnail !== cleanCatalog.thumbnail ||
          row.title !== cleanCatalog.title);
      const needsUpdate =
        row.trackerProfile !== canonicalProfile ||
        protectedMismatch ||
        isStaleShoulderFlexionRow ||
        (isGymOrLegacyMedia(row) && cleanCatalog);
      if (needsUpdate) {
        const preservedAlloc = parseVideoMetaDescription(row.description).allocatedDoctorIds;
        await prisma.exerciseVideo.update({
          where: { id: row.id },
          data: {
            trackerProfile: canonicalProfile,
            description: serializeVideoMetaDescription(canonicalProfile, isProtectedDefaultRow ? [] : preservedAlloc),
            ...(isProtectedDefaultRow ? { isActive: true } : {}),
            ...(((isGymOrLegacyMedia(row) || isStaleShoulderFlexionRow || isProtectedDefaultRow) && cleanCatalog)
              ? {
                  title: cleanCatalog.title,
                  videoUrl: cleanCatalog.videoUrl,
                  thumbnail: cleanCatalog.thumbnail,
                  category: cleanCatalog.category,
                  instructions: cleanCatalog.instructions,
                }
              : {}),
          },
        });
      }

      existingIds.add(row.id);
      existingTrackers.add(canonicalProfile);
    }

    // Tier 1 Baseline (Default #1 shoulder_abduction, Default #2 elbow_flexion) + Tier 2 short single-person demos
    const initialSeeds = [...VERIFIED_VIDEO_CATALOG];
    const baseTime = 1700000000000;
    for (let idx = 0; idx < initialSeeds.length; idx += 1) {
      const v = initialSeeds[idx];
      if (existingIds.has(v.id) || deletedSeededVideoIds.has(v.id)) {
        continue;
      }
      await prisma.exerciseVideo.create({
        data: {
          ...v,
          createdAt: new Date(baseTime + idx * 100),
        },
      });
      existingIds.add(v.id);
      existingTrackers.add(v.trackerProfile);
    }
  })().finally(() => {
    videoSeedPromise = null;
  });

  return videoSeedPromise;
}

export const getVideos = async (req, res) => {
  try {
    await ensureInitialVideoLibrarySeeded();

    const { category, search, includeInactive, doctorId } = req.query;
    const where = {
      trackerProfile: { in: VERIFIED_TRACKER_PROFILES },
      ...(includeInactive === 'true' ? {} : { isActive: true }),
    };

    if (category) {
      where.category = category;
    }

    if (search) {
      where.title = {
        contains: search,
        mode: 'insensitive',
      };
    }

    const dbVideos = await prisma.exerciseVideo.findMany({
      where,
      orderBy: { createdAt: 'asc' },
    });

    const formattedList = dbVideos.map(formatLibraryVideo);
    const doctorScoped = doctorId
      ? formattedList.filter(
          (v) =>
            v.isCoreDefault ||
            !Array.isArray(v.allocatedDoctorIds) ||
            v.allocatedDoctorIds.length === 0 ||
            v.allocatedDoctorIds.includes(String(doctorId).trim())
        )
      : formattedList;

    return res.json(sortLibraryTwoTier(doctorScoped));
  } catch (error) {
    if (isDbConnectionError(error)) {
      const { doctorId, category, search, includeInactive } = req.query;
      const store = await readLocalStore();
      let list = store.videos
        .filter((v) => includeInactive === 'true' || v.isActive !== false)
        .map(formatLibraryVideo);
      if (category) list = list.filter((v) => v.category === category);
      if (search) {
        const q = String(search).toLowerCase();
        list = list.filter((v) => (v.title || '').toLowerCase().includes(q));
      }
      if (doctorId) {
        list = list.filter(
          (v) =>
            v.isCoreDefault ||
            !Array.isArray(v.allocatedDoctorIds) ||
            v.allocatedDoctorIds.length === 0 ||
            v.allocatedDoctorIds.includes(String(doctorId).trim())
        );
      }
      return res.json(sortLibraryTwoTier(list));
    }
    console.error('Error fetching videos:', error);
    res.status(500).json({ error: 'Failed to fetch exercise videos' });
  }
};

export const getVideoById = async (req, res) => {
  try {
    await ensureInitialVideoLibrarySeeded();
    const { id } = req.params;
    const canonicalId = canonicalizeTrackerProfile(id) || id;
    let video = await prisma.exerciseVideo.findUnique({ where: { id: canonicalId } });
    if (!video && canonicalId !== id) {
      video = await prisma.exerciseVideo.findUnique({ where: { id } });
    }
    if (!video || !VERIFIED_TRACKER_PROFILE_SET.has(canonicalizeTrackerProfile(video.trackerProfile))) {
      return res.status(404).json({ error: 'Video not found in verified upper-body library' });
    }
    res.json(formatLibraryVideo(video));
  } catch (error) {
    if (isDbConnectionError(error)) {
      const store = await readLocalStore();
      const canonicalId = canonicalizeTrackerProfile(req.params.id) || req.params.id;
      const found = store.videos.find((v) => v.id === canonicalId || v.id === req.params.id);
      if (!found) return res.status(404).json({ error: 'Video not found in verified upper-body library' });
      return res.json(formatLibraryVideo(found));
    }
    console.error('Error fetching video:', error);
    res.status(500).json({ error: 'Failed to fetch video' });
  }
};
