import React, { useState, useEffect, useRef } from 'react';
import { 
  Check, 
  CheckCircle2, 
  CheckCheck,
  Play, 
  X, 
  Send, 
  Flame, 
  Activity, 
  FileText, 
  Sparkles,
  Layers,
  Clock,
  Trophy,
  HeartPulse,
  Paperclip,
  Stethoscope,
  Bell,
  Film,
  MessageSquare,
  ShieldAlert,
  Lock
} from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid
} from 'recharts';
import {
  getSocket,
  completeExercise,
  sendMessage,
  fetchNotifications,
  markNotificationRead,
  markAllNotificationsRead,
  fetchPainLogs,
} from '../api/client';
import { sounds } from '../utils/soundEffects';
import { getAssignedDoctorForPatient } from '../utils/doctorHelpers';
import AiMotionCoachModal from './AiMotionCoachModal';
import PatientRegistrationModal from './PatientRegistrationModal';
import PainCheckInModal from './PainCheckInModal';
import {
  UPPER_BODY_ZONE_MAP,
  formatPainTimestamp,
  severityLabelFromNumber,
  getStoredPainLogs,
  saveStoredPainLogs,
  evaluateHighPainSafetyLock,
  getStoredDoctorNotifications,
} from '../utils/painAnalytics';
import {
  resolveYouTubeEmbedUrl,
  normalizeAssignedExercises,
  cleanClinicalMessages,
  getExerciseDedupKey,
  getStoredPatientExercises,
} from '../data/mockData';
import {
  isGymOrLegacyVideo,
  resolveClinicalMediaForExercise,
  resolveClinicalThumbnail,
  resolveVerifiedExercise,
} from '../data/verifiedExercises';
import { resolveUpperBodyExerciseConfig } from '../config/upperBodyRehabConfig';
import { getStoredVideoLibrary } from '../utils/adminStore';
import {
  computePatientAnalytics,
  computeDailyGoalProgress,
  getExerciseCandidateKeys,
  getStoredWorkoutLogs,
  saveStoredWorkoutLogs,
  toLocalDateKey,
} from '../utils/workoutAnalytics';
import MedicalReportModal from './MedicalReportModal';

function createOptimisticPatientMessage(patientId, text) {
  const now = new Date();
  return {
    id: `msg-${Date.now()}`,
    patientId,
    sender: 'patient',
    sender_id: patientId,
    receiver_id: 'doctor',
    text,
    message_text: text,
    timestamp: now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    createdAt: now.toISOString(),
  };
}

export default function PatientPortal({ 
  patient, 
  patients = [], 
  verifiedDoctors = [],
  videoLibrary = null,
  onSelectPatient, 
  onUpdatePatient,
  onAddPatient,
  isRegisterModalOpen: controlledModalOpen,
  setIsRegisterModalOpen: setControlledModalOpen
}) {
  const currentPatient = React.useMemo(() => {
    const base =
      patient ||
      (Array.isArray(patients) ? patients.find(Boolean) : null) || {
        id: 'p1',
        name: 'Shirish Poudel',
        condition: 'Upper-Body Shoulder & Elbow Tele-Rehab',
        adherenceScore: 0,
        consistencyStreak: 0,
        exerciseLogs: [],
        painLogs: [],
        logs: [],
        progressData: [],
        activeVideos: [],
        messages: [],
      };
    return {
      ...base,
      exerciseLogs: Array.isArray(base?.exerciseLogs)
        ? base.exerciseLogs
        : (Array.isArray(base?.logs) ? base.logs : []),
      painLogs: Array.isArray(base?.painLogs) ? base.painLogs : [],
      activeVideos: Array.isArray(base?.activeVideos) ? base.activeVideos : [],
      messages: Array.isArray(base?.messages) ? base.messages : [],
    };
  }, [patient, patients]);

  const chatInputRef = useRef(null);
  const notifPopoverRef = useRef(null);

  const [internalRegisterModalOpen, setInternalRegisterModalOpen] = useState(false);
  const isRegisterModalOpen = controlledModalOpen !== undefined ? controlledModalOpen : internalRegisterModalOpen;
  const setIsRegisterModalOpen = setControlledModalOpen || setInternalRegisterModalOpen;

  // Single-layer mutually-exclusive overlay state: prevents stacking notifications, Coach card, Pain modal & Chat drawer
  const [activeOverlay, setActiveOverlay] = useState(null); // null | 'notifications' | 'chatDrawer' | 'video' | 'aiCoach' | 'painCheckIn' | 'medicalReport'
  const [overlayData, setOverlayData] = useState(null);
  const [preSessionCompletedMap, setPreSessionCompletedMap] = useState({});
  const [isDesktopChatOpen, setIsDesktopChatOpen] = useState(true);

  const notificationsList = currentPatient?.notifications;
  const activeVideosList = currentPatient?.activeVideos;
  const currentPatientId = currentPatient?.id;
  const currentPatientPainLogs = currentPatient.painLogs;

  const isPreSessionPainDone = React.useMemo(() => {
    if (!currentPatientId) return true;
    const todayDate = toLocalDateKey();
    if (preSessionCompletedMap[currentPatientId] === todayDate) return true;
    try {
      if (localStorage.getItem(`virtuheal_daily_pain_checkin_${currentPatientId}`) === todayDate) {
        return true;
      }
    } catch { }
    const existingLogs = getStoredPainLogs(currentPatientId, currentPatientPainLogs);
    return existingLogs.some((log) => log?.createdAt && toLocalDateKey(log.createdAt) === todayDate);
  }, [currentPatientId, currentPatientPainLogs, preSessionCompletedMap]);

  const effectiveOverlay = isRegisterModalOpen
    ? 'register'
    : !isPreSessionPainDone
      ? 'painCheckIn'
      : activeOverlay;
  const isPatientNotifOpen = effectiveOverlay === 'notifications';
  const isChatDrawerOpen = effectiveOverlay === 'chatDrawer';
  const isPatientReportModalOpen = effectiveOverlay === 'medicalReport';
  const activeAiCoachExercise = effectiveOverlay === 'aiCoach' ? overlayData : null;
  const activeVideoModal = effectiveOverlay === 'video' ? overlayData : null;
  const isPainModalOpen = effectiveOverlay === 'painCheckIn';
  const painModalMeta = isPainModalOpen ? overlayData : null;

  const assignedDoctorObj = getAssignedDoctorForPatient(currentPatient, verifiedDoctors);
  const doctorName = assignedDoctorObj?.name || currentPatient.assignedDoctor || 'Dr. Alex Vance, PT';
  const doctorShort = doctorName.split(',')[0] || doctorName;

  // Real-time Chat State per patient
  const [liveMessagesByPatient, setLiveMessagesByPatient] = useState({});
  const [chatInput, setChatInput] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [isDoctorTyping, setIsDoctorTyping] = useState(false);
  const [doctorTypingName, setDoctorTypingName] = useState('');
  const typingTimeoutRef = useRef(null);
  const messagesEndRef = useRef(null);

  const [switchToast, setSwitchToast] = useState('');

  // Patient Notifications State (real unread backend notifications only)
  const [dismissedNotificationIds, setDismissedNotificationIds] = useState(new Set());
  const [livePlanNotification, setLivePlanNotification] = useState(null);
  const [fetchedNotifications, setFetchedNotifications] = useState([]);
  const [allPatientNotifications, setAllPatientNotifications] = useState([]);
  const [painClearedAtByPatient, setPainClearedAtByPatient] = useState({});
  const skipChatAutoOpenOnceRef = useRef({});

  // Selected Active Exercise for the Clinical Stage
  const [selectedExerciseId, setSelectedExerciseId] = useState(null);

  // Fetch notifications strictly for currentPatient.id (unread plan banner + pain review status)
  useEffect(() => {
    if (!currentPatientId) return;
    let isMounted = true;
    fetchNotifications({ patientId: currentPatientId })
      .then((data) => {
        if (!isMounted || !Array.isArray(data)) return;
        const patientScoped = data.filter(
          (n) => n && !isGymOrLegacyVideo(n) && n.patientId === currentPatientId
        );
        setAllPatientNotifications(patientScoped);
        const unread = patientScoped
          .filter(
            (n) =>
              (n.type === 'plan_updated' || n.type === 'plan') &&
              n.isUnread !== false &&
              n.isRead !== true
          )
          .slice(0, 1);
        setFetchedNotifications(unread);
      })
      .catch(() => {
        // Backend unreachable; keep persisted/socket notifications only
      });
    return () => {
      isMounted = false;
    };
  }, [currentPatientId]);

  const activePlanNotification = React.useMemo(() => {
    const isEligible = (n) =>
      n &&
      !isGymOrLegacyVideo(n) &&
      (!n.patientId || n.patientId === currentPatientId) &&
      (n.type === 'plan_updated' || n.type === 'plan') &&
      n.isUnread !== false &&
      n.isRead !== true &&
      !dismissedNotificationIds.has(n.id);

    if (isEligible(livePlanNotification)) {
      return livePlanNotification;
    }

    const fromDb = fetchedNotifications.find(isEligible);
    if (fromDb) return fromDb;

    const fromPatientState = (notificationsList || []).find(isEligible);
    return fromPatientState || null;
  }, [livePlanNotification, fetchedNotifications, notificationsList, currentPatientId, dismissedNotificationIds]);

  const handleDismissPlanNotification = async (notif) => {
    if (!notif?.id) return;
    const unreadPlanIds = new Set(
      [
        ...allPatientNotifications,
        ...fetchedNotifications,
        ...(Array.isArray(notificationsList) ? notificationsList : []),
        notif,
      ]
        .filter((n) => n?.id && (n.type === 'plan_updated' || n.type === 'plan'))
        .map((n) => n.id)
    );
    setDismissedNotificationIds((prev) => new Set([...prev, ...unreadPlanIds]));
    setFetchedNotifications([]);
    setLivePlanNotification(null);
    setAllPatientNotifications((prev) =>
      prev.map((n) => (unreadPlanIds.has(n.id) ? { ...n, isUnread: false, isRead: true } : n))
    );
    if (onUpdatePatient) {
      onUpdatePatient((prev) => {
        if (!prev || prev.id !== currentPatientId) return prev;
        return {
          ...prev,
          notifications: (prev.notifications || []).map((n) =>
            unreadPlanIds.has(n.id) ? { ...n, isUnread: false, isRead: true } : n
          ),
        };
      });
    }
    try {
      await markNotificationRead(notif.id);
      if (currentPatientId) {
        await markAllNotificationsRead({ patientId: currentPatientId });
      }
    } catch (err) {
      console.warn('Failed to persist notification read state:', err.message);
    }
  };

  // Combine initial database messages with live socket messages with deep deduplication
  const patientMessages = currentPatient?.messages;
  const allMessages = React.useMemo(() => {
    const base = patientMessages || [];
    const extra = liveMessagesByPatient[currentPatient.id] || [];
    const combined = [...base, ...extra];

    const result = [];
    const seenIds = new Set();
    for (const m of combined) {
      if (!m) continue;
      if (m.id && seenIds.has(m.id)) continue;

      const text = (m.text || m.message_text || '').trim();
      const sender = m.sender || m.sender_id || '';
      const video = m.videoUrl || '';

      const isDuplicate = result.some(prev => {
        if (m.id && prev.id) return m.id === prev.id;
        const prevText = (prev.text || prev.message_text || '').trim();
        const prevSender = prev.sender || prev.sender_id || '';
        const prevVideo = prev.videoUrl || '';
        return prevSender === sender && prevText === text && prevVideo === video;
      });

      if (!isDuplicate) {
        if (m.id) seenIds.add(m.id);
        result.push(m);
      }
    }
    return cleanClinicalMessages(result);
  }, [patientMessages, liveMessagesByPatient, currentPatient.id]);

  const doctorMessagesCount = React.useMemo(
    () => allMessages.filter((m) => m.sender === 'doctor' || m.sender_id === 'doctor').length,
    [allMessages]
  );
  const [seenDoctorCountByPatient, setSeenDoctorCountByPatient] = useState({});
  const isChatVisibleOnScreen =
    isChatDrawerOpen ||
    (isDesktopChatOpen && typeof window !== 'undefined' && window.innerWidth >= 1024);

  useEffect(() => {
    if (!currentPatientId || !isChatVisibleOnScreen) return;
    try {
      window.localStorage.setItem(`virtuheal_seen_doc_msgs_${currentPatientId}`, String(doctorMessagesCount));
    } catch { }
  }, [currentPatientId, doctorMessagesCount, isChatVisibleOnScreen]);

  const seenDoctorCount = seenDoctorCountByPatient[currentPatient.id] ?? doctorMessagesCount;
  const unreadDoctorMessagesCount = isChatVisibleOnScreen
    ? 0
    : Math.max(0, doctorMessagesCount - seenDoctorCount);
  const hasUnreadChatMessages = unreadDoctorMessagesCount > 0;

  const modalVideoRef = useRef(null);
  const painOpenSeqRef = useRef(0);
  const playfulWelcomeSentRef = useRef({});
  const autoOpenedChatRef = useRef({});
  const activeOverlayRef = useRef(effectiveOverlay);
  useEffect(() => {
    activeOverlayRef.current = effectiveOverlay;
  }, [effectiveOverlay]);
  const [fetchedPainState, setFetchedPainState] = useState(null);

  const fallbackPainLogs = currentPatient?.painLogs;
  const realPainLogs = React.useMemo(() => {
    const serverLogs =
      Boolean(currentPatientId) &&
      fetchedPainState?.patientId === currentPatientId &&
      Array.isArray(fetchedPainState?.logs)
        ? fetchedPainState.logs
        : [];
    const baseLogs = Array.isArray(fallbackPainLogs) ? fallbackPainLogs : [];
    return getStoredPainLogs(currentPatientId, [...serverLogs, ...baseLogs]);
  }, [fetchedPainState, currentPatientId, fallbackPainLogs]);

  // Fetch real pain_logs for currentPatient.id
  useEffect(() => {
    if (!currentPatientId) return;
    let isMounted = true;
    fetchPainLogs(currentPatientId, 'all')
      .then((res) => {
        if (!isMounted) return;
        const rows = Array.isArray(res?.logs) ? res.logs : [];
        const merged = getStoredPainLogs(currentPatientId, rows);
        setFetchedPainState({ patientId: currentPatientId, logs: merged });
      })
      .catch(() => {
        // Backend offline; rely cleanly on persisted per-patient storage without fake logs
      });
    return () => {
      isMounted = false;
    };
  }, [currentPatientId]);

  const ensureDefaultDoctorWelcomeMessage = React.useCallback((targetPatient = currentPatient) => {
    const pid = targetPatient?.id;
    if (!pid) return null;
    if (playfulWelcomeSentRef.current[pid]) return null;

    const hasExistingGreeting = allMessages.some(
      (m) =>
        m &&
        (m.sender === 'doctor' || m.sender_id === 'doctor') &&
        !String(m.text || m.message_text || '').startsWith('Care Team Alert:')
    );
    if (hasExistingGreeting) {
      playfulWelcomeSentRef.current[pid] = true;
      return null;
    }

    playfulWelcomeSentRef.current[pid] = true;
    const rawDocName = String(doctorShort || doctorName || 'Alex Vance').trim();
    const doctorNameNoPrefix = rawDocName.replace(/^dr\.?\s+/i, '').trim() || 'Alex Vance';
    const doctorSpecialty = String(
      assignedDoctorObj?.specialty || assignedDoctorObj?.specialization || 'Upper-Body Rehabilitation'
    ).trim();
    const patientProblem = targetPatient?.problem || targetPatient?.condition || 'Upper-Body Rehabilitation';
    const welcomeText = `Hello ${targetPatient?.name || 'there'}, I'm Dr. ${doctorNameNoPrefix} (${doctorSpecialty}). I've reviewed your ${patientProblem} intake and will allocate your upper-body tele-rehab exercises shortly. Let me know how you're feeling today.`;
    const welcomeId = `msg-welcome-${pid}-${Date.now()}`;
    const welcomeTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const welcomeMsg = {
      id: welcomeId,
      patientId: pid,
      sender: 'doctor',
      sender_id: assignedDoctorObj?.id || 'doctor',
      receiver_id: pid,
      text: welcomeText,
      message_text: welcomeText,
      timestamp: welcomeTime,
    };

    setLiveMessagesByPatient((prev) => {
      const existing = prev[pid] || [];
      if (existing.some((m) => m.id === welcomeId)) return prev;
      return {
        ...prev,
        [pid]: [welcomeMsg, ...existing],
      };
    });
    if (onUpdatePatient) {
      onUpdatePatient((prev) => {
        if (!prev || prev.id !== pid) return prev;
        const prevMsgs = prev.messages || [];
        if (prevMsgs.some((m) => (m.sender === 'doctor' || m.sender_id === 'doctor') && !String(m.text || m.message_text || '').startsWith('Care Team Alert:'))) {
          return prev;
        }
        return {
          ...prev,
          messages: [welcomeMsg, ...prevMsgs],
        };
      });
    }

    sendMessage(pid, {
      id: welcomeId,
      sender: 'doctor',
      text: welcomeText,
      doctorId: assignedDoctorObj?.id || null,
      doctorName: doctorName,
    }).catch(() => {
      // Rendered locally even when backend is offline
    });

    return welcomeMsg;
  }, [currentPatient, allMessages, doctorShort, doctorName, assignedDoctorObj, onUpdatePatient]);

  const closeOverlay = React.useCallback(() => {
    if (isRegisterModalOpen) {
      setIsRegisterModalOpen(false);
    }
    if (activeOverlayRef.current === 'painCheckIn' && currentPatientId) {
      const todayDate = toLocalDateKey();
      try {
        localStorage.setItem(`virtuheal_daily_pain_checkin_${currentPatientId}`, todayDate);
      } catch { }
      setPreSessionCompletedMap((prev) => ({
        ...prev,
        [currentPatientId]: todayDate,
      }));
      ensureDefaultDoctorWelcomeMessage(currentPatient);
    }
    if (activeOverlayRef.current === 'chatDrawer' && currentPatientId) {
      setSeenDoctorCountByPatient((prev) => ({
        ...prev,
        [currentPatientId]: Math.max(prev[currentPatientId] ?? 0, doctorMessagesCount),
      }));
    }
    setActiveOverlay(null);
    setOverlayData(null);
  }, [
    isRegisterModalOpen,
    setIsRegisterModalOpen,
    currentPatientId,
    currentPatient,
    doctorMessagesCount,
    ensureDefaultDoctorWelcomeMessage,
  ]);

  // Smart Mobile Chat Visibility: never open mobile drawer on desktop where chat is already docked side-by-side
  useEffect(() => {
    if (!currentPatientId || !isPreSessionPainDone) return;
    if (skipChatAutoOpenOnceRef.current[currentPatientId]) return;
    if (autoOpenedChatRef.current[currentPatientId]) return;
    autoOpenedChatRef.current[currentPatientId] = true;
    const isMobile = typeof window !== 'undefined' && window.innerWidth < 1024;
    if (isMobile && hasUnreadChatMessages && !isRegisterModalOpen && !activeOverlayRef.current) {
      setActiveOverlay('chatDrawer');
    }
  }, [currentPatientId, isPreSessionPainDone, hasUnreadChatMessages, isRegisterModalOpen]);

  // Escape & outside-click dismissal across single-layer overlays
  useEffect(() => {
    if (!effectiveOverlay) return undefined;

    const handleOutside = (event) => {
      if (
        effectiveOverlay === 'notifications' &&
        notifPopoverRef.current &&
        !notifPopoverRef.current.contains(event.target)
      ) {
        setActiveOverlay(null);
      }
    };

    const handleEsc = (event) => {
      if (
        event.key === 'Escape' &&
        ['notifications', 'chatDrawer', 'video', 'medicalReport'].includes(effectiveOverlay)
      ) {
        closeOverlay();
      }
    };

    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [effectiveOverlay, closeOverlay]);

  const clearControlledRegistrationIfOpen = () => {
    if (isRegisterModalOpen && setControlledModalOpen) {
      setControlledModalOpen(false);
    } else if (internalRegisterModalOpen) {
      setInternalRegisterModalOpen(false);
    }
  };

  const toggleNotifPopover = () => {
    clearControlledRegistrationIfOpen();
    setOverlayData(null);
    setActiveOverlay((prev) => {
      const closing = prev === 'notifications';
      if (closing && activePlanNotification) {
        handleDismissPlanNotification(activePlanNotification);
      }
      return closing ? null : 'notifications';
    });
  };

  const openChatDrawer = () => {
    clearControlledRegistrationIfOpen();
    setOverlayData(null);
    setActiveOverlay('chatDrawer');

    let initialCount = doctorMessagesCount;
    const seededWelcome = ensureDefaultDoctorWelcomeMessage(currentPatient);
    if (seededWelcome) {
      initialCount = Math.max(1, initialCount + 1);
      sounds.playReceive();
    }

    setSeenDoctorCountByPatient((prev) => ({
      ...prev,
      [currentPatient.id]: initialCount,
    }));
    setTimeout(() => {
      chatInputRef.current?.focus();
    }, 180);
  };

  const handleOpenDoctorChat = () => {
    openChatDrawer();
  };

  const openPainCheckInModal = (exerciseOrNull = null, exerciseTitle = null) => {
    clearControlledRegistrationIfOpen();
    painOpenSeqRef.current += 1;
    setOverlayData({
      openSeq: painOpenSeqRef.current,
      exerciseId: exerciseOrNull,
      exerciseTitle,
    });
    setActiveOverlay('painCheckIn');
  };

  const openReportModal = () => {
    clearControlledRegistrationIfOpen();
    setOverlayData(null);
    setActiveOverlay('medicalReport');
  };

  const openVideoPreviewModal = (videoObj) => {
    if (!videoObj) return;
    clearControlledRegistrationIfOpen();
    setOverlayData(videoObj);
    setActiveOverlay('video');
  };

  // Locally toggled exercise completions (overrides per patient)
  const [localCompletedOverrides, setLocalCompletedOverrides] = useState({});
  const [aiVerifiedIds, setAiVerifiedIds] = useState(new Set());

  // Strictly read prescribed exercises ONLY for the currently logged-in patientId
  const activeAdminLibrary = React.useMemo(
    () => (Array.isArray(videoLibrary) ? videoLibrary : getStoredVideoLibrary()),
    [videoLibrary]
  );

  const rawVideos = Array.isArray(activeVideosList)
    ? activeVideosList
    : getStoredPatientExercises(currentPatientId, []);

  const exercises = React.useMemo(() => {
    const normalized = normalizeAssignedExercises(rawVideos, [], activeAdminLibrary);
    return normalized.map((ex) => {
      const libMatch = activeAdminLibrary.find((lib) => lib.id === ex.videoId || lib.id === ex.id);
      if (libMatch && !isGymOrLegacyVideo(libMatch) && libMatch.videoUrl) {
        const syncedKey = libMatch.detectorKey || libMatch.trackingMode || libMatch.trackerProfile || ex.detectorKey || ex.trackingMode;
        const syncedMedia = {
          ...ex,
          videoUrl: libMatch.videoUrl,
          youtubeId: libMatch.youtubeId || ex.youtubeId,
          thumbnail: libMatch.thumbnail || ex.thumbnail,
        };
        return {
          ...syncedMedia,
          thumbnail: resolveClinicalThumbnail(syncedMedia, activeAdminLibrary),
          detectorKey: syncedKey,
          trackingMode: syncedKey,
          exerciseKey: syncedKey,
          trackerProfile: syncedKey,
          configId: syncedKey,
          trackingPreset: syncedKey,
        };
      }
      return {
        ...ex,
        thumbnail: resolveClinicalThumbnail(ex, activeAdminLibrary),
      };
    });
  }, [rawVideos, activeAdminLibrary]);

  // High/severe pain safety lock: pauses strenuous planned exercises until clinician updates or reviews
  const painSafetyLock = React.useMemo(() => {
    const storedDoctorPain = getStoredDoctorNotifications().filter(
      (n) => !n.patientId || n.patientId === currentPatientId
    );
    return evaluateHighPainSafetyLock({
      painLogs: realPainLogs,
      activeVideos: exercises,
      notifications: [
        ...allPatientNotifications,
        ...(notificationsList || []),
        ...storedDoctorPain,
      ],
      clearedAtOverride: painClearedAtByPatient[currentPatientId] || null,
    });
  }, [
    realPainLogs,
    exercises,
    allPatientNotifications,
    notificationsList,
    currentPatientId,
    painClearedAtByPatient,
  ]);
  const isHighPainPaused = Boolean(painSafetyLock?.isPaused);
  const pauseAlertLevel = painSafetyLock?.latestLevel || 0;

  const openAiCoachModal = (exercise) => {
    if (!exercise) return;
    if (isHighPainPaused) {
      setSwitchToast(
        `Exercises paused due to high pain (Level ${pauseAlertLevel}/10) — awaiting lighter plan from ${doctorShort}`
      );
      setTimeout(() => setSwitchToast(''), 4000);
      return;
    }
    clearControlledRegistrationIfOpen();
    const verified = resolveVerifiedExercise(exercise);
    const enrichedExercise = verified
      ? {
          ...exercise,
          guidedMode: verified.detectorKey || verified.id,
          detectorKey: verified.detectorKey || verified.id,
          trackingMode: verified.id,
          exerciseKey: verified.id,
          trackerProfile: verified.id,
          configId: verified.id,
          trackingPreset: verified.id,
          sets: Number(exercise.sets) || verified.sets || 3,
          reps: Number(exercise.reps) || verified.reps || 10,
        }
      : exercise;
    setOverlayData(enrichedExercise);
    setActiveOverlay('aiCoach');
  };

  // Compute real 7-day consistency, streak, and daily graph strictly from workout logs
  const patientAnalytics = React.useMemo(
    () => computePatientAnalytics(currentPatient),
    [currentPatient]
  );
  const patientAnalyticsLogs = Array.isArray(patientAnalytics?.logs) ? patientAnalytics.logs : [];

  // Compute today's completed exercises strictly against 24-hour completion window
  const [currentTimeMs, setCurrentTimeMs] = useState(() => Date.now());
  useEffect(() => {
    const tick = () => setCurrentTimeMs(Date.now());
    const interval = setInterval(tick, 60000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') tick();
    };
    window.addEventListener('focus', tick);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', tick);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  const activePlanSentAtMs = React.useMemo(() => {
    const combined = [
      ...(livePlanNotification ? [livePlanNotification] : []),
      ...allPatientNotifications,
      ...(Array.isArray(notificationsList) ? notificationsList : []),
    ];
    let latestMs = null;
    for (const n of combined) {
      if (!n || isGymOrLegacyVideo(n)) continue;
      if (n.patientId && currentPatientId && n.patientId !== currentPatientId) continue;
      if (n.type !== 'plan_updated' && n.type !== 'plan') continue;
      if (!n.createdAt) continue;
      const ms = new Date(n.createdAt).getTime();
      if (Number.isFinite(ms) && (latestMs === null || ms > latestMs)) {
        latestMs = ms;
      }
    }
    return latestMs;
  }, [livePlanNotification, allPatientNotifications, notificationsList, currentPatientId]);

  const todayKey = toLocalDateKey(currentTimeMs);
  const currentPatientOverrides = currentPatient?.id ? localCompletedOverrides[currentPatient.id] : undefined;
  const dailyGoalProgress = React.useMemo(
    () =>
      computeDailyGoalProgress(
        exercises,
        patientAnalyticsLogs,
        currentPatientOverrides,
        todayKey,
        currentTimeMs,
        activePlanSentAtMs
      ),
    [exercises, patientAnalyticsLogs, currentPatientOverrides, todayKey, currentTimeMs, activePlanSentAtMs]
  );
  const {
    completedExerciseIds,
    completedCount,
    totalExercises,
    progressPercent,
  } = dailyGoalProgress;

  // Persistent Socket.IO Connection & Real-Time Event Handlers
  useEffect(() => {
    const socket = getSocket();
    if (!socket || !currentPatient?.id) return;

    // 1. Join patient's private room
    socket.emit('joinRoom', currentPatient.id);
    socket.emit('join_patient_room', currentPatient.id);

    // 2. Catch incoming broadcasted messages in real time with deduplication
    const handleReceiveMessage = (newMsg) => {
      setIsDoctorTyping(false);
      if (newMsg?.sender === 'doctor') {
        sounds.playReceive();
        if (!['aiCoach', 'painCheckIn', 'register'].includes(activeOverlayRef.current)) {
          setActiveOverlay('chatDrawer');
        } else {
          setSwitchToast(`💬 New message from ${doctorShort}`);
          setTimeout(() => setSwitchToast(''), 5000);
        }
      }

      const newText = (newMsg.text || newMsg.message_text || '').trim();
      const newSender = newMsg.sender || newMsg.sender_id || '';

      setLiveMessagesByPatient((prev) => {
        const patientLive = prev[currentPatient.id] || [];
        if (patientLive.some((m) => (m.id && newMsg.id ? m.id === newMsg.id : ((m.sender || m.sender_id) === newSender && (m.text || m.message_text || '').trim() === newText)))) return prev;
        return {
          ...prev,
          [currentPatient.id]: [...patientLive, newMsg]
        };
      });

      // Update parent patient state
      if (onUpdatePatient) {
        onUpdatePatient((prev) => {
          if (!prev || prev.id !== currentPatient.id) return prev;
          if (prev.messages?.some((m) => (m.id && newMsg.id ? m.id === newMsg.id : ((m.sender || m.sender_id) === newSender && (m.text || m.message_text || '').trim() === newText)))) return prev;
          return {
            ...prev,
            messages: [...(prev.messages || []), newMsg]
          };
        });
      }
    };

    const handlePlanAssigned = (data) => {
      const notif = data?.notification || data;
      if (!notif?.id) return;
      const pid = data?.patientId || notif?.patientId;
      if (pid !== currentPatient.id) return;
      setAllPatientNotifications((prev) => {
        if (prev.some((n) => n.id === notif.id)) return prev;
        return [notif, ...prev];
      });
      if (notif.type && notif.type !== 'plan_updated' && notif.type !== 'plan') return;
      sounds.playSuccess();
      setLocalCompletedOverrides((prev) => {
        if (!prev[currentPatient.id]) return prev;
        const next = { ...prev };
        delete next[currentPatient.id];
        return next;
      });
      setAiVerifiedIds(new Set());
      setSelectedExerciseId(null);
      setPainClearedAtByPatient((prev) => ({
        ...prev,
        [currentPatient.id]: new Date().toISOString(),
      }));
      setFetchedNotifications((prev) => {
        if (prev.some((n) => n.id === notif.id)) return prev;
        return [notif, ...prev];
      });
      setLivePlanNotification(notif);
      setSwitchToast(`🔔 Care Plan Update from ${notif.doctorName || doctorShort}`);
      setTimeout(() => setSwitchToast(''), 5000);
    };

    const handleNotificationRead = (readNotif) => {
      if (!readNotif?.id) return;
      setAllPatientNotifications((prev) =>
        prev.map((n) => (n.id === readNotif.id ? { ...n, isUnread: false, isRead: true } : n))
      );
      if (
        (readNotif.type === 'pain' || readNotif.type === 'alert') &&
        (!readNotif.patientId || readNotif.patientId === currentPatient.id)
      ) {
        setPainClearedAtByPatient((prev) => ({
          ...prev,
          [currentPatient.id]: new Date().toISOString(),
        }));
      }
      setFetchedNotifications((prev) => prev.filter((n) => n.id !== readNotif.id));
      setLivePlanNotification((prev) => (prev?.id === readNotif.id ? null : prev));
    };

    const handlePainLockCleared = (payload) => {
      if (payload?.patientId && payload.patientId !== currentPatient.id) return;
      const clearedAt = payload?.clearedAt || new Date().toISOString();
      setPainClearedAtByPatient((prev) => ({
        ...prev,
        [currentPatient.id]: clearedAt,
      }));
      setAllPatientNotifications((prev) =>
        prev.map((n) =>
          n.type === 'pain' || n.type === 'alert'
            ? { ...n, isUnread: false, isRead: true }
            : n
        )
      );
      sounds.playSuccess();
      setSwitchToast(`✅ ${doctorShort} updated your care plan — exercises unlocked!`);
      setTimeout(() => setSwitchToast(''), 4500);
    };

    const handlePainLogsUpdated = (payload) => {
      if (!payload || payload.patientId !== currentPatient.id) return;
      if (Array.isArray(payload.painLogs)) {
        setFetchedPainState({ patientId: currentPatient.id, logs: payload.painLogs });
        if (onUpdatePatient) {
          onUpdatePatient((prev) =>
            prev && prev.id === currentPatient.id ? { ...prev, painLogs: payload.painLogs } : prev
          );
        }
      }
    };

    const handleVideoAssigned = ({ patientId, assignment, message }) => {
      if (patientId !== currentPatient.id || !assignment) return;
      sounds.playSuccess();
      setPainClearedAtByPatient((prev) => ({
        ...prev,
        [currentPatient.id]: new Date().toISOString(),
      }));
      const incomingKey = getExerciseDedupKey(assignment);
      if (!['aiCoach', 'painCheckIn', 'register'].includes(activeOverlayRef.current)) {
        setActiveOverlay('chatDrawer');
      } else {
        setSwitchToast(`🩺 New exercise allocated: ${assignment.title}`);
        setTimeout(() => setSwitchToast(''), 5000);
      }

      if (onUpdatePatient) {
        onUpdatePatient((prev) => {
          if (!prev || prev.id !== patientId) return prev;
          const existing = prev.activeVideos || [];
          const hasAssignment = existing.some(v =>
            (incomingKey && getExerciseDedupKey(v) === incomingKey) || v.id === assignment.id
          );
          const nextVideos = hasAssignment
            ? normalizeAssignedExercises(
                existing.map(v =>
                  ((incomingKey && getExerciseDedupKey(v) === incomingKey) || v.id === assignment.id)
                    ? { ...v, ...assignment }
                    : v
                ),
                []
              )
            : normalizeAssignedExercises([assignment, ...existing], []);
          const nextMessages = message
            ? (prev.messages?.some(m => m.id === message.id) ? prev.messages : [...(prev.messages || []), message])
            : prev.messages;
          return {
            ...prev,
            activeVideos: nextVideos,
            messages: nextMessages,
          };
        });
      }
    };

    const handleUserTyping = ({ patientId, sender, name }) => {
      if (patientId === currentPatient.id && sender === 'doctor') {
        setIsDoctorTyping(true);
        setDoctorTypingName(name || doctorShort);
      }
    };

    const handleUserStopTyping = ({ patientId, sender }) => {
      if (patientId === currentPatient.id && sender === 'doctor') {
        setIsDoctorTyping(false);
      }
    };

    const handleChatCleared = (payload) => {
      const pid = payload?.patientId || payload?.id;
      if (pid !== currentPatient.id) return;
      const nextMessages = Array.isArray(payload?.messages)
        ? payload.messages
        : payload?.welcomeMessage
          ? [payload.welcomeMessage]
          : [];
      playfulWelcomeSentRef.current[currentPatient.id] = nextMessages.length > 0;
      autoOpenedChatRef.current[currentPatient.id] = false;
      setLiveMessagesByPatient((prev) => ({
        ...prev,
        [currentPatient.id]: nextMessages,
      }));
      setSeenDoctorCountByPatient((prev) => ({
        ...prev,
        [currentPatient.id]: 0,
      }));
      if (onUpdatePatient) {
        onUpdatePatient((prev) =>
          prev && prev.id === currentPatient.id ? { ...prev, messages: nextMessages } : prev
        );
      }
    };

    socket.on('new_message', handleReceiveMessage);
    socket.on('chat_cleared', handleChatCleared);
    socket.on('video_assigned', handleVideoAssigned);
    socket.on('plan_assigned_notification', handlePlanAssigned);
    socket.on('plan_notification', handlePlanAssigned);
    socket.on('new_notification', handlePlanAssigned);
    socket.on('notification_read', handleNotificationRead);
    socket.on('pain_logs_updated', handlePainLogsUpdated);
    socket.on('pain_lock_cleared', handlePainLockCleared);
    socket.on('user_typing', handleUserTyping);
    socket.on('user_stop_typing', handleUserStopTyping);

    // 3. Cleanup on unmount or patient change
    return () => {
      socket.off('new_message', handleReceiveMessage);
      socket.off('chat_cleared', handleChatCleared);
      socket.off('video_assigned', handleVideoAssigned);
      socket.off('plan_assigned_notification', handlePlanAssigned);
      socket.off('plan_notification', handlePlanAssigned);
      socket.off('new_notification', handlePlanAssigned);
      socket.off('notification_read', handleNotificationRead);
      socket.off('pain_logs_updated', handlePainLogsUpdated);
      socket.off('pain_lock_cleared', handlePainLockCleared);
      socket.off('user_typing', handleUserTyping);
      socket.off('user_stop_typing', handleUserStopTyping);
      socket.emit('leave_patient_room', currentPatient.id);
    };
  }, [currentPatient.id, onUpdatePatient, doctorShort]);

  // Auto-scroll chat to bottom whenever drawer opens, messages change, or typing updates
  useEffect(() => {
    if (isChatDrawerOpen) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [allMessages.length, isDoctorTyping, isChatDrawerOpen]);

  // Active exercise selected for the stage
  const activeExercise = React.useMemo(() => {
    if (!exercises || exercises.length === 0) return null;
    if (selectedExerciseId) {
      const found = exercises.find(e => e.id === selectedExerciseId);
      if (found) return found;
    }
    const firstPending = exercises.find(e => !completedExerciseIds.has(e.id));
    return firstPending || exercises[0];
  }, [exercises, selectedExerciseId, completedExerciseIds]);

  const activeIndex = activeExercise ? exercises.findIndex(e => e.id === activeExercise.id) : 0;

  // Circular SVG Progress Bar calculation (enlarged for patient visibility)
  const circleRadius = 50;
  const circumference = 2 * Math.PI * circleRadius;
  const strokeOffset = circumference - (circumference * progressPercent) / 100;

  // Record a completed workout session log and immediately recalculate real graph, streak, and consistency
  const recordWorkoutSession = async (sessionData) => {
    if (!sessionData?.id && !sessionData?.exerciseId) return;

    const exerciseKey = sessionData.id || sessionData.assignmentId || sessionData.exerciseId;
    const logDateKey = sessionData.date || toLocalDateKey(new Date());
    const completedIso = sessionData.completedAt || new Date().toISOString();
    const repsCompleted = Number(
      sessionData.repsCompleted ?? sessionData.completedReps ?? sessionData.reps ?? 0
    );
    const targetReps = Number(sessionData.targetReps ?? sessionData.reps ?? 10);

    const newLogEntry = {
      id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      patientId: currentPatient.id,
      exerciseId: sessionData.exerciseId || sessionData.configId || exerciseKey,
      assignmentId: sessionData.assignmentId || exerciseKey,
      title: sessionData.title || 'Upper-Body Rehabilitation Session',
      repsCompleted,
      targetReps,
      peakRomAngle: Number(sessionData.peakRomAngle ?? sessionData.peakRom ?? 0),
      holdSeconds: Number(sessionData.holdSeconds ?? 0),
      formWarningsCount: Number(sessionData.formWarningsCount ?? 0),
      sets: Number(sessionData.sets ?? 3),
      painLevel: Number(sessionData.postPainScore ?? 0),
      date: logDateKey,
      completedAt: completedIso,
    };

    const existingLogs = getStoredWorkoutLogs(currentPatient.id, currentPatient.exerciseLogs || []);
    const nextLogs = [newLogEntry, ...existingLogs];
    saveStoredWorkoutLogs(currentPatient.id, nextLogs);
    const recalculated = computePatientAnalytics(nextLogs);

    if (onUpdatePatient) {
      onUpdatePatient((prev) => {
        if (!prev || prev.id !== currentPatient.id) return prev;
        return {
          ...prev,
          exerciseLogs: Array.isArray(recalculated?.logs) ? recalculated.logs : [],
          adherenceScore: recalculated?.consistencyPct ?? 0,
          consistencyStreak: recalculated?.streak ?? 0,
          progressData: Array.isArray(recalculated?.weeklyGraph) ? recalculated.weeklyGraph : [],
          activeVideos: (prev.activeVideos || []).map((v) =>
            v.id === exerciseKey || v.id === sessionData.assignmentId
              ? {
                  ...v,
                  lastCompletedDate: logDateKey,
                  completionCount: (Number(v.completionCount) || 0) + 1,
                }
              : v
          ),
        };
      });
    }

    // Persist to backend database & sync telemetry
    try {
      const result = await completeExercise(currentPatient.id, {
        assignmentId: newLogEntry.assignmentId,
        exerciseId: newLogEntry.exerciseId,
        title: newLogEntry.title,
        painLevel: newLogEntry.painLevel,
        sets: newLogEntry.sets,
        reps: newLogEntry.targetReps,
        repsCompleted: newLogEntry.repsCompleted,
        peakRomAngle: newLogEntry.peakRomAngle,
        holdSeconds: newLogEntry.holdSeconds,
        formWarningsCount: newLogEntry.formWarningsCount,
        date: newLogEntry.date,
        completedAt: newLogEntry.completedAt,
        notes: sessionData.notes || `Completed session (${newLogEntry.repsCompleted} reps, pain ${newLogEntry.painLevel}/10)`,
      });

      if (result?.patient && onUpdatePatient) {
        onUpdatePatient((prev) => {
          if (!prev || prev.id !== currentPatient.id) return prev;
          const serverWorkoutLogs = Array.isArray(result.patient?.exerciseLogs)
            ? result.patient.exerciseLogs
            : (Array.isArray(result.patient?.logs) ? result.patient.logs : []);
          const mergedLogs = getStoredWorkoutLogs(currentPatient.id, [
            ...serverWorkoutLogs,
            ...nextLogs,
          ]);
          const mergedAnalytics = computePatientAnalytics(mergedLogs);
          return {
            ...prev,
            ...result.patient,
            exerciseLogs: Array.isArray(mergedAnalytics?.logs) ? mergedAnalytics.logs : [],
            adherenceScore: mergedAnalytics?.consistencyPct ?? 0,
            consistencyStreak: mergedAnalytics?.streak ?? 0,
            progressData: Array.isArray(mergedAnalytics?.weeklyGraph) ? mergedAnalytics.weeklyGraph : [],
          };
        });
      }
    } catch (err) {
      console.warn('Workout session saved locally (backend offline):', err);
    }
  };

  // Toggle "Mark Complete" on Exercise Card (always records workout log when marked done)
  const handleToggleComplete = async (exercise) => {
    if (!exercise?.id) return;
    const isCurrentlyComplete = completedExerciseIds.has(exercise.id);
    const nextCompleted = !isCurrentlyComplete;
    const keys = getExerciseCandidateKeys(exercise);

    const now = Date.now();
    const expiresAt = now + 24 * 60 * 60 * 1000;
    setLocalCompletedOverrides(prev => {
      const nextForPatient = { ...(prev[currentPatient.id] || {}) };
      for (const k of keys) {
        nextForPatient[k] = { done: nextCompleted, expiresAt, setAt: now };
      }
      nextForPatient[exercise.id] = { done: nextCompleted, expiresAt, setAt: now };
      return {
        ...prev,
        [currentPatient.id]: nextForPatient,
      };
    });

    if (nextCompleted) {
      const nextPending = exercises.find(e => e.id !== exercise.id && !completedExerciseIds.has(e.id));
      if (nextPending) {
        setSelectedExerciseId(nextPending.id);
      }

      await recordWorkoutSession({
        ...exercise,
        exerciseId: exercise.configId || exercise.trackerProfile || exercise.videoId || exercise.id,
        assignmentId: exercise.id,
        repsCompleted: Number(exercise.repsCompleted ?? exercise.completedReps ?? exercise.reps ?? 10),
        targetReps: Number(exercise.targetReps ?? exercise.reps ?? 10),
        postPainScore: Number(exercise.postPainScore ?? 0),
      });
    }
  };

  // Real-Time typing emission + auto-expanding textarea sizing (1 to 3 lines)
  const resizeComposerTextarea = (el) => {
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 96)}px`;
  };

  const handleChatInputChange = (e) => {
    const val = e.target.value;
    setChatInput(val);
    resizeComposerTextarea(e.target);

    const socket = getSocket();
    if (socket && socket.connected) {
      socket.emit('typing', {
        patientId: currentPatient.id,
        sender: 'patient',
        name: currentPatient.name
      });

      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
      typingTimeoutRef.current = setTimeout(() => {
        socket.emit('stop_typing', {
          patientId: currentPatient.id,
          sender: 'patient'
        });
      }, 1500);
    }
  };

  // Sending Real-Time Chat Message via Socket.io
  const handleSendMessage = (textToSend) => {
    const text = (textToSend || chatInput).trim();
    if (!text || isSending) return;

    sounds.playSend();

    const socket = getSocket();
    if (socket && socket.connected) {
      socket.emit('stop_typing', {
        patientId: currentPatient.id,
        sender: 'patient'
      });
    }
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);

    const optimisticMessage = createOptimisticPatientMessage(currentPatient.id, text);
    const optimisticId = optimisticMessage.id;
    const readableTime = optimisticMessage.timestamp;

    // Render immediately in chat
    setLiveMessagesByPatient((prev) => {
      const patientLive = prev[currentPatient.id] || [];
      return {
        ...prev,
        [currentPatient.id]: [...patientLive, optimisticMessage]
      };
    });

    if (onUpdatePatient) {
      onUpdatePatient(prev => {
        if (!prev || prev.id !== currentPatient.id) return prev;
        if (prev.messages?.some(m => m.id === optimisticId)) return prev;
        return {
          ...prev,
          messages: [...(prev.messages || []), optimisticMessage]
        };
      });
    }

    setChatInput('');
    if (chatInputRef.current) {
      chatInputRef.current.style.height = 'auto';
    }
    setIsSending(true);

    // Persist to REST backend with optimistic ID (backend broadcasts to socket rooms cleanly)
    sendMessage(currentPatient.id, {
      id: optimisticId,
      text,
      message_text: text,
      sender: 'patient',
      sender_id: currentPatient.id,
      receiver_id: 'doctor',
      timestamp: readableTime
    })
      .then((serverMsg) => {
        if (serverMsg?.id) {
          const instantReply = serverMsg.instantReply || null;
          if (instantReply) {
            playfulWelcomeSentRef.current[currentPatient.id] = true;
            sounds.playReceive();
          }

          setLiveMessagesByPatient((prev) => {
            const patientLive = prev[currentPatient.id] || [];
            let nextLive = patientLive.map((m) => (m.id === optimisticId ? serverMsg : m));
            if (instantReply?.id && !nextLive.some((m) => m.id === instantReply.id)) {
              nextLive = [...nextLive, instantReply];
            }
            return {
              ...prev,
              [currentPatient.id]: nextLive,
            };
          });

          if (onUpdatePatient) {
            onUpdatePatient(prev => {
              if (!prev || prev.id !== currentPatient.id) return prev;
              let nextMsgs = (prev.messages || []).map(m => m.id === optimisticId ? serverMsg : m);
              if (instantReply?.id && !nextMsgs.some(m => m.id === instantReply.id)) {
                nextMsgs = [...nextMsgs, instantReply];
              }
              return {
                ...prev,
                messages: nextMsgs,
              };
            });
          }
        }
      })
      .catch((err) => {
        console.warn('Message saved locally (offline):', err.message);
      })
      .finally(() => {
        setIsSending(false);
      });
  };

  const renderCareTeamChatContent = ({ isDrawer = false } = {}) => (
    <>
      {/* Pinned Clinician Header (shrink-0) */}
      <div className="p-3.5 sm:px-4 sm:py-3 border-b border-sky-900/10 bg-white/90 backdrop-blur-xl flex items-center justify-between gap-2 shrink-0 min-w-0">
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <div className="relative shrink-0">
            {assignedDoctorObj?.avatar ? (
              <img
                src={assignedDoctorObj.avatar}
                alt={doctorName}
                className="w-9 h-9 rounded-xl object-cover shadow-sm ring-2 ring-sky-100"
              />
            ) : (
              <div className="w-9 h-9 rounded-xl bg-gradient-to-r from-sky-500 to-blue-600 text-white flex items-center justify-center font-black text-xs shadow-sm ring-2 ring-sky-100">
                {doctorName.split(' ').map(n => n[0]).slice(0, 2).join('')}
              </div>
            )}
            <span
              className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-500 border-2 border-white"
              title="Care team online"
            />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 min-w-0">
              <h3 className="font-extrabold text-slate-900 text-xs sm:text-sm truncate">{doctorShort}</h3>
              <span className="px-1.5 py-0.2 rounded-full text-[9px] font-bold bg-sky-100 text-sky-800 shrink-0 whitespace-nowrap">
                Care Team
              </span>
              {hasUnreadChatMessages && (
                <span className="px-1.5 py-0.2 rounded-full text-[9px] font-black bg-rose-100 text-rose-700 border border-rose-200 shrink-0 whitespace-nowrap">
                  {unreadDoctorMessagesCount} Unread
                </span>
              )}
            </div>
            {isDoctorTyping ? (
              <p className="text-[11px] font-bold text-sky-700 animate-pulse truncate">
                {doctorTypingName || doctorShort} is typing...
              </p>
            ) : (
              <p className="text-[11px] font-semibold text-slate-500 truncate">
                {assignedDoctorObj?.title || 'Attending Physical Therapist'}
              </p>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={() => (isDrawer ? closeOverlay() : setIsDesktopChatOpen(false))}
          className="w-8 h-8 rounded-xl bg-slate-100/90 hover:bg-slate-200 text-slate-600 hover:text-slate-900 flex items-center justify-center transition-colors cursor-pointer shrink-0"
          aria-label={isDrawer ? 'Minimize chat drawer' : 'Collapse chat sidebar'}
          title={isDrawer ? 'Minimize chat drawer' : 'Collapse chat sidebar'}
        >
          <X size={16} />
        </button>
      </div>

      {/* Scrollable Message History (flex-1 min-h-0 overflow-y-auto) */}
      <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden px-3.5 py-3.5 space-y-3 bg-gradient-to-b from-sky-50/45 via-white/35 to-sky-50/35 scrollbar-thin">
        <div className="flex justify-center my-1">
          <span className="bg-white/85 border border-sky-900/10 text-slate-600 text-[10px] font-bold px-3 py-0.5 rounded-full uppercase tracking-wider shadow-2xs">
            Care Team Thread
          </span>
        </div>

        {allMessages.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-center text-slate-500 p-4">
            <FileText size={32} className="opacity-30 mb-2 text-sky-600" />
            <p className="text-xs sm:text-sm font-bold text-slate-700">No messages yet. Start a conversation.</p>
            <p className="text-[11px] text-slate-500 mt-1 max-w-[240px]">
              Tap a quick reply below or write directly to {doctorShort}.
            </p>
          </div>
        ) : (
          allMessages.map((msg, index) => {
            const isDoctor = msg.sender === 'doctor' || msg.sender_id === 'doctor';
            const messageContent = msg.message_text || msg.text || '';

            return (
              <div
                key={`chat-${isDrawer ? 'm' : 'd'}-${msg.id || index}`}
                className={`flex gap-2 items-end min-w-0 ${isDoctor ? 'justify-start' : 'justify-end'}`}
              >
                {isDoctor && (
                  assignedDoctorObj?.avatar ? (
                    <img
                      src={assignedDoctorObj.avatar}
                      alt={doctorShort}
                      className="w-6 h-6 rounded-full object-cover shrink-0 mb-1 shadow-xs border border-sky-200"
                    />
                  ) : (
                    <div className="w-6 h-6 rounded-full bg-gradient-to-r from-sky-500 to-blue-600 text-white flex items-center justify-center font-bold text-[10px] shrink-0 mb-1 shadow-xs">
                      {doctorShort.split(' ').map(n => n[0]).slice(0, 2).join('')}
                    </div>
                  )
                )}

                <div className={`flex flex-col ${isDoctor ? 'items-start' : 'items-end'} max-w-[88%] min-w-0`}>
                  <div
                    className={`w-full max-w-full min-w-0 overflow-hidden text-[13px] leading-relaxed ${
                      isDoctor
                        ? 'bg-slate-100/95 text-slate-800 rounded-2xl rounded-bl-sm px-3.5 py-2 border border-white/80 shadow-2xs'
                        : 'bg-gradient-to-r from-sky-500 to-blue-600 text-white rounded-2xl rounded-br-sm px-3.5 py-2 shadow-sm'
                    }`}
                  >
                    {isDoctor && (
                      <div className="flex items-center gap-1.5 mb-1 pb-1 border-b border-slate-200/70 flex-wrap min-w-0">
                        <span className="text-[10.5px] font-black text-sky-800 truncate">{doctorShort}</span>
                        <span className="text-[9px] bg-white/90 text-sky-700 px-1.5 py-0.2 rounded font-bold shrink-0">
                          PT
                        </span>
                      </div>
                    )}

                    {messageContent.includes('📄 Uploaded Medical Report:') ? (
                      <div
                        className={`p-2 rounded-xl border text-xs leading-relaxed min-w-0 ${
                          isDoctor
                            ? 'bg-white/90 border-sky-200 text-slate-800'
                            : 'bg-sky-700/40 border-sky-300/40 text-white'
                        }`}
                      >
                        <span className="font-bold flex items-center gap-1 mb-1 text-[10px] uppercase tracking-wider">
                          <FileText size={12} />
                          Hospital Intake Document Attached
                        </span>
                        <p className="whitespace-pre-line break-words [overflow-wrap:anywhere]">{messageContent}</p>
                      </div>
                    ) : (
                      <p className="whitespace-pre-line break-words [overflow-wrap:anywhere]">{messageContent}</p>
                    )}

                    {msg.videoUrl && (
                      <div
                        onClick={() => {
                          openVideoPreviewModal({
                            title: msg.title || 'Therapist Attached Exercise Demonstration',
                            videoUrl: msg.videoUrl,
                            thumbnail: msg.thumbnail,
                            youtubeId: msg.youtubeId
                          });
                        }}
                        className="mt-2 w-full max-w-full min-w-0 rounded-xl overflow-hidden border border-slate-200/80 bg-black cursor-pointer group shadow-sm"
                      >
                        <div className="relative aspect-video flex items-center justify-center">
                          {msg.thumbnail ? (
                            <img
                              src={msg.thumbnail}
                              alt={msg.title || 'Exercise video'}
                              className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                            />
                          ) : (
                            <div className="w-full h-full bg-slate-900 flex items-center justify-center">
                              <Play size={22} className="text-white opacity-70" />
                            </div>
                          )}
                          <div className="absolute inset-0 bg-black/35 flex items-center justify-center">
                            <div className="w-8 h-8 rounded-full bg-sky-500/90 text-white flex items-center justify-center group-hover:scale-110 transition-transform">
                              <Play size={14} className="ml-0.5 fill-white" />
                            </div>
                          </div>
                        </div>
                        {msg.title && (
                          <div className="p-2 bg-slate-900 text-white text-[11px] font-bold truncate">
                            {msg.title}
                          </div>
                        )}
                      </div>
                    )}

                    <div
                      className={`flex items-center gap-1 mt-1 justify-end text-[10px] ${
                        isDoctor ? 'text-slate-400' : 'text-sky-100'
                      }`}
                    >
                      <span className="truncate">{msg.timestamp || 'Just now'}</span>
                      {!isDoctor && (
                        <CheckCheck size={12} className="text-sky-100 stroke-[2.5] shrink-0" />
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })
        )}

        {isDoctorTyping && (
          <div className="flex items-end gap-2 text-xs text-slate-500 animate-fade-in pl-1">
            <div className="w-6 h-6 rounded-full bg-gradient-to-r from-sky-500 to-blue-600 text-white flex items-center justify-center font-bold text-[10px] shrink-0 mb-1 shadow-xs">
              {doctorShort.split(' ').map(n => n[0]).slice(0, 2).join('')}
            </div>
            <div className="bg-slate-100/90 border border-white/80 px-3.5 py-2.5 rounded-2xl rounded-bl-sm shadow-2xs flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-sky-600 animate-bounce [animation-delay:-0.3s]"></span>
              <span className="w-1.5 h-1.5 rounded-full bg-sky-600 animate-bounce [animation-delay:-0.15s]"></span>
              <span className="w-1.5 h-1.5 rounded-full bg-sky-600 animate-bounce"></span>
            </div>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Pinned 1-Tap Quick-Reply Chips Strip (shrink-0) */}
      <div className="shrink-0 px-3 py-2 bg-white/85 border-t border-sky-900/10 flex items-center gap-1.5 overflow-x-auto scrollbar-none [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden min-w-0 w-full">
        {[
          "Finished today's routine",
          'Mild soreness during raise',
          'Severe pain',
        ].map((chip) => (
          <button
            key={chip}
            type="button"
            onClick={() => handleSendMessage(chip)}
            className={`px-2.5 py-1 rounded-full border text-[11px] font-semibold whitespace-nowrap transition-all active:scale-95 cursor-pointer shrink-0 shadow-2xs ${
              chip === 'Severe pain'
                ? 'bg-rose-50 hover:bg-rose-100 border-rose-200 text-rose-800'
                : 'bg-sky-50/90 hover:bg-sky-100 border-sky-200/80 text-sky-900'
            }`}
          >
            {chip}
          </button>
        ))}
      </div>

      {/* Pinned Auto-Expanding Message Composer (shrink-0 pb-safe) */}
      <div className="shrink-0 pb-safe px-3 py-2.5 border-t border-sky-900/10 bg-white/95 backdrop-blur-xl flex items-end gap-2 min-w-0 w-full">
        <button
          type="button"
          onClick={() => handleSendMessage('📄 Attaching updated hospital progress report.')}
          className="p-2 text-slate-400 hover:text-sky-700 hover:bg-sky-50 rounded-xl transition-colors cursor-pointer shrink-0"
          title="Attach Progress Note"
        >
          <Paperclip size={16} />
        </button>

        <textarea
          ref={isDrawer ? undefined : chatInputRef}
          rows={1}
          value={chatInput}
          onChange={handleChatInputChange}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              handleSendMessage();
            }
          }}
          placeholder={`Message ${doctorShort}...`}
          className="flex-1 min-w-0 min-h-[38px] max-h-[88px] px-3 py-2 bg-slate-100/90 focus:bg-white border border-slate-200 focus:border-sky-500 focus:ring-2 focus:ring-sky-400/30 rounded-xl text-[13px] leading-snug outline-none resize-none overflow-y-auto transition-all text-slate-900 placeholder-slate-400"
        />

        <button
          type="button"
          onClick={() => handleSendMessage()}
          disabled={!chatInput.trim() || isSending}
          className="p-2 h-[38px] w-[38px] bg-gradient-to-r from-sky-500 to-blue-600 hover:from-sky-400 hover:to-blue-500 disabled:opacity-40 text-white rounded-xl shadow-sm transition-all active:scale-95 flex items-center justify-center shrink-0 cursor-pointer"
          title="Send Message"
          aria-label="Send message"
        >
          <Send size={15} />
        </button>
      </div>
    </>
  );

  const handleToggleCareTeamChat = () => {
    if (currentPatientId) {
      setSeenDoctorCountByPatient((prev) => ({
        ...prev,
        [currentPatientId]: Math.max(prev[currentPatientId] ?? 0, doctorMessagesCount),
      }));
    }
    if (typeof window !== 'undefined' && window.innerWidth >= 1024) {
      setIsDesktopChatOpen((prev) => {
        const next = !prev;
        if (next) {
          setTimeout(() => chatInputRef.current?.focus(), 60);
        }
        return next;
      });
    } else if (isChatDrawerOpen) {
      closeOverlay();
    } else {
      openChatDrawer();
    }
  };

  const activeExerciseTargetConfig = React.useMemo(
    () => (activeExercise ? resolveUpperBodyExerciseConfig(activeExercise) : null),
    [activeExercise]
  );

  return (
    <div className="flex-1 min-w-0 w-full h-full min-h-0 flex flex-col overflow-hidden bg-transparent font-sans text-slate-900">
      {/* ============================================================== */}
      {/* PINNED TOP PATIENT ACCOUNT BAR & NAVIGATION CONTROLS           */}
      {/* ============================================================== */}
      <div className="shrink-0 z-30 bg-white/92 backdrop-blur-xl border-b border-sky-900/10 px-3 sm:px-5 lg:px-6 py-2.5 shadow-xs">
        <div className="max-w-[1440px] mx-auto flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 min-w-0">
          {/* Active Patient Identity */}
          <div className="flex items-center gap-3 select-none min-w-0">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-sky-500 via-blue-600 to-sky-700 text-white flex items-center justify-center font-black text-sm shadow-sm shrink-0">
              {currentPatient.name?.split(' ').map(n => n[0]).join('') || 'PT'}
            </div>

            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-sm sm:text-base font-black text-slate-900 leading-tight truncate">{currentPatient.name}</span>
                <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-sky-50 text-sky-900 border border-sky-200 text-[11px] font-bold whitespace-nowrap">
                  {assignedDoctorObj?.avatar ? (
                    <img src={assignedDoctorObj.avatar} alt={doctorShort} className="w-3.5 h-3.5 rounded-full object-cover shrink-0" />
                  ) : (
                    <Stethoscope size={11} className="text-sky-600" />
                  )}
                  <span className="font-bold text-sky-900">{doctorShort}</span>
                </span>
              </div>
              <p className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-1.5 flex-wrap">
                <strong className="text-sky-800">{currentPatient.condition}</strong>
                <span className="text-slate-300">&bull;</span>
                <span className="font-mono text-[10.5px]">#{currentPatient.id}</span>
              </p>
            </div>
          </div>

          {/* Action buttons: Message Care Team, Log Pain, Hospital Report & Clinical Alerts */}
          <div className="flex items-center gap-2 flex-wrap shrink-0">
            <button
              type="button"
              onClick={handleToggleCareTeamChat}
              className={`px-3 py-2 rounded-xl border text-xs font-bold shadow-xs transition-all flex items-center gap-1.5 cursor-pointer active:scale-95 relative whitespace-nowrap ${
                isDesktopChatOpen || isChatDrawerOpen
                  ? 'bg-gradient-to-r from-sky-500 to-blue-600 text-white border-sky-600 shadow-sky-500/20'
                  : 'bg-white/85 hover:bg-sky-50 text-sky-900 border-sky-200/90'
              }`}
              id="patient-open-chat-btn"
              title={`Message ${doctorShort}`}
            >
              <MessageSquare size={15} className={isDesktopChatOpen || isChatDrawerOpen ? 'text-white' : 'text-sky-600'} />
              <span>
                Message Care Team <span className="hidden xl:inline font-semibold opacity-85">({doctorShort})</span>
              </span>
              {hasUnreadChatMessages && (
                <span
                  className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-black ring-2 ring-white animate-pulse shrink-0"
                  title={`${unreadDoctorMessagesCount} unread care team message(s)`}
                >
                  {unreadDoctorMessagesCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() =>
                openPainCheckInModal(activeExercise?.configId || activeExercise?.id || null, null)
              }
              className="px-3 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-xs font-bold shadow-xs transition-all flex items-center gap-1.5 cursor-pointer active:scale-95 whitespace-nowrap"
              id="patient-log-pain-btn"
              title="Log upper-body pain zone, sensation, and severity"
            >
              <HeartPulse size={15} className="text-rose-600" />
              <span>Log Pain</span>
            </button>

            <button
              type="button"
              onClick={openReportModal}
              className="px-3 py-2 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-xs font-bold shadow-xs transition-all flex items-center gap-1.5 cursor-pointer active:scale-95 whitespace-nowrap"
              id="patient-view-report-btn"
              title="Review uploaded hospital medical report, MRI scan and clinical notes"
            >
              <FileText size={15} />
              <span>Hospital Portal</span>
            </button>

            {/* Patient Notifications Bell Popover */}
            <div ref={notifPopoverRef} className="relative">
              <button
                type="button"
                onClick={toggleNotifPopover}
                className={`px-3.5 py-2.5 rounded-xl border text-xs sm:text-sm font-bold shadow-xs transition-all flex items-center gap-2 cursor-pointer active:scale-95 relative ${
                  isPatientNotifOpen
                    ? 'bg-sky-700 text-white border-sky-800'
                    : 'bg-sky-50 hover:bg-sky-100 text-sky-800 border-sky-200'
                }`}
                title="View Exercise Plan Notifications"
              >
                <Bell size={16} className={isPatientNotifOpen ? 'text-white' : 'text-sky-700'} />
                <span className="hidden sm:inline">Plan Alerts</span>
                {activePlanNotification && (
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-500 animate-pulse border-2 border-white absolute -top-1 -right-1" />
                )}
              </button>

              {isPatientNotifOpen && (
                <>
                  <div
                    className="fixed inset-0 z-[35] bg-slate-950/15"
                    onClick={() => setActiveOverlay(null)}
                    aria-hidden="true"
                  />
                  <div className="fixed right-4 top-20 sm:absolute sm:right-0 sm:top-full sm:mt-2 w-[min(23rem,calc(100vw-2rem))] sm:w-96 bg-white rounded-2xl shadow-2xl border border-sky-100 overflow-hidden z-40 p-4 space-y-3 animate-scale-up">
                    <div className="flex items-center justify-between pb-2 border-b border-slate-100 gap-2">
                      <div className="flex items-center gap-1.5 font-black text-xs text-slate-900 min-w-0">
                        <Bell size={14} className="text-sky-600 shrink-0" />
                        <span className="truncate">Care Plan Notifications</span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="text-[10px] font-bold text-slate-400 truncate max-w-[110px]">
                          {activePlanNotification?.doctorName || doctorShort}
                        </span>
                        <button
                          type="button"
                          onClick={() => setActiveOverlay(null)}
                          className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
                          title="Close notifications"
                        >
                          <X size={13} />
                        </button>
                      </div>
                    </div>

                    {activePlanNotification ? (
                      <div className="p-3 bg-sky-50/70 border border-sky-200/80 rounded-xl space-y-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <h4 className="text-xs font-bold text-slate-900 break-words">
                              {activePlanNotification.exerciseTitle || activePlanNotification.title}
                            </h4>
                            <p className="text-[11px] text-slate-600 mt-0.5 leading-snug break-words">
                              {activePlanNotification.message}
                            </p>
                            <span className="text-[10px] text-sky-700 font-semibold block mt-1">
                              {activePlanNotification.time || 'Just now'}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleDismissPlanNotification(activePlanNotification)}
                            className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-white cursor-pointer shrink-0"
                            title="Mark as read"
                          >
                            <X size={13} />
                          </button>
                        </div>
                        {activeVideosList?.[0] && (
                          <button
                            type="button"
                            disabled={isHighPainPaused}
                            onClick={() => {
                              const match =
                                activeVideosList.find(
                                  (ex) =>
                                    ex.id === activePlanNotification.videoId ||
                                    ex.title === activePlanNotification.exerciseTitle
                                ) || activeVideosList[0];
                              openAiCoachModal(match);
                            }}
                            className={`w-full py-2 rounded-lg text-xs font-bold text-center transition-colors flex items-center justify-center gap-1.5 ${
                              isHighPainPaused
                                ? 'bg-amber-100 text-amber-900 border border-amber-300 cursor-not-allowed opacity-90'
                                : 'bg-sky-600 hover:bg-sky-700 text-white cursor-pointer'
                            }`}
                          >
                            {isHighPainPaused ? <Lock size={12} /> : <Play size={12} className="fill-current" />}
                            <span>
                              {isHighPainPaused
                                ? `Paused — Awaiting Lighter Plan from ${doctorShort}`
                                : 'Start Guided Exercise'}
                            </span>
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="py-6 text-center text-xs text-slate-400">
                        No unread plan notifications. All routines up to date!
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* TWO-PANE RESPONSIVE WORKSPACE (Desktop: 70% Clinical Workspace + 30% Integrated Chat Sidebar) */}
      <div
        className={`flex-1 min-h-0 flex flex-col overflow-hidden ${
          isDesktopChatOpen ? 'lg:grid lg:grid-cols-[minmax(0,7fr)_minmax(310px,3fr)]' : ''
        }`}
      >
      {/* Left 70%: Scrollable Patient Recovery Content Area */}
      <div className="flex-1 min-h-0 overflow-y-auto overflow-x-clip px-3 sm:px-5 lg:px-6 py-4">
        <div className="max-w-5xl mx-auto space-y-4 min-w-0">

        {/* Floating Toast Notification (Highest Layer z-[90]) */}
        {switchToast && (
          <div className="fixed bottom-6 left-1/2 -translate-x-1/2 max-w-[calc(100vw-2rem)] bg-slate-900 text-white text-xs sm:text-sm font-bold px-5 py-3 rounded-2xl shadow-2xl z-[90] pointer-events-none flex items-center gap-2.5 border border-slate-700 animate-slide-up">
            <Sparkles size={16} className="text-amber-400 shrink-0" />
            <span className="truncate">{switchToast}</span>
          </div>
        )}

        {/* Main Clinical Workspace Stack */}
        <div className="w-full min-w-0">
          
          {/* ============================================================== */}
          {/* COMPACT WORKSPACE: PROGRESS + EXERCISES + PAIN SUMMARY         */}
          {/* ============================================================== */}
          <div className="space-y-4 min-w-0 w-full">

            {/* High/Severe Pain Clinical Reassurance & Exercise Pause Banner */}
            {isHighPainPaused && (
              <div
                role="alert"
                className="relative z-10 rounded-3xl p-4 sm:p-5 bg-gradient-to-r from-rose-50/95 via-amber-50/90 to-white/95 backdrop-blur-xl border border-rose-200 shadow-[0_12px_34px_rgba(225,29,72,0.12)] flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="flex items-start gap-3.5 min-w-0 flex-1">
                  <div className="w-11 h-11 rounded-2xl bg-rose-100 text-rose-700 border border-rose-200 flex items-center justify-center shrink-0">
                    <ShieldAlert size={22} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-rose-600 text-white whitespace-nowrap">
                        CRITICAL ALERT
                      </span>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-rose-100 text-rose-800 border border-rose-200 whitespace-nowrap">
                        LEVEL {pauseAlertLevel}/10 PAIN REPORTED
                      </span>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-amber-100 text-amber-800 border border-amber-200 whitespace-nowrap">
                        Exercises Paused
                      </span>
                    </div>
                    <p className="text-xs sm:text-sm font-semibold text-slate-900 mt-1.5 leading-relaxed">
                      Today&apos;s exercises are paused for safety—do not push through sharp or severe pain. {doctorShort} has been notified and will prepare a gentler recovery plan shortly.
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0 flex-wrap">
                  <button
                    type="button"
                    onClick={() => {
                      document.getElementById('patient-exercise-plan')?.scrollIntoView({ behavior: 'smooth' });
                    }}
                    className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold shadow-xs transition-all flex items-center justify-center gap-1.5 shrink-0 cursor-pointer whitespace-nowrap"
                  >
                    <span>Review Recovery Plan</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleToggleCareTeamChat}
                    className="lg:hidden px-3.5 py-2 rounded-xl bg-white hover:bg-rose-50 text-rose-800 border border-rose-200 text-xs font-extrabold shadow-xs transition-all flex items-center justify-center gap-1.5 shrink-0 cursor-pointer whitespace-nowrap"
                  >
                    <MessageSquare size={14} />
                    <span>Message {doctorShort}</span>
                  </button>
                </div>
              </div>
            )}

            {/* Real-time Care Plan Notification Banner (Rendered ONLY when zero overlays/popovers/drawers are active) */}
            {activePlanNotification && !effectiveOverlay && (() => {
              const bannerExercise =
                activeVideosList?.find(
                  (ex) =>
                    ex.id === activePlanNotification.videoId ||
                    getExerciseDedupKey(ex) === activePlanNotification.videoId ||
                    ex.title === activePlanNotification.exerciseTitle
                ) || activeVideosList?.[0] || null;
              const bannerThumbnail = activePlanNotification.thumbnail || bannerExercise?.thumbnail || null;
              const bannerDoctor = activePlanNotification.doctorName || doctorName;
              const bannerTimestamp =
                activePlanNotification.time ||
                (activePlanNotification.createdAt
                  ? new Date(activePlanNotification.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                  : 'Just now');

              return (
                <div className="relative z-10 bg-gradient-to-r from-slate-900 via-sky-950 to-blue-950 rounded-3xl p-4 sm:p-5 text-white shadow-xl shadow-sky-950/20 border border-sky-400/30 flex flex-col md:flex-row md:items-center justify-between gap-4 sm:gap-5 overflow-hidden select-none min-w-0">
                  {/* Background glow & decorative accent line */}
                  <div className="absolute -right-8 -bottom-8 w-48 h-48 bg-sky-500/15 rounded-full blur-2xl pointer-events-none" />
                  <div className="absolute top-0 left-0 w-2 h-full bg-gradient-to-b from-sky-400 to-blue-600 pointer-events-none" />
                  
                  <div className="relative z-10 flex items-center gap-4 sm:gap-5 w-full md:w-auto min-w-0 flex-1">
                    {bannerThumbnail ? (
                      <div 
                        onClick={() => {
                          const targetVideo = activePlanNotification.videoUrl || activePlanNotification.youtubeId
                            ? activePlanNotification
                            : bannerExercise;
                          if (targetVideo) {
                            openVideoPreviewModal({
                              title: targetVideo.exerciseTitle || targetVideo.title,
                              youtubeId: targetVideo.youtubeId,
                              videoUrl: targetVideo.videoUrl,
                              thumbnail: targetVideo.thumbnail
                            });
                          }
                        }}
                        className="relative w-28 sm:w-36 aspect-video rounded-2xl overflow-hidden shadow-lg border border-sky-300/40 shrink-0 group cursor-pointer bg-slate-950 ring-2 ring-sky-500/20"
                        title="Click to watch clinical exercise video"
                      >
                        <img 
                          src={bannerThumbnail} 
                          alt={bannerExercise?.title || 'Exercise Video'} 
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" 
                        />
                        <div className="absolute inset-0 bg-black/40 group-hover:bg-black/20 transition-colors flex items-center justify-center">
                          <div className="w-9 h-9 rounded-full bg-white text-sky-700 flex items-center justify-center shadow-lg group-hover:scale-110 transition-transform">
                            <Play size={16} className="fill-current ml-0.5" />
                          </div>
                        </div>
                        <div className="absolute bottom-1.5 left-1.5 bg-black/80 backdrop-blur-xs px-2 py-0.5 rounded text-[10px] font-mono font-bold text-white flex items-center gap-1">
                          <Film size={10} className="text-sky-400" />
                          <span>Updated Plan</span>
                        </div>
                      </div>
                    ) : (
                      <div className="w-14 h-14 rounded-2xl bg-sky-500/20 border border-sky-400/30 flex items-center justify-center shrink-0">
                        <Bell size={24} className="text-sky-300" />
                      </div>
                    )}

                    {/* Notification Text & Details */}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap mb-1">
                        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-sky-500/20 text-sky-200 border border-sky-400/30 flex items-center gap-1.5">
                          <Bell size={11} className="text-amber-300" />
                          Care Plan Notification
                        </span>
                        <span className="text-[11px] text-slate-300 font-semibold">
                          {bannerTimestamp}
                        </span>
                      </div>

                      <h3 className="text-base sm:text-lg font-black text-white break-words leading-tight">
                        {activePlanNotification.exerciseTitle || activePlanNotification.title || 'Rehabilitation Plan Updated'}
                      </h3>

                      <p className="text-xs text-slate-300 line-clamp-2 break-words mt-0.5">
                        {activePlanNotification.message}
                      </p>

                      <div className="flex items-center gap-2 mt-2 text-xs flex-wrap">
                        {bannerExercise && (
                          <span className="px-2.5 py-0.5 rounded-md bg-white/10 text-white font-bold text-[11px] border border-white/10">
                            {bannerExercise.sets || 3} Sets × {bannerExercise.reps || 10} Reps
                          </span>
                        )}
                        <span className="text-sky-300 text-[11px] font-medium truncate max-w-full">
                          Sent by {bannerDoctor}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Action Buttons */}
                  <div className="relative z-10 flex flex-wrap sm:flex-nowrap items-center gap-2.5 w-full md:w-auto shrink-0 justify-end">
                    {bannerExercise && (
                      <button
                        type="button"
                        disabled={isHighPainPaused}
                        onClick={() => openAiCoachModal(bannerExercise)}
                        className={`flex-1 sm:flex-initial px-4 py-2.5 rounded-xl font-extrabold text-xs sm:text-sm shadow-md transition-all flex items-center justify-center gap-1.5 whitespace-nowrap ${
                          isHighPainPaused
                            ? 'bg-amber-400/20 text-amber-100 border border-amber-300/40 cursor-not-allowed'
                            : 'bg-gradient-to-r from-sky-400 to-blue-500 hover:from-sky-500 hover:to-blue-600 text-white cursor-pointer active:scale-95'
                        }`}
                      >
                        {isHighPainPaused ? <Lock size={14} /> : <Play size={14} className="fill-current" />}
                        <span>
                          {isHighPainPaused
                            ? `Paused — Awaiting Lighter Plan from ${doctorShort}`
                            : 'Start Guided Exercise'}
                        </span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => handleDismissPlanNotification(activePlanNotification)}
                      className="px-3 py-2.5 rounded-xl text-slate-200 hover:text-white hover:bg-white/10 border border-white/20 transition-colors cursor-pointer flex items-center gap-1 text-xs font-bold whitespace-nowrap"
                      title="Dismiss Notification"
                    >
                      <X size={15} />
                      <span>Dismiss</span>
                    </button>
                  </div>
                </div>
              );
            })()}

            {/* COMPACT DAILY PROGRESS & 7-DAY CONSISTENCY OVERVIEW */}
            <div className="bg-white/85 backdrop-blur-xl rounded-2xl shadow-sm border border-sky-900/10 p-4 sm:p-5 grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
              {/* Left: Compact Goal Ring + Key Metrics */}
              <div className="md:col-span-5 flex items-center gap-4">
                <div className="relative w-20 h-20 shrink-0 flex items-center justify-center bg-sky-50/60 rounded-2xl border border-sky-100">
                  <svg className="w-16 h-16 -rotate-90 transform" viewBox="0 0 120 120">
                    <defs>
                      <linearGradient id="patientProgressGradient" x1="0%" y1="0%" x2="100%" y2="100%">
                        <stop offset="0%" stopColor="#0ea5e9" />
                        <stop offset="100%" stopColor="#2563eb" />
                      </linearGradient>
                    </defs>
                    <circle
                      cx="60"
                      cy="60"
                      r={circleRadius}
                      stroke="#e2e8f0"
                      strokeWidth="12"
                      fill="transparent"
                    />
                    <circle
                      cx="60"
                      cy="60"
                      r={circleRadius}
                      stroke="url(#patientProgressGradient)"
                      strokeWidth="12"
                      strokeDasharray={circumference}
                      strokeDashoffset={strokeOffset}
                      strokeLinecap="round"
                      fill="transparent"
                      className="transition-all duration-700 ease-out"
                    />
                  </svg>
                  <span className="absolute text-sm font-black text-slate-900 leading-none">
                    {progressPercent}%
                  </span>
                </div>

                <div className="min-w-0 space-y-1.5">
                  <div>
                    <p className="text-[11px] font-bold text-sky-700 uppercase tracking-wider">
                      Today&apos;s Goal
                    </p>
                    <p className="text-base font-black text-slate-900">
                      {completedCount} / {totalExercises} Exercises Done
                    </p>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-50 text-amber-900 text-[11px] font-bold border border-amber-200">
                      <Flame size={12} className="text-amber-500 fill-amber-500" />
                      {patientAnalytics?.streak ?? 0}d Streak
                    </span>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-sky-50 text-sky-900 text-[11px] font-bold border border-sky-200">
                      <Activity size={12} className="text-sky-600" />
                      {patientAnalytics?.consistencyPct ?? 0}% Weekly
                    </span>
                  </div>
                </div>
              </div>

              {/* Right: Compact 7-Day Activity Spark Chart */}
              <div className="md:col-span-7 space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-bold text-slate-700">
                    7-Day Activity ({patientAnalytics?.dateRangeLabel || 'Last 7 Days'})
                  </span>
                  <span className="font-semibold text-slate-500">
                    {patientAnalytics?.activeDaysLast7 ?? 0}/7 active days
                  </span>
                </div>
                <div className="h-28 w-full bg-slate-50/70 rounded-xl border border-slate-200/70 p-1.5 relative">
                  {!patientAnalytics?.hasLogs && (
                    <div className="absolute inset-0 z-10 flex items-center justify-center pointer-events-none">
                      <span className="px-3 py-1 rounded-lg bg-white/95 border border-slate-200 shadow-2xs text-[11px] font-bold text-slate-600">
                        No sessions logged yet
                      </span>
                    </div>
                  )}
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={patientAnalytics?.weeklyGraph ?? []} margin={{ top: 6, right: 8, left: -26, bottom: 0 }}>
                      <defs>
                        <linearGradient id="patientRealConsistencyGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#0284c7" stopOpacity={0.3} />
                          <stop offset="95%" stopColor="#0284c7" stopOpacity={0.0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                      <XAxis
                        dataKey="date"
                        axisLine={false}
                        tickLine={false}
                        tick={{ fontSize: 10, fill: '#64748b', fontWeight: 600 }}
                      />
                      <YAxis
                        axisLine={false}
                        tickLine={false}
                        tick={{ fontSize: 9, fill: '#64748b' }}
                        domain={[0, 100]}
                        ticks={[0, 50, 100]}
                        unit="%"
                      />
                      <Tooltip
                        contentStyle={{
                          borderRadius: '10px',
                          backgroundColor: '#0f172a',
                          color: '#fff',
                          border: 'none',
                          fontSize: '11px',
                          padding: '6px 10px'
                        }}
                        formatter={(val, _name, item) => [
                          `${val}% (${item?.payload?.repsCompleted || 0} reps)`,
                          'Completion'
                        ]}
                      />
                      <Area
                        type="monotone"
                        dataKey="score"
                        stroke="#0284c7"
                        strokeWidth={2}
                        fillOpacity={1}
                        fill="url(#patientRealConsistencyGrad)"
                        dot={{ r: 3, fill: '#0284c7', strokeWidth: 1.5, stroke: '#fff' }}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>

            {/* PROTOCOL COMPLETION CELEBRATION (Conditionally Shown) */}
            {progressPercent === 100 && totalExercises > 0 && (
              <div className="bg-gradient-to-r from-sky-500 to-blue-600 rounded-2xl p-4 text-white shadow-md shadow-sky-500/20 flex items-center justify-between gap-3 animate-fade-in">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-white/20 flex items-center justify-center shrink-0">
                    <Trophy size={20} className="text-amber-300" />
                  </div>
                  <div>
                    <h3 className="text-sm sm:text-base font-black">Daily Protocol Completed!</h3>
                    <p className="text-xs text-sky-100">
                      Your session logs and streak are synced with {doctorShort}.
                    </p>
                  </div>
                </div>
                <span className="px-3 py-1 rounded-lg bg-white text-sky-800 text-xs font-black shrink-0">
                  100% Done
                </span>
              </div>
            )}

            {/* ============================================================== */}
            {/* SYSTEMATIC ACTIVE EXERCISE CLINICAL STAGE                     */}
            {/* ============================================================== */}
            {exercises.length === 0 ? (
              <div className="bg-white/90 backdrop-blur-xl rounded-2xl border border-sky-200/80 shadow-sm p-10 sm:p-12 text-center space-y-4">
                <div className="w-16 h-16 rounded-2xl bg-sky-50 text-sky-600 border border-sky-200 flex items-center justify-center mx-auto shadow-2xs">
                  <Stethoscope size={30} />
                </div>
                <div className="space-y-1.5 max-w-md mx-auto">
                  <h3 className="text-base sm:text-lg font-black text-slate-900">
                    No Exercises Prescribed Yet
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-500 leading-relaxed">
                    Your doctor is reviewing your profile. Once your rehabilitation plan is prescribed, your guided exercises will appear here.
                  </p>
                </div>
                <div>
                  <button
                    type="button"
                    onClick={handleOpenDoctorChat}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-sky-500 to-blue-600 hover:from-sky-400 hover:to-blue-500 text-white text-xs sm:text-sm font-extrabold shadow-md shadow-sky-600/20 transition-all active:scale-95 cursor-pointer"
                  >
                    <MessageSquare size={16} />
                    <span>Open Doctor Chat</span>
                  </button>
                </div>
              </div>
            ) : activeExercise ? (
              <div className="bg-white rounded-2xl shadow-sm border border-blue-200/90 overflow-hidden">
                
                {/* Active Stage Header Bar */}
                <div className="bg-gradient-to-r from-blue-50/90 to-sky-50/70 px-4 sm:px-5 py-3 border-b border-blue-100 flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2">
                    <span className="px-2.5 py-0.5 rounded-full text-[11px] font-black bg-blue-600 text-white uppercase tracking-wider">
                      Step {activeIndex + 1} of {totalExercises}
                    </span>
                    <span className="text-xs font-bold text-blue-900">
                      Current Exercise
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {completedExerciseIds.has(activeExercise.id) ? (
                      <>
                        {aiVerifiedIds.has(activeExercise.id) && (
                          <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-blue-100 text-blue-900 border border-blue-200 flex items-center gap-1">
                            <Sparkles size={11} className="text-amber-500 fill-amber-400" />
                            <span>AI Verified</span>
                          </span>
                        )}
                        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-sky-100 text-sky-800 border border-sky-200 flex items-center gap-1">
                          <CheckCircle2 size={12} className="text-sky-600" />
                          <span>Completed</span>
                        </span>
                      </>
                    ) : (
                      <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800 border border-amber-200 flex items-center gap-1">
                        <Clock size={12} className="text-amber-600" />
                        <span>In Progress</span>
                      </span>
                    )}
                  </div>
                </div>

                {/* Active Stage Main Showcase */}
                <div className="p-4 sm:p-5">
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
                    
                    {/* Left: Video Demonstration Frame (lg:col-span-5) */}
                    <div className="lg:col-span-5">
                      {resolveYouTubeEmbedUrl(activeExercise) ? (
                        <div className="w-full aspect-video rounded-xl shadow-sm overflow-hidden bg-slate-950 border border-slate-200/90">
                          <iframe
                            className="w-full h-full"
                            src={resolveYouTubeEmbedUrl(activeExercise)}
                            title={activeExercise.title}
                            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                            allowFullScreen
                          />
                        </div>
                      ) : activeExercise.videoUrl ? (
                        <div className="w-full aspect-video rounded-xl shadow-sm overflow-hidden bg-slate-950 border border-slate-200/90">
                          <video
                            key={activeExercise.videoUrl}
                            src={activeExercise.videoUrl}
                            poster={activeExercise.thumbnail}
                            controls
                            playsInline
                            className="w-full h-full object-contain"
                          />
                        </div>
                      ) : (
                        <div 
                          onClick={() => openVideoPreviewModal(activeExercise)}
                          className="relative w-full aspect-video rounded-xl overflow-hidden bg-slate-900 shadow-sm group cursor-pointer border border-slate-200/90 select-none"
                          title="Click to watch demonstration video"
                        >
                          <img
                            src={resolveClinicalMediaForExercise(activeExercise, activeAdminLibrary).thumbnail}
                            alt={activeExercise.title}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500 opacity-90 group-hover:opacity-100"
                          />
                          <div className="absolute inset-0 bg-slate-950/35 group-hover:bg-slate-950/20 flex items-center justify-center transition-colors">
                            <div className="w-12 h-12 rounded-full bg-sky-600 text-white flex items-center justify-center shadow-lg group-hover:scale-110 transition-transform">
                              <Play size={20} className="ml-0.5 fill-white" />
                            </div>
                          </div>
                          <div className="absolute bottom-2 right-2 bg-black/80 text-white text-[10px] font-mono font-bold px-2 py-0.5 rounded">
                            {activeExercise.duration || '2:00'}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Right: Clinical Dosage & Action Controls (lg:col-span-7) */}
                    <div className="lg:col-span-7 space-y-3">
                      <div>
                        <h2 className="text-lg font-black text-slate-900 tracking-tight leading-snug">
                          {activeExercise.title}
                        </h2>
                        <div className="flex items-center gap-2 flex-wrap mt-1.5 text-xs">
                          <span className="px-2.5 py-0.5 rounded-lg bg-sky-50 border border-sky-200 font-bold text-sky-900">
                            {activeExercise.sets || 3} Sets × {typeof activeExercise.reps === 'number' ? `${activeExercise.reps} Reps` : activeExercise.reps}
                          </span>
                          {activeExerciseTargetConfig && (
                            <span className="px-2.5 py-0.5 rounded-lg bg-emerald-50 border border-emerald-200 font-bold text-emerald-800 tabular-nums">
                              Target ROM: {activeExerciseTargetConfig.targetMinDeg}&deg;&ndash;{activeExerciseTargetConfig.targetMaxDeg}&deg;
                            </span>
                          )}
                          <span className="px-2.5 py-0.5 rounded-lg bg-slate-100 font-semibold text-slate-700">
                            {activeExercise.target ? activeExercise.target.split(',')[0] : 'Upper Body'}
                          </span>
                          {activeExercise.category && (
                            <span className="text-slate-500 font-medium">
                              &bull; {activeExercise.category}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="bg-sky-50/70 border border-sky-200/80 rounded-xl p-3">
                        <p className="text-xs text-slate-700 leading-relaxed">
                          {activeExercise.instructions || activeExercise.notes || 'Maintain steady posture and move smoothly within a comfortable range.'}
                        </p>
                      </div>

                      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 pt-1">
                        <button
                          type="button"
                          disabled={isHighPainPaused}
                          onClick={() => openAiCoachModal(activeExercise)}
                          className={`flex-1 py-2.5 px-4 rounded-xl font-extrabold text-xs sm:text-sm transition-all flex items-center justify-center gap-2 ${
                            isHighPainPaused
                              ? 'bg-amber-50 text-amber-900 border border-amber-300 cursor-not-allowed shadow-none'
                              : 'bg-gradient-to-r from-sky-500 to-blue-600 hover:from-sky-400 hover:to-blue-500 text-white shadow-md shadow-sky-600/20 cursor-pointer active:scale-95'
                          }`}
                        >
                          {isHighPainPaused ? <Lock size={15} /> : <Play size={15} className="fill-current" />}
                          <span>
                            {isHighPainPaused
                              ? 'PAUSED — Awaiting Lighter Plan'
                              : 'Start Guided Exercise'}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleToggleComplete(activeExercise)}
                          className={`py-2.5 px-4 rounded-xl font-extrabold text-xs sm:text-sm transition-all flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 ${
                            completedExerciseIds.has(activeExercise.id)
                              ? 'bg-sky-50 text-sky-800 border border-sky-300 hover:bg-sky-100'
                              : 'bg-slate-900 hover:bg-slate-800 text-white shadow-xs'
                          }`}
                        >
                          {completedExerciseIds.has(activeExercise.id) ? (
                            <>
                              <CheckCircle2 size={15} className="text-sky-600" />
                              <span>Completed ✓</span>
                            </>
                          ) : (
                            <>
                              <Check size={15} />
                              <span>Mark Complete</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

              </div>
            ) : null}

            {/* COMPACT EXERCISE LIST */}
            {exercises.length > 0 && (
            <div id="patient-exercise-plan" className="bg-white/85 backdrop-blur-xl rounded-2xl shadow-sm border border-sky-900/10 p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-sky-900/10">
                <h3 className="text-sm sm:text-base font-black text-slate-900 flex items-center gap-2">
                  <Layers size={16} className="text-sky-700" />
                  <span>Your Exercise Plan</span>
                </h3>
                <span className="text-xs font-extrabold px-2.5 py-0.5 rounded-full bg-sky-50 text-sky-800 border border-sky-200">
                  {completedCount} / {totalExercises} Done
                </span>
              </div>

              <div className="space-y-2">
                {exercises.map((exercise, index) => {
                  const isCompleted = completedExerciseIds.has(exercise.id);
                  const isCurrentActive = activeExercise?.id === exercise.id;
                  const stepNumber = String(index + 1).padStart(2, '0');

                  return (
                    <div
                      key={exercise.id}
                      onClick={() => setSelectedExerciseId(exercise.id)}
                      className={`rounded-xl border p-3 transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3 cursor-pointer ${
                        isCurrentActive
                          ? 'border-sky-500 bg-sky-50/50 ring-1 ring-sky-500/20'
                          : isCompleted
                          ? 'border-sky-200 bg-sky-50/20'
                          : 'border-sky-900/10 hover:border-sky-400/50 bg-white/80'
                      }`}
                    >
                      <div className="flex items-center gap-3 flex-1 min-w-0">
                        <div className={`w-8 h-8 rounded-lg flex items-center justify-center font-black text-xs shrink-0 ${
                          isCompleted
                            ? 'bg-sky-600 text-white'
                            : isCurrentActive
                            ? 'bg-blue-600 text-white'
                            : 'bg-slate-100 text-slate-600 border border-slate-200'
                        }`}>
                          {isCompleted ? <Check size={15} /> : stepNumber}
                        </div>

                        <div
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedExerciseId(exercise.id);
                            openVideoPreviewModal(exercise);
                          }}
                          className="relative w-20 h-12 rounded-lg overflow-hidden bg-slate-900 shrink-0 group select-none"
                          title="Watch demonstration"
                        >
                          <img
                            src={resolveClinicalMediaForExercise(exercise, activeAdminLibrary).thumbnail}
                            alt={exercise.title}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                          />
                          <div className="absolute inset-0 bg-black/35 flex items-center justify-center">
                            <div className="w-6 h-6 rounded-full bg-blue-600 text-white flex items-center justify-center">
                              <Play size={10} className="ml-0.5 fill-white" />
                            </div>
                          </div>
                        </div>

                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <h4 className={`text-sm font-extrabold truncate ${isCompleted ? 'text-sky-950' : 'text-gray-900'}`}>
                              {exercise.title}
                            </h4>
                            {isCurrentActive && (
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-100 text-blue-800">
                                Selected
                              </span>
                            )}
                            {isCompleted && aiVerifiedIds.has(exercise.id) && (
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-100 text-blue-900 flex items-center gap-1">
                                <Sparkles size={10} className="text-amber-500 fill-amber-400" />
                                AI Verified
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-500 mt-0.5 truncate">
                            <strong className="text-sky-800">{exercise.sets || 3} sets × {typeof exercise.reps === 'number' ? `${exercise.reps} reps` : exercise.reps}</strong>
                            {exercise.target ? ` • ${exercise.target.split(',')[0]}` : ''}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0 justify-end" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          disabled={isHighPainPaused}
                          onClick={() => openAiCoachModal(exercise)}
                          className={`px-3 py-1.5 rounded-lg font-bold text-xs border transition-all flex items-center gap-1.5 ${
                            isHighPainPaused
                              ? 'bg-amber-50 text-amber-900 border-amber-300 cursor-not-allowed'
                              : 'bg-blue-50 hover:bg-blue-100 text-blue-700 border-blue-200 cursor-pointer active:scale-95'
                          }`}
                        >
                          {isHighPainPaused ? <Lock size={12} /> : <Play size={12} className="fill-current" />}
                          <span>
                            {isHighPainPaused
                              ? 'PAUSED — Awaiting Lighter Plan'
                              : 'Start Guided Exercise'}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleToggleComplete(exercise)}
                          className={`px-3 py-1.5 rounded-lg font-bold text-xs transition-all flex items-center gap-1 active:scale-95 cursor-pointer ${
                            isCompleted
                              ? 'bg-sky-50 text-sky-800 border border-sky-300 hover:bg-sky-100'
                              : 'bg-gradient-to-r from-sky-500 to-blue-600 hover:from-sky-400 hover:to-blue-500 text-white'
                          }`}
                        >
                          {isCompleted ? (
                            <>
                              <CheckCircle2 size={13} className="text-sky-600" />
                              <span>Done</span>
                            </>
                          ) : (
                            <>
                              <Check size={13} />
                              <span>Mark Done</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
            )}

            {/* COMPACT RECENT PAIN LOGS (Only shown when real pain logs exist) */}
            {realPainLogs.length > 0 && (
              <div className="bg-white/85 backdrop-blur-xl rounded-2xl shadow-sm border border-sky-900/10 p-4 sm:p-5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-black text-slate-900 flex items-center gap-2">
                    <HeartPulse size={15} className="text-rose-600" />
                    <span>Recent Pain Check-Ins</span>
                  </h3>
                  <button
                    type="button"
                    onClick={() =>
                      openPainCheckInModal(activeExercise?.configId || activeExercise?.id || null, null)
                    }
                    className="text-xs font-bold text-sky-700 hover:text-sky-900 cursor-pointer"
                  >
                    + Log Pain
                  </button>
                </div>

                <div className="divide-y divide-slate-100 border border-slate-100 rounded-xl overflow-hidden">
                  {realPainLogs.slice(0, 3).map((log) => {
                    const sevLabel = severityLabelFromNumber(log.severity);
                    const badgeClass =
                      Number(log.severity) >= 7
                        ? 'bg-rose-50 text-rose-700 border-rose-200'
                        : Number(log.severity) >= 4
                          ? 'bg-orange-50 text-orange-700 border-orange-200'
                          : 'bg-amber-50 text-amber-800 border-amber-200';
                    return (
                      <div key={log.id} className="px-3.5 py-2.5 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 text-xs">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-slate-900">
                            {UPPER_BODY_ZONE_MAP[log.zoneId]?.label || log.region || log.zoneId}
                          </span>
                          <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold text-[11px]">
                            {log.sensation}
                          </span>
                          <span className={`px-2 py-0.5 rounded-full border font-bold text-[10px] ${badgeClass}`}>
                            {sevLabel} ({log.severity}/10)
                          </span>
                          {log.notes && (
                            <span className="text-[11px] text-slate-500 italic">&ldquo;{log.notes}&rdquo;</span>
                          )}
                        </div>
                        <span className="text-[11px] text-slate-400 font-medium shrink-0">
                          {formatPainTimestamp(log.createdAt)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

          </div>

        </div>

        </div>
      </div>

      {/* Right 30% Desktop Sidebar: Integrated Non-Overlapping Care Team & Doctor Chat */}
      {isDesktopChatOpen && (
        <aside
          aria-label={`Care Team Chat with ${doctorShort}`}
          className="hidden lg:flex flex-col h-full min-h-0 border-l border-sky-900/10 bg-white/88 backdrop-blur-xl overflow-hidden min-w-0"
        >
          {renderCareTeamChatContent({ isDrawer: false })}
        </aside>
      )}
      </div>

      {/* ============================================================== */}
      {/* MOBILE / TABLET COLLAPSIBLE CARE TEAM CHAT DRAWER (< 1024px)   */}
      {/* ============================================================== */}
      {isChatDrawerOpen && (
        <>
          <div
            className="lg:hidden fixed inset-0 z-[45] bg-slate-950/35 backdrop-blur-xs animate-fade-in"
            onClick={closeOverlay}
            aria-hidden="true"
          />
          <aside
            role="dialog"
            aria-modal="true"
            aria-label={`Chat with ${doctorShort}`}
            className="lg:hidden fixed inset-0 sm:inset-auto sm:top-4 sm:right-4 sm:bottom-4 sm:w-[400px] z-50 flex flex-col h-full max-h-[100dvh] sm:max-h-[calc(100dvh-2rem)] rounded-none sm:rounded-3xl bg-white/90 backdrop-blur-2xl border border-white/90 shadow-[0_24px_60px_rgba(14,116,144,0.14)] overflow-hidden min-w-0 animate-fade-in"
          >
            {renderCareTeamChatContent({ isDrawer: true })}
          </aside>
        </>
      )}

      {/* ============================================================== */}
      {/* VIDEO DEMONSTRATION POPUP MODAL                                */}
      {/* ============================================================== */}
      {activeVideoModal && (
        <div
          className="fixed inset-0 bg-slate-900/80 backdrop-blur-xs flex items-center justify-center p-4 z-[70] animate-fade-in"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeOverlay();
          }}
        >
          <div className="bg-white rounded-2xl max-w-2xl w-full overflow-hidden shadow-2xl border border-gray-200 animate-slide-up">
            
            {/* Modal Header */}
            <div className="px-5 py-4 border-b border-gray-200 flex items-center justify-between">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-gray-900 truncate">{activeVideoModal.title}</h3>
                <p className="text-xs text-gray-500">Clinical Demonstration Video</p>
              </div>
              <button
                onClick={closeOverlay}
                className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-gray-600 flex items-center justify-center transition-colors cursor-pointer shrink-0"
              >
                <X size={16} />
              </button>
            </div>

            {/* Video Player */}
            <div className="w-full aspect-video rounded-xl shadow-sm bg-black relative flex items-center justify-center overflow-hidden">
              {resolveYouTubeEmbedUrl(activeVideoModal) ? (
                <iframe
                  className="w-full aspect-video rounded-xl shadow-sm"
                  src={resolveYouTubeEmbedUrl(activeVideoModal)}
                  title={activeVideoModal.title}
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                />
              ) : (
                <video
                  ref={modalVideoRef}
                  src={activeVideoModal.videoUrl}
                  poster={activeVideoModal.thumbnail}
                  autoPlay
                  controls
                  playsInline
                  className="w-full h-full object-contain"
                />
              )}
            </div>

            {/* Modal Footer */}
            <div className="p-4 bg-slate-50 flex items-center justify-between gap-2">
              <span className="text-xs text-gray-500">
                Form tip: Perform controlled repetitions and maintain steady breathing.
              </span>
              <button
                onClick={() => {
                  handleToggleComplete(activeVideoModal);
                  closeOverlay();
                }}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <Check size={14} />
                <span>Mark Completed & Close</span>
              </button>
            </div>

          </div>
        </div>
      )}


      {/* AI Live Motion Coach Camera Modal */}
      {activeAiCoachExercise && (
        <AiMotionCoachModal
          key={activeAiCoachExercise.id || activeAiCoachExercise.title || 'coach-modal'}
          isOpen={!!activeAiCoachExercise}
          onClose={closeOverlay}
          exercise={activeAiCoachExercise}
          patient={currentPatient}
          onCompleteExercise={async (ex) => {
            if (ex?.id) {
              setAiVerifiedIds(prev => new Set(prev).add(ex.id));
              const keys = getExerciseCandidateKeys(ex);
              const now = Date.now();
              const expiresAt = now + 24 * 60 * 60 * 1000;
              setLocalCompletedOverrides(prev => {
                const nextForPatient = { ...(prev[currentPatient.id] || {}) };
                for (const k of keys) {
                  nextForPatient[k] = { done: true, expiresAt, setAt: now };
                }
                nextForPatient[ex.id] = { done: true, expiresAt, setAt: now };
                return {
                  ...prev,
                  [currentPatient.id]: nextForPatient,
                };
              });
            }
            await recordWorkoutSession({
              ...ex,
              exerciseId: ex?.exerciseId || ex?.configId || ex?.videoId || ex?.id,
              assignmentId: ex?.id,
            });
            openPainCheckInModal(
              ex?.exerciseId || ex?.configId || ex?.videoId || ex?.id || null,
              ex?.title || null
            );
          }}
        />
      )}

      {/* Post-Session / Login Upper-Body Pain Body-Map Check-In Modal */}
      {isPainModalOpen && (
        <PainCheckInModal
          key={`pain-checkin-${currentPatient.id}-${painModalMeta?.openSeq || 0}`}
          isOpen={isPainModalOpen}
          onClose={closeOverlay}
          patientId={currentPatient.id}
          patientName={currentPatient.name}
          doctorId={assignedDoctorObj?.id || currentPatient.assignedDoctorId || currentPatient.assignedDoctor || null}
          exerciseId={painModalMeta?.exerciseId || null}
          exerciseTitle={painModalMeta?.exerciseTitle || null}
          onSaved={(res) => {
            const todayDate = toLocalDateKey();
            try {
              localStorage.setItem(`virtuheal_daily_pain_checkin_${currentPatient.id}`, todayDate);
            } catch { }
            const hasHighPain = Array.isArray(res?.created)
              ? res.created.some((l) => Number(l.severity) >= 7)
              : false;
            if (hasHighPain) {
              skipChatAutoOpenOnceRef.current[currentPatient.id] = true;
            }
            setPreSessionCompletedMap((prev) => ({
              ...prev,
              [currentPatient.id]: todayDate,
            }));
            ensureDefaultDoctorWelcomeMessage(currentPatient);
            if (Array.isArray(res?.painLogs)) {
              const saved = saveStoredPainLogs(currentPatient.id, res.painLogs);
              setFetchedPainState({ patientId: currentPatient.id, logs: saved });
              if (onUpdatePatient) {
                onUpdatePatient((prev) =>
                  prev && prev.id === currentPatient.id ? { ...prev, painLogs: saved } : prev
                );
              }
            }
            if (res?.autoMessage) {
              const autoMsg = res.autoMessage;
              setLiveMessagesByPatient((prev) => {
                const patientLive = prev[currentPatient.id] || [];
                if (patientLive.some((m) => m.id === autoMsg.id)) return prev;
                return {
                  ...prev,
                  [currentPatient.id]: [...patientLive, autoMsg],
                };
              });
              if (onUpdatePatient) {
                onUpdatePatient((prev) => {
                  if (!prev || prev.id !== currentPatient.id) return prev;
                  if (prev.messages?.some((m) => m.id === autoMsg.id)) return prev;
                  return {
                    ...prev,
                    messages: [...(prev.messages || []), autoMsg],
                  };
                });
              }
            }
            setSwitchToast(
              hasHighPain
                ? `Extreme pain alert sent to ${doctorShort}. Planned exercises paused safely.`
                : 'Pain log saved to your chart.'
            );
            setTimeout(() => setSwitchToast(''), 4000);
          }}
        />
      )}

      {/* Patient Intake & Registration Modal */}
      <PatientRegistrationModal
        isOpen={isRegisterModalOpen}
        verifiedDoctors={verifiedDoctors}
        onClose={closeOverlay}
        onRegisterSuccess={(newPatient) => {
          if (onAddPatient) {
            onAddPatient(newPatient);
          }
          if (onSelectPatient) {
            onSelectPatient(newPatient.id);
          }
          setSwitchToast(`Welcome, ${newPatient.name}! Profile registered & linked with ${newPatient.assignedDoctor || 'assigned specialist'}.`);
          setTimeout(() => setSwitchToast(''), 4500);
        }}
      />

      {/* Patient's Own Hospital Medical Report Modal */}
      <MedicalReportModal
        isOpen={isPatientReportModalOpen}
        onClose={closeOverlay}
        patient={currentPatient}
      />

    </div>
  );
}
