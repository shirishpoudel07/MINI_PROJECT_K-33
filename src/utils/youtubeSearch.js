import { inferBestDetectorKeyFromTitle, isGymOrLegacyVideo } from '../data/verifiedExercises';

const ENV_YOUTUBE_API_KEY = String(import.meta.env.VITE_YOUTUBE_API_KEY || '')
  .trim()
  .replace(/^['"]+|['"]+$/g, '');

export const DOCTOR_YOUTUBE_BLOCKED_TERMS =
  /\b(gym\s*workout|bodybuild(?:ing|er)?|hypertrophy|barbell|bench\s*press|deadlift|crossfit|weightlift(?:ing)?|9\s*shoulder|chest\s*workout|arm\s*workout|leg\s*day|six\s*pack|shredded|powerlifting|hiit|fitness\s*challenge|podcast|lecture|webinar|interview|seminar|q\s*&\s*a|full\s*routine|30\s*min|45\s*min|60\s*min|quad\s*set|straight\s*leg|wall\s*crawl|ankle\s*pump|edema\s*drainage|squat|lunge|plank|floor\s*workout|running|compilation|top\s*10|follow\s*along\s*class|group\s*class|couple|partner\s*workout|#shorts)\b/i;

const DEFAULT_EMPTY_UPPER_BODY_QUERY =
  'upper body physical therapy shoulder elbow wrist rehabilitation exercise';
const REQUIRED_CLINICAL_SUFFIX =
  'physical therapy rehabilitation exercise';
const NEGATIVE_FITNESS_EXCLUSIONS =
  '-squat -lunge -plank -floor -running -gym -bodybuilding -crossfit';
export const SHORT_REHAB_MAX_SECONDS = 240; // 4 minutes

/**
 * Infer default clinical target joint category for doctor allocation modal.
 */
export function inferTargetJointFromExercise(exerciseOrTitle = {}) {
  const text = typeof exerciseOrTitle === 'string'
    ? exerciseOrTitle.toLowerCase()
    : `${exerciseOrTitle?.title || ''} ${exerciseOrTitle?.detectorKey || ''} ${exerciseOrTitle?.trackerProfile || ''}`.toLowerCase();
  if (text.includes('elbow') || text.includes('bicep') || text.includes('tricep')) {
    return 'Elbow';
  }
  if (text.includes('wrist') || text.includes('forearm') || text.includes('hand') || text.includes('finger')) {
    return 'Wrist/Upper Body';
  }
  return 'Shoulder';
}

/**
 * Parse ISO 8601 duration (e.g. "PT2M15S") into total seconds.
 */
export function parseIsoDurationSeconds(isoDuration = '') {
  const match = String(isoDuration || '').match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i);
  if (!match) return null;
  const hours = Number(match[1] || 0);
  const minutes = Number(match[2] || 0);
  const seconds = Number(match[3] || 0);
  return hours * 3600 + minutes * 60 + seconds;
}

/**
 * Format duration seconds cleanly as M:SS (or H:MM:SS).
 */
export function formatDurationLabel(totalSeconds) {
  if (!Number.isFinite(totalSeconds) || totalSeconds < 0) return 'YouTube';
  const secs = Math.round(totalSeconds);
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}

/**
 * Build MediaPipe-friendly upper-body clinical rehabilitation search query:
 * - If search input is empty: defaults to seated upper-body shoulder abduction / elbow flexion ROM
 * - Appends "seated upper body physical therapy range of motion single person"
 * - Excludes lower-body, floor, and commercial gym terms
 */
export function buildDoctorClinicalYouTubeQuery(rawQuery) {
  const stripped = String(rawQuery || '')
    .replace(/\b(gym|workout|bodybuilding|hypertrophy|dumbbell|barbell|weightlifting|crossfit|squat|lunge|plank|running|floor)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const base = stripped || DEFAULT_EMPTY_UPPER_BODY_QUERY;
  const withClinical = base === DEFAULT_EMPTY_UPPER_BODY_QUERY ||
    /physical\s+therapy|physiotherapy|rehab(?:ilitation)?/i.test(base)
    ? base
    : `${base} ${REQUIRED_CLINICAL_SUFFIX}`;
  return `${withClinical} ${NEGATIVE_FITNESS_EXCLUSIONS}`;
}

export function decodeHtmlEntities(text = '') {
  return String(text || '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

export function hasConfiguredYouTubeApiKey() {
  return Boolean(ENV_YOUTUBE_API_KEY);
}

/**
 * Search YouTube Data API v3 using VITE_YOUTUBE_API_KEY for clinical rehab demonstrations.
 * Defaults to short (< 4 min / <= 240s) direct exercise instructions.
 */
export async function searchClinicalYouTubeVideos(
  rawQuery,
  { maxResults = 24, durationFilter = 'any' } = {}
) {
  if (!ENV_YOUTUBE_API_KEY) {
    throw new Error(
      'YouTube Data API v3 key is not configured. Set VITE_YOUTUBE_API_KEY in .env and restart Vite.'
    );
  }

  const clinicalQuery = buildDoctorClinicalYouTubeQuery(rawQuery);
  const validApiDuration =
    durationFilter === 'short' || durationFilter === 'medium' || durationFilter === 'long'
      ? `&videoDuration=${durationFilter}`
      : '';
  const fetchCount = Math.min(35, Math.max(Number(maxResults) || 24, 30));
  const endpoint = `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&videoEmbeddable=true${validApiDuration}&safeSearch=strict&maxResults=${fetchCount}&q=${encodeURIComponent(
    clinicalQuery
  )}&key=${encodeURIComponent(ENV_YOUTUBE_API_KEY)}`;

  const resp = await fetch(endpoint);
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    const apiMsg = String(data?.error?.message || '').trim();
    const apiStatus = String(data?.error?.status || '').trim();
    const apiReasons = (Array.isArray(data?.error?.errors) ? data.error.errors : [])
      .map((e) => e?.reason)
      .filter(Boolean);

    if (
      resp.status === 403 &&
      (apiStatus === 'PERMISSION_DENIED' ||
        apiMsg.toLowerCase().includes('permission denied on the service') ||
        apiReasons.includes('forbidden'))
    ) {
      throw new Error(
        'YouTube API returned 403 Permission Denied: enable "YouTube Data API v3" (youtube.googleapis.com) in Google Cloud Console and allow it under API Key Restrictions.'
      );
    }
    if (resp.status === 403 && apiReasons.includes('quotaExceeded')) {
      throw new Error(
        'YouTube Data API daily quota exceeded for this key. Showing verified local clinical exercises below.'
      );
    }
    throw new Error(apiMsg || `YouTube API request failed (HTTP ${resp.status}).`);
  }

  const rawItems = Array.isArray(data.items) ? data.items : [];
  const candidateIds = rawItems.map((it) => it?.id?.videoId).filter(Boolean);

  // Fetch exact video durations via videos.list (contentDetails) to verify <= 4 min and show duration badges
  const durationMap = new Map();
  if (candidateIds.length > 0) {
    try {
      const detailsUrl = `https://www.googleapis.com/youtube/v3/videos?part=contentDetails&id=${encodeURIComponent(
        candidateIds.join(',')
      )}&key=${encodeURIComponent(ENV_YOUTUBE_API_KEY)}`;
      const detailsResp = await fetch(detailsUrl);
      if (detailsResp.ok) {
        const detailsData = await detailsResp.json().catch(() => ({}));
        for (const vid of Array.isArray(detailsData.items) ? detailsData.items : []) {
          const secs = parseIsoDurationSeconds(vid?.contentDetails?.duration);
          if (vid?.id && secs !== null) {
            durationMap.set(vid.id, secs);
          }
        }
      }
    } catch {
      // If details request fails transiently, rely on search.list videoDuration filter cleanly
    }
  }

  const items = rawItems
    .map((item) => {
      const ytId = item?.id?.videoId;
      const rawTitle = item?.snippet?.title || '';
      const rawChannel = item?.snippet?.channelTitle || '';
      if (!ytId || !rawTitle) return null;

      const title = decodeHtmlEntities(rawTitle).trim();
      const channelTitle = decodeHtmlEntities(rawChannel).trim();
      if (DOCTOR_YOUTUBE_BLOCKED_TERMS.test(`${title} ${channelTitle}`)) return null;

      const durationSeconds = durationMap.has(ytId) ? durationMap.get(ytId) : null;
      // Filter out ultra-short bumper clips (<20s) while keeping concise 30s-4m rehab demos
      if (durationSeconds !== null && durationSeconds <= 20) {
        return null;
      }
      if (durationFilter === 'short' && durationSeconds !== null && durationSeconds > SHORT_REHAB_MAX_SECONDS) {
        return null;
      }
      if (durationFilter === 'medium' && durationSeconds !== null && durationSeconds > 1200) {
        return null;
      }

      const videoUrl = `https://www.youtube.com/embed/${ytId}`;
      const thumbnail =
        item?.snippet?.thumbnails?.high?.url ||
        item?.snippet?.thumbnails?.medium?.url ||
        `https://img.youtube.com/vi/${ytId}/hqdefault.jpg`;

      if (isGymOrLegacyVideo({ title, youtubeId: ytId, videoUrl })) {
        return null;
      }

      const suggestedTracker = inferBestDetectorKeyFromTitle(title) || 'shoulder_abduction';

      return {
        id: `vid_yt_${ytId}`,
        videoId: `vid_yt_${ytId}`,
        youtubeId: ytId,
        title,
        channelTitle: channelTitle || 'YouTube Clinical Rehab',
        description: decodeHtmlEntities(item?.snippet?.description || '').trim(),
        thumbnail: `https://img.youtube.com/vi/${ytId}/hqdefault.jpg`,
        previewThumbnail: thumbnail,
        videoUrl,
        durationSeconds,
        duration: durationSeconds !== null ? formatDurationLabel(durationSeconds) : (durationFilter === 'short' ? '< 4 min' : 'YouTube'),
        category: 'Clinical YouTube Rehab',
        targetJoint: inferTargetJointFromExercise(title),
        detectorKey: suggestedTracker,
        trackerProfile: suggestedTracker,
        trackingMode: suggestedTracker,
        exerciseKey: suggestedTracker,
        configId: suggestedTracker,
        trackingPreset: suggestedTracker,
        isYouTubeResult: true,
      };
    })
    .filter(Boolean)
    .slice(0, maxResults);

  return items;
}
