import React, { useState, useEffect, useCallback } from 'react';
import Sidebar from './components/Sidebar';
import PatientWorkspace from './components/PatientWorkspace';
import PatientPortal from './components/PatientPortal';
import {
  initialPatients,
  normalizeAssignedExercises,
  cleanClinicalMessages,
  cleanClinicalNotifications,
  getExerciseDedupKey,
  getStoredPatientExercises,
  saveStoredPatientExercises,
} from './data/mockData';
import { isGymOrLegacyVideo } from './data/verifiedExercises';
import {
  getStoredWorkoutLogs,
  saveStoredWorkoutLogs,
  computePatientAnalytics,
} from './utils/workoutAnalytics';
import { getStoredPainLogs, saveStoredPainLogs } from './utils/painAnalytics';
import { fetchPatients, fetchVideos, sendMessage, assignVideo, getSocket, fetchDoctors } from './api/client';
import { isPatientAssignedToDoctor } from './utils/doctorHelpers';
import {
  ensureInitialDoctorsList,
  ensureVerifiedVideoLibrary,
  getStoredVideoLibrary,
  saveStoredVideoLibrary,
  getPatientAssignedDoctor,
} from './utils/adminStore';

function hydratePatientWithRealAnalytics(patient) {
  if (!patient || !patient.id) return patient;
  const serverExerciseLogs = Array.isArray(patient.exerciseLogs)
    ? patient.exerciseLogs
    : (Array.isArray(patient.logs) ? patient.logs : []);
  const logs = getStoredWorkoutLogs(patient.id, serverExerciseLogs);
  const painLogs = getStoredPainLogs(patient.id, Array.isArray(patient.painLogs) ? patient.painLogs : []);
  const metrics = computePatientAnalytics(logs);
  return {
    ...patient,
    exerciseLogs: logs,
    logs,
    painLogs,
    activeVideos: Array.isArray(patient.activeVideos) ? patient.activeVideos : [],
    messages: Array.isArray(patient.messages) ? patient.messages : [],
    notifications: Array.isArray(patient.notifications) ? patient.notifications : [],
    adherenceScore: metrics.consistencyPct,
    consistencyStreak: metrics.streak,
    progressData: metrics.weeklyGraph,
  };
}

import TopNav from './components/TopNav';
import AnalyticsDashboard from './components/AnalyticsDashboard';
import Dashboard from './components/Dashboard';
import DoctorProfileModal from './components/DoctorProfileModal';
import LandingPage from './components/LandingPage';
import HospitalAdminPortal from './components/HospitalAdminPortal';
import AuraBackground from './components/AuraBackground';
import { initialVerifiedDoctors } from './data/doctorData';

function App() {
  const [patients, setPatients] = useState(() => {
    try {
      const saved = localStorage.getItem('virtuheal_patients');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const initialLib = getStoredVideoLibrary();
          // Filter out deprecated demo patients (Sarah Jenkins, Marcus Chen, Elena Rodriguez)
          const nonOldDemo = parsed.filter(p => !['Sarah Jenkins', 'Marcus Chen', 'Elena Rodriguez'].includes(p.name));

          // Ensure Shirish Poudel is the primary patient assigned to Dr. Alex
          const existingShirish = nonOldDemo.find(p => p.name === 'Shirish Poudel' || p.id === 'p1');

          const finalShirish = existingShirish
            ? {
              ...initialPatients[0],
              ...existingShirish,
              name: existingShirish.name || 'Shirish Poudel',
              condition: existingShirish.condition || initialPatients[0].condition,
              activeVideos: (() => {
                const storedShirish = getStoredPatientExercises('p1', null);
                if (storedShirish !== null) {
                  return normalizeAssignedExercises(storedShirish, [], initialLib);
                }
                if (Array.isArray(existingShirish?.activeVideos)) {
                  return normalizeAssignedExercises(existingShirish.activeVideos, [], initialLib);
                }
                return [];
              })(),
              messages: cleanClinicalMessages(existingShirish.messages || [], initialLib),
              notifications: cleanClinicalNotifications(existingShirish.notifications || [], initialLib),
              assignedDoctor: existingShirish.assignedDoctor !== undefined
                ? existingShirish.assignedDoctor
                : initialPatients[0].assignedDoctor,
              assignedDoctorId: existingShirish.assignedDoctorId !== undefined
                ? existingShirish.assignedDoctorId
                : (existingShirish.assignedDoctor === null ? null : 'doc_1'),
            }
            : initialPatients[0];

          const userAddedPatients = nonOldDemo
            .filter(p => p.name !== 'Shirish Poudel' && p.id !== 'p1')
            .map(p => ({
              ...p,
              // Strictly isolate per-patient exercises keyed by exercises_<patientId>; filter strictly to verified exercises
              activeVideos: normalizeAssignedExercises(
                getStoredPatientExercises(
                  p.id,
                  Array.isArray(p.activeVideos) ? p.activeVideos : []
                ),
                [],
                initialLib
              ),
              messages: cleanClinicalMessages(p.messages || [], initialLib),
              notifications: cleanClinicalNotifications(p.notifications || [], initialLib),
            }));
          const merged = [finalShirish, ...userAddedPatients].map(hydratePatientWithRealAnalytics);
          try {
            localStorage.setItem('virtuheal_patients', JSON.stringify(merged));
            merged.forEach(pt => {
              saveStoredPatientExercises(pt.id, pt.activeVideos || []);
              saveStoredWorkoutLogs(pt.id, pt.exerciseLogs || []);
            });
          } catch { }
          return merged;
        }
      }
    } catch { }
    return initialPatients.map(hydratePatientWithRealAnalytics);
  });

  const [selectedPatientId, setSelectedPatientId] = useState(() => {
    try {
      const savedRole = sessionStorage.getItem('virtuheal_auth_role');
      const savedId = sessionStorage.getItem('virtuheal_selected_patient_id');
      if (savedId) return savedId;
      if (savedRole === 'doctor') return null;
      return initialPatients[0]?.id || null;
    } catch {
      return null;
    }
  });

  const [currentView, setCurrentView] = useState(() => {
    try {
      const savedRole = sessionStorage.getItem('virtuheal_auth_role');
      const savedView = sessionStorage.getItem('virtuheal_current_view');
      if (savedView) {
        if (savedRole === 'doctor' && savedView === 'portal') return 'dashboard';
        if (savedRole === 'patient' && savedView !== 'portal') return 'portal';
        return savedView;
      }
      return savedRole === 'doctor' ? 'dashboard' : 'portal';
    } catch {
      return 'portal';
    }
  }); // 'portal' for patient; 'dashboard' | 'patients' | 'analytics' for doctor
  const [isBackendConnected, setIsBackendConnected] = useState(false);
  const [isRegisterModalOpen, setIsRegisterModalOpen] = useState(false);
  const [targetedNotification, setTargetedNotification] = useState(null);
  const [unreadByPatient, setUnreadByPatient] = useState({});
  const selectedPatientIdRef = React.useRef(selectedPatientId);
  React.useEffect(() => {
    selectedPatientIdRef.current = selectedPatientId;
  }, [selectedPatientId]);

  const handleSelectPatientWithRead = React.useCallback((pid) => {
    setSelectedPatientId(pid);
    if (pid) {
      setUnreadByPatient((prev) => {
        if (!prev[pid]) return prev;
        const next = { ...prev };
        delete next[pid];
        return next;
      });
    }
  }, []);

  // Authentication & Active Role State
  // authRole: 'landing' | 'patient' | 'doctor' | 'admin'
  const [authRole, setAuthRole] = useState(() => {
    try {
      if (typeof window !== 'undefined' && window.location.pathname === '/admin') {
        return 'admin';
      }
      const saved = sessionStorage.getItem('virtuheal_auth_role');
      if (typeof window !== 'undefined' && window.location.pathname === '/doctor' && saved === 'doctor') {
        return 'doctor';
      }
      if (saved && ['landing', 'patient', 'doctor', 'admin'].includes(saved)) return saved;
      return 'landing';
    } catch {
      return 'landing';
    }
  });

  // Clinician & Doctor Profile State - persisted across sessions & reload
  const [verifiedDoctors, setVerifiedDoctors] = useState(() => {
    try {
      const saved = localStorage.getItem('virtuheal_doctors');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return ensureInitialDoctorsList(parsed);
        }
      }
    } catch { }
    return ensureInitialDoctorsList(initialVerifiedDoctors);
  });

  // Master Hospital Video Library State - shared cleanly between Admin Portal and Doctor Portal
  const [videoLibrary, setVideoLibrary] = useState(() => getStoredVideoLibrary());

  useEffect(() => {
    saveStoredVideoLibrary(videoLibrary);
  }, [videoLibrary]);

  const [currentDoctor, setCurrentDoctor] = useState(() => {
    try {
      const savedDocId = sessionStorage.getItem('virtuheal_doctor_id');
      if (savedDocId) {
        const savedDocs = localStorage.getItem('virtuheal_doctors');
        const list = savedDocs ? JSON.parse(savedDocs) : initialVerifiedDoctors;
        const matched = list.find(d => d.id === savedDocId);
        if (matched) return matched;
      }
    } catch { }
    return initialVerifiedDoctors[0];
  });
  const [isDoctorProfileModalOpen, setIsDoctorProfileModalOpen] = useState(false);
  const [profileModalDoctor, setProfileModalDoctor] = useState(null);

  // Persist verifiedDoctors to localStorage
  useEffect(() => {
    try {
      localStorage.setItem('virtuheal_doctors', JSON.stringify(verifiedDoctors));
    } catch { }
  }, [verifiedDoctors]);

  // Persist session role and active IDs across browser refreshes
  useEffect(() => {
    try {
      if (authRole) {
        sessionStorage.setItem('virtuheal_auth_role', authRole);
      } else {
        sessionStorage.removeItem('virtuheal_auth_role');
      }
    } catch { }
  }, [authRole]);

  useEffect(() => {
    try {
      if (selectedPatientId) {
        sessionStorage.setItem('virtuheal_selected_patient_id', selectedPatientId);
      }
    } catch { }
  }, [selectedPatientId]);

  useEffect(() => {
    try {
      if (currentDoctor?.id) {
        sessionStorage.setItem('virtuheal_doctor_id', currentDoctor.id);
      }
    } catch { }
  }, [currentDoctor]);

  useEffect(() => {
    try {
      if (currentView) {
        sessionStorage.setItem('virtuheal_current_view', currentView);
      }
    } catch { }
  }, [currentView]);

  // Always save patients, per-patient exercises (`exercises_<patientId>`), and chat history
  useEffect(() => {
    try {
      localStorage.setItem('virtuheal_patients', JSON.stringify(patients));
      patients.forEach((p) => {
        if (p?.id) {
          saveStoredPatientExercises(p.id, p.activeVideos || []);
          saveStoredWorkoutLogs(p.id, p.exerciseLogs || []);
          saveStoredPainLogs(p.id, p.painLogs || []);
        }
      });
    } catch { }
  }, [patients]);

  const navigateRoute = useCallback((role, pathname) => {
    setAuthRole(role);
    try {
      if (typeof window !== 'undefined' && pathname && window.location.pathname !== pathname) {
        window.history.pushState({ role }, '', pathname);
      }
    } catch { }
  }, []);

  useEffect(() => {
    const handlePopState = () => {
      try {
        const path = window.location.pathname;
        if (path === '/admin') {
          setAuthRole('admin');
        } else if (path === '/doctor') {
          setAuthRole(sessionStorage.getItem('virtuheal_auth_role') === 'doctor' ? 'doctor' : 'landing');
        } else {
          setAuthRole('landing');
        }
      } catch { }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const handleLogout = useCallback(() => {
    try {
      sessionStorage.removeItem('virtuheal_auth_role');
      sessionStorage.removeItem('virtuheal_selected_patient_id');
      sessionStorage.removeItem('virtuheal_doctor_id');
      sessionStorage.removeItem('virtuheal_current_view');
    } catch { }
    navigateRoute('landing', '/');
  }, [navigateRoute]);

  const refreshPatientsFromServer = useCallback(() => {
    return fetchPatients()
      .then(data => {
        if (Array.isArray(data)) {
          const currentLib = getStoredVideoLibrary();
          setPatients(prev => {
            const validData = data.filter(p => !['Sarah Jenkins', 'Marcus Chen', 'Elena Rodriguez'].includes(p.name));
            return validData.map(serverPat => {
              const localPat = prev.find(p => p.id === serverPat.id || (p.name === serverPat.name && p.name === 'Shirish Poudel'));
              const normalizedServerVideos = normalizeAssignedExercises(serverPat.activeVideos || [], [], currentLib);

              if (!localPat) {
                return hydratePatientWithRealAnalytics({
                  ...serverPat,
                  activeVideos: normalizedServerVideos,
                  messages: cleanClinicalMessages(serverPat.messages || [], currentLib),
                  notifications: cleanClinicalNotifications(serverPat.notifications || [], currentLib),
                });
              }

              const cleanServerMsgs = cleanClinicalMessages(serverPat.messages || [], currentLib);
              const cleanLocalMsgs = cleanClinicalMessages(localPat.messages || [], currentLib);
              const serverMsgIds = new Set(cleanServerMsgs.map(m => m.id));
              const localExtraMsgs = cleanLocalMsgs.filter(m => !serverMsgIds.has(m.id));

              return hydratePatientWithRealAnalytics({
                ...serverPat,
                condition: serverPat.condition || localPat.condition,
                activeVideos: serverPat.activeVideos !== undefined
                  ? normalizedServerVideos
                  : normalizeAssignedExercises(localPat.activeVideos || [], [], currentLib),
                messages: [...cleanServerMsgs, ...localExtraMsgs],
                notifications: cleanClinicalNotifications(
                  serverPat.notifications ?? localPat.notifications ?? [],
                  currentLib
                ),
                painLogs: serverPat.painLogs ?? localPat.painLogs ?? [],
                assignedDoctor: serverPat.assignedDoctor !== undefined ? serverPat.assignedDoctor : localPat.assignedDoctor,
                assignedDoctorId: serverPat.assignedDoctorId !== undefined ? serverPat.assignedDoctorId : localPat.assignedDoctorId,
                status: serverPat.status || localPat.status || 'active',
                medicalReport: serverPat.medicalReport || localPat.medicalReport,
                exerciseLogs: getStoredWorkoutLogs(
                  serverPat.id,
                  [...(serverPat.exerciseLogs || []), ...(localPat.exerciseLogs || [])]
                ),
              });
            });
          });
          setIsBackendConnected(true);
        }
      })
      .catch(err => {
        console.warn('Backend not currently reachable, continuing with local data:', err.message);
      });
  }, []);

  // Sync initial patient, doctor, and master video library data from PostgreSQL backend
  useEffect(() => {
    refreshPatientsFromServer();
    fetchDoctors()
      .then((docs) => {
        if (Array.isArray(docs) && docs.length > 0) {
          const normalized = ensureInitialDoctorsList(docs);
          setVerifiedDoctors(normalized);
          try {
            localStorage.setItem('virtuheal_doctors', JSON.stringify(normalized));
          } catch { }
        }
      })
      .catch(() => { });
    fetchVideos({ includeInactive: 'true' })
      .then((vids) => {
        if (Array.isArray(vids) && vids.length > 0) {
          const normalizedVids = ensureVerifiedVideoLibrary(vids);
          saveStoredVideoLibrary(normalizedVids);
          setVideoLibrary(normalizedVids);
        }
      })
      .catch(() => { });
  }, [refreshPatientsFromServer]);

  // Socket.IO real-time listener for patient completions, updates, and messages
  useEffect(() => {
    const socket = getSocket();
    if (!socket) return;

    // Join therapist room so doctor gets real-time telemetry across all patients
    socket.emit('joinTherapistRoom');

    const handlePatientUpdated = (updatedPatient) => {
      if (!updatedPatient?.id) return;
      const currentLib = getStoredVideoLibrary();
      setPatients(prev => prev.map(p => {
        if (p.id !== updatedPatient.id) return p;
        const nextActiveVideos = normalizeAssignedExercises(
          updatedPatient.activeVideos !== undefined ? updatedPatient.activeVideos : p.activeVideos,
          [],
          currentLib
        );
        saveStoredPatientExercises(p.id, nextActiveVideos);
        return hydratePatientWithRealAnalytics({
          ...p,
          ...updatedPatient,
          messages: cleanClinicalMessages(
            updatedPatient.messages !== undefined ? updatedPatient.messages : (p.messages || []),
            currentLib
          ),
          notifications: cleanClinicalNotifications(
            updatedPatient.notifications !== undefined ? updatedPatient.notifications : (p.notifications || []),
            currentLib
          ),
          painLogs: updatedPatient.painLogs ?? p.painLogs ?? [],
          activeVideos: nextActiveVideos,
        });
      }));
    };

    const handleIncomingMessage = (payload) => {
      if (!payload) return;
      const message = payload.message || payload;
      const patientId = payload.patientId || message.patientId || message.patient_id;
      if (!patientId || !message || isGymOrLegacyVideo(message)) return;

      const incomingText = (message.text || message.message_text || '').trim();
      const incomingSender = message.sender || message.sender_id || '';
      const incomingVideo = message.videoUrl || '';

      setPatients(prev => prev.map(p => {
        if (p.id === patientId) {
          const existing = p.messages || [];
          // Deduplicate by ID or identical content/sender/attachment
          const isDuplicate = existing.some(m => {
            if (m.id && message.id) return m.id === message.id;
            const mText = (m.text || m.message_text || '').trim();
            const mSender = m.sender || m.sender_id || '';
            const mVideo = m.videoUrl || '';
            return mSender === incomingSender && mText === incomingText && mVideo === incomingVideo;
          });
          if (isDuplicate) return p;

          if (incomingSender === 'patient' && patientId !== selectedPatientIdRef.current) {
            setUnreadByPatient((prevUnread) => ({
              ...prevUnread,
              [patientId]: (prevUnread[patientId] || 0) + 1,
            }));
          }

          return {
            ...p,
            messages: [...existing, message]
          };
        }
        return p;
      }));
    };

    const handleVideoAssigned = ({ patientId, assignment, message }) => {
      if (!patientId || !assignment || isGymOrLegacyVideo(assignment)) return;
      const incomingKey = getExerciseDedupKey(assignment);
      const currentLib = getStoredVideoLibrary();

      setPatients(prev => prev.map(p => {
        if (p.id === patientId) {
          const existingVideos = p.activeVideos || [];
          const matchedExisting = existingVideos.some(v =>
            (incomingKey && getExerciseDedupKey(v) === incomingKey) || v.id === assignment.id
          );
          const nextVideos = matchedExisting
            ? normalizeAssignedExercises(
              existingVideos.map(v =>
                ((incomingKey && getExerciseDedupKey(v) === incomingKey) || v.id === assignment.id)
                  ? { ...v, ...assignment }
                  : v
              ),
              [],
              currentLib
            )
            : normalizeAssignedExercises([assignment, ...existingVideos], [], currentLib);

          const existingMessages = cleanClinicalMessages(p.messages || [], currentLib);
          const cleanIncomingMsg = message && !isGymOrLegacyVideo(message) ? message : null;
          const hasMessage = !cleanIncomingMsg || existingMessages.some(m => {
            if (m.id && cleanIncomingMsg.id && m.id === cleanIncomingMsg.id) return true;
            const mSender = m.sender || m.sender_id || '';
            const msgSender = cleanIncomingMsg.sender || cleanIncomingMsg.sender_id || '';
            const mText = (m.text || m.message_text || '').trim();
            const msgText = (cleanIncomingMsg.text || cleanIncomingMsg.message_text || '').trim();
            return mSender === msgSender && mText === msgText && (m.videoUrl || '') === (cleanIncomingMsg.videoUrl || '');
          });
          const nextMessages = hasMessage ? existingMessages : [...existingMessages, cleanIncomingMsg];

          return {
            ...p,
            activeVideos: nextVideos,
            messages: nextMessages,
            notifications: (p.notifications || []).map((n) =>
              n && (n.type === 'pain' || n.type === 'alert')
                ? { ...n, isUnread: false, isRead: true }
                : n
            ),
          };
        }
        return p;
      }));
    };

    const handlePatientCreated = (newPatient) => {
      setPatients(prev => {
        if (prev.some(p => p.id === newPatient.id)) return prev;
        return [newPatient, ...prev];
      });
    };

    const handlePlanAssignedNotification = (data) => {
      const notif = data?.notification || data;
      const pid = data?.patientId || notif?.patientId;
      if (!notif || !pid || isGymOrLegacyVideo(notif)) return;

      setPatients(prev => prev.map(p => {
        if (p.id === pid) {
          const hasNotif = (p.notifications || []).some(n => n.id === notif.id);
          return {
            ...p,
            notifications: hasNotif ? p.notifications : [notif, ...(p.notifications || [])]
          };
        }
        return p;
      }));
    };

    const handlePatientDeleted = ({ id }) => {
      if (!id) return;
      setPatients(prev => prev.filter(p => p.id !== id));
    };

    const handleChatCleared = ({ patientId }) => {
      if (!patientId) return;
      setPatients(prev => {
        const updated = prev.map(p => (p.id === patientId ? { ...p, messages: [] } : p));
        try {
          localStorage.setItem('virtuheal_patients', JSON.stringify(updated));
        } catch { }
        return updated;
      });
    };

    const handleDoctorUpdated = (updatedDoc) => {
      if (!updatedDoc?.id) return;
      setVerifiedDoctors(prev => {
        const exists = prev.some(d => d.id === updatedDoc.id);
        const next = exists
          ? prev.map(d => d.id === updatedDoc.id ? { ...d, ...updatedDoc } : d)
          : [updatedDoc, ...prev];
        try {
          localStorage.setItem('virtuheal_doctors', JSON.stringify(next));
        } catch { }
        return next;
      });
      setCurrentDoctor(curr => (curr?.id === updatedDoc.id ? { ...curr, ...updatedDoc } : curr));
    };

    const handlePainLogsUpdated = (payload) => {
      if (!payload?.patientId || !Array.isArray(payload.painLogs)) return;
      setPatients(prev => prev.map(p => (
        p.id === payload.patientId ? { ...p, painLogs: payload.painLogs } : p
      )));
    };

    const handleNewNotificationForPatient = (notif) => {
      if (!notif?.patientId || (notif.type !== 'pain' && notif.type !== 'alert')) return;
      setPatients(prev => prev.map(p => {
        if (p.id !== notif.patientId) return p;
        const existing = Array.isArray(p.notifications) ? p.notifications : [];
        if (existing.some(n => n.id === notif.id)) return p;
        return { ...p, notifications: [notif, ...existing] };
      }));
    };

    const handleNotificationReadForPatient = (readNotif) => {
      if (!readNotif?.id) return;
      setPatients(prev => prev.map(p => {
        const existing = Array.isArray(p.notifications) ? p.notifications : [];
        if (!existing.some(n => n.id === readNotif.id)) return p;
        return {
          ...p,
          notifications: existing.map(n => n.id === readNotif.id ? { ...n, isUnread: false, isRead: true } : n),
        };
      }));
    };

    const handlePainLockCleared = (payload) => {
      if (!payload?.patientId) return;
      setPatients(prev => prev.map(p => {
        if (p.id !== payload.patientId) return p;
        return {
          ...p,
          notifications: (p.notifications || []).map(n =>
            (n.type === 'pain' || n.type === 'alert') ? { ...n, isUnread: false, isRead: true } : n
          ),
        };
      }));
    };

    const handleVideoLibraryUpdated = () => {
      fetchVideos({ includeInactive: 'true' })
        .then((vids) => {
          if (Array.isArray(vids)) {
            const normalizedVids = ensureVerifiedVideoLibrary(vids);
            saveStoredVideoLibrary(normalizedVids);
            setVideoLibrary(normalizedVids);
          }
        })
        .catch(() => { });
    };

    socket.on('patient_created', handlePatientCreated);
    socket.on('patient_updated', handlePatientUpdated);
    socket.on('patient_deleted', handlePatientDeleted);
    socket.on('chat_cleared', handleChatCleared);
    socket.on('doctor_updated', handleDoctorUpdated);
    socket.on('pain_logs_updated', handlePainLogsUpdated);
    socket.on('new_notification', handleNewNotificationForPatient);
    socket.on('notification_read', handleNotificationReadForPatient);
    socket.on('pain_lock_cleared', handlePainLockCleared);
    socket.on('video_library_updated', handleVideoLibraryUpdated);
    socket.on('global_message', handleIncomingMessage);
    socket.on('new_message', handleIncomingMessage);
    socket.on('video_assigned', handleVideoAssigned);
    socket.on('plan_assigned_notification', handlePlanAssignedNotification);
    socket.on('plan_notification', handlePlanAssignedNotification);

    return () => {
      socket.off('patient_created', handlePatientCreated);
      socket.off('patient_updated', handlePatientUpdated);
      socket.off('patient_deleted', handlePatientDeleted);
      socket.off('chat_cleared', handleChatCleared);
      socket.off('doctor_updated', handleDoctorUpdated);
      socket.off('pain_logs_updated', handlePainLogsUpdated);
      socket.off('new_notification', handleNewNotificationForPatient);
      socket.off('notification_read', handleNotificationReadForPatient);
      socket.off('pain_lock_cleared', handlePainLockCleared);
      socket.off('video_library_updated', handleVideoLibraryUpdated);
      socket.off('global_message', handleIncomingMessage);
      socket.off('new_message', handleIncomingMessage);
      socket.off('video_assigned', handleVideoAssigned);
      socket.off('plan_assigned_notification', handlePlanAssignedNotification);
      socket.off('plan_notification', handlePlanAssignedNotification);
    };
  }, []);

  // Storage event listener for cross-tab synchronization (e.g. Patient Portal in Tab 1, Doctor Workspace in Tab 2)
  useEffect(() => {
    const handleStorageChange = (e) => {
      if (e.key === 'virtuheal_patients' && e.newValue) {
        try {
          const parsed = JSON.parse(e.newValue);
          if (Array.isArray(parsed) && parsed.length > 0) {
            setPatients(parsed);
          }
        } catch { }
      }
    };
    window.addEventListener('storage', handleStorageChange);
    return () => window.removeEventListener('storage', handleStorageChange);
  }, []);

  const activeVerifiedDoctors = verifiedDoctors.filter(d => d.status !== 'suspended');
  const activeDoctor = currentDoctor || activeVerifiedDoctors[0] || verifiedDoctors[0] || initialVerifiedDoctors[0];
  const selectedPatient = authRole === 'doctor'
    ? (selectedPatientId
        ? (patients.find(p => p.id === selectedPatientId && isPatientAssignedToDoctor(p, activeDoctor)) || null)
        : (patients.find(p => isPatientAssignedToDoctor(p, activeDoctor)) || null))
    : (selectedPatientId
        ? (patients.find(p => p.id === selectedPatientId) || null)
        : (patients[0] || initialPatients[0]));

  // Derive safe access role cleanly without calling setState in useEffect
  const effectiveAuthRole =
    (authRole === 'doctor' && activeDoctor?.status === 'suspended') ||
      (authRole === 'patient' && selectedPatient?.status === 'deactivated')
      ? 'landing'
      : authRole;

  const handleAddPatient = (newPatient) => {
    const isolatedVideos = normalizeAssignedExercises(
      Array.isArray(newPatient.activeVideos) ? newPatient.activeVideos : [],
      []
    );
    const matchedDoc = verifiedDoctors.find((d) =>
      d.id === newPatient.assignedDoctorId ||
      (newPatient.assignedDoctor && (
        d.name.toLowerCase().includes(newPatient.assignedDoctor.toLowerCase()) ||
        newPatient.assignedDoctor.toLowerCase().includes(d.name.toLowerCase())
      ))
    );
    const cleanPatient = hydratePatientWithRealAnalytics({
      ...newPatient,
      pin: String(newPatient.pin || '').trim(),
      assignedDoctorId: newPatient.assignedDoctorId || matchedDoc?.id || null,
      activeVideos: isolatedVideos,
      exerciseLogs: Array.isArray(newPatient.exerciseLogs) ? newPatient.exerciseLogs : [],
    });

    saveStoredPatientExercises(cleanPatient.id, isolatedVideos);
    saveStoredWorkoutLogs(cleanPatient.id, cleanPatient.exerciseLogs || []);

    setPatients(prev => {
      const exists = prev.some(p => p.id === cleanPatient.id);
      if (exists) {
        return prev.map(p => p.id === cleanPatient.id ? cleanPatient : p);
      }
      return [cleanPatient, ...prev];
    });

    // Check if new patient assigned doctor is in verifiedDoctors, if not add them
    if (newPatient.assignedDoctor) {
      const docName = newPatient.assignedDoctor;
      const alreadyListed = verifiedDoctors.some(d =>
        d.name.toLowerCase().includes(docName.toLowerCase()) || docName.toLowerCase().includes(d.name.toLowerCase())
      );
      if (!alreadyListed) {
        const short = docName.split(',')[0].trim();
        const autoDoctor = {
          id: `doc_${Date.now()}`,
          name: docName,
          shortName: short.startsWith('Dr.') ? short : `Dr. ${short}`,
          title: 'Attending Physical Therapist',
          department: 'Physical Medicine & Rehabilitation',
          clinic: 'VirtuHeal Center for Advanced Human Performance',
          location: 'New York, NY',
          email: `${short.toLowerCase().replace(/[^a-z]/g, '')}@virtuheal.med`,
          phone: '+1 (555) 382-9012',
          license: 'MD-PT-2026',
          npi: '1982736450',
          avatar: 'https://images.unsplash.com/photo-1594824813511-6677f547c87c?ixlib=rb-4.0.3&auto=format&fit=crop&w=600&q=80',
          pin: '',
          specialties: [newPatient.condition || 'Orthopedic Rehabilitation']
        };
        setVerifiedDoctors(prev => [autoDoctor, ...prev]);
      }
    }

    setSelectedPatientId(newPatient.id);
    setCurrentView('portal');
  };

  const handleSelectDoctor = (doctorProfile) => {
    setCurrentDoctor(doctorProfile);
    try {
      sessionStorage.setItem('virtuheal_doctor_id', doctorProfile.id);
    } catch { }

    // Automatically select a patient assigned to this specific doctor
    const assignedPatient = patients.find(p => isPatientAssignedToDoctor(p, doctorProfile));
    if (assignedPatient) {
      setSelectedPatientId(assignedPatient.id);
    } else {
      // If no patients are given, do NOT assign anything to that doctor!
      setSelectedPatientId(null);
    }
  };

  const handleDoctorLoginSuccess = (doctorProfile) => {
    handleSelectDoctor(doctorProfile);
  };

  const handleOnboardDoctorToRoster = (newDoctor) => {
    const doctorWithTime = {
      ...newDoctor,
      id: newDoctor.id || `doc_${Date.now()}`,
      createdAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    };
    setVerifiedDoctors(prev => {
      const updated = [doctorWithTime, ...prev.filter(d => d.id !== doctorWithTime.id)];
      try {
        localStorage.setItem('virtuheal_doctors', JSON.stringify(updated));
      } catch { }
      return updated;
    });
    return doctorWithTime;
  };

  const handleUpdatePatient = useCallback((updatedOrFn) => {
    setPatients(prev => {
      let updated;
      if (typeof updatedOrFn === 'function') {
        updated = prev.map(p => {
          const res = updatedOrFn(p);
          return res || p;
        });
      } else {
        updated = prev.map(p => p.id === updatedOrFn.id ? updatedOrFn : p);
      }
      try {
        localStorage.setItem('virtuheal_patients', JSON.stringify(updated));
      } catch { }
      return updated;
    });
  }, []);

  const handleSendMessage = async (patientId, text, videoUrl = null, thumbnail = null, title = null, customId = null, options = {}) => {
    const messageId = customId || `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const optimisticMessage = {
      id: messageId,
      patientId,
      sender: 'doctor',
      sender_id: 'doctor',
      receiver_id: patientId,
      text,
      message_text: text,
      videoUrl,
      thumbnail,
      title,
      ...(options?.isPlan ? { isPlan: true } : {}),
      ...(options?.sets ? { sets: options.sets } : {}),
      ...(options?.reps ? { reps: options.reps } : {}),
      ...(options?.notes ? { notes: options.notes } : {}),
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    };

    // Optimistic update
    setPatients(prevPatients => prevPatients.map(patient => {
      if (patient.id === patientId) {
        const existing = patient.messages || [];
        if (existing.some(m => m.id === messageId)) return patient;
        return {
          ...patient,
          messages: [...existing, optimisticMessage]
        };
      }
      return patient;
    }));

    // Persist to backend
    try {
      const serverMessage = await sendMessage(patientId, {
        id: messageId,
        text,
        videoUrl,
        thumbnail,
        title,
        doctorId: activeDoctor?.id || null,
        doctorName: activeDoctor?.name || null,
        ...(options?.allowDuplicate ? { allowDuplicate: true } : {}),
      });
      if (serverMessage?.id) {
        const mergedServerMsg = {
          ...serverMessage,
          ...(options?.isPlan ? { isPlan: true } : {}),
          ...(options?.sets ? { sets: options.sets } : {}),
          ...(options?.reps ? { reps: options.reps } : {}),
          ...(options?.notes ? { notes: options.notes } : {}),
        };
        setPatients(prevPatients => prevPatients.map(patient => {
          if (patient.id === patientId) {
            return {
              ...patient,
              messages: (patient.messages || []).map(m => m.id === messageId ? mergedServerMsg : m)
            };
          }
          return patient;
        }));
      }
    } catch (err) {
      console.warn('Message saved locally, server offline:', err.message);
    }
  };

  const handleAssignVideo = async (patientId, videoObj) => {
    const todayDate = new Date().toISOString().split('T')[0];
    const sets = Number(videoObj.sets) || 3;
    const reps = Number(videoObj.reps) || 10;
    const notes = videoObj.notes || 'Perform controlled repetitions and maintain steady breathing.';
    const incomingKey = getExerciseDedupKey(videoObj);
    const resolvedTrackerKey =
      videoObj.detectorKey ||
      videoObj.trackingMode ||
      videoObj.exerciseKey ||
      videoObj.trackerProfile ||
      videoObj.configId ||
      videoObj.trackingPreset ||
      incomingKey;

    const targetPatient = patients.find(p => p.id === patientId);
    const alreadyPrescribed = (targetPatient?.activeVideos || []).some(v =>
      incomingKey && getExerciseDedupKey(v) === incomingKey
    );
    if (alreadyPrescribed) {
      return { duplicatePrevented: true };
    }

    const nowIso = new Date().toISOString();
    const optimisticActiveVideo = {
      ...videoObj,
      id: `assign-${Date.now()}`,
      videoId: incomingKey || videoObj.videoId || videoObj.id,
      detectorKey: resolvedTrackerKey,
      trackerProfile: resolvedTrackerKey,
      trackingMode: resolvedTrackerKey,
      exerciseKey: resolvedTrackerKey,
      configId: resolvedTrackerKey,
      trackingPreset: resolvedTrackerKey,
      sets,
      reps,
      notes,
      dateAssigned: todayDate,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    // Optimistic update & strict per-patient persistence (`exercises_<patientId>`) with strict dedup
    // Note: Do NOT auto-send to chat on individual add; chat + notification are dispatched together when doctor completes/notifies the plan.
    setPatients(prevPatients => {
      const updated = prevPatients.map(patient => {
        if (patient.id === patientId) {
          const existing = patient.activeVideos || [];
          const hasExercise = incomingKey && existing.some(v => getExerciseDedupKey(v) === incomingKey);
          if (hasExercise) return patient;

          const nextVideos = normalizeAssignedExercises([optimisticActiveVideo, ...existing], []);
          saveStoredPatientExercises(patientId, nextVideos);

          return {
            ...patient,
            activeVideos: nextVideos,
            notifications: (patient.notifications || []).map((n) =>
              n && (n.type === 'pain' || n.type === 'alert')
                ? { ...n, isUnread: false, isRead: true }
                : n
            ),
          };
        }
        return patient;
      });
      try {
        localStorage.setItem('virtuheal_patients', JSON.stringify(updated));
      } catch { }
      return updated;
    });

    // Persist to backend (backend emits video_assigned once; avoid duplicate client socket emissions)
    try {
      const result = await assignVideo(patientId, {
        videoId: incomingKey || videoObj.videoId || videoObj.id,
        youtubeId: videoObj.youtubeId,
        title: videoObj.title,
        duration: videoObj.duration,
        thumbnail: videoObj.thumbnail,
        videoUrl: videoObj.videoUrl,
        detectorKey: resolvedTrackerKey,
        trackerProfile: resolvedTrackerKey,
        trackingMode: resolvedTrackerKey,
        exerciseKey: resolvedTrackerKey,
        trackingPreset: resolvedTrackerKey,
        configId: resolvedTrackerKey,
        channelTitle: videoObj.channelTitle,
        category: videoObj.category,
        targetJoint: videoObj.targetJoint,
        sets,
        reps,
        notes,
        instructions: notes,
        doctorId: activeDoctor?.id || videoObj.doctorId || null,
        notifyInChat: false,
      });
      if (result?.assignment) {
        const mergedAssignment = {
          ...optimisticActiveVideo,
          ...result.assignment,
          trackingPreset: result.assignment.trackingPreset || incomingKey || videoObj.trackingPreset,
          configId: result.assignment.configId || incomingKey || videoObj.configId,
          youtubeId: result.assignment.youtubeId || videoObj.youtubeId,
          channelTitle: videoObj.channelTitle,
        };
        setPatients(prevPatients => {
          const updated = prevPatients.map(patient => {
            if (patient.id === patientId) {
              const nextVideos = normalizeAssignedExercises(
                (patient.activeVideos || []).map(v =>
                  (v.id === optimisticActiveVideo.id || (incomingKey && getExerciseDedupKey(v) === incomingKey))
                    ? mergedAssignment
                    : v
                ),
                []
              );

              return {
                ...patient,
                activeVideos: nextVideos,
              };
            }
            return patient;
          });
          try {
            localStorage.setItem('virtuheal_patients', JSON.stringify(updated));
          } catch { }
          return updated;
        });
      }
      return result;
    } catch (err) {
      console.warn('Assignment saved locally, server offline:', err.message);
      return null;
    }
  };

  const handleNavigateEnvironment = (targetEnv, view = null) => {
    if (targetEnv === 'landing') {
      navigateRoute('landing', '/');
    } else if (targetEnv === 'admin') {
      navigateRoute('admin', '/admin');
    } else if (targetEnv === 'patient') {
      const patientId = patients[0]?.id || 'p1';
      setSelectedPatientId(patientId);
      navigateRoute('patient', '/');
      setCurrentView('portal');
    } else if (targetEnv === 'doctor' || targetEnv === 'analytics') {
      if (authRole === 'doctor' && activeDoctor && activeDoctor.status !== 'suspended') {
        navigateRoute('doctor', '/doctor');
        setCurrentView(targetEnv === 'analytics' ? 'analytics' : (view || 'patients'));
      } else {
        navigateRoute('landing', '/staff');
      }
    }
  };


  // ==============================================================
  // 0. HOSPITAL ADMIN PORTAL (/admin - Passcode Protected)
  // ==============================================================
  if (effectiveAuthRole === 'admin') {
    return (
      <HospitalAdminPortal
        doctors={verifiedDoctors}
        patients={patients}
        videos={videoLibrary}
        onSyncDoctors={(nextDoctors) => {
          const normalized = ensureInitialDoctorsList(nextDoctors);
          setVerifiedDoctors(normalized);
          setCurrentDoctor((curr) => (curr ? normalized.find((d) => d.id === curr.id) || curr : curr));
        }}
        onSyncPatients={(nextPatients) => {
          const currentLib = getStoredVideoLibrary();
          const hydrated = (Array.isArray(nextPatients) ? nextPatients : []).map((p) => {
            const resolved = getPatientAssignedDoctor(p, verifiedDoctors);
            const cleanVideos = normalizeAssignedExercises(
              Array.isArray(p.activeVideos) ? p.activeVideos : [],
              [],
              currentLib
            );
            saveStoredPatientExercises(p.id, cleanVideos);
            return hydratePatientWithRealAnalytics({
              ...p,
              messages: cleanClinicalMessages(p.messages || [], currentLib),
              notifications: cleanClinicalNotifications(p.notifications || [], currentLib),
              assignedDoctorId:
                p.assignedDoctorId !== undefined ? p.assignedDoctorId : resolved.assignedDoctorId,
              assignedDoctor:
                p.assignedDoctor !== undefined ? p.assignedDoctor : resolved.assignedDoctor,
              activeVideos: cleanVideos,
            });
          });
          setPatients(hydrated);
        }}
        onSyncVideos={(nextVideos, preserveCustomDeletions = false) => {
          const normalized = preserveCustomDeletions
            ? (Array.isArray(nextVideos) ? nextVideos : [])
            : ensureVerifiedVideoLibrary(nextVideos);
          saveStoredVideoLibrary(normalized);
          setVideoLibrary(normalized);
        }}
        onExitToLanding={() => navigateRoute('landing', '/')}
        onDataSynced={(data) => {
          const activeRoster = Array.isArray(data?.doctors)
            ? ensureInitialDoctorsList(data.doctors)
            : verifiedDoctors;

          if (Array.isArray(data?.doctors)) {
            setVerifiedDoctors(activeRoster);
            setCurrentDoctor((curr) =>
              curr ? activeRoster.find((d) => d.id === curr.id) || curr : curr
            );
          }

          if (Array.isArray(data?.patients)) {
            const nextLib = Array.isArray(data?.videos)
              ? ensureVerifiedVideoLibrary(data.videos)
              : getStoredVideoLibrary();
            const hydrated = data.patients.map((p) => {
              const resolved = getPatientAssignedDoctor(p, activeRoster);
              const cleanVideos = normalizeAssignedExercises(
                Array.isArray(p.activeVideos) ? p.activeVideos : [],
                [],
                nextLib
              );
              saveStoredPatientExercises(p.id, cleanVideos);
              return hydratePatientWithRealAnalytics({
                ...p,
                messages: cleanClinicalMessages(p.messages || [], nextLib),
                notifications: cleanClinicalNotifications(p.notifications || [], nextLib),
                assignedDoctorId:
                  p.assignedDoctorId !== undefined ? p.assignedDoctorId : resolved.assignedDoctorId,
                assignedDoctor:
                  p.assignedDoctor !== undefined ? p.assignedDoctor : resolved.assignedDoctor,
                activeVideos: cleanVideos,
              });
            });
            setPatients(hydrated);
          }

          if (Array.isArray(data?.videos)) {
            const normalizedVids = ensureVerifiedVideoLibrary(data.videos);
            saveStoredVideoLibrary(normalizedVids);
            setVideoLibrary(normalizedVids);
          }
        }}
      />
    );
  }

  // ==============================================================
  // 1. PUBLIC LANDING PAGE (VIEWABLE VIA 'landing' TAB)
  // ==============================================================
  if (!effectiveAuthRole || effectiveAuthRole === 'landing') {
    return (
      <>
        <LandingPage
          patients={patients}
          verifiedDoctors={activeVerifiedDoctors}
          allDoctors={verifiedDoctors}
          onPatientLogin={(patientId, authenticatedPatient = null) => {
            if (authenticatedPatient?.id) {
              const currentLib = getStoredVideoLibrary();
              const hydrated = hydratePatientWithRealAnalytics({
                ...authenticatedPatient,
                activeVideos: normalizeAssignedExercises(
                  Array.isArray(authenticatedPatient.activeVideos) ? authenticatedPatient.activeVideos : [],
                  [],
                  currentLib
                ),
                messages: cleanClinicalMessages(authenticatedPatient.messages || [], currentLib),
                notifications: cleanClinicalNotifications(authenticatedPatient.notifications || [], currentLib),
                exerciseLogs: Array.isArray(authenticatedPatient.exerciseLogs)
                  ? authenticatedPatient.exerciseLogs
                  : (Array.isArray(authenticatedPatient.logs) ? authenticatedPatient.logs : []),
                painLogs: Array.isArray(authenticatedPatient.painLogs) ? authenticatedPatient.painLogs : [],
              });
              setPatients((prev) => {
                const exists = prev.some((p) => p?.id === hydrated.id);
                return exists
                  ? prev.map((p) => (p?.id === hydrated.id ? { ...p, ...hydrated } : p))
                  : [hydrated, ...prev];
              });
            }
            const targetPid = patientId || authenticatedPatient?.id || 'p1';
            setSelectedPatientId(targetPid);
            navigateRoute('patient', '/');
            setCurrentView('portal');
          }}
          onPatientRegister={(newPatient) => {
            handleAddPatient(newPatient);
            navigateRoute('patient', '/');
            setCurrentView('portal');
          }}
          onDoctorLogin={(doctorProfile, targetView = 'patients') => {
            const target = doctorProfile || activeVerifiedDoctors[0];
            if (target?.status === 'suspended') return;
            handleDoctorLoginSuccess(target);
            navigateRoute('doctor', '/doctor');
            setCurrentView(targetView || 'patients');
          }}
          onDoctorRegister={handleOnboardDoctorToRoster}
          onOpenAdmin={() => navigateRoute('admin', '/admin')}
          isBackendConnected={isBackendConnected}
        />
      </>
    );
  }

  // ==============================================================
  // 2. PATIENT RECOVERY PORTAL (PURE PATIENT EXPERIENCE)
  // ==============================================================
  if (effectiveAuthRole === 'patient') {
    return (
      <div className="flex flex-col h-screen w-full min-w-0 font-sans text-slate-900 overflow-hidden relative">
        <AuraBackground isFixed={true} />
        <div className="relative z-10 flex flex-col flex-1 min-h-0 min-w-0 w-full overflow-hidden">
          <TopNav
            authRole="patient"
            currentView="portal"
            isBackendConnected={isBackendConnected}
            patients={patients}
            selectedPatientId={selectedPatientId}
            onLogout={handleLogout}
            onOpenLanding={() => setAuthRole('landing')}
            onNavigateEnvironment={handleNavigateEnvironment}
          />
          <div className="flex flex-1 min-h-0 min-w-0 w-full overflow-hidden">
            <PatientPortal
              patient={selectedPatient}
              patients={patients}
              verifiedDoctors={activeVerifiedDoctors}
              videoLibrary={videoLibrary}
              onSelectPatient={(id) => setSelectedPatientId(id)}
              onUpdatePatient={handleUpdatePatient}
              onAddPatient={handleAddPatient}
              isRegisterModalOpen={isRegisterModalOpen}
              setIsRegisterModalOpen={setIsRegisterModalOpen}
            />
          </div>
        </div>
      </div>
    );
  }

  // ==============================================================
  // 3. DOCTOR & CLINICIAN WORKSPACE (PURE DOCTOR EXPERIENCE)
  // ==============================================================
  return (
    <div className="flex flex-col h-screen w-full min-w-0 font-sans text-slate-900 overflow-hidden relative">
      <AuraBackground isFixed={true} />
      <div className="relative z-10 flex flex-col flex-1 min-h-0 min-w-0 w-full overflow-hidden">
        <TopNav
          authRole="doctor"
          currentView={currentView}
          onViewChange={setCurrentView}
          isBackendConnected={isBackendConnected}
          patients={patients}
          selectedPatientId={selectedPatientId}
          onSelectPatient={(id) => setSelectedPatientId(id)}
          onNotificationAction={(notif) => {
            setTargetedNotification(notif);
            if (notif?.patientId) {
              setSelectedPatientId(notif.patientId);
            }
            setCurrentView('patients');
          }}
          currentDoctor={activeDoctor}
          onLogout={handleLogout}
          onOpenLanding={() => setAuthRole('landing')}
          onNavigateEnvironment={handleNavigateEnvironment}
        />
        <div className="flex flex-1 min-h-0 overflow-hidden">
          {(currentView === 'dashboard' || currentView === 'portal' || !currentView) && (
            <Dashboard
              patients={patients}
              onNavigate={(view, patientId) => {
                if (patientId) handleSelectPatientWithRead(patientId);
                setCurrentView(view);
              }}
              doctor={activeDoctor}
              onLogout={handleLogout}
            />
          )}

          {currentView === 'patients' && (
            <>
              <Sidebar
                patients={patients}
                selectedPatientId={selectedPatientId}
                onSelectPatient={handleSelectPatientWithRead}
                currentDoctor={activeDoctor}
                unreadCounts={unreadByPatient}
              />
              <PatientWorkspace
                patient={selectedPatient}
                patients={patients}
                videoLibrary={videoLibrary}
                onSendMessage={handleSendMessage}
                onAssignVideo={handleAssignVideo}
                onUpdatePatient={handleUpdatePatient}
                targetedNotification={targetedNotification}
                onClearTargetedNotification={() => setTargetedNotification(null)}
                currentDoctor={activeDoctor}
                onOpenDoctorProfile={(doc) => {
                  setProfileModalDoctor(doc || activeDoctor);
                  setIsDoctorProfileModalOpen(true);
                }}
              />
            </>
          )}

          {currentView === 'analytics' && (
            <AnalyticsDashboard patients={patients} />
          )}
        </div>

        {/* Doctor Face Profile & Credential Modal */}
        <DoctorProfileModal
          isOpen={isDoctorProfileModalOpen}
          onClose={() => setIsDoctorProfileModalOpen(false)}
          doctor={profileModalDoctor || activeDoctor}
          onLogout={handleLogout}
        />
      </div>
    </div>
  );
}

export default App;

