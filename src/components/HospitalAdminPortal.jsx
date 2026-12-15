import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  ShieldCheck,
  Lock,
  LogOut,
  Users,
  Stethoscope,
  UserPlus,
  Search,
  CheckCircle2,
  AlertCircle,
  Trash2,
  ArrowUp,
  ArrowDown,
  Plus,
  X,
  ArrowLeft,
  RefreshCw,
  Clock,
  Activity,
  HeartPulse,
  Power,
  MessageSquare,
  Dumbbell,
} from 'lucide-react';
import AuraBackground from './AuraBackground';
import { saveStoredPatientExercises } from '../data/mockData';
import { saveStoredWorkoutLogs } from '../utils/workoutAnalytics';
import {
  ensureInitialDoctorsList,
  ensureVerifiedVideoLibrary,
  normalizeDoctorRecord,
  getPatientAssignedDoctor,
  countAssignedPatientsForDoctor,
  computeAdminKpis,
  buildPatientAllotmentDraft,
  applyAllotmentToPatient,
} from '../utils/adminStore';
import {
  verifyAdminPasscode,
  fetchAdminOverview,
  createAdminDoctor,
  updateAdminDoctor,
  updateAdminDoctorStatus,
  createAdminPatient,
  updateAdminPatient,
  updateAdminPatientStatus,
  assignAdminPatientDoctor,
  allotPatientExercises,
  clearAdminPatientChat,
  deleteAdminPatient,
} from '../api/client';

const STORAGE_UNLOCK_KEY = 'virtuheal_admin_unlocked';
const STORAGE_PASSCODE_KEY = 'virtuheal_admin_passcode';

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

  const [activeTab, setActiveTab] = useState('review'); // 'review' | 'doctors' | 'patients' | 'library'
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

  const [referenceNowMs, setReferenceNowMs] = useState(() => Date.now());

  const doctorConsistencyCards = useMemo(() => {
    const nowMs = referenceNowMs;
    const recentCutoffMs = nowMs - 48 * 60 * 60 * 1000;

    return doctors.map((doc) => {
      const assignedPatientsAll = patients.filter((p) => {
        const { doctor } = getPatientAssignedDoctor(p, doctors);
        return doctor?.id === doc.id || p.doctorId === doc.id || p.assignedDoctorId === doc.id;
      });
      const assignedActivePatients = assignedPatientsAll.filter(
        (p) => p.isActive !== false && p.status !== 'deactivated'
      );
      const computedExercises = assignedPatientsAll.reduce(
        (sum, p) => sum + buildPatientAllotmentDraft(p, videos).length,
        0
      );
      const lastActiveMs = doc.lastActiveAt ? new Date(doc.lastActiveAt).getTime() : 0;
      const computedRecentPain = assignedPatientsAll.reduce((count, p) => {
        const logs = Array.isArray(p.painLogs) ? p.painLogs : [];
        return (
          count +
          logs.filter((l) => {
            const ts = l?.createdAt ? new Date(l.createdAt).getTime() : 0;
            return ts >= recentCutoffMs && ts > lastActiveMs;
          }).length
        );
      }, 0);

      const pendingPainAlerts = Math.max(
        Number(doc.unreviewedPainLogsCount ?? doc.pendingPainAlertsCount ?? 0),
        computedRecentPain
      );
      const isDocActive = doc.isActive !== false && doc.status !== 'suspended';
      const isStale = !doc.lastActiveAt || nowMs - lastActiveMs > 48 * 60 * 60 * 1000;
      const needsAttention = isDocActive && (pendingPainAlerts > 0 || isStale);

      return {
        ...doc,
        isDocActive,
        resolvedSpecialty: doc.specialty || doc.specialization || 'General Upper-Body',
        activePatientsCount: assignedActivePatients.length,
        exercisesPrescribedCount: Math.max(Number(doc.totalExercisesAllocated ?? 0), computedExercises),
        pendingPainAlerts,
        isStale,
        needsAttention,
      };
    });
  }, [doctors, patients, videos, referenceNowMs]);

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
  const [confirmClearChatPatient, setConfirmClearChatPatient] = useState(null);
  const [isClearingChat, setIsClearingChat] = useState(false);
  const [confirmDeletePatient, setConfirmDeletePatient] = useState(null);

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
      setReferenceNowMs(Date.now());
      applyServerOverview(data);
    } catch (err) {
      if (err.status === 401 || err.message?.toLowerCase().includes('unauthorized')) {
        try {
          window.sessionStorage.removeItem(STORAGE_UNLOCK_KEY);
          window.sessionStorage.removeItem(STORAGE_PASSCODE_KEY);
        } catch { }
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
          } catch { }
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
    } catch { }
    setIsUnlocked(true);
    setPasscodeInput('');
  };

  const handleSignOut = () => {
    try {
      window.sessionStorage.removeItem(STORAGE_UNLOCK_KEY);
      window.sessionStorage.removeItem(STORAGE_PASSCODE_KEY);
    } catch { }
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
    const currentlyActive = doc.isActive !== false && doc.status !== 'suspended';
    const nextActive = !currentlyActive;
    const nextStatus = nextActive ? 'active' : 'suspended';
    try {
      let updated = null;
      try {
        updated = await updateAdminDoctorStatus(doc.id, nextActive);
      } catch (err) {
        if (!isServerUnavailableError(err)) throw err;
      }

      commitDoctors(
        doctors.map((d) =>
          d.id === doc.id
            ? normalizeDoctorRecord({ ...d, ...(updated || {}), isActive: nextActive, status: nextStatus })
            : d
        )
      );
      showToast(`${doc.name} is now ${nextActive ? 'Active' : 'Inactive (Deactivated)'}.`);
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
    const currentlyActive = pat.isActive !== false && pat.status !== 'deactivated';
    const nextActive = !currentlyActive;
    const nextStatus = nextActive ? 'active' : 'deactivated';
    try {
      let updated = null;
      try {
        updated = await updateAdminPatientStatus(pat.id, nextActive);
      } catch (err) {
        if (!isServerUnavailableError(err)) throw err;
      }

      commitPatients(
        patients.map((p) =>
          p.id === pat.id
            ? { ...p, ...(updated || {}), isActive: nextActive, status: nextStatus }
            : p
        )
      );
      showToast(`${pat.name} marked ${nextActive ? 'Active' : 'Deactivated'}.`);
    } catch (err) {
      setBannerError(err.message || 'Failed to update patient status.');
    }
  };

  const handleQuickReassignPatient = async (pat, nextDoctorId) => {
    if (!pat?.id) return;
    setBannerError('');
    const cleanDocId = nextDoctorId ? String(nextDoctorId).trim() : '';
    const targetDoc = cleanDocId ? doctors.find((d) => d.id === cleanDocId) || null : null;
    if (targetDoc && (targetDoc.status === 'suspended' || targetDoc.isActive === false)) {
      setBannerError('Cannot assign patient to a deactivated clinician.');
      return;
    }
    try {
      let updated = null;
      try {
        updated = await assignAdminPatientDoctor(pat.id, cleanDocId || null);
      } catch (err) {
        if (!isServerUnavailableError(err)) throw err;
      }

      commitPatients(
        patients.map((p) => {
          if (p.id !== pat.id) return p;
          return {
            ...p,
            ...(updated || {}),
            doctorId: updated?.doctorId !== undefined ? updated.doctorId : (targetDoc?.id || null),
            assignedDoctorId:
              updated?.assignedDoctorId !== undefined ? updated.assignedDoctorId : (targetDoc?.id || null),
            assignedDoctor:
              updated?.assignedDoctor !== undefined ? updated.assignedDoctor : (targetDoc?.name || null),
            doctor:
              updated?.doctor !== undefined
                ? updated.doctor
                : targetDoc
                  ? {
                      id: targetDoc.id,
                      name: targetDoc.name,
                      specialty: targetDoc.specialty || targetDoc.specialization || '',
                    }
                  : null,
          };
        })
      );
      showToast(
        targetDoc
          ? `Assigned ${pat.name} to ${targetDoc.name} (analytics & logs preserved).`
          : `Unassigned ${pat.name} (analytics & logs preserved).`
      );
    } catch (err) {
      setBannerError(err.message || 'Failed to reassign clinician.');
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

  const handleClearChatConfirm = async () => {
    if (!confirmClearChatPatient) return;
    setBannerError('');
    setIsClearingChat(true);
    const targetId = confirmClearChatPatient.id;
    const targetName = confirmClearChatPatient.name;
    try {
      let clearedRes = null;
      try {
        clearedRes = await clearAdminPatientChat(targetId);
      } catch (err) {
        if (!isServerUnavailableError(err)) throw err;
      }

      const targetPat = patients.find((p) => p.id === targetId);
      const assignedDoc = targetPat ? getPatientAssignedDoctor(targetPat, doctors) : doctors[0];
      const rawDocName = String(assignedDoc?.shortName || assignedDoc?.name || 'Alex Vance').trim();
      const cleanDocName = rawDocName.replace(/^dr\.?\s+/i, '').trim() || 'Alex Vance';
      const docSpecialty = String(
        assignedDoc?.specialty || assignedDoc?.specialization || 'Upper-Body Rehabilitation'
      ).trim();
      const problemLabel = targetPat?.problem || targetPat?.condition || 'Upper-Body Rehabilitation';
      const fallbackWelcome = {
        id: `msg-welcome-${targetId}-${Date.now()}`,
        patientId: targetId,
        sender: 'doctor',
        sender_id: assignedDoc?.id || 'doctor',
        receiver_id: targetId,
        text: `Hello ${targetName}, I'm Dr. ${cleanDocName} (${docSpecialty}). I've reviewed your ${problemLabel} intake and will allocate your upper-body tele-rehab exercises shortly. Let me know how you're feeling today.`,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };
      const nextMessages = Array.isArray(clearedRes?.messages) && clearedRes.messages.length > 0
        ? clearedRes.messages
        : (Array.isArray(clearedRes?.patient?.messages) && clearedRes.patient.messages.length > 0
            ? clearedRes.patient.messages
            : [fallbackWelcome]);

      commitPatients(
        patients.map((p) => (p.id === targetId ? { ...p, messages: nextMessages } : p))
      );
      showToast(`Cleared doctor–patient chat for ${targetName} and reset default welcome message.`);
      setConfirmClearChatPatient(null);
    } catch (err) {
      setBannerError(err.message || 'Failed to clear doctor–patient chat.');
    } finally {
      setIsClearingChat(false);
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

  const activeDoctorsList = doctors.filter((d) => d.status !== 'suspended' && d.isActive !== false);

  const filteredDoctors = doctors.filter((doc) => {
    const q = docSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      doc.name?.toLowerCase().includes(q) ||
      doc.email?.toLowerCase().includes(q) ||
      doc.specialty?.toLowerCase().includes(q) ||
      doc.specialization?.toLowerCase().includes(q) ||
      doc.license?.toLowerCase().includes(q)
    );
  });

  const filteredPatients = patients.filter((p) => {
    const { doctor, assignedDoctor, assignedDoctorId } = getPatientAssignedDoctor(p, doctors);
    const hasDoctor = Boolean(doctor || assignedDoctorId || (assignedDoctor || '').trim());
    const patActive = p.isActive !== false && p.status !== 'deactivated';
    if (patientFilter === 'assigned' && !hasDoctor) return false;
    if (patientFilter === 'unassigned' && hasDoctor) return false;
    if (patientFilter === 'active' && !patActive) return false;
    if (patientFilter === 'deactivated' && patActive) return false;

    const q = patientSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      p.name?.toLowerCase().includes(q) ||
      p.email?.toLowerCase().includes(q) ||
      p.problem?.toLowerCase().includes(q) ||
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
                Clinician Consistency, Doctor–Patient Assignments &amp; Account Access
              </p>
            </div>
          </div>

          <nav className="flex items-center flex-wrap gap-1 bg-slate-100 p-1 rounded-2xl border border-slate-200/80">
            <button
              type="button"
              onClick={() => setActiveTab('review')}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${activeTab === 'review'
                ? 'bg-white text-sky-700 shadow-sm border border-sky-200/70'
                : 'text-slate-600 hover:text-slate-900'
                }`}
            >
              <Activity size={14} />
              <span>Consistency &amp; Review</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('doctors')}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${activeTab === 'doctors'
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
              className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${activeTab === 'patients'
                ? 'bg-white text-sky-700 shadow-sm border border-sky-200/70'
                : 'text-slate-600 hover:text-slate-900'
                }`}
            >
              <Users size={14} />
              <span>Patients &amp; Allotment</span>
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
                  className={`text-xs font-semibold px-2 py-0.5 rounded-full border ${kpis.unassignedPatients > 0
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
                Completed Sessions
              </p>
              <div className="flex items-baseline gap-2 mt-1">
                <span className="text-2xl font-black text-slate-900">
                  {patients.reduce((sum, p) => sum + (p.sessionsCompleted ?? p.exerciseLogs?.length ?? 0), 0)}
                </span>
                <span className="text-xs font-semibold text-slate-500">
                  logged across cohort
                </span>
              </div>
            </div>
            <div className="w-11 h-11 rounded-2xl bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center justify-center">
              <CheckCircle2 size={20} />
            </div>
          </div>
        </section>

        {/* ================================================================= */}
        {/* DEFAULT TAB — DOCTOR CONSISTENCY & ASSIGNMENT REVIEW              */}
        {/* ================================================================= */}
        {activeTab === 'review' && (
          <div className="space-y-6">
            {/* SECTION 1: DOCTOR CONSISTENCY & WORKLOAD CARDS */}
            <section className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-black text-slate-900 tracking-tight flex items-center gap-2">
                    <Activity size={17} className="text-sky-600" />
                    <span>Doctor Consistency &amp; Workload Cards</span>
                  </h2>
                  <p className="text-xs text-slate-600">
                    Real-time clinical engagement, assigned caseload, exercises allocated, and pending pain alerts per specialist.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('doctors')}
                  className="px-3 py-1.5 rounded-xl bg-white/85 hover:bg-white text-sky-800 border border-sky-200 text-xs font-bold shadow-xs cursor-pointer"
                >
                  + Onboard / Edit Doctors
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                {doctorConsistencyCards.map((doc) => (
                  <div
                    key={doc.id}
                    className={`glass-panel rounded-2xl p-5 backdrop-blur-xl border shadow-sm transition-all flex flex-col justify-between gap-4 ${
                      !doc.isDocActive
                        ? 'bg-slate-50/85 border-rose-200/80 opacity-85'
                        : doc.needsAttention
                          ? 'bg-white/90 border-amber-300/90 ring-1 ring-amber-200/70'
                          : 'bg-white/85 border-white/95'
                    }`}
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="text-sm font-black text-slate-900 truncate">{doc.name}</h3>
                          <p className="text-[11px] text-slate-500 truncate">{doc.email}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleToggleDoctorStatus(doc)}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-black uppercase border cursor-pointer shrink-0 transition-colors ${
                            doc.isDocActive
                              ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border-emerald-200'
                              : 'bg-rose-50 hover:bg-rose-100 text-rose-700 border-rose-200'
                          }`}
                          title={doc.isDocActive ? 'Click to deactivate doctor' : 'Click to reactivate doctor'}
                        >
                          <Power size={10} />
                          <span>{doc.isDocActive ? 'Active' : 'Inactive'}</span>
                        </button>
                      </div>

                      <div className="flex items-center flex-wrap gap-1.5">
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-sky-50 text-sky-800 border border-sky-200">
                          {doc.resolvedSpecialty}
                        </span>
                        {doc.needsAttention && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-amber-50 text-amber-800 border border-amber-200">
                            <AlertCircle size={10} />
                            <span>
                              {doc.pendingPainAlerts > 0
                                ? 'Needs Pain Review'
                                : 'Inactive > 48h'}
                            </span>
                          </span>
                        )}
                      </div>

                      <div className="grid grid-cols-3 gap-2 pt-1">
                        <div className="rounded-xl bg-slate-50/90 border border-slate-200/70 p-2.5 text-center">
                          <div className="text-base font-black text-slate-900">
                            {doc.activePatientsCount}
                          </div>
                          <div className="text-[10px] font-semibold text-slate-500">Patients</div>
                        </div>
                        <div className="rounded-xl bg-slate-50/90 border border-slate-200/70 p-2.5 text-center">
                          <div className="text-base font-black text-slate-900">
                            {doc.exercisesPrescribedCount}
                          </div>
                          <div className="text-[10px] font-semibold text-slate-500">Exercises</div>
                        </div>
                        <div
                          className={`rounded-xl border p-2.5 text-center ${
                            doc.pendingPainAlerts > 0
                              ? 'bg-rose-50/90 border-rose-200'
                              : 'bg-slate-50/90 border-slate-200/70'
                          }`}
                        >
                          <div
                            className={`text-base font-black ${
                              doc.pendingPainAlerts > 0 ? 'text-rose-700' : 'text-slate-900'
                            }`}
                          >
                            {doc.pendingPainAlerts}
                          </div>
                          <div className="text-[10px] font-semibold text-slate-500">Pain Alerts</div>
                        </div>
                      </div>
                    </div>

                    <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2 text-[11px]">
                      <span className="inline-flex items-center gap-1.5 text-slate-600 font-semibold">
                        <Clock size={12} className={doc.isStale ? 'text-amber-600' : 'text-sky-600'} />
                        <span>
                          Last Active:{' '}
                          <strong className={doc.isStale ? 'text-amber-700' : 'text-slate-800'}>
                            {doc.lastActiveAt
                              ? new Date(doc.lastActiveAt).toLocaleString([], {
                                  month: 'short',
                                  day: 'numeric',
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })
                              : 'Never logged in'}
                          </strong>
                        </span>
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </section>

            {/* SECTION 2: DOCTOR-PATIENT RELATIONSHIP TABLE */}
            <section className="glass-panel bg-white/90 backdrop-blur-xl rounded-2xl border border-sky-900/10 shadow-sm overflow-hidden">
              <div className="p-4 sm:p-5 border-b border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-black text-slate-900 tracking-tight flex items-center gap-2">
                    <Users size={17} className="text-sky-600" />
                    <span>Doctor–Patient Relationship Table ({filteredPatients.length})</span>
                  </h2>
                  <p className="text-xs text-slate-500">
                    Review auto-matched specialists, reassign clinicians anytime, or toggle Patient ID activation.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200/70">
                    {['all', 'active', 'deactivated', 'unassigned'].map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => setPatientFilter(mode)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold capitalize cursor-pointer ${
                          patientFilter === mode
                            ? 'bg-white text-sky-700 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {mode}
                      </button>
                    ))}
                  </div>

                  <div className="relative w-full sm:w-56">
                    <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={patientSearch}
                      onChange={(e) => setPatientSearch(e.target.value)}
                      placeholder="Filter patient, problem, doctor..."
                      className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 text-xs bg-white focus:border-sky-500 outline-none"
                    />
                  </div>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50/90 text-slate-500 font-bold uppercase tracking-wider border-b border-slate-200/70">
                    <tr>
                      <th className="px-4 py-3">Patient</th>
                      <th className="px-4 py-3">Registered Problem</th>
                      <th className="px-4 py-3">Assigned Doctor (Quick Reassign)</th>
                      <th className="px-4 py-3 text-center">Sessions &amp; Pain</th>
                      <th className="px-4 py-3 text-right">Patient ID Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredPatients.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                          No patients match the current filter.
                        </td>
                      </tr>
                    ) : (
                      filteredPatients.map((pat) => {
                        const resolved = getPatientAssignedDoctor(pat, doctors);
                        const currentDocId = pat.doctorId || pat.assignedDoctorId || resolved.assignedDoctorId || '';
                        const isPatActive = pat.isActive !== false && pat.status !== 'deactivated';
                        const prescribedCount = buildPatientAllotmentDraft(pat, videos).length;
                        const sortedPain = [...(pat.painLogs || [])].sort(
                          (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
                        );
                        const latestPainTs = pat.latestPainLogAt || sortedPain[0]?.createdAt || null;

                        return (
                          <tr key={pat.id} className="hover:bg-sky-50/30 transition-colors">
                            <td className="px-4 py-3.5">
                              <div className="font-bold text-slate-900">{pat.name}</div>
                              <div className="text-[11px] font-mono text-slate-400">
                                {pat.id}
                                {pat.email ? ` • ${pat.email}` : ''}
                              </div>
                            </td>
                            <td className="px-4 py-3.5">
                              <span className="inline-flex px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-sky-50 text-sky-800 border border-sky-200">
                                {pat.problem || pat.condition || 'General Rehab'}
                              </span>
                            </td>
                            <td className="px-4 py-3.5">
                              <select
                                value={currentDocId}
                                onChange={(e) => handleQuickReassignPatient(pat, e.target.value)}
                                aria-label={`Assign doctor for ${pat.name}`}
                                className="w-full max-w-[230px] bg-white border border-slate-200 rounded-xl px-2.5 py-1.5 text-xs font-semibold text-slate-800 focus:border-sky-500 outline-none cursor-pointer"
                              >
                                <option value="">Unassigned</option>
                                {doctors.map((d) => {
                                  const active = d.isActive !== false && d.status !== 'suspended';
                                  return (
                                    <option key={d.id} value={d.id} disabled={!active}>
                                      {d.name} ({d.specialty || d.specialization})
                                      {!active ? ' — Inactive' : ''}
                                    </option>
                                  );
                                })}
                              </select>
                            </td>
                            <td className="px-4 py-3.5 text-center">
                              <div className="font-black text-slate-800">
                                {pat.sessionsCompleted ?? pat.exerciseLogs?.length ?? 0} sessions
                              </div>
                              <div className="flex items-center justify-center gap-2 mt-0.5 text-[10px] text-slate-500">
                                {latestPainTs ? (
                                  <span className="inline-flex items-center gap-1 text-rose-600 font-semibold">
                                    <HeartPulse size={10} />
                                    {new Date(latestPainTs).toLocaleDateString([], {
                                      month: 'short',
                                      day: 'numeric',
                                    })}
                                  </span>
                                ) : (
                                  <span>No pain logs</span>
                                )}
                                <button
                                  type="button"
                                  onClick={() => openManageExercises(pat)}
                                  className="text-sky-700 font-bold hover:underline cursor-pointer"
                                >
                                  ({prescribedCount} ex.)
                                </button>
                              </div>
                            </td>
                            <td className="px-4 py-3.5 text-right whitespace-nowrap space-x-1.5">
                              <button
                                type="button"
                                onClick={() => setConfirmClearChatPatient(pat)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 text-xs font-bold cursor-pointer transition-colors"
                                title="Clear doctor–patient chat history"
                              >
                                <MessageSquare size={12} />
                                <span>
                                  Clear Chat{(pat.messages?.length || 0) > 0 ? ` (${pat.messages.length})` : ''}
                                </span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleTogglePatientStatus(pat)}
                                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-extrabold border cursor-pointer transition-all shadow-2xs ${
                                  isPatActive
                                    ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border-emerald-200'
                                    : 'bg-rose-50 hover:bg-rose-100 text-rose-700 border-rose-200'
                                }`}
                              >
                                <Power size={12} />
                                <span>{isPatActive ? 'Active' : 'Deactivated'}</span>
                              </button>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        )}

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
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredDoctors.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                          No matching clinicians found.
                        </td>
                      </tr>
                    ) : (
                      filteredDoctors.map((doc) => {
                        const assignedCount = countAssignedPatientsForDoctor(patients, doc, doctors);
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
                            <td className="px-4 py-3.5">
                              <span
                                className={`inline-flex px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase ${doc.status === 'suspended'
                                  ? 'bg-rose-50 text-rose-700 border border-rose-200'
                                  : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                  }`}
                              >
                                {doc.status}
                              </span>
                              <div className="text-[10px] text-slate-500 mt-1">
                                {doc.lastActiveAt
                                  ? `Active ${new Date(doc.lastActiveAt).toLocaleString([], {
                                      month: 'short',
                                      day: 'numeric',
                                      hour: '2-digit',
                                      minute: '2-digit',
                                    })}`
                                  : 'No activity logged yet'}
                              </div>
                            </td>
                            <td className="px-4 py-3.5 text-right space-x-1.5 whitespace-nowrap">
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
                                className={`px-2.5 py-1 rounded-lg font-bold cursor-pointer ${doc.status === 'suspended'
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
                      className={`px-3 py-1 rounded-xl text-xs font-bold capitalize cursor-pointer border ${patientFilter === mode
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
                                className={`inline-flex px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase ${pat.status === 'deactivated'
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
                                onClick={() => setConfirmClearChatPatient(pat)}
                                className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 font-bold cursor-pointer inline-flex items-center gap-1 align-middle"
                                title="Clear doctor–patient chat history"
                              >
                                <MessageSquare size={12} />
                                <span>Clear Chat{(pat.messages?.length || 0) > 0 ? ` (${pat.messages.length})` : ''}</span>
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

      {/* Confirmation Modal: Clear Doctor–Patient Chat */}
      {confirmClearChatPatient && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-sm w-full p-6 space-y-4 shadow-2xl border border-slate-200">
            <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
              <MessageSquare size={18} className="text-sky-600" />
              <span>Clear Doctor–Patient Chat</span>
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Clear all doctor–patient chat messages for <strong>{confirmClearChatPatient.name}</strong>? Prescribed exercises, workout logs, and pain logs will remain untouched.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmClearChatPatient(null)}
                disabled={isClearingChat}
                className="px-4 py-2 rounded-xl bg-slate-100 text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleClearChatConfirm}
                disabled={isClearingChat}
                className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold cursor-pointer disabled:opacity-60"
              >
                {isClearingChat ? 'Clearing...' : 'Clear Chat'}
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
    </div>
  );
}

