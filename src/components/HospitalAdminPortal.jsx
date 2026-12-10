import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  ShieldCheck,
  Lock,
  LogOut,
  Users,
  Stethoscope,
  Film,
  UserPlus,
  Search,
  CheckCircle2,
  AlertCircle,
  Edit3,
  Trash2,
  ArrowUp,
  ArrowDown,
  Plus,
  Upload,
  Link2,
  X,
  ArrowLeft,
  Dumbbell,
  RefreshCw,
  Sparkles,
  Play,
} from 'lucide-react';
import AuraBackground from './AuraBackground';
import {
  CORE_DEFAULT_EXERCISES,
  PROTECTED_DEFAULT_EXERCISE_IDS,
  VERIFIED_DETECTOR_PROFILES,
  VERIFIED_EXERCISES,
  extractYouTubeId,
  inferBestDetectorKeyFromTitle,
  isGymOrLegacyVideo,
  resolveClinicalThumbnail,
  resolveYouTubeEmbedUrl,
} from '../data/verifiedExercises';
import { saveStoredPatientExercises } from '../data/mockData';
import { saveStoredWorkoutLogs } from '../utils/workoutAnalytics';
import {
  ensureInitialDoctorsList,
  ensureVerifiedVideoLibrary,
  normalizeDoctorRecord,
  normalizeVideoLibraryEntry,
  getPatientAssignedDoctor,
  countAssignedPatientsForDoctor,
  computeAdminKpis,
  buildPatientAllotmentDraft,
  applyAllotmentToPatient,
  countVideosAllocatedToDoctor,
} from '../utils/adminStore';
import {
  verifyAdminPasscode,
  fetchAdminOverview,
  createAdminDoctor,
  updateAdminDoctor,
  createAdminPatient,
  updateAdminPatient,
  allotPatientExercises,
  deleteAdminPatient,
  uploadAdminVideoFile,
  createAdminVideo,
  updateAdminVideo,
  reorderAdminVideos,
  deleteAdminVideo,
} from '../api/client';

const STORAGE_UNLOCK_KEY = 'virtuheal_admin_unlocked';
const STORAGE_PASSCODE_KEY = 'virtuheal_admin_passcode';
const ENV_YOUTUBE_API_KEY = String(import.meta.env.VITE_YOUTUBE_API_KEY || '')
  .trim()
  .replace(/^['"]+|['"]+$/g, '');

const YOUTUBE_BLOCKED_TERMS =
  /\b(gym\s*workout|bodybuild(?:ing|er)?|hypertrophy|barbell|bench\s*press|deadlift|crossfit|9\s*shoulder|chest\s*workout|arm\s*workout|leg\s*day|six\s*pack|shredded|powerlifting|quad\s*set|straight\s*leg|wall\s*crawl|ankle\s*pump|edema\s*drainage)\b/i;

function buildClinicalYouTubeQuery(rawQuery) {
  const stripped = String(rawQuery || '')
    .replace(/\b(gym|workout|bodybuilding|hypertrophy|dumbbell|barbell|weightlifting)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const base = stripped || 'upper body shoulder elbow arm';
  if (/physical therapy exercise/i.test(base)) {
    return base;
  }
  return `${base} physical therapy exercise`;
}

const TRACKER_PROFILE_OPTIONS = VERIFIED_DETECTOR_PROFILES.map((det) => ({
  id: det.detectorKey,
  label: det.label,
  shortTitle: det.title,
  movementCue: det.movementCue,
  jointSummary: det.jointAngleSummary,
  defaultSets: det.defaultSets || 3,
  defaultReps: det.defaultReps || 10,
}));

function isServerUnavailableError(err) {
  if (!err) return false;
  if (typeof err.status === 'number') {
    return err.status >= 500;
  }
  const msg = (err.message || '').toLowerCase();
  return (
    msg.includes('failed to fetch') ||
    msg.includes('network') ||
    msg.includes('econnrefused') ||
    msg.includes('load failed') ||
    msg.includes('unable to connect')
  );
}

function buildLocalDoctorRecord(form) {
  const now = Date.now();
  const cleanName = String(form.name || '').trim();
  const rawShort = cleanName.split(',')[0].trim();
  const shortName = rawShort.toLowerCase().startsWith('dr.') ? rawShort : `Dr. ${rawShort}`;
  return normalizeDoctorRecord({
    id: `doc_${now}_${Math.random().toString(36).slice(2, 5)}`,
    name: cleanName,
    shortName,
    email: String(form.email || '').trim().toLowerCase(),
    role: 'doctor',
    specialization: String(form.specialization || '').trim(),
    license: String(form.license || '').trim(),
    title: String(form.specialization || '').trim(),
    clinic: 'VirtuHeal Clinical Center',
    status: 'active',
  });
}

function buildLocalPatientRecord(form, doctors) {
  const now = Date.now();
  const docId = String(form.assignedDoctorId || '').trim();
  const assignedDoc = docId ? doctors.find((d) => d.id === docId) : null;
  if (docId && !assignedDoc) {
    throw new Error('Selected doctor does not exist.');
  }
  if (assignedDoc && assignedDoc.status === 'suspended') {
    throw new Error('Cannot assign a patient to a suspended clinician.');
  }
  return {
    id: `p${now}_${Math.random().toString(36).slice(2, 5)}`,
    name: String(form.name || '').trim(),
    email: String(form.email || '').trim().toLowerCase(),
    condition: String(form.diagnosis || '').trim(),
    assignedDoctorId: assignedDoc?.id || null,
    assignedDoctor: assignedDoc?.name || null,
    status: 'active',
    adherenceScore: 0,
    consistencyStreak: 0,
    activeVideos: [],
    exerciseLogs: [],
    messages: [],
    painLogs: [],
    progressData: [],
    sessionsCompleted: 0,
  };
}

function buildLocalLibraryVideoRecord(form) {
  const now = Date.now();
  const rawUrl = String(form.videoUrl || '').trim();
  const url =
    form.sourceType === 'mp4' || rawUrl.startsWith('/uploads/')
      ? rawUrl
      : resolveYouTubeEmbedUrl({ videoUrl: rawUrl }) || rawUrl;
  const ytMatch = url.match(/(?:embed\/|[?&]v=|youtu\.be\/)([a-zA-Z0-9_-]{6,})/);
  const matchedProfile = VERIFIED_EXERCISES.find((ex) => ex.id === form.trackerProfile);
  if (!matchedProfile) {
    throw new Error('Select one of the 4 supported webcam rep-counting modes first.');
  }
  const thumbnail = ytMatch?.[1]
    ? `https://img.youtube.com/vi/${ytMatch[1]}/hqdefault.jpg`
    : matchedProfile.thumbnail;
  return normalizeVideoLibraryEntry({
    id: `vid_${now}_${Math.random().toString(36).slice(2, 5)}`,
    title: String(form.title || '').trim(),
    videoUrl: url,
    thumbnail,
    duration: '2:00',
    sourceType: form.sourceType === 'mp4' || url.startsWith('/uploads/') ? 'mp4' : 'embed',
    detectorKey: form.trackerProfile,
    trackerProfile: form.trackerProfile,
    defaultSets: Math.max(1, Number(form.defaultSets) || 3),
    defaultReps: Math.max(1, Number(form.defaultReps) || 10),
    instructions: String(form.instructions || '').trim(),
    category: String(form.category || 'Admin-Approved Rehabilitation').trim(),
    allocatedDoctorIds: Array.isArray(form.allocatedDoctorIds) ? form.allocatedDoctorIds : [],
    isAdminApproved: true,
    tier: 'admin_approved',
    isActive: true,
  });
}

function toggleDoctorIdInList(list = [], doctorId) {
  const arr = Array.isArray(list) ? list : [];
  return arr.includes(doctorId)
    ? arr.filter((id) => id !== doctorId)
    : [...arr, doctorId];
}

export default function HospitalAdminPortal({
  doctors: propDoctors = null,
  patients: propPatients = null,
  videos: propVideos = null,
  onSyncDoctors = null,
  onSyncPatients = null,
  onSyncVideos = null,
  onExitToLanding,
  onDataSynced = null,
}) {
  const [isUnlocked, setIsUnlocked] = useState(() => {
    try {
      return (
        window.sessionStorage.getItem(STORAGE_UNLOCK_KEY) === 'true' &&
        Boolean(window.sessionStorage.getItem(STORAGE_PASSCODE_KEY))
      );
    } catch {
      return false;
    }
  });
  const [passcodeInput, setPasscodeInput] = useState('');
  const [passcodeError, setPasscodeError] = useState('');
  const [isVerifyingPasscode, setIsVerifyingPasscode] = useState(false);

  const [activeTab, setActiveTab] = useState('doctors'); // 'doctors' | 'patients' | 'library'
  const [isLoading, setIsLoading] = useState(false);
  const [syncStatusNote, setSyncStatusNote] = useState('');
  const [bannerError, setBannerError] = useState('');
  const [toastMsg, setToastMsg] = useState('');

  // Standalone fallback state ONLY if rendered without parent props
  const [standaloneDoctors, setStandaloneDoctors] = useState(() => ensureInitialDoctorsList([]));
  const [standalonePatients, setStandalonePatients] = useState([]);
  const [standaloneVideos, setStandaloneVideos] = useState(() => ensureVerifiedVideoLibrary([]));

  const doctors = useMemo(
    () => ensureInitialDoctorsList(Array.isArray(propDoctors) ? propDoctors : standaloneDoctors),
    [propDoctors, standaloneDoctors]
  );
  const patients = useMemo(
    () => (Array.isArray(propPatients) ? propPatients : standalonePatients),
    [propPatients, standalonePatients]
  );
  const videos = useMemo(
    () => (Array.isArray(propVideos) ? propVideos : standaloneVideos),
    [propVideos, standaloneVideos]
  );

  // Real-time KPIs computed strictly from live unified records (never hardcoded 0)
  const kpis = useMemo(
    () => computeAdminKpis(doctors, patients, videos),
    [doctors, patients, videos]
  );

  const commitDoctors = useCallback(
    (nextDoctors) => {
      const normalized = ensureInitialDoctorsList(nextDoctors);
      if (onSyncDoctors) {
        onSyncDoctors(normalized);
      } else {
        setStandaloneDoctors(normalized);
      }
      return normalized;
    },
    [onSyncDoctors]
  );

  const commitPatients = useCallback(
    (nextPatients) => {
      const list = Array.isArray(nextPatients) ? nextPatients : [];
      if (onSyncPatients) {
        onSyncPatients(list);
      } else {
        setStandalonePatients(list);
      }
      return list;
    },
    [onSyncPatients]
  );

  const commitVideos = useCallback(
    (nextVideos, preserveCustomDeletions = false) => {
      const list = preserveCustomDeletions
        ? (Array.isArray(nextVideos) ? nextVideos : [])
        : ensureVerifiedVideoLibrary(nextVideos);
      if (onSyncVideos) {
        onSyncVideos(list, preserveCustomDeletions);
      } else {
        setStandaloneVideos(list);
      }
      return list;
    },
    [onSyncVideos]
  );

  // Tab 1: Doctors state
  const [docSearch, setDocSearch] = useState('');
  const [newDoc, setNewDoc] = useState({
    name: '',
    email: '',
    password: '',
    specialization: '',
    license: '',
  });
  const [isCreatingDoc, setIsCreatingDoc] = useState(false);
  const [editingDoctor, setEditingDoctor] = useState(null);

  // Tab 2: Patients & Allotment state
  const [patientFilter, setPatientFilter] = useState('all'); // 'all' | 'assigned' | 'unassigned'
  const [patientSearch, setPatientSearch] = useState('');
  const [newPat, setNewPat] = useState({
    name: '',
    email: '',
    password: '',
    diagnosis: '',
    assignedDoctorId: '',
  });
  const [isCreatingPat, setIsCreatingPat] = useState(false);
  const [reassignTargetPatient, setReassignTargetPatient] = useState(null);
  const [reassignDoctorId, setReassignDoctorId] = useState('');
  const [manageExercisesPatient, setManageExercisesPatient] = useState(null);
  const [allotmentDraft, setAllotmentDraft] = useState([]);
  const [allotmentAddVideoId, setAllotmentAddVideoId] = useState('');
  const [isSavingAllotment, setIsSavingAllotment] = useState(false);
  const [confirmDeletePatient, setConfirmDeletePatient] = useState(null);

  // Tab 3: Video Library state
  const [newVideo, setNewVideo] = useState({
    title: '',
    sourceType: 'embed',
    videoUrl: '',
    defaultSets: 3,
    defaultReps: 10,
    instructions: '',
    trackerProfile: '',
    category: 'Upper-Body Rehabilitation',
    allocatedDoctorIds: [],
  });
  const [selectedMp4File, setSelectedMp4File] = useState(null);
  const [manualEmbedPreviewOpen, setManualEmbedPreviewOpen] = useState(false);
  const [previewedManualIds, setPreviewedManualIds] = useState(() => new Set());

  // YouTube Data API v3 Clinical Search & Doctor Allocation State
  const [ytSearchQuery, setYtSearchQuery] = useState('seated shoulder abduction');
  const [ytDurationFilter, setYtDurationFilter] = useState('short'); // 'short' | 'any'
  const [ytResults, setYtResults] = useState([]);
  const [ytSearching, setYtSearching] = useState(false);
  const [ytError, setYtError] = useState('');
  const [ytResultTrackers, setYtResultTrackers] = useState({});
  const [ytAllocatedDoctorIds, setYtAllocatedDoctorIds] = useState([]); // [] => All Active Doctors
  const [ytResultDoctors, setYtResultDoctors] = useState({});
  const [previewedYoutubeIds, setPreviewedYoutubeIds] = useState(() => new Set());
  const [inlinePreviewYt, setInlinePreviewYt] = useState(null);
  const inlinePreviewRef = useRef(null);
  const [ytImportingId, setYtImportingId] = useState(null);
  const [previewVideoModal, setPreviewVideoModal] = useState(null);
  const [isSavingVideo, setIsSavingVideo] = useState(false);
  const [editingVideo, setEditingVideo] = useState(null);
  const [allocateModalForDoctor, setAllocateModalForDoctor] = useState(null);
  const [allocateModalForVideo, setAllocateModalForVideo] = useState(null);
  const [allocateDraftDoctorIds, setAllocateDraftDoctorIds] = useState([]);

  const showToast = (msg) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(''), 3500);
  };

  const onDataSyncedRef = useRef(onDataSynced);
  useEffect(() => {
    onDataSyncedRef.current = onDataSynced;
  }, [onDataSynced]);

  const applyServerOverview = useCallback(
    (data) => {
      if (!data) return;
      if (onDataSyncedRef.current) {
        onDataSyncedRef.current(data);
      } else {
        if (Array.isArray(data.doctors)) commitDoctors(data.doctors);
        if (Array.isArray(data.patients)) commitPatients(data.patients);
        if (Array.isArray(data.videos)) commitVideos(data.videos);
      }
      setSyncStatusNote('');
    },
    [commitDoctors, commitPatients, commitVideos]
  );

  const loadAdminData = useCallback(async () => {
    setIsLoading(true);
    setBannerError('');
    try {
      const data = await fetchAdminOverview();
      applyServerOverview(data);
    } catch (err) {
      if (err.status === 401 || err.message?.toLowerCase().includes('unauthorized')) {
        try {
          window.sessionStorage.removeItem(STORAGE_UNLOCK_KEY);
          window.sessionStorage.removeItem(STORAGE_PASSCODE_KEY);
        } catch {}
        setIsUnlocked(false);
        setBannerError(err.message || 'Hospital Admin passcode required.');
      } else if (isServerUnavailableError(err)) {
        // Backend/PostgreSQL offline: keep displaying & managing unified shared App data cleanly
        setSyncStatusNote('Synced with live workspace store (backend database offline)');
      } else {
        setBannerError(err.message || 'Unable to sync Hospital Admin data.');
      }
    } finally {
      setIsLoading(false);
    }
  }, [applyServerOverview]);

  useEffect(() => {
    if (!isUnlocked) return undefined;
    let isMounted = true;
    fetchAdminOverview()
      .then((data) => {
        if (!isMounted) return;
        applyServerOverview(data);
      })
      .catch((err) => {
        if (!isMounted) return;
        if (err.status === 401 || err.message?.toLowerCase().includes('unauthorized')) {
          try {
            window.sessionStorage.removeItem(STORAGE_UNLOCK_KEY);
            window.sessionStorage.removeItem(STORAGE_PASSCODE_KEY);
          } catch {}
          setIsUnlocked(false);
        } else if (isServerUnavailableError(err)) {
          setSyncStatusNote('Synced with live workspace store (backend database offline)');
        } else {
          setBannerError(err.message || 'Unable to connect to Hospital Admin backend API.');
        }
      });
    return () => {
      isMounted = false;
    };
  }, [isUnlocked, applyServerOverview]);

  useEffect(() => {
    if (!inlinePreviewYt) return undefined;
    const frameId = requestAnimationFrame(() => {
      inlinePreviewRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
    return () => cancelAnimationFrame(frameId);
  }, [inlinePreviewYt]);

  const handleUnlockSubmit = async (e) => {
    e.preventDefault();
    setPasscodeError('');
    const code = passcodeInput.trim();
    if (!code) {
      setPasscodeError('Please enter the Hospital Admin passcode.');
      return;
    }

    setIsVerifyingPasscode(true);
    try {
      await verifyAdminPasscode(code);
    } catch (err) {
      if (isServerUnavailableError(err)) {
        setPasscodeError('Unable to reach authentication server. Please verify the backend service is running.');
      } else {
        setPasscodeError(err.message || 'Invalid Hospital Admin passcode.');
      }
      setIsVerifyingPasscode(false);
      return;
    } finally {
      setIsVerifyingPasscode(false);
    }

    try {
      window.sessionStorage.setItem(STORAGE_UNLOCK_KEY, 'true');
      window.sessionStorage.setItem(STORAGE_PASSCODE_KEY, code);
    } catch {}
    setIsUnlocked(true);
    setPasscodeInput('');
  };

  const handleSignOut = () => {
    try {
      window.sessionStorage.removeItem(STORAGE_UNLOCK_KEY);
      window.sessionStorage.removeItem(STORAGE_PASSCODE_KEY);
    } catch {}
    setIsUnlocked(false);
    setPasscodeInput('');
    if (onExitToLanding) onExitToLanding();
  };

  // =========================================================================
  // PASSCODE LOCK SCREEN (Required before entering /admin)
  // =========================================================================
  if (!isUnlocked) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4 font-sans text-slate-900 relative overflow-hidden">
        <AuraBackground isFixed={true} />
        <div className="relative z-10 w-full max-w-md bg-white/90 backdrop-blur-xl rounded-3xl shadow-2xl border border-sky-900/10 p-7 sm:p-8 space-y-6 animate-scale-up">
          <div className="flex items-center justify-between">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-sky-600 to-blue-700 text-white flex items-center justify-center shadow-lg shadow-sky-600/25">
              <ShieldCheck size={24} />
            </div>
            {onExitToLanding && (
              <button
                type="button"
                onClick={onExitToLanding}
                className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <ArrowLeft size={14} />
                <span>Public Portal</span>
              </button>
            )}
          </div>

          <div>
            <span className="text-[11px] font-black uppercase tracking-wider text-sky-700">
              Restricted Clinical Operations
            </span>
            <h1 className="text-2xl font-black text-slate-900 tracking-tight mt-1">
              Hospital Admin Portal
            </h1>
            <p className="text-xs text-slate-500 mt-1">
              Enter your Hospital Administration passcode to manage clinicians, patient allotments, and the verified video library.
            </p>
          </div>

          <form onSubmit={handleUnlockSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                Admin Passcode
              </label>
              <div className="relative">
                <Lock size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="password"
                  value={passcodeInput}
                  onChange={(e) => setPasscodeInput(e.target.value)}
                  placeholder="Enter passcode"
                  autoFocus
                  className="w-full pl-10 pr-4 py-3 bg-white border border-slate-200 focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20 rounded-xl text-sm font-mono tracking-widest outline-none"
                />
              </div>
            </div>

            {passcodeError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center gap-2">
                <AlertCircle size={15} className="shrink-0" />
                <span>{passcodeError}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={isVerifyingPasscode}
              className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-sky-600 to-blue-700 hover:from-sky-500 hover:to-blue-600 text-white text-sm font-extrabold shadow-lg shadow-sky-600/25 transition-all cursor-pointer disabled:opacity-60"
            >
              {isVerifyingPasscode ? 'Verifying...' : 'Unlock Hospital Admin'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  // =========================================================================
  // HANDLERS — TAB 1: DOCTORS
  // =========================================================================
  const handleCreateDoctor = async (e) => {
    e.preventDefault();
    setBannerError('');
    setIsCreatingDoc(true);
    try {
      const cleanEmail = String(newDoc.email || '').trim().toLowerCase();
      let created;
      try {
        created = await createAdminDoctor(newDoc);
      } catch (err) {
        if (!isServerUnavailableError(err)) throw err;
        if (doctors.some((d) => (d.email || '').toLowerCase() === cleanEmail)) {
          throw new Error(`A clinician with email "${cleanEmail}" already exists.`);
        }
        created = buildLocalDoctorRecord(newDoc);
      }

      const normalizedCreated = normalizeDoctorRecord(created);
      commitDoctors([normalizedCreated, ...doctors.filter((d) => d.id !== normalizedCreated.id)]);
      setNewDoc({ name: '', email: '', password: '', specialization: '', license: '' });
      showToast(`Onboarded ${normalizedCreated.name} (Active).`);
    } catch (err) {
      setBannerError(err.message || 'Failed to add doctor.');
    } finally {
      setIsCreatingDoc(false);
    }
  };

  const handleToggleDoctorStatus = async (doc) => {
    setBannerError('');
    const nextStatus = doc.status === 'suspended' ? 'active' : 'suspended';
    try {
      let updated = null;
      try {
        updated = await updateAdminDoctor(doc.id, { status: nextStatus });
      } catch (err) {
        if (!isServerUnavailableError(err)) throw err;
      }

      commitDoctors(
        doctors.map((d) =>
          d.id === doc.id ? normalizeDoctorRecord({ ...d, ...(updated || {}), status: nextStatus }) : d
        )
      );
      showToast(`${doc.name} is now ${nextStatus}.`);
    } catch (err) {
      setBannerError(err.message || 'Failed to update doctor status.');
    }
  };

  const handleSaveDoctorEdit = async (e) => {
    e.preventDefault();
    if (!editingDoctor) return;
    setBannerError('');
    try {
      const cleanEmail = String(editingDoctor.email || '').trim().toLowerCase();
      let updated = null;
      try {
        updated = await updateAdminDoctor(editingDoctor.id, {
          name: editingDoctor.name,
          email: cleanEmail,
          specialization: editingDoctor.specialization,
          license: editingDoctor.license,
          clinic: editingDoctor.clinic,
        });
      } catch (err) {
        if (!isServerUnavailableError(err)) throw err;
        const collision = doctors.some(
          (d) => d.id !== editingDoctor.id && (d.email || '').toLowerCase() === cleanEmail
        );
        if (collision) {
          throw new Error(`Email "${cleanEmail}" is already assigned to another doctor.`);
        }
      }

      const nextDoc = normalizeDoctorRecord({
        ...editingDoctor,
        ...(updated || {}),
        email: cleanEmail,
      });
      const nextDoctors = commitDoctors(
        doctors.map((d) => (d.id === editingDoctor.id ? nextDoc : d))
      );

      // Keep assignedDoctor string on linked patients synced immediately
      commitPatients(
        patients.map((p) => {
          const { doctor } = getPatientAssignedDoctor(p, nextDoctors);
          if (p.assignedDoctorId === nextDoc.id || doctor?.id === nextDoc.id) {
            return { ...p, assignedDoctorId: nextDoc.id, assignedDoctor: nextDoc.name };
          }
          return p;
        })
      );

      setEditingDoctor(null);
      showToast('Updated clinician details.');
    } catch (err) {
      setBannerError(err.message || 'Failed to save doctor changes.');
    }
  };

  // =========================================================================
  // HANDLERS — TAB 2: PATIENTS & EXERCISE ALLOTMENT
  // =========================================================================
  const handleCreatePatient = async (e) => {
    e.preventDefault();
    setBannerError('');
    setIsCreatingPat(true);
    try {
      const cleanEmail = String(newPat.email || '').trim().toLowerCase();
      let created;
      try {
        created = await createAdminPatient(newPat);
      } catch (err) {
        if (!isServerUnavailableError(err)) throw err;
        if (patients.some((p) => (p.email || '').toLowerCase() === cleanEmail)) {
          throw new Error(`A patient with email "${cleanEmail}" already exists.`);
        }
        created = buildLocalPatientRecord(newPat, doctors);
      }

      const cleanPatient = {
        ...created,
        activeVideos: Array.isArray(created.activeVideos) ? created.activeVideos : [],
      };
      saveStoredPatientExercises(cleanPatient.id, cleanPatient.activeVideos);
      commitPatients([cleanPatient, ...patients.filter((p) => p.id !== cleanPatient.id)]);
      setNewPat({ name: '', email: '', password: '', diagnosis: '', assignedDoctorId: '' });
      showToast(`Registered ${cleanPatient.name} with 0% initial adherence & 0 prescribed exercises.`);
    } catch (err) {
      setBannerError(err.message || 'Failed to register patient.');
    } finally {
      setIsCreatingPat(false);
    }
  };

  const handleConfirmReassign = async (e) => {
    e.preventDefault();
    if (!reassignTargetPatient) return;
    setBannerError('');
    try {
      const targetDoc = reassignDoctorId
        ? doctors.find((d) => d.id === reassignDoctorId) || null
        : null;
      if (targetDoc?.status === 'suspended') {
        throw new Error('Cannot assign patient to a suspended clinician.');
      }

      let updated = null;
      try {
        updated = await updateAdminPatient(reassignTargetPatient.id, {
          assignedDoctorId: reassignDoctorId || null,
        });
      } catch (err) {
        if (!isServerUnavailableError(err)) throw err;
      }

      commitPatients(
        patients.map((p) => {
          if (p.id !== reassignTargetPatient.id) return p;
          return {
            ...p,
            ...(updated || {}),
            assignedDoctorId: updated?.assignedDoctorId !== undefined ? updated.assignedDoctorId : (targetDoc?.id || null),
            assignedDoctor: updated?.assignedDoctor !== undefined ? updated.assignedDoctor : (targetDoc?.name || null),
          };
        })
      );
      setReassignTargetPatient(null);
      showToast(`Updated attending clinician for ${reassignTargetPatient.name} (workout logs preserved).`);
    } catch (err) {
      setBannerError(err.message || 'Failed to reassign clinician.');
    }
  };

  const handleTogglePatientStatus = async (pat) => {
    setBannerError('');
    const nextStatus = pat.status === 'deactivated' ? 'active' : 'deactivated';
    try {
      let updated = null;
      try {
        updated = await updateAdminPatient(pat.id, { status: nextStatus });
      } catch (err) {
        if (!isServerUnavailableError(err)) throw err;
      }

      commitPatients(
        patients.map((p) =>
          p.id === pat.id ? { ...p, ...(updated || {}), status: nextStatus } : p
        )
      );
      showToast(`${pat.name} marked ${nextStatus}.`);
    } catch (err) {
      setBannerError(err.message || 'Failed to update patient status.');
    }
  };

  const openManageExercises = (pat) => {
    const unique = buildPatientAllotmentDraft(pat, videos);
    setAllotmentDraft(unique);
    const seen = new Set(unique.map((item) => item.videoId));
    const activeVids = videos.filter((v) => v.isActive !== false);
    const firstAvailable = activeVids.find((v) => !seen.has(v.id));
    setAllotmentAddVideoId(firstAvailable?.id || '');
    setManageExercisesPatient(pat);
  };

  const handleAddToAllotment = () => {
    if (!allotmentAddVideoId) return;
    if (allotmentDraft.some((item) => item.videoId === allotmentAddVideoId)) {
      return;
    }
    const lib = videos.find((v) => v.id === allotmentAddVideoId);
    if (!lib) return;
    const nextDraft = [
      ...allotmentDraft,
      {
        videoId: lib.id,
        exerciseId: lib.trackerProfile,
        title: lib.title,
        sets: Number(lib.defaultSets) || 3,
        reps: Number(lib.defaultReps) || 10,
        notes: lib.instructions || '',
        trackerProfile: lib.trackerProfile,
      },
    ];
    setAllotmentDraft(nextDraft);
    const usedIds = new Set(nextDraft.map((d) => d.videoId));
    const nextAvail = videos.find((v) => v.isActive !== false && !usedIds.has(v.id));
    setAllotmentAddVideoId(nextAvail?.id || '');
  };

  const handleMoveAllotmentStep = (idx, dir) => {
    const target = dir === 'up' ? idx - 1 : idx + 1;
    if (target < 0 || target >= allotmentDraft.length) return;
    setAllotmentDraft((prev) => {
      const next = [...prev];
      const temp = next[idx];
      next[idx] = next[target];
      next[target] = temp;
      return next;
    });
  };

  const handleSaveAllotment = async () => {
    if (!manageExercisesPatient) return;
    setBannerError('');
    setIsSavingAllotment(true);
    try {
      const nextLocalVideos = applyAllotmentToPatient(manageExercisesPatient, allotmentDraft, videos);
      let serverUpdated = null;
      try {
        serverUpdated = await allotPatientExercises(manageExercisesPatient.id, allotmentDraft);
      } catch (err) {
        if (!isServerUnavailableError(err)) throw err;
      }

      const finalVideos = serverUpdated?.activeVideos || nextLocalVideos;
      saveStoredPatientExercises(manageExercisesPatient.id, finalVideos);
      commitPatients(
        patients.map((p) => {
          if (p.id !== manageExercisesPatient.id) return p;
          return {
            ...p,
            ...(serverUpdated || {}),
            activeVideos: finalVideos,
          };
        })
      );

      showToast(`Saved ${finalVideos.length} allotted exercise(s) for ${manageExercisesPatient.name}.`);
      setManageExercisesPatient(null);
    } catch (err) {
      setBannerError(err.message || 'Failed to save exercise allotment.');
    } finally {
      setIsSavingAllotment(false);
    }
  };

  const handleDeletePatientConfirm = async () => {
    if (!confirmDeletePatient) return;
    setBannerError('');
    const targetId = confirmDeletePatient.id;
    const targetName = confirmDeletePatient.name;
    try {
      try {
        await deleteAdminPatient(targetId);
      } catch (err) {
        if (!isServerUnavailableError(err)) throw err;
      }

      saveStoredPatientExercises(targetId, []);
      saveStoredWorkoutLogs(targetId, []);
      commitPatients(patients.filter((p) => p.id !== targetId));
      showToast(`Deleted patient "${targetName}".`);
      setConfirmDeletePatient(null);
    } catch (err) {
      setBannerError(err.message || 'Failed to delete patient.');
    }
  };

  // =========================================================================
  // HANDLERS — TAB 3: HOSPITAL VIDEO LIBRARY
  // =========================================================================
  const handleCreateVideo = async (e) => {
    e.preventDefault();
    setBannerError('');
    setIsSavingVideo(true);
    try {
      if (!newVideo.trackerProfile || !TRACKER_PROFILE_OPTIONS.some((t) => t.id === newVideo.trackerProfile)) {
        throw new Error('Please assign one of the 4 verified webcam rep-counting modes before publishing.');
      }
      if (isGymOrLegacyVideo({ title: newVideo.title, videoUrl: newVideo.videoUrl }) || YOUTUBE_BLOCKED_TERMS.test(`${newVideo.title} ${newVideo.instructions}`)) {
        throw new Error('Only clinical physical therapy videos (non-gym) for the 4 verified upper-body movements may be added.');
      }
      let resolvedUrl = newVideo.videoUrl.trim();
      let sourceType = newVideo.sourceType;
      let resolvedThumb = '';
      if (sourceType !== 'mp4' && !resolvedUrl.startsWith('/uploads/')) {
        resolvedUrl = resolveYouTubeEmbedUrl({ videoUrl: resolvedUrl }) || resolvedUrl;
        const manualYtId = extractYouTubeId(resolvedUrl);
        if (manualYtId) {
          if (!previewedManualIds.has(manualYtId)) {
            throw new Error('Please preview this YouTube clip inline before publishing to /doctor so only single-person upper-body exercises are added.');
          }
          resolvedThumb = `https://img.youtube.com/vi/${manualYtId}/hqdefault.jpg`;
        }
      }

      if (newVideo.sourceType === 'mp4') {
        if (!selectedMp4File) {
          throw new Error('Please choose an MP4 video file to upload.');
        }
        try {
          const uploaded = await uploadAdminVideoFile(selectedMp4File);
          resolvedUrl = uploaded.videoUrl;
          sourceType = 'mp4';
        } catch (err) {
          if (isServerUnavailableError(err)) {
            throw new Error('MP4 file upload requires the backend server; please use an Embed URL while backend database is offline.');
          }
          throw err;
        }
      }

      let created = null;
      const allocatedIds = Array.isArray(newVideo.allocatedDoctorIds) ? newVideo.allocatedDoctorIds : [];
      try {
        created = await createAdminVideo({
          ...newVideo,
          detectorKey: newVideo.trackerProfile,
          videoUrl: resolvedUrl,
          ...(resolvedThumb ? { thumbnail: resolvedThumb } : {}),
          sourceType,
          allocatedDoctorIds: allocatedIds,
          isAdminApproved: true,
        });
      } catch (err) {
        if (!isServerUnavailableError(err)) throw err;
        created = buildLocalLibraryVideoRecord({
          ...newVideo,
          videoUrl: resolvedUrl,
          ...(resolvedThumb ? { thumbnail: resolvedThumb } : {}),
          sourceType,
          allocatedDoctorIds: allocatedIds,
        });
      }

      const normalized = normalizeVideoLibraryEntry({
        ...created,
        detectorKey: newVideo.trackerProfile,
        allocatedDoctorIds: allocatedIds,
        isAdminApproved: true,
        tier: 'admin_approved',
      });
      commitVideos(ensureVerifiedVideoLibrary([...videos.filter((v) => v.id !== normalized.id), normalized]), true);

      setNewVideo({
        title: '',
        sourceType: 'embed',
        videoUrl: '',
        defaultSets: 3,
        defaultReps: 10,
        instructions: '',
        trackerProfile: '',
        category: 'Upper-Body Rehabilitation',
        allocatedDoctorIds: [],
      });
      setSelectedMp4File(null);
      setManualEmbedPreviewOpen(false);
      showToast(`Published "${normalized.title}" (${normalized.trackerProfile}) to Clinical Library.`);
    } catch (err) {
      setBannerError(err.message || 'Failed to add video.');
    } finally {
      setIsSavingVideo(false);
    }
  };

  const handleSearchYouTube = async (e, overrideQuery) => {
    if (e?.preventDefault) e.preventDefault();
    const rawTerm = overrideQuery !== undefined ? overrideQuery : ytSearchQuery;
    if (overrideQuery !== undefined) {
      setYtSearchQuery(overrideQuery);
    }
    setYtError('');

    if (!ENV_YOUTUBE_API_KEY) {
      setYtError('No YouTube Data API v3 key configured. Add VITE_YOUTUBE_API_KEY in .env and restart the dev server.');
      return;
    }

    const clinicalQuery = buildClinicalYouTubeQuery(rawTerm);
    setYtSearching(true);
    try {
      const durationParam = ytDurationFilter === 'short' ? '&videoDuration=short' : '';
      const endpoint = `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&videoEmbeddable=true${durationParam}&safeSearch=strict&maxResults=12&q=${encodeURIComponent(
        clinicalQuery
      )}&key=${encodeURIComponent(ENV_YOUTUBE_API_KEY)}`;
      const resp = await fetch(endpoint);
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        const apiMessage = data?.error?.message || `YouTube API request failed (HTTP ${resp.status}).`;
        throw new Error(apiMessage);
      }

      const cleanItems = (Array.isArray(data.items) ? data.items : [])
        .map((item) => {
          const ytId = item?.id?.videoId;
          const title = item?.snippet?.title || '';
          const channelTitle = item?.snippet?.channelTitle || '';
          const thumb = ytId ? `https://img.youtube.com/vi/${ytId}/hqdefault.jpg` : '';
          if (!ytId || !title) return null;
          if (YOUTUBE_BLOCKED_TERMS.test(`${title} ${channelTitle}`)) return null;
          if (isGymOrLegacyVideo({ title, youtubeId: ytId, videoUrl: `https://www.youtube.com/embed/${ytId}` })) {
            return null;
          }
          return {
            youtubeId: ytId,
            title: title
              .replace(/&amp;/g, '&')
              .replace(/&quot;/g, '"')
              .replace(/&#39;/g, "'"),
            channelTitle,
            thumbnail: thumb,
            videoUrl: `https://www.youtube.com/embed/${ytId}`,
          };
        })
        .filter(Boolean);

      setYtResults(cleanItems);
      setYtResultTrackers((prev) => {
        const next = { ...prev };
        for (const item of cleanItems) {
          if (!next[item.youtubeId]) {
            const suggested = inferBestDetectorKeyFromTitle(item.title);
            if (suggested) next[item.youtubeId] = suggested;
          }
        }
        return next;
      });
      if (cleanItems.length === 0) {
        setYtError('No clinical physical therapy videos matched after filtering gym/bodybuilding keywords. Try a more specific rehab term.');
      }
    } catch (err) {
      setYtError(err.message || 'Unable to query YouTube Data API v3.');
    } finally {
      setYtSearching(false);
    }
  };

  const handleOpenInlineYouTubePreview = (ytItem) => {
    if (!ytItem?.youtubeId) return;
    setPreviewedYoutubeIds((prev) => new Set([...prev, ytItem.youtubeId]));
    setInlinePreviewYt(ytItem);
  };

  const handleClearYouTubeSearch = () => {
    setYtSearchQuery('');
    setYtResults([]);
    setInlinePreviewYt(null);
    setYtError('');
    setYtResultTrackers({});
    setYtResultDoctors({});
  };

  const handleImportYouTubeResult = async (ytItem) => {
    const chosenTracker = ytResultTrackers[ytItem.youtubeId];
    if (!previewedYoutubeIds.has(ytItem.youtubeId)) {
      setBannerError(`Please preview "${ytItem.title}" in the inline player before allocating to Doctor Portal.`);
      return;
    }
    if (!chosenTracker || !TRACKER_PROFILE_OPTIONS.some((t) => t.id === chosenTracker)) {
      setBannerError(`Please select one of the 4 verified detectorKey modes for "${ytItem.title}" before allocating.`);
      return;
    }

    const opt = TRACKER_PROFILE_OPTIONS.find((t) => t.id === chosenTracker);
    const chosenDoctors =
      ytResultDoctors[ytItem.youtubeId] !== undefined
        ? ytResultDoctors[ytItem.youtubeId]
        : ytAllocatedDoctorIds;
    const normalizedDoctors = Array.isArray(chosenDoctors)
      ? [...new Set(chosenDoctors.map((id) => String(id).trim()).filter(Boolean))]
      : [];

    setBannerError('');
    setYtImportingId(ytItem.youtubeId);

    try {
      const createPayload = {
        title: ytItem.title,
        videoUrl: ytItem.videoUrl,
        thumbnail: ytItem.youtubeId
          ? `https://img.youtube.com/vi/${ytItem.youtubeId}/hqdefault.jpg`
          : ytItem.thumbnail,
        duration: '2:00',
        sourceType: 'embed',
        detectorKey: chosenTracker,
        trackerProfile: chosenTracker,
        trackingMode: chosenTracker,
        exerciseKey: chosenTracker,
        defaultSets: opt?.defaultSets || 3,
        defaultReps: opt?.defaultReps || 10,
        instructions: VERIFIED_EXERCISES.find((ex) => ex.id === chosenTracker)?.instructions || '',
        category: 'Admin-Approved Rehabilitation',
        allocatedDoctorIds: normalizedDoctors,
        isAdminApproved: true,
        isActive: true,
      };
      let created = null;
      try {
        created = await createAdminVideo(createPayload);
      } catch (err) {
        if (!isServerUnavailableError(err)) throw err;
        created = buildLocalLibraryVideoRecord({ ...createPayload, youtubeId: ytItem.youtubeId });
      }
      const normalized = normalizeVideoLibraryEntry({
        ...created,
        isAdminApproved: true,
        tier: 'admin_approved',
        detectorKey: chosenTracker,
        allocatedDoctorIds: normalizedDoctors,
      });
      commitVideos(ensureVerifiedVideoLibrary([...videos.filter((v) => v.id !== normalized.id), normalized]), true);
      const docSummary =
        normalizedDoctors.length === 0
          ? 'All Active Doctors'
          : doctors
              .filter((d) => normalizedDoctors.includes(d.id))
              .map((d) => d.shortName || d.name)
              .join(', ');
      showToast(`Allocated "${normalized.title}" (${opt?.shortTitle || chosenTracker}) to ${docSummary}.`);
    } catch (err) {
      setBannerError(err.message || 'Failed to allocate clinical YouTube video.');
    } finally {
      setYtImportingId(null);
    }
  };

  const handleReorderVideo = async (index, direction) => {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= videos.length) return;
    if (videos[index]?.isProtectedDefault || videos[targetIndex]?.isProtectedDefault) return;
    const reordered = [...videos];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(targetIndex, 0, moved);

    commitVideos(ensureVerifiedVideoLibrary(reordered), true);
    try {
      await reorderAdminVideos(reordered.map((v) => v.id));
      showToast(`Updated Doctor Portal display order for "${moved.title}".`);
    } catch (err) {
      if (!isServerUnavailableError(err)) {
        setBannerError(err.message || 'Failed to save catalog order.');
      }
    }
  };

  const handleToggleVideoActive = async (vid) => {
    if (vid?.isProtectedDefault || PROTECTED_DEFAULT_EXERCISE_IDS.has(vid?.id)) {
      setBannerError(`"${vid.title}" is part of the permanent clinical baseline and cannot be disabled.`);
      return;
    }
    setBannerError('');
    const nextActive = vid.isActive === false;
    try {
      let updated = null;
      try {
        updated = await updateAdminVideo(vid.id, { isActive: nextActive });
      } catch (err) {
        if (!isServerUnavailableError(err)) throw err;
      }

      commitVideos(
        ensureVerifiedVideoLibrary(
          videos.map((v) =>
            v.id === vid.id ? normalizeVideoLibraryEntry({ ...v, ...(updated || {}), isActive: nextActive }) : v
          )
        ),
        true
      );
      showToast(`"${vid.title}" is now ${nextActive ? 'Active' : 'Inactive'} for Doctor Portal.`);
    } catch (err) {
      setBannerError(err.message || 'Failed to update video status.');
    }
  };

  const handleSaveVideoEdit = async (e) => {
    e.preventDefault();
    if (!editingVideo) return;
    setBannerError('');
    try {
      if (isGymOrLegacyVideo({ title: editingVideo.title, videoUrl: editingVideo.videoUrl }) || YOUTUBE_BLOCKED_TERMS.test(`${editingVideo.title} ${editingVideo.instructions || ''}`)) {
        throw new Error('Only clinical physical therapy videos (non-gym) for the 4 verified upper-body movements may be saved.');
      }
      const rawUrl = String(editingVideo.videoUrl || '').trim();
      const resolvedUrl = rawUrl.startsWith('/uploads/')
        ? rawUrl
        : resolveYouTubeEmbedUrl({ videoUrl: rawUrl }) || rawUrl;
      const ytMatch = resolvedUrl.match(/(?:embed\/|[?&]v=|youtu\.be\/)([a-zA-Z0-9_-]{6,})/);
      const derivedThumb = ytMatch?.[1]
        ? `https://img.youtube.com/vi/${ytMatch[1]}/hqdefault.jpg`
        : editingVideo.thumbnail;

      const payload = {
        title: editingVideo.title,
        defaultSets: Number(editingVideo.defaultSets) || 3,
        defaultReps: Number(editingVideo.defaultReps) || 10,
        instructions: editingVideo.instructions,
        detectorKey: editingVideo.trackerProfile,
        trackerProfile: editingVideo.trackerProfile,
        allocatedDoctorIds: Array.isArray(editingVideo.allocatedDoctorIds)
          ? editingVideo.allocatedDoctorIds
          : [],
        videoUrl: resolvedUrl,
        thumbnail: derivedThumb,
      };
      let updated = null;
      try {
        updated = await updateAdminVideo(editingVideo.id, payload);
      } catch (err) {
        if (!isServerUnavailableError(err)) throw err;
      }

      const normalized = normalizeVideoLibraryEntry({
        ...editingVideo,
        ...payload,
        ...(updated || {}),
      });
      commitVideos(
        ensureVerifiedVideoLibrary(videos.map((v) => (v.id === editingVideo.id ? normalized : v))),
        true
      );
      setEditingVideo(null);
      showToast('Updated video library entry.');
    } catch (err) {
      setBannerError(err.message || 'Failed to update video.');
    }
  };

  const handleDeleteVideo = async (vid) => {
    if (vid?.isProtectedDefault || PROTECTED_DEFAULT_EXERCISE_IDS.has(vid?.id)) {
      setBannerError(`"${vid.title}" is part of the permanent clinical baseline and cannot be deleted.`);
      return;
    }
    if (!window.confirm(`Remove custom-approved video "${vid.title}" from Doctor Portal Catalog?`)) return;
    setBannerError('');
    try {
      try {
        await deleteAdminVideo(vid.id);
      } catch (err) {
        if (!isServerUnavailableError(err)) throw err;
      }

      commitVideos(ensureVerifiedVideoLibrary(videos.filter((v) => v.id !== vid.id)), true);
      showToast(`Removed "${vid.title}" from Admin-approved catalog.`);
    } catch (err) {
      setBannerError(err.message || 'Failed to delete video.');
    }
  };

  const handleUpdateVideoDoctorAllocation = async (vid, nextDoctorIds = []) => {
    if (!vid || vid.isProtectedDefault || PROTECTED_DEFAULT_EXERCISE_IDS.has(vid.id)) return;
    setBannerError('');
    const activeIds = activeDoctorsList.map((d) => d.id);
    const cleaned = [...new Set((Array.isArray(nextDoctorIds) ? nextDoctorIds : []).map(String).filter(Boolean))];
    // If every active doctor is selected, store [] ("All Active Doctors")
    const finalAlloc =
      activeIds.length > 0 && cleaned.length >= activeIds.length && activeIds.every((id) => cleaned.includes(id))
        ? []
        : cleaned;

    try {
      let updated = null;
      try {
        updated = await updateAdminVideo(vid.id, { allocatedDoctorIds: finalAlloc });
      } catch (err) {
        if (!isServerUnavailableError(err)) throw err;
      }

      commitVideos(
        ensureVerifiedVideoLibrary(
          videos.map((v) =>
            v.id === vid.id
              ? normalizeVideoLibraryEntry({ ...v, ...(updated || {}), allocatedDoctorIds: finalAlloc })
              : v
          )
        ),
        true
      );
      const label =
        finalAlloc.length === 0
          ? 'All Active Doctors'
          : doctors
              .filter((d) => finalAlloc.includes(d.id))
              .map((d) => d.shortName || d.name)
              .join(', ');
      showToast(`Updated doctor allocation for "${vid.title}" → ${label}.`);
    } catch (err) {
      setBannerError(err.message || 'Failed to update doctor video allocation.');
    }
  };

  const handleToggleVideoForDoctor = async (vid, doctorId) => {
    if (!vid || !doctorId || vid.isProtectedDefault || PROTECTED_DEFAULT_EXERCISE_IDS.has(vid.id)) return;
    const activeIds = activeDoctorsList.map((d) => d.id);
    const currentAlloc = Array.isArray(vid.allocatedDoctorIds) ? vid.allocatedDoctorIds : [];
    const effectiveList = currentAlloc.length === 0 ? activeIds : currentAlloc;
    const isCurrentlyAllocated = effectiveList.includes(doctorId);
    const nextList = isCurrentlyAllocated
      ? effectiveList.filter((id) => id !== doctorId)
      : [...effectiveList, doctorId];
    await handleUpdateVideoDoctorAllocation(vid, nextList);
  };

  const activeDoctorsList = doctors.filter((d) => d.status !== 'suspended');

  const filteredDoctors = doctors.filter((doc) => {
    const q = docSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      doc.name?.toLowerCase().includes(q) ||
      doc.email?.toLowerCase().includes(q) ||
      doc.specialization?.toLowerCase().includes(q) ||
      doc.license?.toLowerCase().includes(q)
    );
  });

  const filteredPatients = patients.filter((p) => {
    const { doctor, assignedDoctor, assignedDoctorId } = getPatientAssignedDoctor(p, doctors);
    const hasDoctor = Boolean(doctor || assignedDoctorId || (assignedDoctor || '').trim());
    if (patientFilter === 'assigned' && !hasDoctor) return false;
    if (patientFilter === 'unassigned' && hasDoctor) return false;

    const q = patientSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      p.name?.toLowerCase().includes(q) ||
      p.email?.toLowerCase().includes(q) ||
      p.condition?.toLowerCase().includes(q) ||
      (doctor?.name || assignedDoctor || '').toLowerCase().includes(q)
    );
  });

  const availableToAddInAllotment = videos.filter(
    (v) => v.isActive !== false && !allotmentDraft.some((item) => item.videoId === v.id)
  );

  return (
    <div className="min-h-screen flex flex-col font-sans text-slate-900 relative overflow-x-hidden">
      <AuraBackground isFixed={true} />

      {/* Top Navigation Header */}
      <header className="sticky top-0 z-30 bg-white/85 backdrop-blur-xl border-b border-sky-900/10 px-4 sm:px-8 py-3.5 shadow-sm">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-sky-600 to-blue-700 text-white flex items-center justify-center shadow-md shadow-sky-600/20">
              <ShieldCheck size={19} />
            </div>
            <div>
              <h1 className="text-base sm:text-lg font-black text-slate-900 tracking-tight leading-tight">
                VirtuHeal Hospital Admin
              </h1>
              <p className="text-[11px] text-slate-500 font-medium">
                Clinicians, Patient Allotment &amp; Verified Exercise Library
              </p>
            </div>
          </div>

          {/* Strictly 3 Working Tabs */}
          <nav className="flex items-center gap-1 bg-slate-100 p-1 rounded-2xl border border-slate-200/80">
            <button
              type="button"
              onClick={() => setActiveTab('doctors')}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                activeTab === 'doctors'
                  ? 'bg-white text-sky-700 shadow-sm border border-sky-200/70'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Stethoscope size={14} />
              <span>Doctors</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('patients')}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                activeTab === 'patients'
                  ? 'bg-white text-sky-700 shadow-sm border border-sky-200/70'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Users size={14} />
              <span>Patients &amp; Allotment</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('library')}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                activeTab === 'library'
                  ? 'bg-white text-sky-700 shadow-sm border border-sky-200/70'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Film size={14} />
              <span>Clinical Video &amp; YouTube Manager</span>
            </button>
          </nav>

          <div className="flex items-center gap-2">
            {onExitToLanding && (
              <button
                type="button"
                onClick={onExitToLanding}
                className="px-3 py-2 rounded-xl bg-white hover:bg-slate-50 text-slate-600 border border-slate-200 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                title="Back to Public Landing Portal"
              >
                <ArrowLeft size={14} />
                <span className="hidden sm:inline">Portal Home</span>
              </button>
            )}

            <button
              type="button"
              onClick={loadAdminData}
              disabled={isLoading}
              className="p-2 rounded-xl bg-white hover:bg-slate-50 text-slate-600 border border-slate-200 transition-colors cursor-pointer"
              title="Refresh Real-Time Data"
            >
              <RefreshCw size={15} className={isLoading ? 'animate-spin' : ''} />
            </button>

            <button
              type="button"
              onClick={handleSignOut}
              className="px-3.5 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <LogOut size={14} />
              <span>Sign Out / Lock</span>
            </button>
          </div>
        </div>
      </header>

      {/* Toast Feedback */}
      {toastMsg && (
        <div className="fixed bottom-6 right-6 z-50 bg-slate-900 text-white text-xs font-bold px-4 py-3 rounded-2xl shadow-2xl border border-slate-700 flex items-center gap-2 animate-slide-up">
          <CheckCircle2 size={15} className="text-sky-400" />
          <span>{toastMsg}</span>
        </div>
      )}

      <main className="relative z-10 max-w-7xl w-full mx-auto px-4 sm:px-8 py-6 space-y-6">
        {bannerError && (
          <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <AlertCircle size={16} className="shrink-0" />
              <span>{bannerError}</span>
            </div>
            <button type="button" onClick={() => setBannerError('')} className="p-1 hover:bg-rose-100 rounded-lg cursor-pointer">
              <X size={14} />
            </button>
          </div>
        )}

        {syncStatusNote && !bannerError && (
          <div className="px-4 py-2.5 rounded-2xl bg-sky-50/90 border border-sky-200 text-sky-800 text-xs font-semibold flex items-center justify-between gap-3">
            <span>{syncStatusNote}</span>
            <button type="button" onClick={loadAdminData} className="underline font-bold cursor-pointer">
              Retry DB Sync
            </button>
          </div>
        )}

        {/* Real-Time Top KPI Bar (Computed Directly from Live Unified Records) */}
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="glass-panel rounded-2xl p-5 bg-white/85 border border-sky-900/10 shadow-sm flex items-center justify-between">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Total Doctors
              </p>
              <div className="flex items-baseline gap-2 mt-1">
                <span className="text-2xl font-black text-slate-900">{kpis.totalDoctors}</span>
                <span className="text-xs font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                  {kpis.activeDoctors} Active
                </span>
              </div>
            </div>
            <div className="w-11 h-11 rounded-2xl bg-sky-50 text-sky-700 border border-sky-200 flex items-center justify-center">
              <Stethoscope size={20} />
            </div>
          </div>

          <div className="glass-panel rounded-2xl p-5 bg-white/85 border border-sky-900/10 shadow-sm flex items-center justify-between">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Total Patients
              </p>
              <div className="flex items-baseline gap-2 mt-1">
                <span className="text-2xl font-black text-slate-900">{kpis.totalPatients}</span>
                <span className="text-xs font-semibold text-slate-500">
                  {Math.max(0, kpis.totalPatients - kpis.unassignedPatients)} assigned
                </span>
              </div>
            </div>
            <div className="w-11 h-11 rounded-2xl bg-blue-50 text-blue-700 border border-blue-200 flex items-center justify-center">
              <Users size={20} />
            </div>
          </div>

          <div className="glass-panel rounded-2xl p-5 bg-white/85 border border-sky-900/10 shadow-sm flex items-center justify-between">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Unassigned Patients
              </p>
              <div className="flex items-baseline gap-2 mt-1">
                <span className="text-2xl font-black text-slate-900">{kpis.unassignedPatients}</span>
                <span
                  className={`text-xs font-semibold px-2 py-0.5 rounded-full border ${
                    kpis.unassignedPatients > 0
                      ? 'text-amber-700 bg-amber-50 border-amber-200'
                      : 'text-emerald-700 bg-emerald-50 border-emerald-200'
                  }`}
                >
                  {kpis.unassignedPatients > 0 ? 'Needs triage' : 'All assigned'}
                </span>
              </div>
            </div>
            <div className="w-11 h-11 rounded-2xl bg-amber-50 text-amber-700 border border-amber-200 flex items-center justify-center">
              <UserPlus size={20} />
            </div>
          </div>

          <div className="glass-panel rounded-2xl p-5 bg-white/85 border border-sky-900/10 shadow-sm flex items-center justify-between">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Active Library Videos
              </p>
              <div className="flex items-baseline gap-2 mt-1">
                <span className="text-2xl font-black text-slate-900">{kpis.activeLibraryVideos}</span>
                <span className="text-xs font-semibold text-slate-500">
                  of {videos.length} verified
                </span>
              </div>
            </div>
            <div className="w-11 h-11 rounded-2xl bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center justify-center">
              <Film size={20} />
            </div>
          </div>
        </section>

        {/* ================================================================= */}
        {/* TAB 1 — DOCTORS (Real Onboarding & Access Control)                */}
        {/* ================================================================= */}
        {activeTab === 'doctors' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Add New Doctor Form */}
            <form
              onSubmit={handleCreateDoctor}
              className="lg:col-span-4 bg-white/90 rounded-2xl border border-sky-900/10 shadow-sm p-5 space-y-4"
            >
              <div className="flex items-center gap-2 pb-3 border-b border-slate-100">
                <UserPlus size={18} className="text-sky-600" />
                <h2 className="text-sm font-black text-slate-900">Add New Doctor</h2>
              </div>

              <div className="space-y-3 text-xs">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Full Name</label>
                  <input
                    type="text"
                    required
                    value={newDoc.name}
                    onChange={(e) => setNewDoc((p) => ({ ...p, name: e.target.value }))}
                    placeholder="e.g. Dr. Ananya Rao, PT"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:border-sky-500 outline-none bg-white"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Email</label>
                  <input
                    type="email"
                    required
                    value={newDoc.email}
                    onChange={(e) => setNewDoc((p) => ({ ...p, email: e.target.value }))}
                    placeholder="doctor@virtuheal.med"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:border-sky-500 outline-none bg-white"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Temporary Password</label>
                  <input
                    type="password"
                    required
                    value={newDoc.password}
                    onChange={(e) => setNewDoc((p) => ({ ...p, password: e.target.value }))}
                    placeholder="Temporary clinician password"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:border-sky-500 outline-none bg-white"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Specialization</label>
                  <input
                    type="text"
                    required
                    value={newDoc.specialization}
                    onChange={(e) => setNewDoc((p) => ({ ...p, specialization: e.target.value }))}
                    placeholder="e.g. Upper-Body Orthopedic Rehab"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:border-sky-500 outline-none bg-white"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Medical License ID</label>
                  <input
                    type="text"
                    required
                    value={newDoc.license}
                    onChange={(e) => setNewDoc((p) => ({ ...p, license: e.target.value }))}
                    placeholder="e.g. NY-PT-908112"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:border-sky-500 outline-none bg-white font-mono"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={isCreatingDoc}
                className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-sky-600 to-blue-700 hover:from-sky-500 hover:to-blue-600 text-white text-xs font-extrabold shadow-md cursor-pointer disabled:opacity-60"
              >
                {isCreatingDoc ? 'Onboarding...' : 'Onboard Doctor'}
              </button>
            </form>

            {/* Doctor Directory Table */}
            <div className="lg:col-span-8 bg-white/90 rounded-2xl border border-sky-900/10 shadow-sm overflow-hidden">
              <div className="p-4 sm:p-5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <h2 className="text-sm font-black text-slate-900">
                  Doctor Directory ({filteredDoctors.length})
                </h2>
                <div className="relative w-full sm:w-64">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={docSearch}
                    onChange={(e) => setDocSearch(e.target.value)}
                    placeholder="Search name, email, license..."
                    className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 text-xs focus:border-sky-500 outline-none"
                  />
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500 font-bold uppercase tracking-wider border-b border-slate-200/70">
                    <tr>
                      <th className="px-4 py-3">Clinician</th>
                      <th className="px-4 py-3">Specialization &amp; License</th>
                      <th className="px-4 py-3 text-center">Patients</th>
                      <th className="px-4 py-3 text-center">Videos</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredDoctors.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                          No matching clinicians found.
                        </td>
                      </tr>
                    ) : (
                      filteredDoctors.map((doc) => {
                        const assignedCount = countAssignedPatientsForDoctor(patients, doc, doctors);
                        const allocatedVideoCount = countVideosAllocatedToDoctor(videos, doc.id);
                        return (
                          <tr key={doc.id} className="hover:bg-slate-50/70">
                            <td className="px-4 py-3.5">
                              <div className="font-bold text-slate-900">{doc.name}</div>
                              <div className="text-[11px] text-slate-500">
                                {doc.title ? `${doc.title} • ` : ''}
                                {doc.email}
                              </div>
                            </td>
                            <td className="px-4 py-3.5">
                              <div className="text-slate-700 font-semibold">{doc.specialization}</div>
                              <div className="text-[11px] font-mono text-slate-400">{doc.license}</div>
                            </td>
                            <td className="px-4 py-3.5 text-center font-black text-slate-800">
                              {assignedCount}
                            </td>
                            <td className="px-4 py-3.5 text-center">
                              <span className="inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-50 text-sky-800 border border-sky-200">
                                {allocatedVideoCount} active
                              </span>
                            </td>
                            <td className="px-4 py-3.5">
                              <span
                                className={`inline-flex px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                                  doc.status === 'suspended'
                                    ? 'bg-rose-50 text-rose-700 border border-rose-200'
                                    : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                }`}
                              >
                                {doc.status}
                              </span>
                            </td>
                            <td className="px-4 py-3.5 text-right space-x-1.5 whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => setAllocateModalForDoctor(doc)}
                                className="px-2.5 py-1 rounded-lg bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200 font-bold cursor-pointer"
                                title="Allocate YouTube & library videos to this doctor"
                              >
                                Allocate Videos
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingDoctor({ ...doc })}
                                className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold cursor-pointer"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => handleToggleDoctorStatus(doc)}
                                className={`px-2.5 py-1 rounded-lg font-bold cursor-pointer ${
                                  doc.status === 'suspended'
                                    ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                                    : 'bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200'
                                }`}
                              >
                                {doc.status === 'suspended' ? 'Activate' : 'Suspend'}
                              </button>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* ================================================================= */}
        {/* TAB 2 — PATIENTS & EXERCISE ALLOTMENT                             */}
        {/* ================================================================= */}
        {activeTab === 'patients' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Register New Patient Form */}
            <form
              onSubmit={handleCreatePatient}
              className="lg:col-span-4 bg-white/90 rounded-2xl border border-sky-900/10 shadow-sm p-5 space-y-4"
            >
              <div className="flex items-center gap-2 pb-3 border-b border-slate-100">
                <UserPlus size={18} className="text-sky-600" />
                <h2 className="text-sm font-black text-slate-900">Register New Patient</h2>
              </div>

              <div className="space-y-3 text-xs">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Full Name</label>
                  <input
                    type="text"
                    required
                    value={newPat.name}
                    onChange={(e) => setNewPat((p) => ({ ...p, name: e.target.value }))}
                    placeholder="e.g. Shiva Shakti"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:border-sky-500 outline-none bg-white"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Email</label>
                  <input
                    type="email"
                    required
                    value={newPat.email}
                    onChange={(e) => setNewPat((p) => ({ ...p, email: e.target.value }))}
                    placeholder="patient@example.com"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:border-sky-500 outline-none bg-white"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Temporary Password</label>
                  <input
                    type="password"
                    required
                    value={newPat.password}
                    onChange={(e) => setNewPat((p) => ({ ...p, password: e.target.value }))}
                    placeholder="Temporary patient password"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:border-sky-500 outline-none bg-white"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Diagnosis Note</label>
                  <textarea
                    rows={2}
                    required
                    value={newPat.diagnosis}
                    onChange={(e) => setNewPat((p) => ({ ...p, diagnosis: e.target.value }))}
                    placeholder="e.g. Rotator Cuff Upper-Body Rehab"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:border-sky-500 outline-none bg-white resize-none"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Assigned Doctor</label>
                  <select
                    value={newPat.assignedDoctorId}
                    onChange={(e) => setNewPat((p) => ({ ...p, assignedDoctorId: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:border-sky-500 outline-none bg-white"
                  >
                    <option value="">Unassigned (Assign later)</option>
                    {activeDoctorsList.map((doc) => (
                      <option key={doc.id} value={doc.id}>
                        {doc.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <button
                type="submit"
                disabled={isCreatingPat}
                className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-sky-600 to-blue-700 hover:from-sky-500 hover:to-blue-600 text-white text-xs font-extrabold shadow-md cursor-pointer disabled:opacity-60"
              >
                {isCreatingPat ? 'Registering...' : 'Register Patient'}
              </button>
            </form>

            {/* Master Patient Table */}
            <div className="lg:col-span-8 bg-white/90 rounded-2xl border border-sky-900/10 shadow-sm overflow-hidden">
              <div className="p-4 sm:p-5 border-b border-slate-100 flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="flex items-center gap-1.5 flex-wrap">
                  {['all', 'assigned', 'unassigned'].map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setPatientFilter(mode)}
                      className={`px-3 py-1 rounded-xl text-xs font-bold capitalize cursor-pointer border ${
                        patientFilter === mode
                          ? 'bg-sky-600 text-white border-sky-600'
                          : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {mode}
                    </button>
                  ))}
                </div>

                <div className="relative w-full md:w-64">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={patientSearch}
                    onChange={(e) => setPatientSearch(e.target.value)}
                    placeholder="Search patient or doctor..."
                    className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 text-xs focus:border-sky-500 outline-none"
                  />
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500 font-bold uppercase tracking-wider border-b border-slate-200/70">
                    <tr>
                      <th className="px-4 py-3">Patient</th>
                      <th className="px-4 py-3">Assigned Doctor</th>
                      <th className="px-4 py-3 text-center">Exercises / Sessions</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredPatients.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                          No patients match the selected filter.
                        </td>
                      </tr>
                    ) : (
                      filteredPatients.map((pat) => {
                        const resolved = getPatientAssignedDoctor(pat, doctors);
                        const assignedName = resolved.doctor?.name || resolved.assignedDoctor;
                        const prescribedCount = buildPatientAllotmentDraft(pat, videos).length;

                        return (
                          <tr key={pat.id} className="hover:bg-slate-50/70">
                            <td className="px-4 py-3.5">
                              <div className="font-bold text-slate-900">{pat.name}</div>
                              <div className="text-[11px] text-slate-500">
                                {pat.email || pat.id} &bull; {pat.condition}
                              </div>
                            </td>
                            <td className="px-4 py-3.5">
                              {assignedName ? (
                                <span className="font-semibold text-slate-800">{assignedName}</span>
                              ) : (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                                  Unassigned
                                </span>
                              )}
                            </td>
                            <td className="px-4 py-3.5 text-center">
                              <div className="font-black text-slate-800">
                                {prescribedCount} / {pat.sessionsCompleted ?? pat.exerciseLogs?.length ?? 0}
                              </div>
                              <div className="text-[10px] text-slate-400">videos / sessions</div>
                            </td>
                            <td className="px-4 py-3.5">
                              <span
                                className={`inline-flex px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                                  pat.status === 'deactivated'
                                    ? 'bg-rose-50 text-rose-700 border border-rose-200'
                                    : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                }`}
                              >
                                {pat.status || 'active'}
                              </span>
                            </td>
                            <td className="px-4 py-3.5 text-right space-x-1.5 whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => {
                                  setReassignTargetPatient(pat);
                                  setReassignDoctorId(resolved.assignedDoctorId || '');
                                }}
                                className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold cursor-pointer"
                              >
                                Assign Doctor
                              </button>
                              <button
                                type="button"
                                onClick={() => openManageExercises(pat)}
                                className="px-2.5 py-1 rounded-lg bg-sky-50 hover:bg-sky-100 text-sky-700 border border-sky-200 font-bold cursor-pointer"
                              >
                                Manage Exercises ({prescribedCount})
                              </button>
                              <button
                                type="button"
                                onClick={() => handleTogglePatientStatus(pat)}
                                className="px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 font-bold cursor-pointer"
                              >
                                {pat.status === 'deactivated' ? 'Activate' : 'Deactivate'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeletePatient(pat)}
                                className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 cursor-pointer align-middle"
                                title="Delete Patient"
                              >
                                <Trash2 size={13} />
                              </button>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* ================================================================= */}
        {/* TAB 3 — CLINICAL VIDEO & YOUTUBE API CONTROL                     */}
        {/* ================================================================= */}
        {activeTab === 'library' && (
          <div className="space-y-6">
            {/* YouTube Data API v3 Search & Clinical Import Governance */}
            <div className="bg-white/90 rounded-2xl border border-sky-900/10 shadow-sm p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-rose-50 border border-rose-200/80 flex items-center justify-center text-rose-600 shrink-0">
                    <Film size={18} />
                  </div>
                  <div>
                    <h2 className="text-sm font-black text-slate-900">
                      Clinical Video Library &amp; YouTube API Manager
                    </h2>
                    <p className="text-[11px] text-slate-500">
                      Search YouTube Data API v3 (&quot;physical therapy exercise&quot; auto-appended), preview embeds before publishing, and map to one of the 4 verified PoseLandmarker detectors.
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  <span
                    className={`px-2.5 py-1 rounded-full text-[10px] font-bold border ${
                      ENV_YOUTUBE_API_KEY
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : 'bg-amber-50 text-amber-800 border-amber-200'
                    }`}
                  >
                    {ENV_YOUTUBE_API_KEY ? 'YouTube API Key Ready' : 'API Key Not Set'}
                  </span>
                </div>
              </div>

              <form onSubmit={handleSearchYouTube} className="flex flex-col sm:flex-row gap-2">
                <div className="relative flex-1">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={ytSearchQuery}
                    onChange={(e) => setYtSearchQuery(e.target.value)}
                    placeholder="Search upper-body physical therapy movement..."
                    className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 focus:border-sky-500 outline-none bg-white text-xs font-medium"
                  />
                </div>
                <select
                  value={ytDurationFilter}
                  onChange={(e) => setYtDurationFilter(e.target.value)}
                  className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700 outline-none focus:border-sky-500 shrink-0"
                  title="Filter YouTube clip duration"
                >
                  <option value="short">Short Clips (&lt; 4m)</option>
                  <option value="any">Any Length</option>
                </select>
                <button
                  type="submit"
                  disabled={ytSearching}
                  className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-60 shrink-0"
                >
                  <Search size={13} />
                  <span>{ytSearching ? 'Searching YouTube...' : 'Search YouTube Exercises'}</span>
                </button>
                {(ytResults.length > 0 || inlinePreviewYt || ytError || ytSearchQuery.trim()) && (
                  <button
                    type="button"
                    onClick={handleClearYouTubeSearch}
                    className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
                    title="Clear YouTube search results and reset view"
                  >
                    <X size={13} />
                    <span>Clear</span>
                  </button>
                )}
              </form>

              {/* Target Doctor Allocation Bar for YouTube Search Results */}
              <div className="p-3 rounded-xl bg-sky-50/70 border border-sky-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                <span className="font-extrabold text-sky-900 flex items-center gap-1.5 shrink-0">
                  <Stethoscope size={14} className="text-sky-600" />
                  <span>Allocate Imported Videos To:</span>
                </span>
                <div className="flex items-center gap-1.5 flex-wrap">
                  <button
                    type="button"
                    onClick={() => setYtAllocatedDoctorIds([])}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition-colors cursor-pointer ${
                      ytAllocatedDoctorIds.length === 0
                        ? 'bg-sky-600 text-white border-sky-600 shadow-sm'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    All Active Doctors
                  </button>
                  {activeDoctorsList.map((doc) => {
                    const selected = ytAllocatedDoctorIds.includes(doc.id);
                    return (
                      <button
                        key={doc.id}
                        type="button"
                        onClick={() =>
                          setYtAllocatedDoctorIds((prev) => toggleDoctorIdInList(prev, doc.id))
                        }
                        className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition-colors cursor-pointer ${
                          selected
                            ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-sky-50'
                        }`}
                      >
                        {doc.shortName || doc.name}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center gap-1.5 flex-wrap text-[11px]">
                <span className="font-bold text-slate-500 mr-1">Quick PT Queries:</span>
                {[
                  { label: 'Seated Shoulder Abduction', q: 'seated shoulder abduction physical therapy' },
                  { label: 'Seated Elbow Flexion', q: 'seated elbow flexion physical therapy' },
                  { label: 'Seated Overhead Reach', q: 'seated overhead reach physical therapy exercise' },
                  { label: 'Shoulder Rotation', q: 'shoulder external rotation physical therapy exercise' },
                  { label: 'Wall Slides / Posture', q: 'wall slides scapular physical therapy exercise' },
                  { label: 'Neck Mobility', q: 'neck stretch cervical mobility physical therapy' },
                  { label: 'Seated Knee Extension', q: 'seated knee extension physical therapy exercise' },
                  { label: 'Hand & Finger Grip', q: 'hand finger grip physical therapy exercise' },
                ].map((chip) => (
                  <button
                    key={chip.label}
                    type="button"
                    onClick={() => handleSearchYouTube(null, chip.q)}
                    className="px-2.5 py-1 rounded-full bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200 font-bold transition-colors cursor-pointer"
                  >
                    {chip.label}
                  </button>
                ))}
              </div>

              {inlinePreviewYt && (
                <div
                  ref={inlinePreviewRef}
                  className="scroll-mt-24 p-4 rounded-2xl bg-sky-50/75 border border-sky-200 space-y-3"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="text-[10px] font-extrabold uppercase tracking-wider text-sky-700">
                        Inline Clinical Clip Verification Preview
                      </span>
                      <h3 className="text-sm font-black text-slate-900 truncate">
                        {inlinePreviewYt.title}
                      </h3>
                      <p className="text-[11px] text-slate-600 truncate">
                        {inlinePreviewYt.channelTitle} • Confirm single-person upper-body demonstration before publishing
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setInlinePreviewYt(null)}
                      className="self-start sm:self-center px-3 py-1 rounded-lg bg-white border border-slate-200 text-slate-700 text-xs font-bold hover:bg-slate-100 cursor-pointer flex items-center gap-1"
                    >
                      <X size={13} />
                      <span>Close Preview</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
                    <div className="lg:col-span-7 aspect-video rounded-xl overflow-hidden bg-slate-950 border border-slate-200 shadow-sm">
                      <iframe
                        className="w-full h-full"
                        src={resolveYouTubeEmbedUrl({ videoUrl: inlinePreviewYt.videoUrl })}
                        title={inlinePreviewYt.title}
                        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                        allowFullScreen
                      />
                    </div>
                    <div className="lg:col-span-5 space-y-3 bg-white p-4 rounded-xl border border-slate-200/90">
                      <div>
                        <label className="block text-[11px] font-extrabold text-sky-900 uppercase mb-1.5">
                          Assign Required Webcam Detector *
                        </label>
                        <select
                          value={ytResultTrackers[inlinePreviewYt.youtubeId] || ''}
                          onChange={(e) =>
                            setYtResultTrackers((prev) => ({
                              ...prev,
                              [inlinePreviewYt.youtubeId]: e.target.value,
                            }))
                          }
                          className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold outline-none focus:border-sky-500"
                        >
                          <option value="">— Select 1 of 4 detectorKey modes —</option>
                          {TRACKER_PROFILE_OPTIONS.map((opt) => (
                            <option key={opt.id} value={opt.id}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-extrabold text-sky-900 uppercase mb-1.5">
                          Allocate to Doctor(s)
                        </label>
                        <div className="flex flex-wrap gap-1.5">
                          {(() => {
                            const currentDocAlloc =
                              ytResultDoctors[inlinePreviewYt.youtubeId] !== undefined
                                ? ytResultDoctors[inlinePreviewYt.youtubeId]
                                : ytAllocatedDoctorIds;
                            return (
                              <>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setYtResultDoctors((prev) => ({
                                      ...prev,
                                      [inlinePreviewYt.youtubeId]: [],
                                    }))
                                  }
                                  className={`px-2.5 py-1 rounded-full text-[10px] font-bold border cursor-pointer ${
                                    currentDocAlloc.length === 0
                                      ? 'bg-sky-600 text-white border-sky-600'
                                      : 'bg-slate-50 text-slate-700 border-slate-200'
                                  }`}
                                >
                                  All Active Doctors
                                </button>
                                {activeDoctorsList.map((doc) => {
                                  const checked = currentDocAlloc.includes(doc.id);
                                  return (
                                    <button
                                      key={doc.id}
                                      type="button"
                                      onClick={() =>
                                        setYtResultDoctors((prev) => ({
                                          ...prev,
                                          [inlinePreviewYt.youtubeId]: toggleDoctorIdInList(currentDocAlloc, doc.id),
                                        }))
                                      }
                                      className={`px-2.5 py-1 rounded-full text-[10px] font-bold border cursor-pointer ${
                                        checked
                                          ? 'bg-blue-600 text-white border-blue-600'
                                          : 'bg-slate-50 text-slate-700 border-slate-200'
                                      }`}
                                    >
                                      {doc.shortName || doc.name}
                                    </button>
                                  );
                                })}
                              </>
                            );
                          })()}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={!ytResultTrackers[inlinePreviewYt.youtubeId] || Boolean(ytImportingId)}
                        onClick={() => handleImportYouTubeResult(inlinePreviewYt)}
                        className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-sky-600 to-blue-700 hover:from-sky-500 hover:to-blue-600 text-white text-xs font-extrabold shadow-sm disabled:opacity-45 cursor-pointer"
                      >
                        {ytImportingId === inlinePreviewYt.youtubeId ? 'Allocating...' : 'Allocate & Add to Doctor Portal'}
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {ytError && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold flex items-center gap-2">
                  <AlertCircle size={15} className="shrink-0" />
                  <span>{ytError}</span>
                </div>
              )}

              {ytResults.length > 0 && (
                <div className="space-y-2.5 pt-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-extrabold text-slate-700">
                      YouTube Results ({ytResults.length})
                    </span>
                    <button
                      type="button"
                      onClick={handleClearYouTubeSearch}
                      className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-[11px] flex items-center gap-1 cursor-pointer"
                    >
                      <X size={12} />
                      <span>Clear Results</span>
                    </button>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
                  {ytResults.map((yt) => {
                    const selectedTracker = ytResultTrackers[yt.youtubeId] || '';
                    const selectedDocs =
                      ytResultDoctors[yt.youtubeId] !== undefined
                        ? ytResultDoctors[yt.youtubeId]
                        : ytAllocatedDoctorIds;
                    const isPreviewed = previewedYoutubeIds.has(yt.youtubeId);
                    const isInlineOpen = inlinePreviewYt?.youtubeId === yt.youtubeId;
                    const isBusyAdd = ytImportingId === yt.youtubeId;
                    return (
                      <div
                        key={yt.youtubeId}
                        className={`rounded-xl border bg-white overflow-hidden flex flex-col justify-between shadow-sm transition-all ${
                          isInlineOpen ? 'border-sky-500 ring-2 ring-sky-400/30' : 'border-slate-200'
                        }`}
                      >
                        <div>
                          <div
                            onClick={() => handleOpenInlineYouTubePreview(yt)}
                            className="relative aspect-video bg-slate-900 overflow-hidden cursor-pointer group"
                            title="Preview clip in inline player before adding"
                          >
                            <img
                              src={yt.thumbnail}
                              alt={yt.title}
                              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                            />
                            <div className="absolute inset-0 bg-slate-950/35 group-hover:bg-slate-950/15 flex items-center justify-center transition-colors">
                              <div className="w-9 h-9 rounded-full bg-white/95 text-sky-700 flex items-center justify-center shadow-lg">
                                <Play size={15} className="ml-0.5 fill-current" />
                              </div>
                            </div>
                            {isPreviewed && (
                              <span className="absolute top-1.5 left-1.5 bg-emerald-600/95 text-white text-[9px] font-bold px-2 py-0.5 rounded-full">
                                Previewed
                              </span>
                            )}
                            <span className="absolute bottom-1.5 right-1.5 bg-black/80 text-white text-[9px] font-mono font-bold px-1.5 py-0.5 rounded">
                              {yt.youtubeId}
                            </span>
                          </div>
                          <div className="p-3 space-y-2">
                            <h3 className="text-xs font-bold text-slate-900 line-clamp-2 leading-snug">
                              {yt.title}
                            </h3>
                            <p className="text-[10px] text-slate-500 font-semibold truncate">
                              {yt.channelTitle}
                            </p>

                            <div>
                              <label className="block text-[10px] font-extrabold text-sky-900 uppercase mb-1">
                                Movement Detector *
                              </label>
                              <select
                                value={selectedTracker}
                                onChange={(e) =>
                                  setYtResultTrackers((prev) => ({
                                    ...prev,
                                    [yt.youtubeId]: e.target.value,
                                  }))
                                }
                                className="w-full px-2 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-[11px] font-semibold outline-none focus:border-sky-500"
                              >
                                <option value="">— Select 1 of 4 detectorKey modes —</option>
                                {TRACKER_PROFILE_OPTIONS.map((opt) => (
                                  <option key={opt.id} value={opt.id}>
                                    {opt.label}
                                  </option>
                                ))}
                              </select>
                            </div>

                            <div>
                              <label className="block text-[10px] font-extrabold text-slate-600 uppercase mb-1">
                                Allocate To
                              </label>
                              <div className="flex flex-wrap gap-1">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setYtResultDoctors((prev) => ({
                                      ...prev,
                                      [yt.youtubeId]: [],
                                    }))
                                  }
                                  className={`px-2 py-0.5 rounded-full text-[9px] font-bold border cursor-pointer ${
                                    selectedDocs.length === 0
                                      ? 'bg-sky-600 text-white border-sky-600'
                                      : 'bg-slate-50 text-slate-600 border-slate-200'
                                  }`}
                                >
                                  All Doctors
                                </button>
                                {activeDoctorsList.map((doc) => {
                                  const isDocSelected = selectedDocs.includes(doc.id);
                                  return (
                                    <button
                                      key={doc.id}
                                      type="button"
                                      onClick={() =>
                                        setYtResultDoctors((prev) => ({
                                          ...prev,
                                          [yt.youtubeId]: toggleDoctorIdInList(selectedDocs, doc.id),
                                        }))
                                      }
                                      className={`px-2 py-0.5 rounded-full text-[9px] font-bold border cursor-pointer ${
                                        isDocSelected
                                          ? 'bg-blue-600 text-white border-blue-600'
                                          : 'bg-slate-50 text-slate-600 border-slate-200'
                                      }`}
                                    >
                                      {doc.shortName || doc.name}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          </div>
                        </div>

                        <div className="px-3 pb-3 flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleOpenInlineYouTubePreview(yt)}
                            className="py-1.5 px-2.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                            title="Preview video inline before allocating"
                          >
                            <Play size={11} />
                            <span>{isPreviewed ? 'Previewed' : 'Preview'}</span>
                          </button>
                          <button
                            type="button"
                            disabled={Boolean(ytImportingId)}
                            onClick={() => {
                              if (!isPreviewed || !selectedTracker) {
                                handleOpenInlineYouTubePreview(yt);
                                if (!selectedTracker) {
                                  showToast('Select a movement detector & preview inline before allocating.');
                                }
                              } else {
                                handleImportYouTubeResult(yt);
                              }
                            }}
                            className="flex-1 py-1.5 px-2 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-[10px] font-extrabold disabled:opacity-45 cursor-pointer"
                          >
                            {isBusyAdd
                              ? 'Allocating...'
                              : !isPreviewed
                                ? 'Preview & Allocate'
                                : 'Allocate to Doctor(s)'}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                  </div>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Add Default Video Form */}
              <form
                onSubmit={handleCreateVideo}
                className="lg:col-span-4 bg-white/90 rounded-2xl border border-sky-900/10 shadow-sm p-5 space-y-4"
              >
                <div className="flex items-center gap-2 pb-3 border-b border-slate-100">
                  <Film size={18} className="text-sky-600" />
                  <h2 className="text-sm font-black text-slate-900">Publish Verified Rehab Video</h2>
                </div>

                <div className="space-y-3 text-xs">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Exercise Title *</label>
                    <input
                      type="text"
                      required
                      value={newVideo.title}
                      onChange={(e) => setNewVideo((p) => ({ ...p, title: e.target.value }))}
                      placeholder="e.g. Seated Elbow Flexion Protocol"
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:border-sky-500 outline-none bg-white"
                    />
                  </div>

                  <div>
                    <label className="block font-bold text-slate-700 mb-1">
                      Mandatory Webcam Rep-Counter Mode *
                    </label>
                    <select
                      required
                      value={newVideo.trackerProfile}
                      onChange={(e) => {
                        const opt = TRACKER_PROFILE_OPTIONS.find((t) => t.id === e.target.value);
                        setNewVideo((p) => ({
                          ...p,
                          trackerProfile: e.target.value,
                          defaultSets: opt?.defaultSets || p.defaultSets,
                          defaultReps: opt?.defaultReps || p.defaultReps,
                        }));
                      }}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:border-sky-500 outline-none bg-white"
                    >
                      <option value="">— Select Webcam Detector (Required) —</option>
                      {TRACKER_PROFILE_OPTIONS.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Video Source</label>
                    <div className="grid grid-cols-2 gap-1.5 mb-2">
                      <button
                        type="button"
                        onClick={() => setNewVideo((p) => ({ ...p, sourceType: 'embed' }))}
                        className={`py-1.5 rounded-xl font-bold flex items-center justify-center gap-1 border cursor-pointer ${
                          newVideo.sourceType === 'embed'
                            ? 'bg-sky-600 text-white border-sky-600'
                            : 'bg-slate-50 text-slate-600 border-slate-200'
                        }`}
                      >
                        <Link2 size={12} />
                        <span>YouTube / Embed URL</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setNewVideo((p) => ({ ...p, sourceType: 'mp4' }))}
                        className={`py-1.5 rounded-xl font-bold flex items-center justify-center gap-1 border cursor-pointer ${
                          newVideo.sourceType === 'mp4'
                            ? 'bg-sky-600 text-white border-sky-600'
                            : 'bg-slate-50 text-slate-600 border-slate-200'
                        }`}
                      >
                        <Upload size={12} />
                        <span>Upload MP4</span>
                      </button>
                    </div>

                    {newVideo.sourceType === 'embed' ? (
                      <div className="space-y-2">
                        <input
                          type="url"
                          required
                          value={newVideo.videoUrl}
                          onChange={(e) => {
                            setNewVideo((p) => ({ ...p, videoUrl: e.target.value }));
                            setManualEmbedPreviewOpen(false);
                          }}
                          placeholder="https://www.youtube.com/watch?v=... or /embed/..."
                          className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:border-sky-500 outline-none bg-white font-mono text-[11px]"
                        />
                        {extractYouTubeId(newVideo.videoUrl) && (() => {
                          const manualYtId = extractYouTubeId(newVideo.videoUrl);
                          const isManualPreviewed = previewedManualIds.has(manualYtId);
                          return (
                            <div className="p-2.5 rounded-xl bg-sky-50/80 border border-sky-200 space-y-2">
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2 min-w-0">
                                  <img
                                    src={`https://img.youtube.com/vi/${manualYtId}/hqdefault.jpg`}
                                    alt="YouTube clip preview"
                                    className="w-16 h-10 rounded-lg object-cover border border-sky-200 shrink-0 bg-slate-900"
                                  />
                                  <div className="min-w-0">
                                    <span className="block font-mono text-[10px] font-bold text-sky-900 truncate">
                                      hqdefault.jpg ({manualYtId})
                                    </span>
                                    <span className={`text-[10px] font-bold ${isManualPreviewed ? 'text-emerald-700' : 'text-amber-700'}`}>
                                      {isManualPreviewed ? '✓ Inline preview verified' : 'Preview required before publishing'}
                                    </span>
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setPreviewedManualIds((prev) => new Set([...prev, manualYtId]));
                                    setManualEmbedPreviewOpen((prev) => !prev);
                                  }}
                                  className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-sky-100 text-sky-800 border border-sky-200 text-[10px] font-extrabold shrink-0 cursor-pointer flex items-center gap-1"
                                >
                                  <Play size={11} />
                                  <span>{manualEmbedPreviewOpen ? 'Hide Preview' : 'Preview Clip'}</span>
                                </button>
                              </div>
                              {manualEmbedPreviewOpen && (
                                <div className="aspect-video rounded-lg overflow-hidden bg-slate-950 border border-sky-200">
                                  <iframe
                                    className="w-full h-full"
                                    src={resolveYouTubeEmbedUrl({ videoUrl: newVideo.videoUrl })}
                                    title="Manual YouTube Inline Preview"
                                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                                    allowFullScreen
                                  />
                                </div>
                              )}
                            </div>
                          );
                        })()}
                      </div>
                    ) : (
                      <input
                        type="file"
                        accept="video/mp4,video/*"
                        required
                        onChange={(e) => setSelectedMp4File(e.target.files?.[0] || null)}
                        className="w-full text-xs text-slate-600 file:mr-2 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-sky-50 file:text-sky-700 file:font-bold"
                      />
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">Default Sets</label>
                      <input
                        type="number"
                        min={1}
                        max={20}
                        value={newVideo.defaultSets}
                        onChange={(e) => setNewVideo((p) => ({ ...p, defaultSets: Number(e.target.value) }))}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:border-sky-500 outline-none bg-white"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">Default Reps</label>
                      <input
                        type="number"
                        min={1}
                        max={100}
                        value={newVideo.defaultReps}
                        onChange={(e) => setNewVideo((p) => ({ ...p, defaultReps: Number(e.target.value) }))}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:border-sky-500 outline-none bg-white"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Clinical Instructions</label>
                    <textarea
                      rows={3}
                      value={newVideo.instructions}
                      onChange={(e) => setNewVideo((p) => ({ ...p, instructions: e.target.value }))}
                      placeholder="Form cues and safe range of motion guidance..."
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:border-sky-500 outline-none bg-white resize-none"
                    />
                  </div>

                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Allocate to Doctor(s)</label>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => setNewVideo((p) => ({ ...p, allocatedDoctorIds: [] }))}
                        className={`px-2.5 py-1 rounded-full text-[11px] font-bold border cursor-pointer ${
                          !newVideo.allocatedDoctorIds?.length
                            ? 'bg-sky-600 text-white border-sky-600'
                            : 'bg-slate-50 text-slate-700 border-slate-200'
                        }`}
                      >
                        All Active Doctors
                      </button>
                      {activeDoctorsList.map((doc) => {
                        const checked = (newVideo.allocatedDoctorIds || []).includes(doc.id);
                        return (
                          <button
                            key={doc.id}
                            type="button"
                            onClick={() =>
                              setNewVideo((p) => ({
                                ...p,
                                allocatedDoctorIds: toggleDoctorIdInList(p.allocatedDoctorIds, doc.id),
                              }))
                            }
                            className={`px-2.5 py-1 rounded-full text-[11px] font-bold border cursor-pointer ${
                              checked
                                ? 'bg-blue-600 text-white border-blue-600'
                                : 'bg-slate-50 text-slate-700 border-slate-200'
                            }`}
                          >
                            {doc.shortName || doc.name}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={
                    isSavingVideo ||
                    !newVideo.trackerProfile ||
                    (newVideo.sourceType === 'embed' &&
                      Boolean(extractYouTubeId(newVideo.videoUrl)) &&
                      !previewedManualIds.has(extractYouTubeId(newVideo.videoUrl)))
                  }
                  className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-sky-600 to-blue-700 hover:from-sky-500 hover:to-blue-600 text-white text-xs font-extrabold shadow-md cursor-pointer disabled:opacity-50"
                >
                  {isSavingVideo ? 'Publishing...' : 'Publish to Doctor Catalog'}
                </button>
              </form>

              {/* Two-Tier Catalog Governance Manager */}
              <div className="lg:col-span-8 bg-white/90 rounded-2xl border border-sky-900/10 shadow-sm overflow-hidden">
                <div className="p-4 sm:p-5 border-b border-slate-100 flex items-center justify-between gap-2 flex-wrap">
                  <div>
                    <h2 className="text-sm font-black text-slate-900">
                      Two-Tier Clinical Catalog ({videos.length})
                    </h2>
                    <p className="text-[11px] font-medium text-slate-500">
                      2 Permanent Core Defaults stay pinned at the top; Admin-approved YouTube videos appear directly below in Doctor Portal.
                    </p>
                  </div>
                  <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center gap-1">
                    <Sparkles size={11} />
                    <span>Baseline Protected</span>
                  </span>
                </div>

                {/* Tier 1: Locked Core Defaults */}
                <div className="bg-sky-50/45 border-b border-sky-100">
                  <div className="px-4 py-2 border-b border-sky-100/80 flex items-center justify-between text-[10px] font-extrabold uppercase tracking-wider text-sky-900">
                    <span className="flex items-center gap-1.5">
                      <Lock size={11} className="text-sky-700" />
                      <span>Locked Core Defaults • Permanent Baseline ({CORE_DEFAULT_EXERCISES.length})</span>
                    </span>
                    <span className="text-sky-700">Always Active in Doctor Portal</span>
                  </div>
                  <div className="divide-y divide-sky-100/70">
                    {videos
                      .filter((v) => v.isCoreDefault || v.isProtectedDefault || PROTECTED_DEFAULT_EXERCISE_IDS.has(v.id))
                      .map((vid) => (
                        <div key={vid.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                          <div className="flex items-start gap-3 min-w-0">
                            <img
                              src={resolveClinicalThumbnail(vid, videos)}
                              alt={vid.title}
                              className="w-24 h-14 object-cover rounded-xl border border-sky-200 shrink-0 bg-slate-900"
                            />
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <h3 className="text-xs sm:text-sm font-bold text-slate-900 truncate">
                                  {vid.title}
                                </h3>
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-100 text-sky-800 border border-sky-200 flex items-center gap-1">
                                  <Lock size={9} />
                                  <span>Core System Default • Protected</span>
                                </span>
                              </div>
                              <div className="flex items-center gap-2 flex-wrap mt-1 text-[11px] text-slate-600">
                                <span className="font-mono bg-white text-sky-800 px-2 py-0.5 rounded border border-sky-200">
                                  detectorKey: {vid.detectorKey || vid.trackerProfile}
                                </span>
                                <span className="font-bold text-slate-800">
                                  {vid.defaultSets || vid.sets} Sets × {vid.defaultReps || vid.reps} Reps
                                </span>
                                <span>{vid.duration} • {vid.category}</span>
                              </div>
                              {vid.instructions && (
                                <p className="text-[11px] text-slate-500 mt-0.5 line-clamp-1">&quot;{vid.instructions}&quot;</p>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                setPreviewVideoModal({
                                  title: vid.title,
                                  videoUrl: vid.videoUrl,
                                  thumbnail: vid.thumbnail,
                                  trackerProfile: vid.detectorKey || vid.trackerProfile,
                                })
                              }
                              className="px-3 py-1.5 rounded-lg bg-white hover:bg-sky-50 text-sky-700 border border-sky-200 text-xs font-bold flex items-center gap-1 cursor-pointer"
                            >
                              <Play size={12} />
                              <span>Preview</span>
                            </button>
                          </div>
                        </div>
                      ))}
                  </div>
                </div>

                {/* Tier 2: Admin-Approved Custom / YouTube Videos */}
                <div>
                  <div className="px-4 py-2 border-b border-slate-100 bg-slate-50/70 flex items-center justify-between text-[10px] font-extrabold uppercase tracking-wider text-slate-600">
                    <span>
                      Tier 2 • Admin-Approved YouTube &amp; Custom Rehab Videos (
                      {videos.filter((v) => !v.isProtectedDefault && !PROTECTED_DEFAULT_EXERCISE_IDS.has(v.id)).length})
                    </span>
                    <span>Search above to approve additional single-person videos</span>
                  </div>

                  <div className="divide-y divide-slate-100">
                    {videos.filter((v) => !v.isProtectedDefault && !PROTECTED_DEFAULT_EXERCISE_IDS.has(v.id)).length === 0 ? (
                      <div className="p-6 text-center text-xs text-slate-500">
                        No additional YouTube or custom rehab videos approved yet. Search YouTube Data API v3 above or publish a verified link to add Tier-2 videos below the permanent defaults.
                      </div>
                    ) : (
                      videos.map((vid, idx) => {
                        if (vid.isProtectedDefault || PROTECTED_DEFAULT_EXERCISE_IDS.has(vid.id)) return null;
                        const prevIsDefault = idx === 0 || videos[idx - 1]?.isProtectedDefault || PROTECTED_DEFAULT_EXERCISE_IDS.has(videos[idx - 1]?.id);
                        return (
                          <div key={vid.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-slate-50/70">
                            <div className="flex items-start gap-3 min-w-0">
                              <div className="flex flex-col gap-1 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => handleReorderVideo(idx, -1)}
                                  disabled={prevIsDefault}
                                  className="p-1 rounded border border-slate-200 bg-white hover:bg-slate-100 text-slate-600 disabled:opacity-35 cursor-pointer"
                                  title="Move Higher"
                                >
                                  <ArrowUp size={11} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleReorderVideo(idx, 1)}
                                  disabled={idx === videos.length - 1}
                                  className="p-1 rounded border border-slate-200 bg-white hover:bg-slate-100 text-slate-600 disabled:opacity-35 cursor-pointer"
                                  title="Move Lower"
                                >
                                  <ArrowDown size={11} />
                                </button>
                              </div>

                              <img
                                src={resolveClinicalThumbnail(vid, videos)}
                                alt={vid.title}
                                className="w-24 h-14 object-cover rounded-xl border border-slate-200 shrink-0 bg-slate-900"
                              />
                              <div className="min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <h3 className="text-xs sm:text-sm font-bold text-slate-900 truncate">
                                    {vid.title}
                                  </h3>
                                  <span
                                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                                      vid.isActive !== false
                                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                        : 'bg-slate-100 text-slate-500 border border-slate-200'
                                    }`}
                                  >
                                    {vid.isActive !== false ? 'Active' : 'Inactive'}
                                  </span>
                                </div>
                                <div className="flex items-center gap-2 flex-wrap mt-1 text-[11px] text-slate-500">
                                  <span className="font-mono bg-sky-50 text-sky-800 px-2 py-0.5 rounded border border-sky-200">
                                    detectorKey: {vid.detectorKey || vid.trackerProfile}
                                  </span>
                                  <span className="font-bold text-slate-700">
                                    {vid.defaultSets || 3} Sets × {vid.defaultReps || 10} Reps
                                  </span>
                                </div>
                                {vid.jointAngleSummary && (
                                  <p className="text-[10px] text-sky-700 font-semibold mt-0.5">
                                    ✓ Tracks: {vid.jointAngleSummary}
                                  </p>
                                )}
                                <p className="text-[10px] font-bold text-slate-600 mt-0.5">
                                  Allocated to:{' '}
                                  <span className="text-sky-800">
                                    {!vid.allocatedDoctorIds?.length
                                      ? 'All Active Doctors'
                                      : doctors
                                          .filter((d) => vid.allocatedDoctorIds.includes(d.id))
                                          .map((d) => d.shortName || d.name)
                                          .join(', ') || 'No doctors selected'}
                                  </span>
                                </p>
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                              <button
                                type="button"
                                onClick={() => {
                                  setAllocateDraftDoctorIds(
                                    Array.isArray(vid.allocatedDoctorIds) ? vid.allocatedDoctorIds : []
                                  );
                                  setAllocateModalForVideo(vid);
                                }}
                                className="px-2.5 py-1.5 rounded-lg bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200 text-xs font-bold flex items-center gap-1 cursor-pointer"
                                title="Allocate this video to specific doctors or all doctors"
                              >
                                <Stethoscope size={12} />
                                <span>Allocate Doctors</span>
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setPreviewVideoModal({
                                    title: vid.title,
                                    videoUrl: vid.videoUrl,
                                    thumbnail: vid.thumbnail,
                                    trackerProfile: vid.detectorKey || vid.trackerProfile,
                                  })
                                }
                                className="p-1.5 rounded-lg bg-sky-50 hover:bg-sky-100 text-sky-700 border border-sky-200 cursor-pointer"
                                title="Preview Embedded Video"
                              >
                                <Play size={14} />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleToggleVideoActive(vid)}
                                className={`px-2.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                                  vid.isActive !== false
                                    ? 'bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200'
                                    : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                                }`}
                              >
                                {vid.isActive !== false ? 'Hide in Doctor' : 'Show in Doctor'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingVideo({ ...vid })}
                                className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                                title="Edit Metadata & Detector"
                              >
                                <Edit3 size={14} />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteVideo(vid)}
                                className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 cursor-pointer"
                                title="Remove Custom Video"
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Modal: Edit Doctor Details */}
      {editingDoctor && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4">
          <form onSubmit={handleSaveDoctorEdit} className="bg-white rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl border border-slate-200">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-black text-slate-900">Edit Clinician Details</h3>
              <button type="button" onClick={() => setEditingDoctor(null)} className="p-1 hover:bg-slate-100 rounded-lg cursor-pointer">
                <X size={16} />
              </button>
            </div>
            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Full Name</label>
                <input
                  type="text"
                  required
                  value={editingDoctor.name}
                  onChange={(e) => setEditingDoctor((p) => ({ ...p, name: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Email</label>
                <input
                  type="email"
                  required
                  value={editingDoctor.email}
                  onChange={(e) => setEditingDoctor((p) => ({ ...p, email: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Specialization</label>
                <input
                  type="text"
                  required
                  value={editingDoctor.specialization}
                  onChange={(e) => setEditingDoctor((p) => ({ ...p, specialization: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Medical License ID</label>
                <input
                  type="text"
                  required
                  value={editingDoctor.license}
                  onChange={(e) => setEditingDoctor((p) => ({ ...p, license: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEditingDoctor(null)} className="px-4 py-2 rounded-xl bg-slate-100 text-xs font-bold cursor-pointer">
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 rounded-xl bg-sky-600 text-white text-xs font-bold cursor-pointer">
                Save Changes
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Assign / Reassign Doctor */}
      {reassignTargetPatient && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4">
          <form onSubmit={handleConfirmReassign} className="bg-white rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl border border-slate-200">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-black text-slate-900">Assign / Transfer Clinician</h3>
              <button type="button" onClick={() => setReassignTargetPatient(null)} className="p-1 hover:bg-slate-100 rounded-lg cursor-pointer">
                <X size={16} />
              </button>
            </div>
            <p className="text-xs text-slate-600">
              Transferring <strong>{reassignTargetPatient.name}</strong> updates Doctor &amp; Patient portals without affecting existing workout history logs.
            </p>
            <select
              value={reassignDoctorId}
              onChange={(e) => setReassignDoctorId(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-xs bg-white"
            >
              <option value="">Unassigned</option>
              {activeDoctorsList.map((doc) => (
                <option key={doc.id} value={doc.id}>
                  {doc.name} ({doc.specialization})
                </option>
              ))}
            </select>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setReassignTargetPatient(null)} className="px-4 py-2 rounded-xl bg-slate-100 text-xs font-bold cursor-pointer">
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 rounded-xl bg-sky-600 text-white text-xs font-bold cursor-pointer">
                Update Assignment
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Direct Exercise Allotment (Pre-loaded & Deduplicated by exerciseId) */}
      {manageExercisesPatient && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-2xl w-full p-6 space-y-4 shadow-2xl border border-slate-200 max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <Dumbbell size={18} className="text-sky-600" />
                <div>
                  <h3 className="text-base font-black text-slate-900">
                    Manage Exercises — {manageExercisesPatient.name}
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    {allotmentDraft.length} unique prescribed {allotmentDraft.length === 1 ? 'exercise' : 'exercises'} synced across Doctor &amp; Patient portals
                  </p>
                </div>
              </div>
              <button type="button" onClick={() => setManageExercisesPatient(null)} className="p-1 hover:bg-slate-100 rounded-lg cursor-pointer">
                <X size={16} />
              </button>
            </div>

            {/* Add exercise selector */}
            <div className="flex flex-col sm:flex-row gap-2">
              <select
                value={allotmentAddVideoId}
                onChange={(e) => setAllotmentAddVideoId(e.target.value)}
                className="flex-1 px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white"
              >
                <option value="">
                  {availableToAddInAllotment.length === 0
                    ? 'All active library exercises are already prescribed'
                    : 'Select verified library exercise to allot...'}
                </option>
                {availableToAddInAllotment.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.title} ({v.defaultSets}x{v.defaultReps} • {v.trackerProfile})
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={handleAddToAllotment}
                disabled={!allotmentAddVideoId}
                className="px-4 py-2 rounded-xl bg-sky-600 text-white text-xs font-bold flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
              >
                <Plus size={14} />
                <span>Add Exercise</span>
              </button>
            </div>

            {/* Current Patient Exercise Stack */}
            <div className="flex-1 overflow-y-auto space-y-2.5 pr-1">
              {allotmentDraft.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-400 border border-dashed border-slate-200 rounded-2xl">
                  No exercises currently allotted to {manageExercisesPatient.name}.
                </div>
              ) : (
                allotmentDraft.map((item, idx) => (
                  <div key={item.videoId} className="p-3 rounded-2xl border border-slate-200 bg-slate-50/70 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[11px] font-black text-sky-700">Step {idx + 1}</span>
                        <span className="text-xs font-bold text-slate-900">{item.title}</span>
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-sky-50 text-sky-700 border border-sky-200">
                          {item.exerciseId || item.trackerProfile}
                        </span>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleMoveAllotmentStep(idx, 'up')}
                          disabled={idx === 0}
                          className="p-1 rounded border border-slate-200 bg-white disabled:opacity-40 cursor-pointer"
                        >
                          <ArrowUp size={12} />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleMoveAllotmentStep(idx, 'down')}
                          disabled={idx === allotmentDraft.length - 1}
                          className="p-1 rounded border border-slate-200 bg-white disabled:opacity-40 cursor-pointer"
                        >
                          <ArrowDown size={12} />
                        </button>
                        <button
                          type="button"
                          onClick={() => setAllotmentDraft((prev) => prev.filter((x) => x.videoId !== item.videoId))}
                          className="p-1 rounded border border-rose-200 bg-rose-50 text-rose-700 cursor-pointer"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                      <div>
                        <label className="block text-[10px] font-bold text-slate-500">Sets</label>
                        <input
                          type="number"
                          min={1}
                          value={item.sets}
                          onChange={(e) => {
                            const val = Number(e.target.value) || 1;
                            setAllotmentDraft((prev) => prev.map((x, i) => (i === idx ? { ...x, sets: val } : x)));
                          }}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-500">Reps</label>
                        <input
                          type="number"
                          min={1}
                          value={item.reps}
                          onChange={(e) => {
                            const val = Number(e.target.value) || 1;
                            setAllotmentDraft((prev) => prev.map((x, i) => (i === idx ? { ...x, reps: val } : x)));
                          }}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-500">Clinical Notes</label>
                        <input
                          type="text"
                          value={item.notes}
                          onChange={(e) => {
                            const val = e.target.value;
                            setAllotmentDraft((prev) => prev.map((x, i) => (i === idx ? { ...x, notes: val } : x)));
                          }}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white"
                        />
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button type="button" onClick={() => setManageExercisesPatient(null)} className="px-4 py-2 rounded-xl bg-slate-100 text-xs font-bold cursor-pointer">
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveAllotment}
                disabled={isSavingAllotment}
                className="px-4 py-2 rounded-xl bg-sky-600 text-white text-xs font-bold cursor-pointer disabled:opacity-60"
              >
                {isSavingAllotment ? 'Saving...' : 'Save Patient Routine'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modal: Delete Patient */}
      {confirmDeletePatient && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-sm w-full p-6 space-y-4 shadow-2xl border border-slate-200">
            <h3 className="text-base font-black text-rose-700">Confirm Patient Deletion</h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Permanently delete <strong>{confirmDeletePatient.name}</strong> and all associated assignments and logs? This cannot be undone.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setConfirmDeletePatient(null)} className="px-4 py-2 rounded-xl bg-slate-100 text-xs font-bold cursor-pointer">
                Cancel
              </button>
              <button type="button" onClick={handleDeletePatientConfirm} className="px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-bold cursor-pointer">
                Delete Patient
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Embedded Clinical Video Preview inside /admin */}
      {previewVideoModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setPreviewVideoModal(null)}
        >
          <div
            className="bg-white rounded-3xl max-w-2xl w-full overflow-hidden shadow-2xl border border-slate-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-sm sm:text-base font-black text-slate-900 truncate">
                  {previewVideoModal.title}
                </h3>
                <p className="text-[11px] text-slate-500">
                  {previewVideoModal.channelTitle ? `${previewVideoModal.channelTitle} • ` : ''}
                  Verify single-person upper-body clinical form before publishing
                  {previewVideoModal.trackerProfile ? ` • Detector: ${previewVideoModal.trackerProfile}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewVideoModal(null)}
                className="p-1.5 hover:bg-slate-100 rounded-lg cursor-pointer shrink-0"
              >
                <X size={16} />
              </button>
            </div>
            <div className="bg-slate-950 aspect-video w-full">
              {resolveYouTubeEmbedUrl({ videoUrl: previewVideoModal.videoUrl }) ? (
                <iframe
                  className="w-full h-full"
                  src={resolveYouTubeEmbedUrl({ videoUrl: previewVideoModal.videoUrl })}
                  title={previewVideoModal.title}
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                />
              ) : (
                <video
                  src={previewVideoModal.videoUrl}
                  poster={previewVideoModal.thumbnail}
                  controls
                  autoPlay
                  playsInline
                  className="w-full h-full object-contain"
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal: Edit Library Video */}
      {editingVideo && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4">
          <form onSubmit={handleSaveVideoEdit} className="bg-white rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl border border-slate-200">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-black text-slate-900">Edit Video Library Entry</h3>
              <button type="button" onClick={() => setEditingVideo(null)} className="p-1 hover:bg-slate-100 rounded-lg cursor-pointer">
                <X size={16} />
              </button>
            </div>
            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Exercise Title</label>
                <input
                  type="text"
                  required
                  value={editingVideo.title}
                  onChange={(e) => setEditingVideo((p) => ({ ...p, title: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">AI Tracker Profile</label>
                <select
                  value={editingVideo.trackerProfile}
                  onChange={(e) => setEditingVideo((p) => ({ ...p, trackerProfile: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                >
                  {TRACKER_PROFILE_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Video URL</label>
                <input
                  type="text"
                  required
                  value={editingVideo.videoUrl}
                  onChange={(e) => setEditingVideo((p) => ({ ...p, videoUrl: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono text-[11px]"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Default Sets</label>
                  <input
                    type="number"
                    min={1}
                    value={editingVideo.defaultSets}
                    onChange={(e) => setEditingVideo((p) => ({ ...p, defaultSets: Number(e.target.value) }))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Default Reps</label>
                  <input
                    type="number"
                    min={1}
                    value={editingVideo.defaultReps}
                    onChange={(e) => setEditingVideo((p) => ({ ...p, defaultReps: Number(e.target.value) }))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  />
                </div>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Clinical Instructions</label>
                <textarea
                  rows={3}
                  value={editingVideo.instructions || ''}
                  onChange={(e) => setEditingVideo((p) => ({ ...p, instructions: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 resize-none"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Allocate to Doctor(s)</label>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setEditingVideo((p) => ({ ...p, allocatedDoctorIds: [] }))}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-bold border cursor-pointer ${
                      !editingVideo.allocatedDoctorIds?.length
                        ? 'bg-sky-600 text-white border-sky-600'
                        : 'bg-slate-50 text-slate-700 border-slate-200'
                    }`}
                  >
                    All Active Doctors
                  </button>
                  {activeDoctorsList.map((doc) => {
                    const checked = (editingVideo.allocatedDoctorIds || []).includes(doc.id);
                    return (
                      <button
                        key={doc.id}
                        type="button"
                        onClick={() =>
                          setEditingVideo((p) => ({
                            ...p,
                            allocatedDoctorIds: toggleDoctorIdInList(p.allocatedDoctorIds, doc.id),
                          }))
                        }
                        className={`px-2.5 py-1 rounded-full text-[11px] font-bold border cursor-pointer ${
                          checked
                            ? 'bg-blue-600 text-white border-blue-600'
                            : 'bg-slate-50 text-slate-700 border-slate-200'
                        }`}
                      >
                        {doc.shortName || doc.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEditingVideo(null)} className="px-4 py-2 rounded-xl bg-slate-100 text-xs font-bold cursor-pointer">
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 rounded-xl bg-sky-600 text-white text-xs font-bold cursor-pointer">
                Save Video
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Allocate Videos directly to a Doctor (from Tab 1 Doctors Directory) */}
      {allocateModalForDoctor && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setAllocateModalForDoctor(null)}
        >
          <div
            className="bg-white rounded-3xl max-w-2xl w-full max-h-[88vh] flex flex-col overflow-hidden shadow-2xl border border-slate-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-black text-slate-900">
                  Allocate Videos to {allocateModalForDoctor.shortName || allocateModalForDoctor.name}
                </h3>
                <p className="text-xs text-slate-500">
                  Toggle which Admin-approved YouTube &amp; clinical videos appear in this clinician&apos;s portal.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAllocateModalForDoctor(null)}
                className="p-1.5 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
              <div className="p-3 rounded-xl bg-sky-50 border border-sky-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <span className="text-sky-900 font-semibold">
                  Want to search YouTube for a new upper-body exercise for{' '}
                  <strong>{allocateModalForDoctor.shortName || allocateModalForDoctor.name}</strong>?
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const targetId = allocateModalForDoctor.id;
                    setAllocateModalForDoctor(null);
                    setYtAllocatedDoctorIds([targetId]);
                    setActiveTab('library');
                  }}
                  className="px-3.5 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white font-extrabold flex items-center gap-1.5 shrink-0 cursor-pointer"
                >
                  <Search size={13} />
                  <span>Search &amp; Allocate on YouTube</span>
                </button>
              </div>

              <div className="space-y-2">
                {videos.map((vid) => {
                  const isCore = Boolean(vid.isCoreDefault || vid.isProtectedDefault || PROTECTED_DEFAULT_EXERCISE_IDS.has(vid.id));
                  const allocList = Array.isArray(vid.allocatedDoctorIds) ? vid.allocatedDoctorIds : [];
                  const isAssigned = isCore || allocList.length === 0 || allocList.includes(allocateModalForDoctor.id);
                  return (
                    <div
                      key={vid.id}
                      className={`p-3 rounded-xl border flex items-center justify-between gap-3 ${
                        isCore
                          ? 'bg-sky-50/40 border-sky-200/80'
                          : isAssigned
                            ? 'bg-white border-sky-300 shadow-sm'
                            : 'bg-slate-50/70 border-slate-200 opacity-80'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <img
                          src={resolveClinicalThumbnail(vid, videos)}
                          alt={vid.title}
                          className="w-16 h-10 rounded-lg object-cover bg-slate-900 shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="font-bold text-slate-900 truncate">{vid.title}</div>
                          <div className="text-[11px] text-slate-500">
                            {vid.detectorKey || vid.trackerProfile} • {vid.defaultSets || 3} sets × {vid.defaultReps || 10} reps
                          </div>
                        </div>
                      </div>

                      {isCore ? (
                        <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-sky-100 text-sky-800 border border-sky-200 shrink-0">
                          Core Baseline
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleToggleVideoForDoctor(vid, allocateModalForDoctor.id)}
                          className={`px-3 py-1.5 rounded-lg font-extrabold text-[11px] shrink-0 cursor-pointer ${
                            isAssigned
                              ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                              : 'bg-white hover:bg-sky-50 text-sky-800 border border-sky-200'
                          }`}
                        >
                          {isAssigned ? 'Allocated ✓' : 'Allocate'}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Allocate Specific Library Video to Doctors (from Tab 3 Video Row) */}
      {allocateModalForVideo && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setAllocateModalForVideo(null)}
        >
          <div
            className="bg-white rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl border border-slate-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="min-w-0">
                <h3 className="text-base font-black text-slate-900 truncate">
                  Allocate Video to Doctors
                </h3>
                <p className="text-xs text-slate-500 truncate">{allocateModalForVideo.title}</p>
              </div>
              <button
                type="button"
                onClick={() => setAllocateModalForVideo(null)}
                className="p-1 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="space-y-2 text-xs">
              <button
                type="button"
                onClick={() => setAllocateDraftDoctorIds([])}
                className={`w-full p-3 rounded-xl border text-left font-bold flex items-center justify-between cursor-pointer ${
                  allocateDraftDoctorIds.length === 0
                    ? 'bg-sky-50 border-sky-400 text-sky-900'
                    : 'bg-white border-slate-200 text-slate-700'
                }`}
              >
                <span>All Active Doctors</span>
                {allocateDraftDoctorIds.length === 0 && <CheckCircle2 size={16} className="text-sky-600" />}
              </button>

              {activeDoctorsList.map((doc) => {
                const selected = allocateDraftDoctorIds.includes(doc.id);
                return (
                  <button
                    key={doc.id}
                    type="button"
                    onClick={() =>
                      setAllocateDraftDoctorIds((prev) => toggleDoctorIdInList(prev, doc.id))
                    }
                    className={`w-full p-3 rounded-xl border text-left flex items-center justify-between cursor-pointer ${
                      selected
                        ? 'bg-blue-50 border-blue-400 text-blue-950'
                        : 'bg-white border-slate-200 text-slate-700'
                    }`}
                  >
                    <div>
                      <div className="font-bold">{doc.name}</div>
                      <div className="text-[11px] text-slate-500">{doc.specialization}</div>
                    </div>
                    {selected && <CheckCircle2 size={16} className="text-blue-600 shrink-0" />}
                  </button>
                );
              })}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAllocateModalForVideo(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  const target = allocateModalForVideo;
                  const ids = allocateDraftDoctorIds;
                  setAllocateModalForVideo(null);
                  await handleUpdateVideoDoctorAllocation(target, ids);
                }}
                className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold cursor-pointer"
              >
                Save Allocation
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
