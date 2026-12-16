import React, { useState, useRef, useMemo, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { 
  PlayCircle, 
  PauseCircle, 
  Plus, 
  CheckCircle2, 
  FileVideo, 
  Edit3, 
  Maximize2, 
  Minimize2,
  X, 
  Volume2, 
  VolumeX, 
  Dumbbell, 
  ArrowUp, 
  ArrowDown, 
  Search, 
  Trash2, 
  MessageSquare, 
  Sparkles, 
  Check, 
  Layers,
  Bell,
  Video,
  Eye,
  UserCheck,
  AlertCircle,
  Loader2,
  LayoutGrid,
  List,
  Clock,
  Sliders,
  Upload,
  Download
} from 'lucide-react';
import { availableVideos, resolveYouTubeEmbedUrl, normalizeAssignedExercises, getExerciseDedupKey, sanitizeClinicalNote } from '../data/mockData';
import { VERIFIED_DETECTOR_PROFILES, resolveVerifiedExercise, resolveClinicalThumbnail, isGymOrLegacyVideo } from '../data/verifiedExercises';
import {
  resolveUpperBodyExerciseConfig,
  saveCalibratedBenchmark,
  exportCalibrationProfileJson,
} from '../config/upperBodyRehabConfig';
import { calibrateFromReferenceVideo } from '../utils/referenceVideoCalibrator';
import { ensureVerifiedVideoLibrary, filterVideosForDoctor } from '../utils/adminStore';
import { isPatientAssignedToDoctor } from '../utils/doctorHelpers';
import { searchClinicalYouTubeVideos, hasConfiguredYouTubeApiKey, inferTargetJointFromExercise } from '../utils/youtubeSearch';
import { sounds } from '../utils/soundEffects';
import { createNotification, fetchVideos, getSocket, sendMessage, syncPatientExercises } from '../api/client';

const QUICK_YT_REHAB_CHIPS = [
  'Seated Elbow Flexion',
  'Active Shoulder Abduction',
  'Seated Overhead Reach',
  'Wrist & Forearm Mobility',
];

const TARGET_JOINT_OPTIONS = ['Shoulder', 'Elbow', 'Wrist/Upper Body'];

export default function VideoAssignment({ 
  patient, 
  patients = [],
  videoLibrary: propVideoLibrary = null,
  currentDoctor = null,
  onAssignVideo, 
  onSendMessage = null,
  _onToggleCollapse = null,
  isExpanded = true,
  onToggleExpand = null,
  onUpdatePatient = null,
  onSwitchToChat = null
}) {
  const [selectedActiveId, setSelectedActiveId] = useState(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [playbackSpeed, setPlaybackSpeed] = useState(1);
  const [activeSubView, setActiveSubView] = useState('routine'); // 'routine' | 'catalog' | 'youtube'
  const [catalogCategory, setCatalogCategory] = useState('All');
  const [catalogSearch, setCatalogSearch] = useState('');
  const [catalogViewMode, setCatalogViewMode] = useState('grid'); // 'grid' | 'list'
  const [previewModalVideo, setPreviewModalVideo] = useState(null);
  const [isCalibratingVideo, setIsCalibratingVideo] = useState(false);
  const [calibProgress, setCalibProgress] = useState(0);
  const [calibResult, setCalibResult] = useState(null);
  const [calibError, setCalibError] = useState('');

  // Direct Clinical YouTube SearchState (Doctor Portal)
  const [ytQuery, setYtQuery] = useState('');
  const [ytDurationFilter, setYtDurationFilter] = useState('any'); // 'any' | 'short' (< 4 min) | 'medium' (4-20 min)
  const [ytResults, setYtResults] = useState([]);
  const [ytSearching, setYtSearching] = useState(false);
  const [ytSearchError, setYtSearchError] = useState('');
  const [ytHasSearched, setYtHasSearched] = useState(false);

  // Modal & Toast States
  const [isMaximized, setIsMaximized] = useState(false);
  const [modalVideo, setModalVideo] = useState(null);
  const [isModalPlaying, setIsModalPlaying] = useState(false);
  const [prescribingVideo, setPrescribingVideo] = useState(null);
  const [targetPatientId, setTargetPatientId] = useState(patient?.id || '');
  const [targetJoint, setTargetJoint] = useState('Shoulder');
  const [selectedTrackerProfile, setSelectedTrackerProfile] = useState('shoulder_abduction');
  const [isAllocating, setIsAllocating] = useState(false);
  const [editingVideo, setEditingVideo] = useState(null);
  const [customSets, setCustomSets] = useState(3);
  const [customReps, setCustomReps] = useState(10);
  const [customNotes, setCustomNotes] = useState('');
  const [actionToast, setActionToast] = useState('');
  const [notifyStatus, setNotifyStatus] = useState('idle'); // 'idle' | 'sending' | 'sent' | 'error'
  const [fetchedLibraryVideos, setFetchedLibraryVideos] = useState(() => availableVideos);
  const libraryVideos = useMemo(() => {
    const source = Array.isArray(propVideoLibrary) ? propVideoLibrary : fetchedLibraryVideos;
    // Two-tier protection: Tier 1 permanent defaults + Admin-approved active videos allocated to this doctor (or All Doctors)
    const twoTierGuaranteed = ensureVerifiedVideoLibrary(source);
    const doctorScoped = filterVideosForDoctor(twoTierGuaranteed, currentDoctor?.id);
    return doctorScoped
      .filter((v) => v && v.isActive !== false && !isGymOrLegacyVideo(v))
      .map((v) => {
        const verified = resolveVerifiedExercise(v);
        if (!verified) return null;
        return {
          ...v,
          detectorKey: verified.detectorKey || verified.id,
          trackerProfile: verified.id,
          trackingMode: verified.id,
          exerciseKey: verified.id,
          configId: verified.id,
          trackingPreset: verified.id,
          jointAngleSummary: v.jointAngleSummary || verified.jointAngleSummary || verified.metricLabel,
        };
      })
      .filter(Boolean);
  }, [propVideoLibrary, fetchedLibraryVideos, currentDoctor?.id]);
  
  const videoRef = useRef(null);
  const modalVideoRef = useRef(null);
  const heroTheaterRef = useRef(null);

  // Sync Clinical Video Library strictly from Hospital Video Library (active videos only)
  useEffect(() => {
    if (Array.isArray(propVideoLibrary)) return undefined;
    let isMounted = true;
    const loadLibrary = () => {
      fetchVideos()
        .then((data) => {
          if (isMounted && Array.isArray(data)) {
            setFetchedLibraryVideos(data);
          }
        })
        .catch(() => {
          // Backend unreachable; keep offline catalog defaults
        });
    };
    loadLibrary();

    const socket = getSocket();
    if (socket) {
      socket.on('video_library_updated', loadLibrary);
    }
    return () => {
      isMounted = false;
      if (socket) {
        socket.off('video_library_updated', loadLibrary);
      }
    };
  }, [propVideoLibrary]);

  // Escape key dismissal for in-app preview / allocate modals
  useEffect(() => {
    if (!previewModalVideo && !prescribingVideo && !editingVideo) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        setPreviewModalVideo(null);
        setPrescribingVideo(null);
        setEditingVideo(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [previewModalVideo, prescribingVideo, editingVideo]);

  const assignedActivePatients = useMemo(() => {
    const list = Array.isArray(patients) ? patients : [];
    const filtered = list.filter(
      (p) =>
        p &&
        p.status !== 'deactivated' &&
        p.isActive !== false &&
        (!currentDoctor || isPatientAssignedToDoctor(p, currentDoctor))
    );
    if (patient && patient.status !== 'deactivated' && patient.isActive !== false && !filtered.some((p) => p.id === patient.id)) {
      return [patient, ...filtered];
    }
    return filtered;
  }, [patients, currentDoctor, patient]);

  const rawActiveVideos = patient?.activeVideos;
  const activeVideos = useMemo(() => {
    return normalizeAssignedExercises(rawActiveVideos, [], libraryVideos);
  }, [rawActiveVideos, libraryVideos]);

  // Determine current active video index and object (allow library preview without altering prescribed list)
  const previewVideo = selectedActiveId ? libraryVideos.find(v => v.id === selectedActiveId) : null;
  const activeVideoId = (selectedActiveId && activeVideos.some(v => v.id === selectedActiveId))
    ? selectedActiveId
    : activeVideos[0]?.id || previewVideo?.id || null;

  const currentIndex = activeVideos.findIndex(v => v.id === activeVideoId);
  const safeIndex = currentIndex >= 0 ? currentIndex : 0;
  const currentVideo = (currentIndex >= 0 ? activeVideos[currentIndex] : null) || previewVideo || null;
  const hasPrev = currentIndex > 0;
  const hasNext = currentIndex >= 0 && currentIndex < activeVideos.length - 1;

  // Notification toast helper
  const showToast = (msg) => {
    setActionToast(msg);
    try { sounds.playSend(); } catch {}
    setTimeout(() => setActionToast(''), 3500);
  };

  // Stepping through exercises in exact order
  const handleSelectStep = (videoId) => {
    setSelectedActiveId(videoId);
    setIsPlaying(true);
    try { sounds.playSend(); } catch {}
    heroTheaterRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };

  // Reorder exercises: Move earlier or later in routine sequence
  const handleMoveStep = (idx, direction) => {
    const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (targetIdx < 0 || targetIdx >= activeVideos.length) return;
    
    const newVideos = [...activeVideos];
    const temp = newVideos[idx];
    newVideos[idx] = newVideos[targetIdx];
    newVideos[targetIdx] = temp;
    
    if (onUpdatePatient) {
      onUpdatePatient({ ...patient, activeVideos: newVideos });
    }
    syncPatientExercises(patient.id, newVideos).catch(() => {});
    showToast(`Reordered: "${temp.title}" moved to Step ${targetIdx + 1}`);
  };

  // Remove exercise from patient routine
  const handleRemoveStep = (videoId, title) => {
    if (!window.confirm(`Remove "${title}" from ${patient.name}'s recovery routine?`)) return;
    const newVideos = activeVideos.filter(v => v.id !== videoId);
    if (onUpdatePatient) {
      onUpdatePatient({ ...patient, activeVideos: newVideos });
    }
    syncPatientExercises(patient.id, newVideos).catch(() => {});
    if (activeVideoId === videoId && newVideos.length > 0) {
      setSelectedActiveId(newVideos[0].id);
    }
    showToast(`Removed "${title}" from routine.`);
  };

  // Open dosage editor for existing routine
  const handleStartEdit = (video) => {
    const verified = resolveVerifiedExercise(video);
    setEditingVideo(video);
    setCustomSets(video.sets || 3);
    setCustomReps(video.reps || 10);
    setCustomNotes(
      sanitizeClinicalNote(
        video.notes,
        video.instructions || verified?.instructions || 'Keep upper arm steady; move smoothly and with control.'
      )
    );
  };

  const handleSaveEdit = () => {
    if (!editingVideo) return;
    const verified = resolveVerifiedExercise(editingVideo);
    const sanitized = sanitizeClinicalNote(
      customNotes,
      sanitizeClinicalNote(editingVideo.notes, verified?.instructions || 'Keep upper arm steady; move smoothly and with control.')
    );
    const newVideos = activeVideos.map(v => {
      if (v.id === editingVideo.id) {
        return {
          ...v,
          sets: Number(customSets) || 3,
          reps: Number(customReps) || 10,
          notes: sanitized,
          instructions: sanitized,
          guidedMode: v.guidedMode || v.detectorKey || verified?.detectorKey || verified?.id,
        };
      }
      return v;
    });
    if (onUpdatePatient) {
      onUpdatePatient({ ...patient, activeVideos: newVideos });
    }
    syncPatientExercises(patient.id, newVideos).catch(() => {});
    setEditingVideo(null);
    showToast(`Updated dosage for "${editingVideo.title}"!`);
  };

  // Direct Clinical YouTube Search powered by VITE_YOUTUBE_API_KEY
  const handleYouTubeSearch = async (e, overrideQuery, overrideDuration) => {
    if (e?.preventDefault) e.preventDefault();
    const rawTerm = overrideQuery !== undefined ? overrideQuery : ytQuery;
    const activeDuration = overrideDuration !== undefined ? overrideDuration : ytDurationFilter;
    if (overrideQuery !== undefined) {
      setYtQuery(overrideQuery);
    }
    setYtSearchError('');
    setYtSearching(true);
    setYtHasSearched(true);
    try {
      const items = await searchClinicalYouTubeVideos(rawTerm, {
        maxResults: 24,
        durationFilter: activeDuration,
      });
      setYtResults(items.slice(0, 24));
      if (items.length === 0) {
        setYtSearchError(
          activeDuration === 'medium'
            ? 'No 4–20 min single-person upper-body videos matched. Try another query or switch duration filter.'
            : 'No single-person clinical rehabilitation videos matched after safety filtering. Try another movement query.'
        );
      }
    } catch (err) {
      const tokens = String(rawTerm || '')
        .toLowerCase()
        .split(/\s+/)
        .map((t) => t.replace(/[^a-z0-9]/g, ''))
        .filter((t) => t.length >= 3);
      const matchedFallback = (
        tokens.length > 0
          ? libraryVideos.filter((v) => {
              const hay = `${v.title || ''} ${v.category || ''} ${v.targetJoint || ''} ${v.detectorKey || ''} ${v.instructions || ''}`.toLowerCase();
              return tokens.some((tok) => hay.includes(tok));
            })
          : libraryVideos
      );
      const fallbackList = (matchedFallback.length > 0 ? matchedFallback : libraryVideos).map((v) => ({
        ...v,
        youtubeId: v.youtubeId || v.id,
        channelTitle: v.channelTitle || v.category || 'Verified Clinical Rehab Library',
        previewThumbnail: v.previewThumbnail || v.thumbnail,
        isOfflineFallback: true,
      }));
      setYtResults(fallbackList.slice(0, 18));
      setYtSearchError(
        `${err.message || 'Unable to query YouTube Data API v3.'}${
          fallbackList.length > 0 ? ' Showing matching verified exercises from your clinical library below.' : ''
        }`
      );
    } finally {
      setYtSearching(false);
    }
  };

  const handleOpenPreviewModal = (video) => {
    if (!video) return;
    setCalibResult(null);
    setCalibError('');
    setCalibProgress(0);
    setPreviewModalVideo(video);
  };

  const handleRunVideoCalibration = async (fileOrUrl) => {
    if (!previewModalVideo) return;
    let objectUrl = null;
    let videoSource = '';
    if (fileOrUrl instanceof File) {
      objectUrl = URL.createObjectURL(fileOrUrl);
      videoSource = objectUrl;
    } else if (typeof fileOrUrl === 'string' && fileOrUrl.trim()) {
      videoSource = fileOrUrl.trim();
    }
    if (!videoSource) return;

    setIsCalibratingVideo(true);
    setCalibError('');
    setCalibProgress(0);
    setCalibResult(null);
    try {
      const result = await calibrateFromReferenceVideo({
        videoSource,
        exerciseOrConfig: previewModalVideo,
        onProgress: setCalibProgress,
      });
      setCalibResult(result);
    } catch (err) {
      setCalibError(err?.message || 'Unable to calibrate angles from video.');
    } finally {
      setIsCalibratingVideo(false);
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    }
  };

  const handleApplyCalibratedThresholds = () => {
    if (!calibResult) return;
    saveCalibratedBenchmark(calibResult.exerciseId, {
      targetMinDeg: calibResult.targetMinDeg,
      targetMaxDeg: calibResult.targetMaxDeg,
      repStartDeg: calibResult.repStartDeg,
      repPeakDeg: calibResult.repPeakDeg,
    });
    showToast(
      `Saved calibrated ROM (${calibResult.targetMinDeg}°–${calibResult.targetMaxDeg}°) for ${calibResult.exerciseName}`
    );
  };

  const handleQuickUpdateAllocatedStep = (videoId, patch) => {
    const newVideos = activeVideos.map((v) =>
      v.id === videoId ? { ...v, ...patch } : v
    );
    if (onUpdatePatient) {
      onUpdatePatient({ ...patient, activeVideos: newVideos });
    }
    syncPatientExercises(patient.id, newVideos).catch(() => {});
  };

  // Open Allocate modal from YouTube search card, library card, or preview modal
  const handleStartPrescribe = (video) => {
    const isYtCard = Boolean(
      video?.isYouTubeResult ||
      String(video?.id || '').startsWith('vid_yt_') ||
      String(video?.videoId || '').startsWith('vid_yt_')
    );
    const selected = isYtCard
      ? video
      : (libraryVideos.find((v) => v.id === video?.id) || video || libraryVideos[0]);
    if (!selected) {
      showToast('Select a verified exercise or search YouTube first.');
      return;
    }

    if (isGymOrLegacyVideo(selected)) {
      showToast('Gym and unverified fitness videos are blocked. Choose a clinical rehabilitation demonstration.');
      return;
    }

    const verifiedTracker = resolveVerifiedExercise(selected);
    const defaultTrackerId =
      verifiedTracker?.id ||
      selected.detectorKey ||
      selected.trackerProfile ||
      'shoulder_abduction';

    setPreviewModalVideo(null);
    setTargetPatientId(patient?.id || assignedActivePatients[0]?.id || '');
    setTargetJoint(selected.targetJoint || inferTargetJointFromExercise(selected));
    setSelectedTrackerProfile(defaultTrackerId);
    setPrescribingVideo({
      ...(verifiedTracker || {}),
      ...selected,
      id: selected.id || (selected.youtubeId ? `vid_yt_${selected.youtubeId}` : defaultTrackerId),
      videoId: selected.videoId || selected.id || (selected.youtubeId ? `vid_yt_${selected.youtubeId}` : defaultTrackerId),
      detectorKey: defaultTrackerId,
      trackerProfile: defaultTrackerId,
      trackingMode: defaultTrackerId,
      exerciseKey: defaultTrackerId,
      configId: defaultTrackerId,
      trackingPreset: defaultTrackerId,
      jointAngleSummary:
        selected.jointAngleSummary ||
        verifiedTracker?.jointAngleSummary ||
        verifiedTracker?.metricLabel ||
        '',
    });
    setCustomSets(Number(selected.defaultSets || selected.sets || verifiedTracker?.sets) || 3);
    setCustomReps(Number(selected.defaultReps || selected.reps || verifiedTracker?.reps) || 10);
    setCustomNotes(
      selected.instructions ||
        verifiedTracker?.instructions ||
        'Perform controlled single-person repetitions within comfortable range.'
    );
  };

  const handleConfirmPrescribe = async () => {
    if (!prescribingVideo) return;
    const resolvedTargetId = targetPatientId || patient?.id;
    const targetPatient = assignedActivePatients.find((p) => p.id === resolvedTargetId) || patient;
    if (!resolvedTargetId || !targetPatient) {
      showToast('Select an active assigned patient to allocate this exercise.');
      return;
    }

    const targetCurrentVideos = Array.isArray(targetPatient.activeVideos) ? targetPatient.activeVideos : [];
    const targetKey = getExerciseDedupKey(prescribingVideo);
    if (targetCurrentVideos.some((v) => getExerciseDedupKey(v) === targetKey || v.videoId === prescribingVideo.videoId)) {
      setPrescribingVideo(null);
      if (resolvedTargetId === patient?.id) {
        setSelectedActiveId(prescribingVideo.id);
        setActiveSubView('routine');
      }
      showToast(`"${prescribingVideo.title}" is already prescribed in ${targetPatient.name}'s routine.`);
      return;
    }

    const chosenProfile =
      VERIFIED_DETECTOR_PROFILES.find((p) => p.id === selectedTrackerProfile || p.detectorKey === selectedTrackerProfile) ||
      resolveVerifiedExercise(prescribingVideo) ||
      VERIFIED_DETECTOR_PROFILES[0];
    const resolvedMode = chosenProfile?.id || selectedTrackerProfile || 'shoulder_abduction';

    const assignedObj = {
      ...(chosenProfile || {}),
      ...prescribingVideo,
      id: prescribingVideo.id,
      videoId: prescribingVideo.videoId || prescribingVideo.id,
      detectorKey: resolvedMode,
      trackerProfile: resolvedMode,
      trackingMode: resolvedMode,
      exerciseKey: resolvedMode,
      configId: resolvedMode,
      trackingPreset: resolvedMode,
      jointAngleSummary:
        chosenProfile?.jointAngleSummary ||
        prescribingVideo.jointAngleSummary ||
        chosenProfile?.metricLabel ||
        '',
      title: prescribingVideo.title,
      sets: Number(customSets) || Number(prescribingVideo.defaultSets) || 3,
      reps: Number(customReps) || Number(prescribingVideo.defaultReps) || 10,
      targetJoint,
      notes: customNotes.trim() || prescribingVideo.instructions || 'Perform steady repetitions in pain-free range.',
      instructions: customNotes.trim() || prescribingVideo.instructions || 'Perform steady repetitions in pain-free range.',
      doctorId: currentDoctor?.id || null,
    };

    setIsAllocating(true);
    try {
      await onAssignVideo(resolvedTargetId, assignedObj);
      setPrescribingVideo(null);
      setPreviewModalVideo(null);
      if (resolvedTargetId === patient?.id) {
        setSelectedActiveId(assignedObj.id);
        setActiveSubView('routine');
      }
      showToast(`Allocated "${assignedObj.title}" to ${targetPatient.name}'s care plan.`);
    } finally {
      setIsAllocating(false);
    }
  };

  // Dispatch persistent care plan update notification AND post completed plan into patient chat
  const handleNotifyPatientPlan = async () => {
    const firstVideo = activeVideos[0];
    if (!firstVideo || !patient?.id) {
      showToast(`No exercises prescribed yet for ${patient?.name || 'this patient'}. Prescribe a verified exercise from the library first.`);
      return;
    }

    const doctorDisplayName = currentDoctor?.name || patient.assignedDoctor || 'Attending Clinician';
    const summaryList = activeVideos.map(v => `${v.title} (${v.sets || 3}x${v.reps || 10})`).join(', ');
    const notificationMessage = `${doctorDisplayName} updated your care plan (${activeVideos.length} ${activeVideos.length === 1 ? 'exercise' : 'exercises'}): ${summaryList}.`;

    const planLines = activeVideos
      .map((v, idx) => `${idx + 1}. ${v.title} — ${v.sets || 3} sets × ${v.reps || 10} reps`)
      .join('\n');
    const chatPlanText = `📋 Care Plan Ready (${activeVideos.length} ${activeVideos.length === 1 ? 'exercise' : 'exercises'}):\n${planLines}${firstVideo?.notes ? `\n\nInstruction: ${firstVideo.notes}` : ''}`;
    const firstThumb = resolveClinicalThumbnail(firstVideo, libraryVideos);
    const chatTitle = activeVideos.length === 1 ? firstVideo.title : `${activeVideos.length}-Exercise Care Plan`;

    setNotifyStatus('sending');
    const sentAtIso = new Date().toISOString();
    let notifDelivered = false;
    try {
      const savedNotif = await createNotification({
        patientId: patient.id,
        patientName: patient.name,
        doctorName: doctorDisplayName,
        message: notificationMessage,
        type: 'plan_updated',
        isRead: false,
        createdAt: sentAtIso,
      });

      if (onUpdatePatient && savedNotif?.id) {
        onUpdatePatient((prev) => {
          if (!prev || prev.id !== patient.id) return prev;
          const existing = prev.notifications || [];
          if (existing.some(n => n.id === savedNotif.id)) return prev;
          return {
            ...prev,
            notifications: [savedNotif, ...existing],
          };
        });
      }
      notifDelivered = true;
    } catch {
      if (onUpdatePatient) {
        const fallbackNotif = {
          id: `n_local_${Date.now()}`,
          patientId: patient.id,
          patientName: patient.name,
          doctorName: doctorDisplayName,
          message: notificationMessage,
          type: 'plan_updated',
          isUnread: true,
          isRead: false,
          createdAt: sentAtIso,
        };
        onUpdatePatient((prev) => {
          if (!prev || prev.id !== patient.id) return prev;
          return {
            ...prev,
            notifications: [fallbackNotif, ...(prev.notifications || [])],
          };
        });
      }
      // Continue so chat message is still posted locally/remotely
    }

    try {
      if (onSendMessage) {
        await onSendMessage(
          patient.id,
          chatPlanText,
          firstVideo.videoUrl || null,
          firstThumb || null,
          chatTitle,
          null,
          {
            isPlan: true,
            sets: firstVideo.sets || 3,
            reps: firstVideo.reps || 10,
            notes: firstVideo.notes || '',
            allowDuplicate: true,
          }
        );
      } else {
        await sendMessage(patient.id, {
          sender: 'doctor',
          text: chatPlanText,
          videoUrl: firstVideo.videoUrl || null,
          thumbnail: firstThumb || null,
          title: chatTitle,
          allowDuplicate: true,
        });
      }

      setNotifyStatus('sent');
      showToast(
        notifDelivered
          ? `Care Plan notification & chat message sent to ${patient.name}!`
          : `Care Plan sent to ${patient.name}'s chat (notification offline).`
      );
      setTimeout(() => setNotifyStatus('idle'), 1800);
    } catch (err) {
      setNotifyStatus('error');
      showToast(`Failed to send notification: ${err.message || 'Server unavailable'}`);
      setTimeout(() => setNotifyStatus('idle'), 2500);
    }
  };

  // Clinical allocation filter chips
  const categories = useMemo(() => {
    return ['All', 'Core', 'Approved', 'Shoulder', 'Elbow', 'Mobility', 'Strength'];
  }, []);

  const filteredCatalogVideos = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    return libraryVideos.filter(v => {
      let matchCat = true;
      if (catalogCategory === 'Core') {
        matchCat = Boolean(v.isCoreDefault || v.isProtectedDefault);
      } else if (catalogCategory === 'Approved') {
        matchCat = !v.isCoreDefault && !v.isProtectedDefault;
      } else if (catalogCategory !== 'All') {
        const haystack = [v.category, v.title, v.targetMuscles, v.joint, v.detectorKey]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (catalogCategory === 'Mobility') {
          matchCat = haystack.includes('mobility') || haystack.includes('rom') || haystack.includes('reach') || haystack.includes('stretch');
        } else if (catalogCategory === 'Strength') {
          matchCat = haystack.includes('strength') || haystack.includes('resistance') || haystack.includes('press') || haystack.includes('isometric');
        } else {
          matchCat = haystack.includes(catalogCategory.toLowerCase());
        }
      }

      const matchSearch = !q ||
        (v.title || '').toLowerCase().includes(q) ||
        (v.category || '').toLowerCase().includes(q) ||
        (v.targetMuscles || '').toLowerCase().includes(q);
      return matchCat && matchSearch;
    });
  }, [libraryVideos, catalogCategory, catalogSearch]);

  const catalogDisplayItems = useMemo(() => {
    const activeByKey = new Map(activeVideos.map((v) => [getExerciseDedupKey(v), v]));
    return filteredCatalogVideos.map((video) => {
      const prescribedMatch = activeByKey.get(getExerciseDedupKey(video)) || null;
      const isCore = Boolean(video.isCoreDefault || video.isProtectedDefault);
      return {
        video,
        prescribedMatch,
        isAlreadyPrescribed: Boolean(prescribedMatch),
        isCore,
        tierLabel: isCore ? 'Core' : 'Approved',
        thumbnailUrl: resolveClinicalThumbnail(video, libraryVideos),
      };
    });
  }, [filteredCatalogVideos, activeVideos, libraryVideos]);

  const toggleSpeed = () => {
    const next = playbackSpeed === 1 ? 0.75 : playbackSpeed === 0.75 ? 0.5 : 1;
    setPlaybackSpeed(next);
    if (videoRef.current) videoRef.current.playbackRate = next;
  };

  return (
    <div className="flex flex-col h-full overflow-hidden animate-fade-in relative bg-slate-50/50">
      
      {/* Toast Notification */}
      {actionToast && (
        <div className="absolute top-3 left-1/2 -translate-x-1/2 z-50 bg-slate-900/95 text-white text-xs font-bold px-4 py-2 rounded-xl shadow-xl border border-slate-700 flex items-center gap-2 animate-slide-down">
          <CheckCircle2 size={15} className="text-sky-400" />
          <span>{actionToast}</span>
        </div>
      )}

      {/* ============================================================== */}
      {/* 1. CLEAN TOP CARE PLAN STUDIO HEADER                           */}
      {/* ============================================================== */}
      <div className="bg-white border-b border-gray-200 px-4 py-2.5 shrink-0 shadow-2xs z-10">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          
          <div className="flex items-center space-x-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-sky-500 to-blue-600 text-white flex items-center justify-center font-extrabold text-xs shadow-xs shrink-0">
              <Layers size={16} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs sm:text-sm font-extrabold text-slate-900 tracking-tight">
                  Care Plan Studio
                </span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-200/60 whitespace-nowrap">
                  {activeVideos.length} Prescribed {activeVideos.length === 1 ? 'Routine' : 'Routines'}
                </span>
              </div>
              <p className="text-[11px] text-slate-500 font-medium truncate">
                Physical therapy protocol for <strong className="text-slate-700">{patient?.name || 'Patient'}</strong>
              </p>
            </div>
          </div>

          {/* Right quick actions: Notify Patient / Chat / Maximize */}
          <div className="flex items-center space-x-1.5 shrink-0">
            <button
              type="button"
              onClick={handleNotifyPatientPlan}
              disabled={notifyStatus === 'sending'}
              className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all shadow-xs shrink-0 whitespace-nowrap ${
                notifyStatus === 'sent'
                  ? 'bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer active:scale-95'
                  : notifyStatus === 'sending'
                    ? 'bg-blue-400 text-white cursor-wait opacity-80'
                    : 'bg-gradient-to-r from-sky-500 to-blue-600 hover:from-sky-600 hover:to-blue-700 text-white cursor-pointer active:scale-95'
              }`}
              title="Send care plan notification and post plan summary in patient chat"
            >
              {notifyStatus === 'sent' ? (
                <CheckCircle2 size={13} className="text-white" />
              ) : (
                <Bell size={13} className={notifyStatus === 'sending' ? 'text-white animate-spin' : 'text-amber-300'} />
              )}
              <span>
                {notifyStatus === 'sending' ? 'Sending...' : notifyStatus === 'sent' ? 'Notified & Sent!' : 'Notify Patient'}
              </span>
            </button>

            {onSwitchToChat && (
              <button
                type="button"
                onClick={onSwitchToChat}
                className="hidden sm:flex items-center space-x-1 px-2.5 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-lg text-xs font-bold transition-all shadow-2xs cursor-pointer"
                title={`Chat with ${patient.name}`}
              >
                <MessageSquare size={12} />
                <span>Chat</span>
              </button>
            )}

            {onToggleExpand && (
              <button
                type="button"
                onClick={onToggleExpand}
                className="hidden sm:flex w-7 h-7 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 items-center justify-center text-slate-600 hover:text-blue-600 transition-colors shadow-2xs cursor-pointer"
                title={isExpanded ? "Restore Side-by-Side (Chat + Plan Aside)" : "Maximize Exercise Plan Studio"}
              >
                {isExpanded ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
              </button>
            )}
          </div>

        </div>
      </div>

      {/* ============================================================== */}
      {/* 2. MAIN SCROLLABLE STUDIO AREA                                 */}
      {/* ============================================================== */}
      <div className="flex-1 min-h-0 overflow-y-auto p-3.5 lg:p-4 space-y-4 scrollbar-thin overscroll-contain">
        
        {/* ============================================================ */}
        {/* HERO CLINICAL THEATER & DOSAGE CENTER (SHOWN IN ROUTINE TAB) */}
        {/* ============================================================ */}
        {activeSubView === 'routine' && (!currentVideo ? (
          <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-6 sm:p-8 text-center shadow-xs space-y-3">
            <div className="w-12 h-12 mx-auto rounded-2xl bg-blue-50 border border-blue-100 text-blue-600 flex items-center justify-center">
              <Sparkles size={22} />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-slate-900">
                0 Exercises Prescribed for {patient?.name}
              </h3>
                <p className="text-xs text-slate-500 max-w-md mx-auto mt-1 leading-relaxed">
                  Default clinical exercises remain in your <strong>Exercise Queue</strong> below alongside direct YouTube search. Allocate exercises to build this patient&apos;s plan, then click <strong>Notify Patient</strong>.
                </p>
              </div>
              <div className="flex items-center justify-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => setActiveSubView('catalog')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold shadow-xs transition-all cursor-pointer"
                >
                  <Plus size={14} />
                  <span>Open Exercise Library</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveSubView('youtube')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white hover:bg-sky-50 text-sky-800 border border-sky-200 text-xs font-extrabold shadow-2xs transition-all cursor-pointer"
                >
                  <Video size={14} className="text-rose-600" />
                  <span>Search YouTube Rehab</span>
                </button>
              </div>
          </div>
        ) : (
        <div className={`grid grid-cols-1 ${isExpanded ? 'xl:grid-cols-12' : 'grid-cols-1'} gap-4`}>
          
          {/* Hero Video Player (Spacious Theater) */}
          <div
            ref={heroTheaterRef}
            className={`${isExpanded ? 'xl:col-span-7' : 'w-full'} scroll-mt-6 bg-slate-950 rounded-2xl overflow-hidden shadow-md border border-slate-800 flex flex-col`}
          >
            
            {/* Top Video Header */}
            <div className="px-4 py-2.5 bg-slate-900 border-b border-slate-800 flex items-center justify-between text-white text-xs">
              <div className="flex items-center space-x-2 min-w-0">
                <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-blue-600 text-white uppercase tracking-wider shrink-0">
                  {currentIndex >= 0 ? `Step ${safeIndex + 1} of ${activeVideos.length}` : 'Catalog Preview'}
                </span>
                <span className="font-extrabold text-sm truncate text-white">
                  {currentVideo?.title}
                </span>
              </div>
              <div className="flex items-center space-x-2 shrink-0">
                <span className={`flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold ${
                  isPlaying ? 'bg-sky-950 text-sky-300 border border-sky-500/30' : 'bg-slate-800 text-slate-300'
                }`}>
                  <span className={`w-1.5 h-1.5 rounded-full mr-1.5 ${isPlaying ? 'bg-sky-400 animate-pulse' : 'bg-blue-400'}`}></span>
                  {isPlaying ? 'PLAYING' : 'READY'}
                </span>
              </div>
            </div>

            {/* Video Canvas */}
            <div className="relative aspect-video max-h-[360px] w-full bg-black flex items-center justify-center overflow-hidden group select-none">
              {isPlaying ? (
                resolveYouTubeEmbedUrl(currentVideo) ? (
                  <iframe
                    className="w-full h-full aspect-video rounded-xl shadow-sm"
                    src={resolveYouTubeEmbedUrl(currentVideo)}
                    title={currentVideo.title}
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                    allowFullScreen
                  />
                ) : (
                  <video
                    ref={videoRef}
                    key={currentVideo?.videoUrl || currentVideo?.id}
                    src={currentVideo?.videoUrl || ''}
                    autoPlay
                    loop
                    muted={isMuted}
                    playsInline
                    controls
                    className="w-full h-full object-cover animate-fade-in"
                  />
                )
              ) : (
                <div 
                  onClick={() => setIsPlaying(true)}
                  className="relative w-full h-full cursor-pointer overflow-hidden group/hero flex items-center justify-center"
                >
                  {currentVideo ? (
                    <img
                      src={resolveClinicalThumbnail(currentVideo, libraryVideos)}
                      alt={currentVideo.title}
                      className="w-full h-full object-cover group-hover/hero:scale-105 transition-transform duration-500"
                    />
                  ) : (
                    <div className="w-full h-full bg-slate-900 flex items-center justify-center">
                      <FileVideo size={48} className="text-slate-600" />
                    </div>
                  )}

                  {/* Play Overlay */}
                  <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/30 to-black/30 group-hover/hero:via-black/15 transition-all flex flex-col items-center justify-center">
                    <div className="w-14 h-14 rounded-full bg-blue-600 text-white flex items-center justify-center shadow-2xl group-hover/hero:scale-110 group-hover/hero:bg-blue-500 transition-all border-2 border-white/60">
                      <PlayCircle size={32} className="text-white fill-white/20 ml-0.5" />
                    </div>
                    <span className="mt-2 text-xs font-bold text-white tracking-wide uppercase bg-black/80 px-3 py-1 rounded-full border border-white/20 shadow-md">
                      Play Clinical Video
                    </span>
                  </div>
                </div>
              )}

              {/* Top overlay pills */}
              <div className="absolute top-2.5 left-2.5 flex items-center space-x-1.5 pointer-events-none z-10">
                <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-black/80 backdrop-blur-md text-white border border-white/10 shadow">
                  {currentVideo?.duration || '2:00'}
                </span>
                <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-blue-600/90 text-white shadow truncate max-w-[180px]">
                  {currentVideo?.category || 'Clinical Protocol'}
                </span>
              </div>
            </div>

            {/* Bottom Controls Bar */}
            <div className="px-3.5 py-2 bg-slate-900 border-t border-slate-800 flex items-center justify-between text-xs text-slate-300">
              <div className="flex items-center space-x-2">
                <button
                  type="button"
                  onClick={() => setIsPlaying(!isPlaying)}
                  className="px-2.5 py-1 bg-blue-600 hover:bg-blue-500 text-white rounded-lg font-bold flex items-center gap-1 transition-all cursor-pointer shadow-xs"
                >
                  {isPlaying ? <PauseCircle size={14} /> : <PlayCircle size={14} />}
                  <span>{isPlaying ? 'Pause' : 'Play'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setIsMuted(!isMuted)}
                  className="p-1.5 hover:bg-slate-800 text-slate-300 hover:text-white rounded-lg transition-colors cursor-pointer"
                  title={isMuted ? 'Unmute' : 'Mute'}
                >
                  {isMuted ? <VolumeX size={15} /> : <Volume2 size={15} />}
                </button>

                <button
                  type="button"
                  onClick={toggleSpeed}
                  className="px-2 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white rounded text-[11px] font-mono font-bold transition-colors cursor-pointer"
                  title="Slow motion review (0.75x / 0.5x / 1.0x)"
                >
                  {playbackSpeed}x Speed
                </button>
              </div>

              <div className="flex items-center space-x-2">
                <button
                  type="button"
                  onClick={() => {
                    setIsMaximized(true);
                    setIsModalPlaying(false);
                  }}
                  className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white rounded-lg font-bold flex items-center gap-1 transition-colors cursor-pointer"
                  title="Open 2×2 Multi-Video Review"
                >
                  <Maximize2 size={13} />
                  <span>2×2 View</span>
                </button>
              </div>
            </div>

          </div>

          {/* Clinical Dosage & Guidance Panel */}
          <div className={`${isExpanded ? 'xl:col-span-5' : 'w-full'} bg-white rounded-2xl border border-gray-200 p-5 shadow-sm flex flex-col justify-between`}>
            <div>
              <div className="flex items-center justify-between pb-2.5 border-b border-gray-100 mb-3">
                <div className="flex items-center space-x-2">
                  <div className="w-7 h-7 rounded-lg bg-indigo-50 text-indigo-700 flex items-center justify-center font-black text-xs">
                    {safeIndex + 1}
                  </div>
                  <div>
                    <h3 className="text-sm font-extrabold text-slate-900 leading-tight">
                      Prescription & Guidance
                    </h3>
                    <p className="text-[11px] text-slate-500">Therapeutic dosage for {patient.name}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleStartEdit(currentVideo)}
                  className="px-2.5 py-1 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-lg text-xs font-bold transition-all flex items-center gap-1 cursor-pointer"
                >
                  <Edit3 size={12} />
                  <span>Edit Dosage</span>
                </button>
              </div>

              {/* Title, Guided Mode & Target */}
              <div className="mb-3 space-y-1">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <h4 className="text-sm font-bold text-gray-900">{currentVideo?.title}</h4>
                  {(currentVideo?.guidedMode || currentVideo?.detectorKey || currentVideo?.trackingMode) && (
                    <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 whitespace-nowrap">
                      Guided: {currentVideo.guidedMode || currentVideo.detectorKey || currentVideo.trackingMode}
                    </span>
                  )}
                </div>
                <p className="text-xs text-blue-700 font-semibold">{patient.condition}</p>
                {(currentVideo?.jointAngleSummary || resolveVerifiedExercise(currentVideo)?.jointAngleSummary) && (
                  <p className="text-[11px] text-sky-700 font-semibold">
                    Target Cycle: {currentVideo?.jointAngleSummary || resolveVerifiedExercise(currentVideo)?.jointAngleSummary}
                  </p>
                )}
              </div>

              {/* Dosage Metrics Grid */}
              <div className="grid grid-cols-2 gap-2 mb-3.5">
                <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-2.5">
                  <span className="text-[10px] font-bold uppercase text-slate-400 block mb-0.5">Prescribed Sets</span>
                  <span className="text-lg font-black text-slate-900">{currentVideo?.sets || 3}</span>
                  <span className="text-[10px] text-slate-500 font-medium ml-1">Sets / Day</span>
                </div>
                <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-2.5">
                  <span className="text-[10px] font-bold uppercase text-slate-400 block mb-0.5">Prescribed Reps</span>
                  <span className="text-lg font-black text-slate-900">{currentVideo?.reps || 10}</span>
                  <span className="text-[10px] text-slate-500 font-medium ml-1">Reps / Set</span>
                </div>
              </div>

              {/* Clinical Instructions */}
              <div className="bg-blue-50/60 border border-blue-100 rounded-xl p-3 mb-3">
                <span className="text-[10px] font-extrabold text-blue-900 uppercase tracking-wide block mb-1">
                  Physician Form Instructions
                </span>
                <p className="text-xs text-slate-700 font-medium leading-relaxed italic">
                  &ldquo;{sanitizeClinicalNote(
                    currentVideo?.notes,
                    currentVideo?.instructions ||
                      resolveVerifiedExercise(currentVideo)?.instructions ||
                      'Keep upper arm steady; perform controlled repetitions within comfort range.'
                  )}&rdquo;
                </p>
              </div>
            </div>

            {/* Sequence Order Adjuster buttons */}
            <div className="pt-2 border-t border-gray-100 flex items-center justify-between text-xs">
              <span className="text-gray-500 font-semibold text-[11px]">Reorder Routine Sequence:</span>
              <div className="flex items-center space-x-1.5">
                <button
                  type="button"
                  onClick={() => handleMoveStep(safeIndex, 'up')}
                  disabled={!hasPrev}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold border flex items-center gap-1 transition-all ${
                    hasPrev ? 'bg-white hover:bg-slate-100 text-slate-700 border-gray-200 cursor-pointer shadow-2xs' : 'bg-slate-50 text-slate-300 border-slate-100 cursor-not-allowed'
                  }`}
                  title="Move earlier in routine"
                >
                  <ArrowUp size={12} />
                  <span>Earlier</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleMoveStep(safeIndex, 'down')}
                  disabled={!hasNext}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold border flex items-center gap-1 transition-all ${
                    hasNext ? 'bg-white hover:bg-slate-100 text-slate-700 border-gray-200 cursor-pointer shadow-2xs' : 'bg-slate-50 text-slate-300 border-slate-100 cursor-not-allowed'
                  }`}
                  title="Move later in routine"
                >
                  <ArrowDown size={12} />
                  <span>Later</span>
                </button>
              </div>
            </div>

          </div>

        </div>
        ))}

        {/* ============================================================ */}
        {/* LOWER SECTION: TABS FOR ORDERED PLAYLIST & VIDEO CATALOG     */}
        {/* ============================================================ */}
        <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
          
          {/* Sub Navigation Bar */}
          <div className="px-4 py-2.5 border-b border-gray-200 bg-slate-50/70 flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setActiveSubView('routine');
                  setPreviewModalVideo(null);
                }}
                className={`px-3 py-1.5 rounded-xl text-xs font-extrabold transition-all cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
                  activeSubView === 'routine'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-600 hover:bg-slate-200/70'
                }`}
              >
                <Layers size={13} />
                <span>Prescribed Routine ({activeVideos.length})</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveSubView('catalog')}
                className={`px-3 py-1.5 rounded-xl text-xs font-extrabold transition-all cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
                  activeSubView === 'catalog'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-600 hover:bg-slate-200/70'
                }`}
              >
                <Dumbbell size={13} />
                <span>Exercise Library ({libraryVideos.length})</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveSubView('youtube')}
                className={`px-3 py-1.5 rounded-xl text-xs font-extrabold transition-all cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
                  activeSubView === 'youtube'
                    ? 'bg-sky-600 text-white shadow-xs'
                    : 'text-slate-600 hover:bg-slate-200/70'
                }`}
              >
                <Video size={13} className={activeSubView === 'youtube' ? 'text-white' : 'text-rose-600'} />
                <span>YouTube Search</span>
              </button>
            </div>

            {/* Quick Prescribe button */}
            {activeSubView === 'routine' && (
              <button
                type="button"
                onClick={() => setActiveSubView('catalog')}
                className="flex items-center space-x-1 px-3 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-lg text-xs font-bold transition-all shadow-2xs cursor-pointer whitespace-nowrap"
              >
                <Plus size={13} />
                <span>Add Exercises</span>
              </button>
            )}
          </div>

          {/* VIEW 1: PRESCRIBED ROUTINE (IN ORDER) */}
          {activeSubView === 'routine' && (
            <div className="p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 pb-1">
                <span className="font-bold uppercase tracking-wider text-[11px] text-slate-500">
                  Sequential Exercise Order (Step 1 to {activeVideos.length})
                </span>
                <span className="text-[11px] text-slate-400">
                  Use ▲ / ▼ to reorder • Click card to play in theater
                </span>
              </div>

              {activeVideos.length === 0 ? (
                <div className="text-center py-8 text-gray-400">
                  <p className="text-sm font-semibold">No exercises prescribed yet.</p>
                  <button
                    type="button"
                    onClick={() => setActiveSubView('catalog')}
                    className="text-xs font-bold text-blue-600 hover:underline mt-2 inline-block cursor-pointer"
                  >
                    + Open video library to prescribe
                  </button>
                </div>
              ) : (
                <>
                  <div className={`grid grid-cols-1 ${isExpanded ? 'lg:grid-cols-2' : 'grid-cols-1'} gap-4`}>
                    {activeVideos.map((video, idx) => {
                      const isSelected = video.id === activeVideoId;
                      const verifiedMeta = resolveVerifiedExercise(video);
                      const guidedKey = video.guidedMode || video.detectorKey || video.trackingMode || video.trackingPreset || verifiedMeta?.detectorKey || '';
                      const cleanNote = sanitizeClinicalNote(
                        video.notes,
                        video.instructions || verifiedMeta?.instructions || 'Keep upper arm steady; move smoothly and with control.'
                      );
                      const angleCycleText = video.jointAngleSummary || verifiedMeta?.jointAngleSummary;

                      return (
                        <div
                          key={`routine-card-${video.id}-${idx}`}
                          onClick={() => handleSelectStep(video.id)}
                          className={`p-3 rounded-xl border transition-all flex items-start gap-3 bg-white shadow-2xs min-w-0 cursor-pointer ${
                            isSelected ? 'border-blue-500 ring-2 ring-blue-500/20 bg-blue-50/25' : 'border-gray-200 hover:border-blue-300 hover:shadow-xs'
                          }`}
                        >
                          {/* Step Pill & Thumbnail */}
                          <div
                            className="relative w-24 sm:w-28 h-20 rounded-lg overflow-hidden shrink-0 bg-slate-900 group shadow-inner border border-slate-200/80"
                          >
                            <img
                              src={resolveClinicalThumbnail(video, libraryVideos)}
                              alt={video.title}
                              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                            />
                            <div className="absolute top-1 left-1 bg-slate-900/90 text-white px-1.5 py-0.5 rounded text-[9px] font-black tracking-wide z-10 shadow">
                              STEP {idx + 1}
                            </div>
                            <div className="absolute inset-0 bg-black/30 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity z-20">
                              <PlayCircle size={22} className="text-white drop-shadow" />
                            </div>
                            <div className="absolute bottom-1 right-1 bg-black/85 text-white text-[9px] px-1.5 py-0.5 rounded font-mono font-bold tabular-nums">
                              {video.duration || verifiedMeta?.duration || '2:00'}
                            </div>
                          </div>

                          {/* Exercise Details */}
                          <div className="flex-1 min-w-0">
                            <div className="flex items-start justify-between gap-2 min-w-0">
                              <div className="min-w-0 flex-1">
                                <span className="inline-block px-1.5 py-0.2 rounded bg-blue-50 text-blue-700 border border-blue-200 text-[9.5px] font-black uppercase tracking-wider mb-0.5">
                                  STEP {idx + 1}
                                </span>
                                <h4
                                  className="text-xs font-extrabold text-slate-900 hover:text-blue-600 transition-colors truncate"
                                  title={video.title}
                                >
                                  {video.title}
                                </h4>
                              </div>

                              {/* Reorder Buttons */}
                              <div
                                className="flex items-center space-x-1 shrink-0"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <button
                                  type="button"
                                  onClick={() => handleMoveStep(idx, 'up')}
                                  disabled={idx === 0}
                                  className={`w-6 h-6 rounded flex items-center justify-center border text-[10px] font-bold ${
                                    idx === 0 ? 'text-slate-300 border-slate-100 cursor-not-allowed' : 'text-slate-600 hover:text-blue-600 border-gray-200 hover:bg-slate-100 cursor-pointer'
                                  }`}
                                  title="Move Earlier"
                                >
                                  <ArrowUp size={11} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleMoveStep(idx, 'down')}
                                  disabled={idx === activeVideos.length - 1}
                                  className={`w-6 h-6 rounded flex items-center justify-center border text-[10px] font-bold ${
                                    idx === activeVideos.length - 1 ? 'text-slate-300 border-slate-100 cursor-not-allowed' : 'text-slate-600 hover:text-blue-600 border-gray-200 hover:bg-slate-100 cursor-pointer'
                                  }`}
                                  title="Move Later"
                                >
                                  <ArrowDown size={11} />
                                </button>
                              </div>
                            </div>

                            <div className="flex items-center flex-wrap gap-1.5 mt-1.5">
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-extrabold bg-blue-50 text-blue-700 border border-blue-200 whitespace-nowrap">
                                {video.sets || 3} Sets × {video.reps || 10} Reps
                              </span>
                              {guidedKey && (
                                <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 inline-flex items-center gap-1 whitespace-nowrap">
                                  <CheckCircle2 size={10} />
                                  <span>Guided ({guidedKey})</span>
                                </span>
                              )}
                            </div>

                            {angleCycleText && (
                              <p className="text-[10px] text-sky-700 font-semibold mt-1 truncate" title={angleCycleText}>
                                {angleCycleText}
                              </p>
                            )}

                            <p className="text-[11px] text-slate-600 mt-1 line-clamp-1 italic" title={cleanNote}>
                              &ldquo;{cleanNote}&rdquo;
                            </p>

                            <div
                              className="flex items-center justify-between pt-1.5 mt-1.5 border-t border-gray-100 text-xs gap-2"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <button
                                type="button"
                                onClick={() => handleStartEdit(video)}
                                className="text-[11px] font-bold text-slate-600 hover:text-blue-600 cursor-pointer whitespace-nowrap"
                              >
                                Edit Dosage
                              </button>

                              <button
                                type="button"
                                onClick={() => handleRemoveStep(video.id, video.title)}
                                className="text-[11px] font-bold text-rose-500 hover:text-rose-700 flex items-center gap-1 cursor-pointer whitespace-nowrap"
                              >
                                <Trash2 size={11} />
                                <span>Remove</span>
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Plan Completion Footer Bar */}
                  <div className="mt-3 p-3.5 rounded-xl bg-sky-50/80 border border-sky-200 flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-extrabold text-slate-900">
                        Plan ready for {patient?.name || 'patient'}?
                      </p>
                      <p className="text-[11px] text-slate-600">
                        Click Notify Patient to send the alert and post this {activeVideos.length}-exercise plan into chat.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleNotifyPatientPlan}
                      disabled={notifyStatus === 'sending'}
                      className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-sky-500 to-blue-600 hover:from-sky-600 hover:to-blue-700 text-white text-xs font-extrabold shadow-xs flex items-center gap-1.5 cursor-pointer active:scale-95 shrink-0 whitespace-nowrap"
                    >
                      <Bell size={13} className="text-amber-300" />
                      <span>{notifyStatus === 'sending' ? 'Sending...' : 'Send Plan & Notify Patient'}</span>
                    </button>
                  </div>
                </>
              )}
            </div>
          )}

          {/* VIEW 2: HIGH-DENSITY CLINICAL EXERCISE LIBRARY & QUICK ALLOCATION */}
          {activeSubView === 'catalog' && (
            <div className="p-3 sm:p-4 bg-slate-50/90 space-y-3">
              {/* Top Clinical Header Bar */}
              <div className="bg-white rounded-xl border border-slate-200 p-3 shadow-2xs space-y-2.5">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
                  <div className="min-w-0">
                    <h3 className="text-sm font-extrabold text-slate-900 tracking-tight truncate">
                      Exercise Library &bull; Clinical Allocation
                    </h3>
                    <p className="text-[11px] font-medium text-slate-500">
                      {libraryVideos.length} available &bull; Quick prescription mode
                    </p>
                  </div>

                  {/* Top-Right Controls: Search + View Segmented Toggle + Allocated Counter */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <div className="relative w-full sm:w-56">
                      <input
                        type="text"
                        value={catalogSearch}
                        onChange={(e) => setCatalogSearch(e.target.value)}
                        placeholder="Search exercises (e.g. shoulder, elbow)..."
                        className="w-full bg-slate-50 border border-slate-200 text-slate-900 text-[11px] rounded-lg pl-7 pr-6 py-1.5 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/25 focus:border-blue-400 placeholder:text-slate-400"
                      />
                      <Search size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                      {catalogSearch && (
                        <button
                          type="button"
                          onClick={() => setCatalogSearch('')}
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                          title="Clear search"
                        >
                          <X size={11} />
                        </button>
                      )}
                    </div>

                    {/* Segmented Control: Dense List / Compact Grid */}
                    <div className="inline-flex items-center bg-slate-100 p-0.5 rounded-lg border border-slate-200/80 shrink-0">
                      <button
                        type="button"
                        onClick={() => setCatalogViewMode('list')}
                        className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap ${
                          catalogViewMode === 'list'
                            ? 'bg-white text-slate-900 shadow-2xs'
                            : 'text-slate-500 hover:text-slate-800'
                        }`}
                      >
                        <List size={12} />
                        <span>Dense List</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setCatalogViewMode('grid')}
                        className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap ${
                          catalogViewMode === 'grid'
                            ? 'bg-white text-blue-700 shadow-2xs'
                            : 'text-slate-500 hover:text-slate-800'
                        }`}
                      >
                        <LayoutGrid size={12} />
                        <span>Compact Grid</span>
                      </button>
                    </div>

                    {/* Live Allocation Indicator */}
                    <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 border border-blue-200 text-[11px] font-extrabold tabular-nums whitespace-nowrap shrink-0">
                      Allocated: {activeVideos.length}/{libraryVideos.length}
                    </span>
                  </div>
                </div>

                {/* Filter Chips Row */}
                <div className="flex items-center flex-wrap gap-1.5 pt-2 border-t border-slate-100">
                  {categories.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setCatalogCategory(cat)}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-all shrink-0 cursor-pointer border whitespace-nowrap ${
                        catalogCategory === cat
                          ? 'bg-blue-600 text-white border-blue-600 shadow-2xs'
                          : 'bg-slate-50 hover:bg-slate-100 text-slate-600 border-slate-200'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              </div>

              {/* Workspace Split: Left Dense 3-Column Grid / List + Right Narrow Summary Sidebar */}
              <div className={`flex flex-col gap-3 items-start ${isExpanded ? 'lg:flex-row' : '2xl:flex-row'}`}>
                {/* Main Exercise Cards Area */}
                <div className="flex-1 min-w-0 w-full">
                  {filteredCatalogVideos.length === 0 ? (
                    <div className="text-center py-8 px-4 rounded-xl border border-dashed border-slate-200 bg-white text-slate-500 text-xs space-y-2">
                      <p className="font-semibold text-slate-700">
                        No calibrated exercises matched &ldquo;{catalogSearch || catalogCategory}&rdquo;.
                      </p>
                      <div className="flex items-center justify-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setCatalogCategory('All');
                            setCatalogSearch('');
                          }}
                          className="px-3 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-[11px] cursor-pointer"
                        >
                          Reset Filters
                        </button>
                        <button
                          type="button"
                          onClick={() => setActiveSubView('youtube')}
                          className="px-3 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 font-bold text-[11px] cursor-pointer"
                        >
                          Search YouTube Instead
                        </button>
                      </div>
                    </div>
                  ) : catalogViewMode === 'list' ? (
                    /* DENSE LIST VIEW */
                    <div className="bg-white rounded-xl border border-slate-200 divide-y divide-slate-100 shadow-2xs overflow-hidden">
                      {catalogDisplayItems.map(({ video, prescribedMatch, isAlreadyPrescribed, isCore, tierLabel, thumbnailUrl }) => (
                          <div
                            key={`list-${video.id}`}
                            className="p-2.5 hover:bg-slate-50/80 transition-colors flex items-center justify-between gap-2.5 min-w-0"
                          >
                            <div className="flex items-center gap-2.5 min-w-0 flex-1">
                              <div
                                onClick={() => handleOpenPreviewModal(video)}
                                className="relative w-16 h-10 rounded-lg bg-slate-900 overflow-hidden shrink-0 cursor-pointer group border border-slate-200"
                              >
                                <img
                                  src={thumbnailUrl}
                                  alt={video.title}
                                  className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                                />
                                <div className="absolute inset-0 bg-black/25 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                                  <PlayCircle size={15} className="text-white" />
                                </div>
                              </div>

                              <div className="min-w-0 flex-1 space-y-1">
                                <div className="flex items-center gap-2 min-w-0">
                                  <h4
                                    className="text-xs font-bold text-slate-900 truncate"
                                    title={video.title}
                                  >
                                    {video.title}
                                  </h4>
                                  <span className="inline-flex items-center gap-0.5 text-[10px] font-mono font-semibold text-slate-500 shrink-0">
                                    <Clock size={10} />
                                    {video.duration || '2:00'}
                                  </span>
                                </div>

                                <div className="flex items-center flex-wrap gap-1">
                                  <span className={`inline-flex items-center px-1.5 py-0.2 rounded text-[9.5px] font-bold border whitespace-nowrap ${
                                    isCore
                                      ? 'bg-sky-50 text-sky-700 border-sky-200'
                                      : 'bg-indigo-50 text-indigo-700 border-indigo-200'
                                  }`}>
                                    {tierLabel}
                                  </span>
                                  <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded text-[9.5px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 whitespace-nowrap">
                                    <CheckCircle2 size={9} />
                                    <span>Guided</span>
                                  </span>
                                  {video.category && (
                                    <span className="inline-flex items-center px-1.5 py-0.2 rounded text-[9.5px] font-medium bg-slate-100 text-slate-600 border border-slate-200 truncate max-w-[160px]">
                                      {video.category}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => handleOpenPreviewModal(video)}
                                className="px-2 py-1 text-[11px] font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors cursor-pointer inline-flex items-center gap-1 whitespace-nowrap"
                              >
                                <Eye size={11} />
                                <span>Preview</span>
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  isAlreadyPrescribed
                                    ? handleStartEdit(prescribedMatch)
                                    : handleStartPrescribe(video)
                                }
                                className={`px-2.5 py-1 text-[11px] font-bold rounded-md transition-all inline-flex items-center gap-1 whitespace-nowrap cursor-pointer ${
                                  isAlreadyPrescribed
                                    ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-2xs'
                                    : 'bg-blue-600 hover:bg-blue-700 text-white shadow-2xs'
                                }`}
                              >
                                {isAlreadyPrescribed ? <Check size={11} /> : <Plus size={11} />}
                                <span>{isAlreadyPrescribed ? 'Added' : 'Allocate'}</span>
                              </button>
                            </div>
                          </div>
                      ))}
                    </div>
                  ) : (
                    /* COMPACT 3-COLUMN GRID VIEW */
                    <div className={`grid gap-2.5 ${isExpanded ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3' : 'grid-cols-1 sm:grid-cols-2'}`}>
                      {catalogDisplayItems.map(({ video, prescribedMatch, isAlreadyPrescribed, isCore, tierLabel, thumbnailUrl }) => (
                          <div
                            key={`cat-${video.id}`}
                            className={`bg-white rounded-xl border transition-all min-w-0 flex flex-col justify-between overflow-hidden shadow-2xs hover:shadow-sm ${
                              isAlreadyPrescribed
                                ? 'border-emerald-200 ring-1 ring-emerald-500/15'
                                : 'border-slate-200 hover:border-blue-300'
                            }`}
                          >
                            {/* Clean Compact Thumbnail Header */}
                            <div
                              onClick={() => handleOpenPreviewModal(video)}
                              className="relative w-full h-24 bg-slate-900 overflow-hidden group cursor-pointer shrink-0"
                            >
                              <img
                                src={thumbnailUrl}
                                alt={video.title}
                                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                              />
                              <div className="absolute inset-0 bg-black/20 group-hover:bg-black/35 transition-colors flex items-center justify-center opacity-0 group-hover:opacity-100">
                                <PlayCircle size={22} className="text-white drop-shadow" />
                              </div>
                              <span
                                className={`absolute top-1.5 left-1.5 text-white text-[9.5px] font-bold px-1.5 py-0.5 rounded shadow-xs whitespace-nowrap ${
                                  isCore ? 'bg-sky-700/95' : 'bg-indigo-600/95'
                                }`}
                              >
                                {tierLabel}
                              </span>
                              <span className="absolute bottom-1.5 right-1.5 bg-slate-900/85 text-white text-[10px] px-1.5 py-0.5 rounded font-mono font-bold tabular-nums">
                                {video.duration || '2:00'}
                              </span>
                            </div>

                            {/* Compact Body + Zero-Clipping Tags */}
                            <div className="flex-1 min-w-0 p-2.5 flex flex-col justify-between gap-2">
                              <div className="min-w-0 space-y-1.5">
                                <h4
                                  className="text-xs font-extrabold text-slate-900 leading-snug line-clamp-2 min-h-[2rem]"
                                  title={video.title}
                                >
                                  {video.title}
                                </h4>

                                <div className="flex items-center flex-wrap gap-1 min-w-0">
                                  <span className={`inline-flex items-center px-1.5 py-0.5 rounded text-[9.5px] font-bold border whitespace-nowrap ${
                                    isCore
                                      ? 'bg-sky-50 text-sky-700 border-sky-200'
                                      : 'bg-indigo-50 text-indigo-700 border-indigo-200'
                                  }`}>
                                    {tierLabel}
                                  </span>
                                  <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[9.5px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 whitespace-nowrap">
                                    <CheckCircle2 size={9} />
                                    <span>Guided</span>
                                  </span>
                                  {video.category && (
                                    <span
                                      className="inline-flex items-center px-1.5 py-0.5 rounded text-[9.5px] font-medium bg-slate-100 text-slate-600 border border-slate-200 truncate max-w-[140px]"
                                      title={video.category}
                                    >
                                      {video.category}
                                    </span>
                                  )}
                                </div>
                              </div>

                              {/* Crisp Action Footer */}
                              <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleOpenPreviewModal(video)}
                                  className="px-2 py-1 text-[11px] font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors cursor-pointer inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                                >
                                  <Eye size={11} />
                                  <span>Preview</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() =>
                                    isAlreadyPrescribed
                                      ? handleStartEdit(prescribedMatch)
                                      : handleStartPrescribe(video)
                                  }
                                  className={`px-2.5 py-1 text-[11px] font-bold rounded-md transition-all inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer ${
                                    isAlreadyPrescribed
                                      ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-2xs'
                                      : 'bg-blue-600 hover:bg-blue-700 text-white shadow-2xs active:scale-95'
                                  }`}
                                >
                                  {isAlreadyPrescribed ? <Check size={11} /> : <Plus size={11} />}
                                  <span>{isAlreadyPrescribed ? 'Added' : 'Allocate'}</span>
                                </button>
                              </div>
                            </div>
                          </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Right Narrow Summary Sidebar: Allocated Exercises (N) + Assign to Patient */}
                <aside className={`w-full shrink-0 bg-white rounded-xl border border-slate-200 p-3 shadow-2xs space-y-2.5 ${isExpanded ? 'lg:w-64 xl:w-72 lg:sticky lg:top-0' : '2xl:w-64'}`}>
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
                    <div className="min-w-0">
                      <h4 className="text-xs font-extrabold text-slate-900 whitespace-nowrap">
                        Allocated Exercises ({activeVideos.length})
                      </h4>
                      <p className="text-[10.5px] font-medium text-slate-500 truncate">
                        {patient?.name || 'Patient'}
                      </p>
                    </div>
                    <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-bold tabular-nums shrink-0 whitespace-nowrap">
                      {activeVideos.length}/{libraryVideos.length}
                    </span>
                  </div>

                  {activeVideos.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50/70 p-3 text-center text-[11px] text-slate-500 leading-relaxed">
                      No exercises allocated yet. Click <strong>+ Allocate</strong> on any card to build this plan.
                    </div>
                  ) : (
                    <div className="space-y-2 max-h-[340px] overflow-y-auto pr-0.5">
                      {activeVideos.map((ex, idx) => {
                        const uc = resolveUpperBodyExerciseConfig(ex);
                        const minDeg = ex.targetMinDeg ?? uc?.targetMinDeg ?? 75;
                        const maxDeg = ex.targetMaxDeg ?? uc?.targetMaxDeg ?? 135;
                        return (
                          <div
                            key={`sum-${ex.id}-${idx}`}
                            className="rounded-lg border border-slate-200/90 bg-slate-50/70 hover:bg-white hover:border-blue-200 p-2 space-y-1.5 transition-colors"
                          >
                            <div className="flex items-center justify-between gap-1.5 min-w-0">
                              <div className="flex items-center gap-1.5 min-w-0 flex-1">
                                <span className="w-4 h-4 rounded bg-blue-100 text-blue-700 text-[10px] font-extrabold flex items-center justify-center shrink-0">
                                  {idx + 1}
                                </span>
                                <span
                                  className="text-[11px] font-bold text-slate-800 truncate"
                                  title={ex.title}
                                >
                                  {ex.title}
                                </span>
                              </div>
                              <button
                                type="button"
                                onClick={() => handleRemoveStep(ex.id, ex.title)}
                                className="p-0.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded transition-colors cursor-pointer shrink-0"
                                title="Remove from allocated plan"
                              >
                                <X size={12} />
                              </button>
                            </div>

                            {/* Quick Sets / Reps / Target Angle Controls */}
                            <div className="grid grid-cols-3 gap-1.5 text-[10px]">
                              <label className="flex items-center justify-between gap-1 bg-white border border-slate-200 rounded px-1.5 py-0.5">
                                <span className="text-slate-400 font-bold">Sets</span>
                                <input
                                  type="number"
                                  min={1}
                                  max={10}
                                  value={ex.sets || 3}
                                  onChange={(e) =>
                                    handleQuickUpdateAllocatedStep(ex.id, {
                                      sets: Math.max(1, Number(e.target.value) || 1),
                                    })
                                  }
                                  className="w-8 text-right font-bold text-slate-800 bg-transparent outline-none tabular-nums"
                                />
                              </label>
                              <label className="flex items-center justify-between gap-1 bg-white border border-slate-200 rounded px-1.5 py-0.5">
                                <span className="text-slate-400 font-bold">Reps</span>
                                <input
                                  type="number"
                                  min={1}
                                  max={50}
                                  value={typeof ex.reps === 'number' ? ex.reps : 10}
                                  onChange={(e) =>
                                    handleQuickUpdateAllocatedStep(ex.id, {
                                      reps: Math.max(1, Number(e.target.value) || 1),
                                    })
                                  }
                                  className="w-8 text-right font-bold text-slate-800 bg-transparent outline-none tabular-nums"
                                />
                              </label>
                              <label className="flex items-center justify-between gap-1 bg-white border border-slate-200 rounded px-1.5 py-0.5" title={`Target range ${minDeg}°–${maxDeg}°`}>
                                <span className="text-slate-400 font-bold">Peak&deg;</span>
                                <input
                                  type="number"
                                  min={20}
                                  max={180}
                                  value={maxDeg}
                                  onChange={(e) =>
                                    handleQuickUpdateAllocatedStep(ex.id, {
                                      targetMinDeg: minDeg,
                                      targetMaxDeg: Math.min(180, Math.max(25, Number(e.target.value) || maxDeg)),
                                    })
                                  }
                                  className="w-9 text-right font-bold text-emerald-700 bg-transparent outline-none tabular-nums"
                                />
                              </label>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  <div className="pt-1 space-y-1.5">
                    <button
                      type="button"
                      onClick={handleNotifyPatientPlan}
                      disabled={notifyStatus === 'sending' || activeVideos.length === 0}
                      className="w-full py-2 px-3 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:bg-slate-200 disabled:text-slate-400 text-white text-xs font-extrabold shadow-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer disabled:cursor-not-allowed active:scale-95"
                    >
                      <Bell size={13} className={notifyStatus === 'sending' ? 'animate-spin' : ''} />
                      <span>
                        {notifyStatus === 'sending'
                          ? 'Assigning...'
                          : notifyStatus === 'sent'
                            ? 'Assigned & Notified!'
                            : 'Assign to Patient'}
                      </span>
                    </button>
                    {activeVideos.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setActiveSubView('routine')}
                        className="w-full py-1 text-[11px] font-bold text-blue-700 hover:text-blue-800 hover:bg-blue-50/70 rounded-md transition-colors cursor-pointer"
                      >
                        Review Routine &amp; Sequence &rarr;
                      </button>
                    )}
                  </div>
                </aside>
              </div>
            </div>
          )}

          {/* VIEW 3: COMPACT YOUTUBE UPPER-BODY REHAB SEARCH */}
          {activeSubView === 'youtube' && (
            <div className="p-4 sm:p-5 space-y-4">
              {/* Compact Search Bar + Trackable Focus Chips */}
              <div className="rounded-2xl bg-sky-50/70 border border-sky-200/80 p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center flex-wrap gap-1.5">
                    <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 mr-0.5">
                      Focus:
                    </span>
                    {QUICK_YT_REHAB_CHIPS.map((chip) => {
                      const isChipActive = ytQuery.trim().toLowerCase() === chip.toLowerCase();
                      return (
                        <button
                          key={chip}
                          type="button"
                          onClick={() => handleYouTubeSearch(null, chip)}
                          className={`px-2.5 py-1 rounded-full text-[11px] font-bold transition-all cursor-pointer border ${
                            isChipActive
                              ? 'bg-sky-600 text-white border-sky-600 shadow-2xs'
                              : 'bg-white hover:bg-sky-50 text-sky-800 border-sky-200/80'
                          }`}
                        >
                          {chip}
                        </button>
                      );
                    })}
                  </div>

                  {!hasConfiguredYouTubeApiKey() && (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                      API Key Missing
                    </span>
                  )}
                </div>

                <form onSubmit={handleYouTubeSearch} className="flex flex-col sm:flex-row gap-2">
                  <div className="relative flex-1 min-w-0">
                    <input
                      type="text"
                      value={ytQuery}
                      onChange={(e) => setYtQuery(e.target.value)}
                      placeholder="Search upper-body physical therapy demos..."
                      className="w-full h-9 bg-white border border-slate-200 text-slate-900 text-xs rounded-xl pl-8 pr-3 focus:outline-none focus:ring-2 focus:ring-sky-500/35 focus:border-sky-500 placeholder:text-slate-400"
                    />
                    <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <select
                      aria-label="Video Length Filter"
                      value={ytDurationFilter}
                      onChange={(e) => {
                        const nextLen = e.target.value;
                        setYtDurationFilter(nextLen);
                        if (ytHasSearched || ytQuery.trim()) {
                          handleYouTubeSearch(null, ytQuery, nextLen);
                        }
                      }}
                      className="h-9 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-bold text-slate-700 focus:outline-none focus:border-sky-500 cursor-pointer"
                    >
                      <option value="any">All Lengths</option>
                      <option value="short">&lt; 4 min</option>
                      <option value="medium">4–20 min</option>
                    </select>

                    <button
                      type="submit"
                      disabled={ytSearching}
                      className="h-9 px-3.5 rounded-xl bg-gradient-to-r from-sky-600 to-blue-600 hover:from-sky-500 hover:to-blue-500 disabled:opacity-60 text-white text-xs font-extrabold shadow-xs flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      {ytSearching ? <Loader2 size={13} className="animate-spin" /> : <Search size={13} />}
                      <span>{ytSearching ? 'Searching...' : 'Search'}</span>
                    </button>

                    {(ytResults.length > 0 || ytQuery.trim() || ytSearchError) && (
                      <button
                        type="button"
                        onClick={() => {
                          setYtQuery('');
                          setYtResults([]);
                          setYtSearchError('');
                          setYtHasSearched(false);
                        }}
                        className="h-9 px-2.5 rounded-xl bg-white hover:bg-slate-50 text-slate-600 border border-slate-200 text-xs font-bold cursor-pointer"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                </form>
              </div>

              {ytSearchError && (
                <div className="p-3 rounded-xl bg-rose-50/90 border border-rose-200 text-rose-700 text-xs font-medium flex items-start gap-2">
                  <AlertCircle size={15} className="shrink-0 mt-0.5" />
                  <span>{ytSearchError}</span>
                </div>
              )}

              {ytResults.length > 0 ? (
                <div className="space-y-3">
                  <div className="flex items-center justify-between text-[11px] font-bold text-slate-600">
                    <span>Upper-Body Clinical Results ({Math.min(18, ytResults.length)} shown)</span>
                    <span className="text-sky-700">Preview framing before allocating</span>
                  </div>
                  <div className={`grid gap-2.5 ${isExpanded ? 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4' : 'grid-cols-1 sm:grid-cols-2 xl:grid-cols-3'}`}>
                    {ytResults.slice(0, 18).map((yt) => {
                      const alreadyOnCurrent = activeVideos.some(
                        (v) => v.videoId === yt.videoId || v.youtubeId === yt.youtubeId
                      );
                      return (
                        <div
                          key={yt.youtubeId || yt.id}
                          className="rounded-xl bg-white border border-slate-200/90 hover:border-sky-300 shadow-2xs hover:shadow-sm overflow-hidden transition-all flex flex-col justify-between min-w-0"
                        >
                          <div
                            onClick={() => handleOpenPreviewModal(yt)}
                            className="relative h-24 w-full bg-slate-900 overflow-hidden cursor-pointer group"
                          >
                            <img
                              src={yt.previewThumbnail || yt.thumbnail}
                              alt={yt.title}
                              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                            />
                            <div className="absolute inset-0 bg-slate-950/20 group-hover:bg-slate-950/40 transition-colors flex items-center justify-center">
                              <div className="w-7 h-7 rounded-full bg-white/90 text-sky-700 flex items-center justify-center shadow group-hover:scale-110 transition-transform">
                                <PlayCircle size={16} />
                              </div>
                            </div>
                            <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded text-[9px] font-mono font-bold bg-black/80 text-white border border-white/15">
                              {yt.duration || 'YouTube'}
                            </span>
                          </div>

                          <div className="p-2 flex-1 flex flex-col justify-between gap-1.5 min-w-0">
                            <div className="min-w-0 space-y-1">
                              <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[9px] font-extrabold border max-w-full truncate ${
                                yt.isOfflineFallback
                                  ? 'bg-sky-50 text-sky-700 border-sky-200'
                                  : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              }`}>
                                <CheckCircle2 size={9} className="shrink-0" />
                                <span className="truncate">
                                  {yt.isOfflineFallback ? 'Verified Clinical Fallback' : 'Camera-Trackable'}
                                </span>
                              </span>
                              <h4 className="text-[11px] font-extrabold text-slate-900 leading-tight line-clamp-2">
                                {yt.title}
                              </h4>
                              <p className="text-[10px] font-semibold text-slate-500 truncate">
                                {yt.channelTitle}
                              </p>
                            </div>

                            <div className="pt-1.5 border-t border-slate-100 flex items-center justify-between gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleOpenPreviewModal(yt)}
                                className="flex-1 py-1 px-2 rounded-lg bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 text-[11px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer transition-colors"
                              >
                                <Eye size={11} />
                                <span>Preview</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleStartPrescribe(yt)}
                                className={`flex-1 py-1 px-2 rounded-lg text-[11px] font-extrabold inline-flex items-center justify-center gap-1 cursor-pointer transition-all shadow-xs ${
                                  alreadyOnCurrent
                                    ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200'
                                    : 'bg-gradient-to-r from-sky-600 to-blue-600 hover:from-sky-500 hover:to-blue-500 text-white active:scale-95'
                                }`}
                              >
                                <Plus size={11} />
                                <span>Allocate</span>
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : !ytSearching && !ytSearchError ? (
                <div className="py-8 px-4 rounded-2xl border border-dashed border-slate-200 bg-slate-50/50 text-center space-y-1.5">
                  <p className="text-xs font-bold text-slate-700">
                    {ytHasSearched ? 'No matching clinical rehab videos found.' : 'Click a focus chip above or enter an upper-body movement to search YouTube.'}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Results automatically prioritize single-person physical therapy demonstrations compatible with camera tracking.
                  </p>
                </div>
              ) : null}
            </div>
          )}

        </div>

      </div>

      {/* ============================================================== */}
      {/* 2B. IN-APP YOUTUBE / CLINICAL VIDEO PREVIEW MODAL              */}
      {/* ============================================================== */}
      {previewModalVideo && createPortal(
        <div
          className="fixed inset-0 z-[95] flex items-center justify-center p-3 sm:p-5 bg-slate-950/75 backdrop-blur-md animate-fade-in overflow-y-auto"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPreviewModalVideo(null);
          }}
        >
          <div className="bg-white rounded-3xl shadow-2xl max-w-2xl w-full max-h-[92vh] overflow-hidden border border-white/90 animate-slide-up flex flex-col my-auto">
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between gap-3 bg-gradient-to-r from-sky-50/90 via-white to-cyan-50/60 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-rose-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                  <Video size={16} />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-black text-slate-900 truncate">
                    {previewModalVideo.title}
                  </h3>
                  <p className="text-[11px] text-slate-500 truncate">
                    {previewModalVideo.channelTitle || previewModalVideo.category || 'Clinical Rehabilitation Demonstration'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPreviewModalVideo(null)}
                className="p-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 cursor-pointer shrink-0 transition-colors"
                aria-label="Close video preview"
              >
                <X size={16} />
              </button>
            </div>

            <div className="bg-black aspect-video w-full shrink-0">
              {resolveYouTubeEmbedUrl(previewModalVideo) ? (
                <iframe
                  className="w-full h-full aspect-video"
                  src={resolveYouTubeEmbedUrl(previewModalVideo)}
                  title={previewModalVideo.title}
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                />
              ) : (
                <video
                  key={previewModalVideo.videoUrl || previewModalVideo.id}
                  src={previewModalVideo.videoUrl || ''}
                  autoPlay
                  controls
                  playsInline
                  className="w-full h-full object-contain"
                />
              )}
            </div>

            <div className="p-4 sm:p-5 bg-slate-50/90 border-t border-slate-100 space-y-4 overflow-y-auto">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="text-xs text-slate-600 space-y-1.5 min-w-0">
                  <p className="font-extrabold text-slate-900 flex items-center gap-1.5">
                    <CheckCircle2 size={14} className="text-emerald-600 shrink-0" />
                    <span>Camera-Framing Checklist Before Prescribing</span>
                  </p>
                  <ul className="space-y-1 text-[11px] text-slate-600">
                    <li className="flex items-center gap-1.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-sky-500 shrink-0" />
                      <span>Single demonstrator facing the camera</span>
                    </li>
                    <li className="flex items-center gap-1.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-sky-500 shrink-0" />
                      <span>Clear upper-body joint visibility (shoulders, elbows, wrists in frame)</span>
                    </li>
                    <li className="flex items-center gap-1.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-sky-500 shrink-0" />
                      <span>Slow, controlled clinical tempo</span>
                    </li>
                  </ul>
                </div>
                <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                  <button
                    type="button"
                    onClick={() => setPreviewModalVideo(null)}
                    className="px-3.5 py-2 rounded-xl bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 text-xs font-bold cursor-pointer whitespace-nowrap"
                  >
                    Close
                  </button>
                  <button
                    type="button"
                    onClick={() => handleStartPrescribe(previewModalVideo)}
                    className="px-4 py-2 rounded-xl bg-gradient-to-r from-sky-600 to-blue-600 hover:from-sky-500 hover:to-blue-500 text-white text-xs font-extrabold shadow-sm flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <Plus size={14} />
                    <span>Allocate to Patient</span>
                  </button>
                </div>
              </div>

              {/* Calibrate from Reference Video Utility */}
              <div className="bg-white rounded-xl border border-slate-200 p-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Sliders size={14} className="text-blue-600 shrink-0" />
                    <span className="text-xs font-extrabold text-slate-900">
                      Calibrate from Reference Video (MediaPipe PoseLandmarker)
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {previewModalVideo.videoUrl && !resolveYouTubeEmbedUrl(previewModalVideo) && (
                      <button
                        type="button"
                        disabled={isCalibratingVideo}
                        onClick={() => handleRunVideoCalibration(previewModalVideo.videoUrl)}
                        className="px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-[11px] font-bold cursor-pointer whitespace-nowrap"
                      >
                        Sample This Video
                      </button>
                    )}
                    <label className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap">
                      <Upload size={11} />
                      <span>Load Reference MP4/WebM</span>
                      <input
                        type="file"
                        accept="video/mp4,video/webm,video/quicktime"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) handleRunVideoCalibration(file);
                          e.target.value = '';
                        }}
                      />
                    </label>
                  </div>
                </div>

                {isCalibratingVideo && (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] font-semibold text-blue-700">
                      <span>Sampling frames with PoseLandmarker...</span>
                      <span className="font-mono">{calibProgress}%</span>
                    </div>
                    <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
                      <div className="h-full bg-blue-600 transition-all" style={{ width: `${calibProgress}%` }} />
                    </div>
                  </div>
                )}

                {calibError && (
                  <p className="text-[11px] font-semibold text-rose-600 bg-rose-50 border border-rose-200 rounded-lg px-2.5 py-1.5">
                    {calibError}
                  </p>
                )}

                {calibResult && (
                  <div className="rounded-lg bg-emerald-50/70 border border-emerald-200 p-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <div className="space-y-0.5 text-slate-700">
                      <p className="font-extrabold text-emerald-900">
                        Observed ROM: {calibResult.observedMinDeg}&deg; &ndash; {calibResult.observedMaxDeg}&deg; ({calibResult.framesAnalyzed} frames)
                      </p>
                      <p className="font-mono text-[10.5px] text-emerald-800">
                        Recommended Target: {calibResult.targetMinDeg}&deg;&ndash;{calibResult.targetMaxDeg}&deg; &bull; Start {calibResult.repStartDeg}&deg; &bull; Peak {calibResult.repPeakDeg}&deg;
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={handleApplyCalibratedThresholds}
                        className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px] cursor-pointer whitespace-nowrap"
                      >
                        Save Calibration
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const json = exportCalibrationProfileJson(calibResult.exerciseId);
                          navigator.clipboard?.writeText(json).catch(() => {});
                          showToast('Copied calibrated JSON benchmark config!');
                        }}
                        className="px-2 py-1 rounded-lg bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 font-bold text-[11px] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                        title="Copy benchmark config JSON"
                      >
                        <Download size={11} />
                        <span>JSON</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* ============================================================== */}
      {/* 3. ALLOCATE TO ASSIGNED PATIENT / EDIT DOSAGE MODAL DIALOG     */}
      {/* ============================================================== */}
      {(prescribingVideo || editingVideo) && createPortal(
        <div 
          className="fixed inset-0 z-[96] flex items-center justify-center p-3 sm:p-5 bg-slate-950/60 backdrop-blur-md animate-fade-in overflow-y-auto"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setPrescribingVideo(null);
              setEditingVideo(null);
            }
          }}
        >
          <div className="bg-white/95 backdrop-blur-2xl rounded-3xl shadow-[0_28px_70px_rgba(15,23,42,0.28)] max-w-xl w-full max-h-[90vh] overflow-hidden border border-white flex flex-col animate-slide-up my-auto">
            
            {/* Modal Header */}
            <div className="px-5 py-3.5 border-b border-sky-100 flex items-center justify-between gap-3 bg-gradient-to-r from-sky-50/90 via-white to-blue-50/70 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-sky-500 to-blue-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                  <Dumbbell size={15} />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-black text-slate-900 truncate">
                    {editingVideo ? 'Edit Routine Dosage' : 'Allocate Exercise to Patient'}
                  </h3>
                  <p className="text-[11px] text-slate-500 truncate">
                    Configure target joint, AI tracking profile &amp; clinical dosage
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPrescribingVideo(null);
                  setEditingVideo(null);
                }}
                className="p-1.5 rounded-xl bg-white/90 hover:bg-slate-100 text-slate-500 hover:text-slate-800 border border-slate-200/80 cursor-pointer shrink-0 transition-colors"
                aria-label="Close modal"
              >
                <X size={16} />
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="p-5 space-y-4 overflow-y-auto flex-1">
              {prescribingVideo ? (
                <div className="space-y-3.5">
                  <div className="p-3 rounded-2xl bg-sky-50/80 border border-sky-200/80 flex items-center gap-3">
                    <img
                      src={resolveClinicalThumbnail(prescribingVideo, libraryVideos)}
                      alt={prescribingVideo.title}
                      className="w-20 h-12 rounded-xl object-cover bg-slate-900 shrink-0 border border-white shadow-2xs"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs sm:text-sm font-extrabold text-slate-900 line-clamp-1">
                        {prescribingVideo.title}
                      </p>
                      <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                        <span className="text-[11px] font-medium text-slate-600 truncate">
                          {prescribingVideo.channelTitle || prescribingVideo.category || 'Clinical Rehab Exercise'}
                        </span>
                        {prescribingVideo.duration && (
                          <span className="px-1.5 py-0.5 rounded bg-white text-[10px] font-mono font-bold text-sky-700 border border-sky-200">
                            {prescribingVideo.duration}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-slate-600 mb-1.5">
                        <UserCheck size={12} className="text-sky-600" />
                        <span>Assigned Patient</span>
                      </label>
                      <select
                        value={targetPatientId}
                        onChange={(e) => setTargetPatientId(e.target.value)}
                        className="w-full bg-white border border-slate-200 text-slate-900 text-xs rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-500 font-semibold cursor-pointer"
                      >
                        {assignedActivePatients.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} {p.problem || p.condition ? `— ${p.problem || p.condition}` : ''}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-extrabold uppercase tracking-wider text-slate-600 mb-1.5">
                        Pose Tracking Profile
                      </label>
                      <select
                        value={selectedTrackerProfile}
                        onChange={(e) => setSelectedTrackerProfile(e.target.value)}
                        className="w-full bg-white border border-slate-200 text-slate-900 text-xs rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-500 font-semibold cursor-pointer"
                      >
                        {VERIFIED_DETECTOR_PROFILES.map((det) => (
                          <option key={det.id} value={det.id}>
                            {det.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-extrabold uppercase tracking-wider text-slate-600 mb-1.5">
                      Target Joint
                    </label>
                    <div className="grid grid-cols-3 gap-2">
                      {TARGET_JOINT_OPTIONS.map((joint) => (
                        <button
                          key={joint}
                          type="button"
                          onClick={() => setTargetJoint(joint)}
                          className={`py-2 px-2.5 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                            targetJoint === joint
                              ? 'bg-sky-600 text-white border-sky-600 shadow-xs'
                              : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
                          }`}
                        >
                          {joint}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              ) : (
                <div>
                  <label className="block text-[11px] font-extrabold uppercase tracking-wider text-slate-600 mb-1.5">
                    Verified Exercise
                  </label>
                  <div className="w-full bg-slate-100 border border-slate-200 text-slate-800 text-xs sm:text-sm rounded-xl px-3.5 py-2.5 font-bold">
                    {editingVideo?.title}
                  </div>
                </div>
              )}

              {/* Quick Dosage Presets + Sets/Reps */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-600">
                    Clinical Dosage
                  </span>
                  <div className="flex items-center gap-1.5">
                    {[
                      { label: 'Light 2×6', sets: 2, reps: 6 },
                      { label: 'Gentle 2×8', sets: 2, reps: 8 },
                      { label: 'Standard 3×10', sets: 3, reps: 10 },
                    ].map((preset) => {
                      const activePreset = customSets === preset.sets && customReps === preset.reps;
                      return (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => {
                            setCustomSets(preset.sets);
                            setCustomReps(preset.reps);
                          }}
                          className={`px-2 py-1 rounded-lg text-[10px] font-extrabold border transition-all cursor-pointer ${
                            activePreset
                              ? 'bg-sky-100 text-sky-800 border-sky-300'
                              : 'bg-slate-50 hover:bg-slate-100 text-slate-600 border-slate-200'
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">Prescribed Sets</label>
                    <input
                      type="number"
                      min="1"
                      max="10"
                      value={customSets}
                      onChange={(e) => setCustomSets(Math.max(1, parseInt(e.target.value) || 1))}
                      className="w-full bg-white border border-slate-200 text-slate-900 text-xs sm:text-sm rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-500 font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">Prescribed Reps</label>
                    <input
                      type="number"
                      min="1"
                      max="50"
                      value={customReps}
                      onChange={(e) => setCustomReps(Math.max(1, parseInt(e.target.value) || 1))}
                      className="w-full bg-white border border-slate-200 text-slate-900 text-xs sm:text-sm rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-500 font-bold"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-extrabold uppercase tracking-wider text-slate-600 mb-1.5">
                  Clinical Instructions
                </label>
                <textarea
                  rows="2"
                  value={customNotes}
                  onChange={(e) => setCustomNotes(e.target.value)}
                  placeholder="Clinical instructions for form, tempo, and breathing..."
                  className="w-full bg-white border border-slate-200 text-slate-900 text-xs rounded-xl p-2.5 focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-500 resize-none"
                ></textarea>
              </div>
            </div>

            {/* Pinned Footer */}
            <div className="px-5 py-3.5 border-t border-slate-100 bg-slate-50/70 flex items-center justify-end gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setPrescribingVideo(null);
                  setEditingVideo(null);
                }}
                className="px-4 py-2 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-xl text-xs font-bold transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isAllocating}
                onClick={editingVideo ? handleSaveEdit : handleConfirmPrescribe}
                className="px-4 py-2 bg-gradient-to-r from-sky-600 to-blue-600 hover:from-sky-500 hover:to-blue-500 disabled:opacity-60 text-white rounded-xl text-xs font-extrabold shadow-sm transition-all cursor-pointer flex items-center gap-1.5 active:scale-95"
              >
                <Check size={14} />
                <span>{editingVideo ? 'Save Dosage' : isAllocating ? 'Allocating...' : 'Confirm & Allocate'}</span>
              </button>
            </div>

          </div>
        </div>,
        document.body
      )}

      {/* ============================================================== */}
      {/* 4. MAXIMIZED REVIEW MODAL (2×2 GRID OF ACTIVE EXERCISES)        */}
      {/* ============================================================== */}
      {isMaximized && createPortal(
        <div 
          className="fixed inset-0 z-[95] flex items-center justify-center p-3 sm:p-4 bg-black/85 backdrop-blur-md overflow-hidden animate-fade-in"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setIsMaximized(false);
              setModalVideo(null);
              setIsModalPlaying(false);
            }
          }}
        >
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl h-[86vh] max-h-[86vh] flex flex-col overflow-hidden border border-gray-200 animate-slide-up relative">
            <div className="px-4 py-2.5 sm:px-5 border-b border-gray-200 flex items-center justify-between bg-white shrink-0 z-10 shadow-2xs">
              <div>
                <h2 className="text-sm sm:text-base font-extrabold text-gray-900">Therapy Review & Video Player</h2>
                <p className="text-[11px] text-gray-500">Comprehensive plan for <strong className="text-gray-800">{patient.name}</strong> • 2×2 Prescribed Routines</p>
              </div>
              <button 
                type="button"
                onClick={() => {
                  setIsMaximized(false);
                  setModalVideo(null);
                  setIsModalPlaying(false);
                }}
                className="px-2.5 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200 hover:border-rose-300 rounded-lg font-extrabold text-xs flex items-center gap-1 transition-all shadow-xs cursor-pointer group"
              >
                <X size={15} strokeWidth={2.6} className="group-hover:rotate-90 transition-transform duration-200" />
                <span>Close</span>
              </button>
            </div>
            
            <div className="p-3 sm:p-4 overflow-y-auto bg-slate-50/70 flex-1 min-h-0 space-y-3.5 scrollbar-thin overscroll-contain">
              <div className="bg-slate-950 rounded-xl overflow-hidden border border-slate-800 shadow-sm">
                <div className="relative aspect-video max-h-44 sm:max-h-48 w-full bg-black flex items-center justify-center">
                  {isModalPlaying ? (
                    resolveYouTubeEmbedUrl(modalVideo || currentVideo) ? (
                      <iframe
                        className="w-full h-full aspect-video rounded-xl shadow-sm"
                        src={resolveYouTubeEmbedUrl(modalVideo || currentVideo)}
                        title={modalVideo?.title || currentVideo?.title}
                        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                        allowFullScreen
                      />
                    ) : (
                      <video
                        ref={modalVideoRef}
                        key={modalVideo?.videoUrl || currentVideo?.videoUrl}
                        src={modalVideo?.videoUrl || currentVideo?.videoUrl || ''}
                        autoPlay
                        loop
                        muted={isMuted}
                        playsInline
                        controls
                        className="w-full h-full object-contain bg-black"
                      />
                    )
                  ) : (
                    <div 
                      onClick={() => setIsModalPlaying(true)}
                      className="relative w-full h-full cursor-pointer group/modal select-none flex items-center justify-center overflow-hidden"
                    >
                      <img 
                        src={resolveClinicalThumbnail(modalVideo || currentVideo, libraryVideos)}
                        alt={(modalVideo || currentVideo)?.title}
                        className="w-full h-full object-cover group-hover/modal:scale-105 transition-transform duration-500"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/35 to-black/35 flex flex-col items-center justify-center transition-all">
                        <div className="w-11 h-11 rounded-full bg-blue-600 text-white flex items-center justify-center shadow-xl group-hover/modal:scale-110 group-hover/modal:bg-blue-500 transition-all border border-white/50">
                          <PlayCircle size={26} className="text-white fill-white/20 ml-0.5" />
                        </div>
                        <span className="mt-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-black/80 text-white border border-white/20 shadow">
                          Click to Play Exercise Video
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* 2x2 Grid of videos */}
              <div className="bg-white rounded-xl border border-gray-200 p-3 shadow-xs">
                <div className="flex items-center justify-between mb-2 pb-1.5 border-b border-gray-100">
                  <h3 className="text-xs font-extrabold text-gray-800 uppercase tracking-wider">
                    Patient Routines ({activeVideos.length} Videos)
                  </h3>
                  <span className="text-[10px] font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-md border border-blue-200">
                    Click to Play
                  </span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {activeVideos.map((video, idx) => {
                    const isSelected = (modalVideo?.id || currentVideo?.id) === video.id;
                    return (
                      <div 
                        key={`max-${video.id}-${idx}`} 
                        onClick={() => {
                          setModalVideo(video);
                          setSelectedActiveId(video.id);
                          setIsModalPlaying(true);
                        }}
                        className={`p-2.5 rounded-xl border transition-all group cursor-pointer flex items-center gap-2.5 shadow-2xs ${
                          isSelected ? 'border-blue-500 ring-2 ring-blue-500/20 shadow-sm bg-blue-50/30' : 'border-gray-200 hover:border-blue-300 hover:shadow-xs bg-white'
                        }`}
                      >
                        <div className="relative w-24 h-18 rounded-lg bg-gray-900 overflow-hidden shrink-0 border border-gray-200 shadow-2xs">
                          <img src={resolveClinicalThumbnail(video, libraryVideos)} alt={video.title} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" />
                          <div className="absolute top-1 left-1 bg-black/80 text-white w-4 h-4 rounded text-[9px] font-black flex items-center justify-center shadow-xs z-10">
                            #{idx + 1}
                          </div>
                          <div className="absolute inset-0 bg-black/25 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity z-20">
                            <PlayCircle size={20} className="text-white drop-shadow-md" />
                          </div>
                        </div>
                        
                        <div className="flex-1 min-w-0">
                          <h4 className="text-xs font-bold text-gray-900 group-hover:text-blue-700 transition-colors truncate">{video.title}</h4>
                          <span className="inline-block px-1.5 py-0.5 rounded text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-200 mt-1">
                            {video.sets || 3} Sets × {video.reps || 10} Reps
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}

    </div>
  );
}
