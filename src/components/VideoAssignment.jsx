import React, { useState, useRef, useMemo, useEffect } from 'react';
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
  Bell
} from 'lucide-react';
import { availableVideos, resolveYouTubeEmbedUrl, normalizeAssignedExercises, getExerciseDedupKey } from '../data/mockData';
import { resolveVerifiedExercise, resolveClinicalThumbnail, isGymOrLegacyVideo } from '../data/verifiedExercises';
import { ensureVerifiedVideoLibrary, filterVideosForDoctor } from '../utils/adminStore';
import { sounds } from '../utils/soundEffects';
import { createNotification, fetchVideos, getSocket, sendMessage, syncPatientExercises } from '../api/client';

export default function VideoAssignment({ 
  patient, 
  patients: _patients = [],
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
  const [activeSubView, setActiveSubView] = useState('routine'); // 'routine' | 'catalog'
  const [catalogCategory, setCatalogCategory] = useState('All');
  const [catalogSearch, setCatalogSearch] = useState('');
  const [previewCatalogVideo, setPreviewCatalogVideo] = useState(null);
  const [isCatalogPreviewPlaying, setIsCatalogPreviewPlaying] = useState(false);
  
  // Modal & Toast States
  const [isMaximized, setIsMaximized] = useState(false);
  const [modalVideo, setModalVideo] = useState(null);
  const [isModalPlaying, setIsModalPlaying] = useState(false);
  const [prescribingVideo, setPrescribingVideo] = useState(null);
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
    setEditingVideo(video);
    setCustomSets(video.sets || 3);
    setCustomReps(video.reps || 10);
    setCustomNotes(video.notes || video.instructions || '');
  };

  const handleSaveEdit = () => {
    if (!editingVideo) return;
    const newVideos = activeVideos.map(v => {
      if (v.id === editingVideo.id) {
        return {
          ...v,
          sets: Number(customSets) || 3,
          reps: Number(customReps) || 10,
          notes: customNotes.trim() || v.notes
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

  // Open prescription modal locked to an active Hospital Video Library item
  const handleStartPrescribe = (video) => {
    const selected = libraryVideos.find(v => v.id === video?.id) || video || libraryVideos[0];
    if (!selected) {
      showToast('No active videos in the Hospital Video Library.');
      return;
    }
    // Strict clinical PT guard: drop gym/unverified videos
    const verifiedTracker = resolveVerifiedExercise(selected);
    if (!verifiedTracker) {
      showToast('Only the 4 verified clinical upper-body PT movements may be prescribed.');
      return;
    }
    const targetKey = getExerciseDedupKey(selected);
    if (activeVideos.some(v => getExerciseDedupKey(v) === targetKey || v.videoId === selected.id)) {
      setSelectedActiveId(selected.id);
      setActiveSubView('routine');
      showToast(`"${selected.title}" is already prescribed in ${patient?.name || 'this patient'}'s routine.`);
      return;
    }
    setPrescribingVideo({
      ...verifiedTracker,
      ...selected,
      videoId: selected.id,
      detectorKey: verifiedTracker?.detectorKey || verifiedTracker?.id || selected.detectorKey || selected.trackerProfile,
      trackerProfile: verifiedTracker?.id || selected.trackerProfile || selected.configId,
      trackingMode: verifiedTracker?.id || selected.trackingMode || selected.trackerProfile || selected.configId,
      exerciseKey: verifiedTracker?.id || selected.exerciseKey || selected.trackerProfile || selected.configId,
      configId: verifiedTracker?.id || selected.trackerProfile || selected.configId,
      trackingPreset: verifiedTracker?.id || selected.trackerProfile || selected.trackingPreset,
      jointAngleSummary: selected.jointAngleSummary || verifiedTracker?.jointAngleSummary || verifiedTracker?.metricLabel || '',
    });
    setCustomSets(Number(selected.defaultSets || selected.sets || verifiedTracker?.sets) || 3);
    setCustomReps(Number(selected.defaultReps || selected.reps || verifiedTracker?.reps) || 10);
    setCustomNotes(selected.instructions || verifiedTracker?.instructions || 'Perform controlled repetitions within comfortable range.');
  };

  const handleConfirmPrescribe = () => {
    if (!prescribingVideo) return;
    const verifiedTracker = resolveVerifiedExercise(prescribingVideo);
    const targetKey = getExerciseDedupKey(prescribingVideo);
    if (activeVideos.some(v => getExerciseDedupKey(v) === targetKey || v.videoId === prescribingVideo.id)) {
      setPrescribingVideo(null);
      setActiveSubView('routine');
      showToast(`"${prescribingVideo.title}" is already prescribed.`);
      return;
    }

    const resolvedMode = verifiedTracker?.id || prescribingVideo.detectorKey || prescribingVideo.trackingMode || prescribingVideo.trackerProfile || prescribingVideo.configId;
    const assignedObj = {
      ...(verifiedTracker || {}),
      ...prescribingVideo,
      id: prescribingVideo.id,
      videoId: prescribingVideo.videoId || prescribingVideo.id,
      detectorKey: resolvedMode,
      trackerProfile: resolvedMode,
      trackingMode: resolvedMode,
      exerciseKey: resolvedMode,
      configId: resolvedMode,
      trackingPreset: resolvedMode,
      jointAngleSummary: prescribingVideo.jointAngleSummary || verifiedTracker?.jointAngleSummary || verifiedTracker?.metricLabel || '',
      title: prescribingVideo.title,
      sets: Number(customSets) || Number(prescribingVideo.defaultSets) || 3,
      reps: Number(customReps) || Number(prescribingVideo.defaultReps) || 10,
      notes: customNotes.trim() || prescribingVideo.instructions || 'Perform steady repetitions in pain-free range.'
    };
    onAssignVideo(patient.id, assignedObj);
    setSelectedActiveId(assignedObj.id);
    setPrescribingVideo(null);
    setPreviewCatalogVideo(null);
    setIsCatalogPreviewPlaying(false);
    setActiveSubView('routine');
    showToast(`Added "${assignedObj.title}" to plan. Click "Notify Patient" when plan is complete.`);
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
    let notifDelivered = false;
    try {
      const savedNotif = await createNotification({
        patientId: patient.id,
        patientName: patient.name,
        doctorName: doctorDisplayName,
        message: notificationMessage,
        type: 'plan_updated',
        isRead: false,
        createdAt: new Date().toISOString(),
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

  // Video catalog categories dynamically derived from active Hospital Video Library
  const categories = useMemo(() => {
    const cats = new Set(['All']);
    libraryVideos.forEach(v => {
      if (v.category) cats.add(v.category);
    });
    return Array.from(cats);
  }, [libraryVideos]);

  const filteredCatalogVideos = useMemo(() => {
    return libraryVideos.filter(v => {
      const matchCat = catalogCategory === 'All' || v.category === catalogCategory;
      const matchSearch = !catalogSearch.trim() || 
        (v.title || '').toLowerCase().includes(catalogSearch.toLowerCase()) ||
        (v.category || '').toLowerCase().includes(catalogSearch.toLowerCase());
      return matchCat && matchSearch;
    });
  }, [libraryVideos, catalogCategory, catalogSearch]);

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
                Build a custom rehabilitation plan from the <strong>Clinical Video Library</strong> below. When you finish adding exercises, click <strong>Notify Patient</strong> to send the plan to their notifications &amp; chat.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActiveSubView('catalog')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold shadow-xs transition-all cursor-pointer"
            >
              <Plus size={14} />
              <span>Open Clinical Video Library</span>
            </button>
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

              {/* Title & Target */}
              <div className="mb-3">
                <h4 className="text-sm font-bold text-gray-900">{currentVideo?.title}</h4>
                <p className="text-xs text-blue-700 font-semibold mt-0.5">{patient.condition}</p>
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
                  "{currentVideo?.notes || 'Perform controlled repetitions within comfort range. Maintain steady breathing.'}"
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
                  setPreviewCatalogVideo(null);
                  setIsCatalogPreviewPlaying(false);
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
                <Sparkles size={13} />
                <span>Clinical Video Library ({libraryVideos.length})</span>
              </button>
            </div>

            {/* Quick Prescribe button */}
            {activeSubView !== 'catalog' && (
              <button
                type="button"
                onClick={() => setActiveSubView('catalog')}
                className="flex items-center space-x-1 px-3 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-lg text-xs font-bold transition-all shadow-2xs cursor-pointer whitespace-nowrap"
              >
                <Plus size={13} />
                <span>Prescribe from Library</span>
              </button>
            )}
          </div>

          {/* VIEW 1: PRESCRIBED ROUTINE (IN ORDER) */}
          {activeSubView === 'routine' && (
            <div className="p-4 space-y-3">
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
                  <div className={`grid grid-cols-1 ${isExpanded ? 'lg:grid-cols-2' : 'grid-cols-1'} gap-3.5`}>
                    {activeVideos.map((video, idx) => {
                      const isSelected = video.id === activeVideoId;
                      return (
                        <div
                          key={`routine-card-${video.id}-${idx}`}
                          className={`p-3 rounded-xl border transition-all flex items-start gap-3 bg-white shadow-2xs min-w-0 ${
                            isSelected ? 'border-blue-500 ring-2 ring-blue-500/20 bg-blue-50/20' : 'border-gray-200 hover:border-blue-300 hover:shadow-xs'
                          }`}
                        >
                          {/* Step Pill & Thumbnail */}
                          <div 
                            onClick={() => handleSelectStep(video.id)}
                            className="relative w-24 sm:w-28 h-20 rounded-lg overflow-hidden shrink-0 bg-slate-900 cursor-pointer group shadow-inner"
                          >
                            <img
                              src={resolveClinicalThumbnail(video, libraryVideos)}
                              alt={video.title}
                              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                            />
                            <div className="absolute top-1 left-1 bg-black/80 text-white w-4 h-4 rounded text-[9px] font-black flex items-center justify-center z-10 shadow">
                              {idx + 1}
                            </div>
                            <div className="absolute inset-0 bg-black/30 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity z-20">
                              <PlayCircle size={22} className="text-white drop-shadow" />
                            </div>
                            <div className="absolute bottom-1 right-1 bg-black/80 text-white text-[9px] px-1 py-0.2 rounded font-mono font-semibold">
                              {video.duration || '2:00'}
                            </div>
                          </div>

                          {/* Exercise Details */}
                          <div className="flex-1 min-w-0">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <span className="text-[10px] font-black text-blue-600 uppercase tracking-wider block">
                                  Step {idx + 1}
                                </span>
                                <h4 
                                  onClick={() => handleSelectStep(video.id)}
                                  className="text-xs font-bold text-slate-900 hover:text-blue-600 transition-colors truncate cursor-pointer"
                                >
                                  {video.title}
                                </h4>
                              </div>

                              {/* Reorder Buttons */}
                              <div className="flex items-center space-x-1 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => handleMoveStep(idx, 'up')}
                                  disabled={idx === 0}
                                  className={`w-6 h-6 rounded flex items-center justify-center border ${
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
                                  className={`w-6 h-6 rounded flex items-center justify-center border ${
                                    idx === activeVideos.length - 1 ? 'text-slate-300 border-slate-100 cursor-not-allowed' : 'text-slate-600 hover:text-blue-600 border-gray-200 hover:bg-slate-100 cursor-pointer'
                                  }`}
                                  title="Move Later"
                                >
                                  <ArrowDown size={11} />
                                </button>
                              </div>
                            </div>

                            <div className="flex items-center flex-wrap gap-1.5 mt-1.5">
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-extrabold bg-blue-50 text-blue-700 border border-blue-200">
                                {video.sets || 3} Sets × {video.reps || 10} Reps
                              </span>
                              {(video.detectorKey || video.trackingMode || video.trackingPreset) && (
                                <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 inline-flex items-center gap-1">
                                  <CheckCircle2 size={10} />
                                  <span>Guided ({video.detectorKey || video.trackingMode || video.trackingPreset})</span>
                                </span>
                              )}
                            </div>
                            {(video.jointAngleSummary || resolveVerifiedExercise(video)?.jointAngleSummary) && (
                              <p className="text-[10px] text-sky-700 font-semibold mt-1 line-clamp-1">
                                Joint Angle: {video.jointAngleSummary || resolveVerifiedExercise(video)?.jointAngleSummary}
                              </p>
                            )}

                            <p className="text-[11px] text-slate-500 mt-1 line-clamp-1 italic">
                              "{video.notes || 'Steady controlled movement.'}"
                            </p>

                            <div className="flex items-center justify-between pt-1.5 mt-1.5 border-t border-gray-100 text-xs gap-2">
                              <button
                                type="button"
                                onClick={() => handleStartEdit(video)}
                                className="text-[11px] font-bold text-slate-600 hover:text-blue-600 cursor-pointer"
                              >
                                Edit Dosage
                              </button>

                              <button
                                type="button"
                                onClick={() => handleRemoveStep(video.id, video.title)}
                                className="text-[11px] font-bold text-rose-500 hover:text-rose-700 flex items-center gap-1 cursor-pointer"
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

          {/* VIEW 2: CLINICAL VIDEO LIBRARY (NON-COLLAPSING RESPONSIVE LAYOUT) */}
          {activeSubView === 'catalog' && (
            <div className="p-4 space-y-4">

              {/* Inline Library Video Preview Panel (shown only when Preview is clicked) */}
              {previewCatalogVideo && (
                <div ref={heroTheaterRef} className="bg-slate-950 rounded-2xl border border-slate-800 overflow-hidden shadow-md">
                  <div className="px-4 py-2.5 bg-slate-900 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 text-white">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-sky-600 text-white uppercase tracking-wider shrink-0">
                        Library Preview
                      </span>
                      <span className="text-xs sm:text-sm font-extrabold truncate">
                        {previewCatalogVideo.title}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {!activeVideos.some(
                        (v) => getExerciseDedupKey(v) === getExerciseDedupKey(previewCatalogVideo)
                      ) && (
                        <button
                          type="button"
                          onClick={() => handleStartPrescribe(previewCatalogVideo)}
                          className="px-3 py-1 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-extrabold flex items-center gap-1 cursor-pointer"
                        >
                          <Plus size={13} />
                          <span>Add to Plan</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setPreviewCatalogVideo(null);
                          setIsCatalogPreviewPlaying(false);
                        }}
                        className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <X size={13} />
                        <span>Close</span>
                      </button>
                    </div>
                  </div>
                  <div className="relative aspect-video max-h-[300px] w-full bg-black flex items-center justify-center overflow-hidden">
                    {isCatalogPreviewPlaying ? (
                      resolveYouTubeEmbedUrl(previewCatalogVideo) ? (
                        <iframe
                          className="w-full h-full aspect-video"
                          src={resolveYouTubeEmbedUrl(previewCatalogVideo)}
                          title={previewCatalogVideo.title}
                          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                          allowFullScreen
                        />
                      ) : (
                        <video
                          key={previewCatalogVideo.videoUrl || previewCatalogVideo.id}
                          src={previewCatalogVideo.videoUrl || ''}
                          autoPlay
                          controls
                          playsInline
                          className="w-full h-full object-contain"
                        />
                      )
                    ) : (
                      <div
                        onClick={() => setIsCatalogPreviewPlaying(true)}
                        className="relative w-full h-full cursor-pointer group flex items-center justify-center"
                      >
                        <img
                          src={resolveClinicalThumbnail(previewCatalogVideo, libraryVideos)}
                          alt={previewCatalogVideo.title}
                          className="w-full h-full object-cover opacity-90 group-hover:scale-105 transition-transform duration-300"
                        />
                        <div className="absolute inset-0 bg-black/40 flex flex-col items-center justify-center">
                          <div className="w-12 h-12 rounded-full bg-blue-600 text-white flex items-center justify-center shadow-xl border border-white/50 group-hover:scale-110 transition-transform">
                            <PlayCircle size={26} />
                          </div>
                          <span className="mt-2 px-3 py-1 rounded-full bg-black/80 text-white text-[11px] font-bold border border-white/20">
                            Play Demonstration
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Search & Category Filters (stacked cleanly in split mode, row in expanded mode) */}
              <div className={`flex flex-col ${isExpanded ? 'lg:flex-row lg:items-center lg:justify-between' : ''} gap-3`}>
                <div className="flex items-center flex-wrap gap-1.5">
                  {categories.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setCatalogCategory(cat)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all shrink-0 cursor-pointer border whitespace-nowrap ${
                        catalogCategory === cat
                          ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                          : 'bg-slate-50 hover:bg-slate-100 text-slate-600 border-slate-200'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>

                <div className={`relative ${isExpanded ? 'w-full lg:w-64 shrink-0' : 'w-full'}`}>
                  <input
                    type="text"
                    value={catalogSearch}
                    onChange={(e) => setCatalogSearch(e.target.value)}
                    placeholder="Search exercise catalog..."
                    className="w-full bg-white border border-gray-300 text-gray-900 text-xs rounded-lg pl-8 pr-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500 placeholder:text-gray-400"
                  />
                  <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
                </div>
              </div>

              {/* Grid of Catalog Videos: Horizontal spacious cards in Split mode; 2-3 col grid when Expanded */}
              {filteredCatalogVideos.length === 0 ? (
                <div className="text-center py-8 rounded-xl border border-dashed border-slate-200 bg-slate-50/60 text-slate-500 text-xs">
                  No exercises matched your filter. Try clearing the search or switching category.
                </div>
              ) : (
                <div className={`grid gap-3.5 ${isExpanded ? 'grid-cols-1 md:grid-cols-2 xl:grid-cols-3' : 'grid-cols-1'}`}>
                  {filteredCatalogVideos.map((video) => {
                    const videoKey = getExerciseDedupKey(video);
                    const isAlreadyPrescribed = activeVideos.some(v => getExerciseDedupKey(v) === videoKey);
                    const isPreviewing = previewCatalogVideo?.id === video.id;
                    const tierLabel = video.isCoreDefault || video.isProtectedDefault
                      ? 'Core Baseline'
                      : Array.isArray(video.allocatedDoctorIds) && video.allocatedDoctorIds.length > 0
                        ? 'Allocated to You'
                        : 'Admin Approved';

                    return (
                      <div
                        key={`cat-${video.id}`}
                        className={`bg-white rounded-xl border overflow-hidden shadow-2xs hover:shadow-xs transition-all min-w-0 flex ${
                          isExpanded ? 'flex-col justify-between' : 'flex-col sm:flex-row'
                        } ${isPreviewing ? 'border-sky-500 ring-2 ring-sky-500/20' : 'border-gray-200 hover:border-blue-300'}`}
                      >
                        {/* Thumbnail */}
                        <div
                          onClick={() => {
                            setPreviewCatalogVideo(video);
                            setIsCatalogPreviewPlaying(true);
                            requestAnimationFrame(() => {
                              heroTheaterRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                            });
                          }}
                          className={`relative bg-slate-900 overflow-hidden group cursor-pointer shrink-0 ${
                            isExpanded ? 'w-full aspect-video' : 'w-full aspect-video sm:w-44 sm:aspect-auto sm:min-h-[124px]'
                          }`}
                        >
                          <img
                            src={resolveClinicalThumbnail(video, libraryVideos)}
                            alt={video.title}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                          />
                          <div className="absolute inset-0 bg-black/20 group-hover:bg-black/35 transition-colors flex items-center justify-center opacity-0 group-hover:opacity-100">
                            <PlayCircle size={28} className="text-white drop-shadow" />
                          </div>
                          <div className="absolute bottom-1.5 right-1.5 bg-black/80 text-white text-[9px] px-1.5 py-0.5 rounded font-mono font-bold">
                            {video.duration || '2:00'}
                          </div>
                          <span className={`absolute top-1.5 left-1.5 text-white text-[9px] font-bold px-2 py-0.5 rounded shadow max-w-[calc(100%-12px)] truncate ${
                            video.isCoreDefault || video.isProtectedDefault ? 'bg-sky-700/95' : 'bg-blue-600/90'
                          }`}>
                            {tierLabel}
                          </span>
                        </div>

                        {/* Card Body + Actions */}
                        <div className="flex-1 min-w-0 p-3 flex flex-col justify-between gap-2.5">
                          <div className="min-w-0 space-y-1.5">
                            <div className="flex items-start justify-between gap-2">
                              <h4 className="text-xs sm:text-sm font-extrabold text-slate-900 leading-snug line-clamp-2">
                                {video.title}
                              </h4>
                            </div>

                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-50 text-emerald-700 border border-emerald-200 whitespace-nowrap">
                                <CheckCircle2 size={10} />
                                <span>Guided Ready</span>
                              </span>
                              {video.category && (
                                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 text-slate-600 border border-slate-200 truncate max-w-full">
                                  {video.category}
                                </span>
                              )}
                            </div>

                            <p className="text-[11px] text-sky-700 font-semibold line-clamp-1">
                              {video.jointAngleSummary || resolveVerifiedExercise(video)?.jointAngleSummary}
                            </p>
                          </div>

                          {/* Action buttons */}
                          <div className="pt-2 border-t border-gray-100 flex items-center justify-between gap-2 flex-wrap">
                            <button
                              type="button"
                              onClick={() => {
                                setPreviewCatalogVideo(video);
                                setIsCatalogPreviewPlaying(true);
                                requestAnimationFrame(() => {
                                  heroTheaterRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                                });
                              }}
                              className="px-2.5 py-1.5 text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                            >
                              <PlayCircle size={13} />
                              <span>Preview</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => !isAlreadyPrescribed && handleStartPrescribe(video)}
                              disabled={isAlreadyPrescribed}
                              className={`px-3 py-1.5 text-xs font-extrabold rounded-lg transition-all inline-flex items-center gap-1 whitespace-nowrap shrink-0 ${
                                isAlreadyPrescribed
                                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 cursor-default'
                                  : 'bg-blue-600 hover:bg-blue-700 text-white shadow-xs cursor-pointer active:scale-95'
                              }`}
                            >
                              {isAlreadyPrescribed ? <Check size={13} /> : <Plus size={13} />}
                              <span>{isAlreadyPrescribed ? 'Added' : 'Add to Plan'}</span>
                            </button>
                          </div>
                        </div>

                      </div>
                    );
                  })}
                </div>
              )}

            </div>
          )}

        </div>

      </div>

      {/* ============================================================== */}
      {/* 3. PRESCRIBE / EDIT DOSAGE MODAL DIALOG                        */}
      {/* ============================================================== */}
      {(prescribingVideo || editingVideo) && (
        <div 
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fade-in"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setPrescribingVideo(null);
              setEditingVideo(null);
            }
          }}
        >
          <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full overflow-hidden border border-gray-200 animate-slide-up">
            
            <div className="px-5 py-3 border-b border-gray-200 flex items-center justify-between bg-slate-50/70">
              <div className="flex items-center space-x-2">
                <Dumbbell size={16} className="text-blue-600" />
                <h3 className="text-sm font-extrabold text-slate-900">
                  {editingVideo ? 'Edit Routine Dosage' : 'Prescribe Exercise to Routine'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPrescribingVideo(null);
                  setEditingVideo(null);
                }}
                className="text-gray-400 hover:text-gray-600 cursor-pointer p-1 rounded-lg"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {prescribingVideo ? (
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">
                    Verified AI-Tracked Exercise (Webcam Calibrated)
                  </label>
                  <select
                    value={prescribingVideo.id}
                    onChange={(e) => {
                      const chosen = libraryVideos.find(ex => ex.id === e.target.value);
                      if (chosen) {
                        const verifiedTracker = resolveVerifiedExercise(chosen);
                        setPrescribingVideo({
                          ...verifiedTracker,
                          ...chosen,
                          videoId: chosen.id,
                          trackerProfile: verifiedTracker?.id || chosen.trackerProfile,
                          configId: verifiedTracker?.id || chosen.trackerProfile,
                        });
                        setCustomSets(Number(chosen.defaultSets || chosen.sets) || 3);
                        setCustomReps(Number(chosen.defaultReps || chosen.reps) || 10);
                        setCustomNotes(chosen.instructions || verifiedTracker?.instructions || '');
                      }
                    }}
                    className="w-full bg-white border border-gray-300 text-gray-900 text-xs sm:text-sm rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500 font-semibold"
                  >
                    {libraryVideos.map((ex) => (
                      <option key={ex.id} value={ex.id}>
                        {ex.title} ({ex.trackerProfile || ex.category})
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">Verified Exercise</label>
                  <div className="w-full bg-slate-100 border border-gray-200 text-slate-800 text-xs sm:text-sm rounded-lg px-3 py-2 font-bold">
                    {editingVideo?.title}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">Prescribed Sets</label>
                  <input
                    type="number"
                    min="1"
                    max="10"
                    value={customSets}
                    onChange={(e) => setCustomSets(Math.max(1, parseInt(e.target.value) || 1))}
                    className="w-full bg-white border border-gray-300 text-gray-900 text-xs sm:text-sm rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500 font-bold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">Prescribed Reps</label>
                  <input
                    type="number"
                    min="1"
                    max="50"
                    value={customReps}
                    onChange={(e) => setCustomReps(Math.max(1, parseInt(e.target.value) || 1))}
                    className="w-full bg-white border border-gray-300 text-gray-900 text-xs sm:text-sm rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500 font-bold"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Physician Form Guidance</label>
                <textarea
                  rows="3"
                  value={customNotes}
                  onChange={(e) => setCustomNotes(e.target.value)}
                  placeholder="Clinical instructions for form, tempo, and breathing..."
                  className="w-full bg-white border border-gray-300 text-gray-900 text-xs rounded-lg p-2.5 focus:outline-none focus:ring-2 focus:ring-blue-500"
                ></textarea>
              </div>

              <div className="flex items-center justify-end space-x-2 pt-2 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => {
                    setPrescribingVideo(null);
                    setEditingVideo(null);
                  }}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-bold transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={editingVideo ? handleSaveEdit : handleConfirmPrescribe}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold shadow-xs transition-colors cursor-pointer flex items-center gap-1.5"
                >
                  <Check size={14} />
                  <span>{editingVideo ? 'Save Dosage' : 'Add to Patient Routine'}</span>
                </button>
              </div>
            </div>

          </div>
        </div>
      )}

      {/* ============================================================== */}
      {/* 4. MAXIMIZED REVIEW MODAL (2×2 GRID OF ACTIVE EXERCISES)        */}
      {/* ============================================================== */}
      {isMaximized && (
        <div 
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/85 backdrop-blur-md overflow-hidden animate-fade-in"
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
        </div>
      )}

    </div>
  );
}
