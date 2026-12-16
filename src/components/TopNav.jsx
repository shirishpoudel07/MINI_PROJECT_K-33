import React, { useState, useRef, useEffect } from 'react';
import {
  Bell,
  ActivitySquare,
  AlertTriangle,
  CheckCircle2,
  MessageSquare,
  Calendar,
  Activity,
  Check,
  X,
  Clock,
  Stethoscope,
  LogOut,
  LayoutDashboard,
  Users,
  TrendingUp,
  Search,
  Flame,
  ShieldCheck,
  ChevronRight,
  ChevronDown,
  Menu,
  Globe,
  GraduationCap,
  ExternalLink,
  HeartPulse,
} from 'lucide-react';
import DoctorProfileModal from './DoctorProfileModal';
import DoctorPainInspectionModal from './DoctorPainInspectionModal';
import { fetchNotifications, markNotificationRead, markAllNotificationsRead, respondToPainLog, getSocket } from '../api/client';
import {
  PAIN_NOTIFICATION_EVENT,
  getStoredDoctorNotifications,
  saveStoredDoctorNotifications,
  parsePainNotification,
  normalizePatientId,
  evaluateHighPainSafetyLock,
  getStoredPainLogs,
} from '../utils/painAnalytics';
import { isPatientAssignedToDoctor } from '../utils/doctorHelpers';

export default function TopNav({ 
  authRole = 'patient', // 'patient' | 'doctor'
  currentView = 'dashboard', 
  onViewChange, 
  patients = [],
  selectedPatientId,
  onSelectPatient,
  isBackendConnected = false,
  currentDoctor = null,
  onLogout = null,
  onNotificationAction = null,
  onOpenLanding = null,
  onNavigateEnvironment = null
}) {
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isDoctorMenuOpen, setIsDoctorMenuOpen] = useState(false);

  // Notifications State (strictly real extreme high-pain >= 7 backend notifications only)
  const [notifications, setNotifications] = useState(() => {
    if (authRole !== 'doctor') return [];
    const cleaned = getStoredDoctorNotifications().filter((item) => {
      if (!item?.id || item.type === 'plan_updated' || item.type === 'plan' || item.type === 'message' || item.type === 'exercise') {
        return false;
      }
      const pm = parsePainNotification(item);
      return pm.isPainNotification && Number(pm.severity || 0) >= 7;
    });
    saveStoredDoctorNotifications(cleaned);
    return cleaned;
  });
  const [notificationFilter, setNotificationFilter] = useState('all'); // 'all' | 'unread' | 'alert'
  const [inspectedPainNotification, setInspectedPainNotification] = useState(null);
  const [livePainPopup, setLivePainPopup] = useState(null);
  const autoShownPainPopupRef = useRef(false);
  const patientsRef = useRef(patients);
  useEffect(() => {
    patientsRef.current = patients;
  }, [patients]);

  const notificationsRef = useRef(null);
  const searchRef = useRef(null);
  const searchInputRef = useRef(null);
  const doctorMenuRef = useRef(null);

  // Logo click in doctor mode navigates to Dashboard
  const handleLogoClick = () => {
    if (authRole === 'doctor' && onViewChange) {
      onViewChange('dashboard');
    }
  };

  // Keyboard shortcut for quick search (Ctrl+K or Cmd+K) and Escape
  useEffect(() => {
    const handleKeyDown = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (authRole === 'doctor') {
          setIsSearchOpen(prev => {
            const next = !prev;
            if (next) {
              setTimeout(() => searchInputRef.current?.focus(), 50);
            }
            return next;
          });
        }
      } else if (e.key === 'Escape') {
        setIsSearchOpen(false);
        setIsNotificationsOpen(false);
        setIsMobileMenuOpen(false);
        setIsDoctorMenuOpen(false);
        setInspectedPainNotification(null);
        setLivePainPopup(null);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [authRole]);

  // Load real notifications from backend if available (clinician notifications only)
  useEffect(() => {
    if (authRole !== 'doctor') return;
    let isMounted = true;
    fetchNotifications({ audience: 'doctor' })
      .then(data => {
        if (!isMounted || !Array.isArray(data)) return;
        const storedLocal = getStoredDoctorNotifications();
        const reviewedMap = new Map(storedLocal.map((n) => [n.id, Boolean(n.isReviewed)]));
        const byId = new Map();
        for (const item of [...data, ...storedLocal]) {
          if (!item?.id) continue;
          const pm = parsePainNotification(item);
          if (!pm.isPainNotification || Number(pm.severity || 0) < 7) {
            continue;
          }
          const targetPat = item.patientId
            ? patientsRef.current.find((p) => normalizePatientId(p?.id) === normalizePatientId(item.patientId))
            : null;
          let resolvedUnread = Boolean(item.isUnread);
          if (targetPat) {
            const painLock = evaluateHighPainSafetyLock({
              painLogs: getStoredPainLogs(targetPat.id, Array.isArray(targetPat.painLogs) ? targetPat.painLogs : []),
              activeVideos: targetPat.activeVideos ?? [],
              notifications: targetPat.notifications ?? [],
            });
            if (!painLock.isPaused) {
              resolvedUnread = false;
            }
          }
          const prevReviewed = reviewedMap.get(item.id) || Boolean(item.isReviewed) || !resolvedUnread;
          if (!byId.has(item.id)) {
            byId.set(item.id, { ...item, isUnread: resolvedUnread, isReviewed: prevReviewed });
          }
        }
        const merged = Array.from(byId.values()).sort(
          (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
        );
        saveStoredDoctorNotifications(merged);
        setNotifications(merged);

        if (!autoShownPainPopupRef.current) {
          const urgentPain = merged.find((n) => {
            if (!n?.isUnread) return false;
            const pm = parsePainNotification(n);
            if (!pm.isPainNotification || Number(pm.severity) < 7) return false;
            const targetPat = n.patientId ? patientsRef.current.find((p) => p?.id === n.patientId) : null;
            if (targetPat) {
              const patLogs = Array.isArray(targetPat.painLogs) ? targetPat.painLogs : [];
              if (patLogs.length > 0 && Number(patLogs[0]?.severity || 0) < 7) return false;
            }
            return true;
          });
          if (urgentPain) {
            autoShownPainPopupRef.current = true;
            setLivePainPopup({ ...urgentPain, ...parsePainNotification(urgentPain) });
          }
        }
      })
      .catch(() => { });
    return () => { isMounted = false; };
  }, [authRole, isBackendConnected]);

  // Real-time socket & local pain event listener for new clinical notifications & triage alerts
  useEffect(() => {
    if (authRole !== 'doctor') return;
    const socket = getSocket();

    const handleNewNotification = (newNotif) => {
      if (!newNotif?.id || newNotif.type === 'plan_updated' || newNotif.type === 'plan' || newNotif.type === 'message' || newNotif.type === 'exercise') return;
      const painMeta = parsePainNotification(newNotif);
      const isExtremePainAlert =
        painMeta.isPainNotification &&
        Number(painMeta.severity) >= 7;
      if (!isExtremePainAlert) {
        return;
      }
      setNotifications(prev => {
        const next = [newNotif, ...prev.filter(n => n.id !== newNotif.id)];
        saveStoredDoctorNotifications(next);
        return next;
      });
      if (isExtremePainAlert) {
        setLivePainPopup({ ...newNotif, ...painMeta });
      }
    };

    const handleNotificationRead = (readNotif) => {
      if (!readNotif?.id) return;
      setNotifications(prev => {
        const next = prev.map(n => n.id === readNotif.id ? { ...n, isUnread: false } : n);
        saveStoredDoctorNotifications(next);
        return next;
      });
      setLivePainPopup(curr => (curr?.id === readNotif.id ? null : curr));
    };

    const handleClearPatientPainAlerts = (payload) => {
      const pid = payload?.patientId;
      if (!pid) return;
      setNotifications(prev => {
        const next = prev.map(n =>
          n.patientId === pid && (n.type === 'pain' || n.type === 'alert')
            ? { ...n, isUnread: false, isRead: true }
            : n
        );
        saveStoredDoctorNotifications(next);
        return next;
      });
      setLivePainPopup(curr => (curr?.patientId === pid ? null : curr));
    };

    const handleLocalPainEvent = (evt) => {
      const detail = evt?.detail;
      if (detail?.id) {
        handleNewNotification(detail);
      }
    };

    if (socket) {
      socket.on('new_notification', handleNewNotification);
      socket.on('notification_read', handleNotificationRead);
      socket.on('pain_lock_cleared', handleClearPatientPainAlerts);
      socket.on('video_assigned', handleClearPatientPainAlerts);
    }
    window.addEventListener(PAIN_NOTIFICATION_EVENT, handleLocalPainEvent);
    return () => {
      if (socket) {
        socket.off('new_notification', handleNewNotification);
        socket.off('notification_read', handleNotificationRead);
        socket.off('pain_lock_cleared', handleClearPatientPainAlerts);
        socket.off('video_assigned', handleClearPatientPainAlerts);
      }
      window.removeEventListener(PAIN_NOTIFICATION_EVENT, handleLocalPainEvent);
    };
  }, [authRole]);

  // Close popovers on outside click
  useEffect(() => {
    function handleClickOutside(event) {
      if (notificationsRef.current && !notificationsRef.current.contains(event.target)) {
        setIsNotificationsOpen(false);
      }
      if (searchRef.current && !searchRef.current.contains(event.target)) {
        setIsSearchOpen(false);
      }
      if (doctorMenuRef.current && !doctorMenuRef.current.contains(event.target)) {
        setIsDoctorMenuOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const assignedPatientIds = new Set(
    (Array.isArray(patients) ? patients : [])
      .filter((p) => p && (!currentDoctor || isPatientAssignedToDoctor(p, currentDoctor)))
      .map((p) => normalizePatientId(p.id))
  );
  const patientsById = new Map(
    (Array.isArray(patients) ? patients : [])
      .filter(Boolean)
      .map((p) => [normalizePatientId(p.id), p])
  );
  const scopedNotifications = (
    authRole === 'doctor' && currentDoctor && patients.length > 0
      ? notifications.filter(
          (n) => !n?.patientId || assignedPatientIds.has(normalizePatientId(n.patientId))
        )
      : notifications
  ).map((n) => {
    if (!n?.isUnread || !n?.patientId) return n;
    const pat = patientsById.get(normalizePatientId(n.patientId));
    if (!pat) return n;
    const lock = evaluateHighPainSafetyLock({
      painLogs: getStoredPainLogs(pat.id, Array.isArray(pat.painLogs) ? pat.painLogs : []),
      activeVideos: pat.activeVideos ?? [],
      notifications: pat.notifications ?? [],
    });
    return lock.isPaused ? n : { ...n, isUnread: false, isReviewed: true };
  });

  const unreadCount = scopedNotifications.filter(n => n.isUnread).length;

  const markAllAsRead = async () => {
    setNotifications(prev => {
      const next = prev.map(n => ({ ...n, isUnread: false }));
      saveStoredDoctorNotifications(next);
      return next;
    });
    try {
      await markAllNotificationsRead({
        audience: 'doctor',
        doctorId: currentDoctor?.id || null,
      });
    } catch {
      // Offline fallback: notifications state updated locally
    }
  };

  const markAsRead = async (id) => {
    setNotifications(prev => {
      const next = prev.map(n => n.id === id ? { ...n, isUnread: false } : n);
      saveStoredDoctorNotifications(next);
      return next;
    });
    try {
      await markNotificationRead(id, {
        doctorId: currentDoctor?.id || null,
        doctorName: currentDoctor?.name || null,
      });
    } catch {
      // Offline fallback: notification state updated locally
    }
  };

  const handleToggleReviewed = async (notification, nextReviewed) => {
    if (!notification?.id) return;
    setNotifications(prev => {
      const next = prev.map(n =>
        n.id === notification.id
          ? { ...n, isReviewed: nextReviewed, isUnread: nextReviewed ? false : n.isUnread }
          : n
      );
      saveStoredDoctorNotifications(next);
      return next;
    });
    setInspectedPainNotification(curr =>
      curr?.id === notification.id
        ? { ...curr, isReviewed: nextReviewed, isUnread: nextReviewed ? false : curr.isUnread }
        : curr
    );
    if (nextReviewed) {
      try {
        await markNotificationRead(notification.id, {
          doctorId: currentDoctor?.id || null,
          doctorName: currentDoctor?.name || null,
        });
        if (notification.painLogId) {
          await respondToPainLog(notification.painLogId, {
            doctorId: currentDoctor?.id || null,
            doctorName: currentDoctor?.name || null,
            markNotificationId: notification.id,
          }).catch(() => {});
        }
      } catch {
        // Persist reviewed state locally when offline
      }
    }
  };

  const removeNotification = (e, id) => {
    e.stopPropagation();
    setNotifications(prev => {
      const next = prev.filter(n => n.id !== id);
      saveStoredDoctorNotifications(next);
      return next;
    });
  };

  const handleNotificationClick = (notification) => {
    const painMeta = parsePainNotification(notification);
    if (painMeta.isPainNotification) {
      markAsRead(notification.id);
      setIsNotificationsOpen(false);
      setInspectedPainNotification({ ...notification, ...painMeta });
      return;
    }

    markAsRead(notification.id);
    if (notification.patientId && onSelectPatient) {
      onSelectPatient(normalizePatientId(notification.patientId));
    }
    if (onViewChange) {
      onViewChange('patients');
    }
    if (onNotificationAction) {
      onNotificationAction(notification);
    }
    setIsNotificationsOpen(false);
  };

  const filteredNotifications = scopedNotifications.filter(item => {
    if (notificationFilter === 'unread') return item.isUnread;
    if (notificationFilter === 'alert') {
      const painMeta = parsePainNotification(item);
      return item.type === 'alert' || item.type === 'adherence' || painMeta.highPriority || painMeta.severity >= 7;
    }
    return true;
  });

  const getNotificationIcon = (type) => {
    switch (type) {
      case 'alert':
        return <AlertTriangle size={15} className="text-rose-600" />;
      case 'pain':
        return <HeartPulse size={15} className="text-orange-600" />;
      case 'exercise':
        return <CheckCircle2 size={15} className="text-sky-600" />;
      case 'message':
        return <MessageSquare size={15} className="text-blue-600" />;
      case 'adherence':
        return <Activity size={15} className="text-amber-600" />;
      case 'appointment':
        return <Calendar size={15} className="text-purple-600" />;
      default:
        return <Bell size={15} className="text-blue-600" />;
    }
  };

  const getIconContainerClass = (type) => {
    switch (type) {
      case 'alert':
        return 'bg-rose-50 border-rose-200 text-rose-600';
      case 'pain':
        return 'bg-orange-50 border-orange-200 text-orange-600';
      case 'exercise':
        return 'bg-sky-50 border-sky-200 text-sky-600';
      case 'message':
        return 'bg-blue-50 border-blue-200 text-blue-600';
      case 'adherence':
        return 'bg-amber-50 border-amber-200 text-amber-600';
      case 'appointment':
        return 'bg-purple-50 border-purple-200 text-purple-600';
      default:
        return 'bg-blue-50 border-blue-200 text-blue-600';
    }
  };

  // Patients matching search query
  const filteredPatients = patients.filter(p => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      p.name?.toLowerCase().includes(q) ||
      p.id?.toLowerCase().includes(q) ||
      p.condition?.toLowerCase().includes(q)
    );
  });

  // Current active patient object
  const activePatient = patients.find(p => p.id === selectedPatientId) || patients[0];

  return (
    <>
      <header className="sticky top-0 z-40 shrink-0 bg-white/95 backdrop-blur-xl border-b border-slate-200/90 shadow-[0_4px_20px_-4px_rgba(15,23,42,0.05)] font-sans">
        {/* Top Accent Gradient Line */}
        <div className="h-[2px] w-full bg-gradient-to-r from-sky-500 via-blue-500 to-cyan-500" />

        <div className="h-16 px-4 sm:px-6 flex items-center justify-between gap-3">
          
          {/* ========================================================== */}
          {/* LEFT: BRAND LOGO & SYSTEM STATUS                           */}
          {/* ========================================================== */}
          <div className="flex items-center gap-4 lg:gap-6 shrink-0">
            <div
              onClick={handleLogoClick}
              className={`flex items-center gap-2.5 select-none transition-all group ${
                authRole === 'doctor' 
                  ? 'cursor-pointer hover:opacity-95 active:scale-98' 
                  : ''
              }`}
              title="VirtuHeal Clinical Telerehabilitation Platform"
            >
              <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-sky-500 to-blue-600 text-white flex items-center justify-center shadow-md shadow-sky-600/25 group-hover:scale-105 transition-transform duration-200">
                <ActivitySquare size={20} className="stroke-[2.5]" />
              </div>
              <div className="flex flex-col">
                <div className="flex items-center gap-1.5">
                  <span className="text-base font-extrabold text-slate-900 tracking-tight leading-tight">
                    VirtuHeal
                  </span>
                  <span className="px-1.5 py-0.2 rounded-md text-[9px] font-extrabold bg-sky-50 text-sky-800 border border-sky-200 shadow-2xs">
                    v2.0
                  </span>
                </div>
                <span className="text-[10px] font-semibold text-slate-500 hidden sm:block leading-none mt-0.5">
                  Clinical AI Rehabilitation
                </span>
              </div>
            </div>

            {/* ======================================================== */}
            {/* IN DOCTOR MODE: CLEAN CLINICAL NAVIGATION TABS           */}
            {/* ======================================================== */}
            {authRole === 'doctor' && (
              <nav className="hidden md:flex items-center gap-1.5 bg-slate-100/90 p-1 rounded-2xl border border-slate-200/80 shadow-2xs">
                <button
                  type="button"
                  onClick={() => onViewChange && onViewChange('dashboard')}
                  className={`px-3.5 py-2 text-xs rounded-xl transition-all flex items-center gap-2 cursor-pointer select-none font-bold ${
                    currentView === 'dashboard'
                      ? 'bg-white text-blue-700 shadow-sm border border-blue-200/60 ring-2 ring-blue-500/10'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
                  }`}
                  id="nav-dashboard-tab"
                >
                  <LayoutDashboard size={15} className={currentView === 'dashboard' ? 'text-blue-600' : 'text-slate-400'} />
                  <span>Dashboard</span>
                </button>

                <button
                  type="button"
                  onClick={() => onViewChange && onViewChange('patients')}
                  className={`px-3.5 py-2 text-xs rounded-xl transition-all flex items-center gap-2 cursor-pointer select-none font-bold ${
                    currentView === 'patients'
                      ? 'bg-white text-blue-700 shadow-sm border border-blue-200/60 ring-2 ring-blue-500/10'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
                  }`}
                  id="nav-workspace-tab"
                >
                  <Users size={15} className={currentView === 'patients' ? 'text-blue-600' : 'text-slate-400'} />
                  <span>Patients & Workspace</span>
                  {patients.length > 0 && (
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                      currentView === 'patients'
                        ? 'bg-blue-100 text-blue-800 border border-blue-200'
                        : 'bg-slate-200/80 text-slate-600'
                    }`}>
                      {patients.length}
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => onViewChange && onViewChange('analytics')}
                  className={`px-3.5 py-2 text-xs rounded-xl transition-all flex items-center gap-2 cursor-pointer select-none font-bold ${
                    currentView === 'analytics'
                      ? 'bg-white text-blue-700 shadow-sm border border-blue-200/60 ring-2 ring-blue-500/10'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
                  }`}
                  id="nav-analytics-tab"
                >
                  <TrendingUp size={15} className={currentView === 'analytics' ? 'text-blue-600' : 'text-slate-400'} />
                  <span>Analytics</span>
                </button>
              </nav>
            )}
          </div>

          {/* ========================================================== */}
          {/* RIGHT: TOOLS, PATIENT SWITCHER, PROFILE, NOTIFICATIONS     */}
          {/* ========================================================== */}
          <div className="flex items-center gap-2 sm:gap-2.5">
            
            {/* -------------------------------------------------------- */}
            {/* DOCTOR VIEW CONTROLS                                     */}
            {/* -------------------------------------------------------- */}
            {authRole === 'doctor' ? (
              <>
                {/* Search Trigger for medium screens (< xl) */}
                <button
                  type="button"
                  onClick={() => {
                    setIsSearchOpen(true);
                    setTimeout(() => searchInputRef.current?.focus(), 50);
                  }}
                  className="hidden sm:flex xl:hidden p-2 rounded-xl text-slate-500 hover:text-sky-700 hover:bg-sky-50 border border-slate-200 transition-all cursor-pointer shadow-2xs"
                  title="Quick Search Patients (Ctrl+K)"
                  aria-label="Quick Search Patients"
                  id="doctor-search-btn-icon"
                >
                  <Search size={16} />
                </button>

                {/* Quick Patient Command Search (Doctor Mode, Desktop) */}
                <div className="relative hidden xl:block">
                  <button 
                    type="button"
                    onClick={() => {
                      setIsSearchOpen(true);
                      setTimeout(() => searchInputRef.current?.focus(), 50);
                    }}
                    className="flex items-center gap-2 px-3 py-1.5 bg-white/90 hover:bg-white border border-slate-200 hover:border-sky-400 rounded-xl cursor-pointer transition-all w-48 2xl:w-60 text-slate-500 shadow-2xs group select-none text-left"
                    title="Search cohort patients (Ctrl+K)"
                    id="doctor-search-btn-bar"
                  >
                    <Search size={14} className="text-slate-400 group-hover:text-sky-600 transition-colors shrink-0" />
                    <span className="text-xs truncate flex-1 font-medium text-slate-500 group-hover:text-slate-700">Quick search patient...</span>
                    <kbd className="inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[9px] font-mono bg-slate-100 border border-slate-200 rounded text-slate-500 shadow-2xs">
                      Ctrl K
                    </kbd>
                  </button>
                </div>

                {/* Direct Landing Page Shortcut for Clinicians */}
                <button
                  type="button"
                  onClick={() => onOpenLanding ? onOpenLanding() : onNavigateEnvironment && onNavigateEnvironment('landing')}
                  className="hidden lg:flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white hover:bg-sky-50 text-slate-700 hover:text-sky-700 border border-slate-200 hover:border-sky-300 text-xs font-bold transition-all shadow-2xs active:scale-95 cursor-pointer"
                  title="Preview Public Landing Page"
                  id="doctor-to-landing-btn"
                >
                  <Globe size={13} className="text-sky-600" />
                  <span>Landing Page</span>
                </button>

                {/* Mobile Navigation Menu Toggle (Doctor Mode) */}
                <button
                  type="button"
                  onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
                  className="md:hidden p-2 rounded-xl text-slate-600 hover:text-slate-900 hover:bg-slate-100 border border-slate-200 transition-colors"
                  title="Toggle Doctor Navigation"
                  aria-label="Toggle navigation menu"
                >
                  {isMobileMenuOpen ? <X size={18} /> : <Menu size={18} />}
                </button>

                {/* Notifications Flyout (Doctor Mode) */}
                <div ref={notificationsRef} className="relative">
                  <button
                    type="button"
                    onClick={() => setIsNotificationsOpen(!isNotificationsOpen)}
                    className={`p-2 rounded-xl border transition-all relative cursor-pointer ${
                      isNotificationsOpen
                        ? 'bg-blue-50 text-blue-600 border-blue-200 shadow-xs'
                        : 'text-slate-500 hover:text-slate-900 hover:bg-slate-100 border-transparent hover:border-slate-200'
                    }`}
                    title="Clinical Notifications & Patient Triage"
                    id="notifications-bell-btn"
                  >
                    <Bell size={18} />
                    {unreadCount > 0 && (
                      <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] bg-rose-600 text-white text-[10px] font-black rounded-full border-2 border-white flex items-center justify-center px-1 shadow-sm animate-pulse">
                        {unreadCount}
                      </span>
                    )}
                  </button>

                  {/* Notification Dropdown Panel */}
                  {isNotificationsOpen && (
                    <div className="absolute right-0 top-full mt-2 w-80 sm:w-96 bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden z-40 animate-scale-up">
                      {/* Header */}
                      <div className="p-4 bg-slate-50/90 border-b border-slate-200 flex items-center justify-between">
                        <div className="flex items-center space-x-2">
                          <span className="text-sm font-black text-slate-900">Clinical Alerts</span>
                          {unreadCount > 0 && (
                            <span className="bg-rose-100 text-rose-700 text-[10px] font-black px-2 py-0.5 rounded-full border border-rose-200">
                              {unreadCount} new
                            </span>
                          )}
                        </div>
                        {unreadCount > 0 && (
                          <button
                            type="button"
                            onClick={markAllAsRead}
                            className="text-xs text-blue-600 hover:text-blue-800 font-bold flex items-center space-x-1 transition-colors cursor-pointer"
                            title="Mark all notifications as read"
                          >
                            <Check size={13} />
                            <span>Mark all read</span>
                          </button>
                        )}
                      </div>

                      {/* Filter Tabs */}
                      <div className="flex border-b border-slate-100 bg-white px-3 py-1.5 gap-1.5 text-xs font-semibold">
                        <button
                          type="button"
                          onClick={() => setNotificationFilter('all')}
                          className={`px-2.5 py-1 rounded-lg transition-colors cursor-pointer ${
                            notificationFilter === 'all'
                              ? 'bg-blue-50 text-blue-700 font-bold'
                              : 'text-slate-500 hover:bg-slate-100'
                          }`}
                        >
                          All ({scopedNotifications.length})
                        </button>
                        <button
                          type="button"
                          onClick={() => setNotificationFilter('unread')}
                          className={`px-2.5 py-1 rounded-lg transition-colors cursor-pointer ${
                            notificationFilter === 'unread'
                              ? 'bg-blue-50 text-blue-700 font-bold'
                              : 'text-slate-500 hover:bg-slate-100'
                          }`}
                        >
                          Unread ({unreadCount})
                        </button>
                        <button
                          type="button"
                          onClick={() => setNotificationFilter('alert')}
                          className={`px-2.5 py-1 rounded-lg transition-colors cursor-pointer ${
                            notificationFilter === 'alert'
                              ? 'bg-rose-50 text-rose-700 font-bold'
                              : 'text-slate-500 hover:bg-slate-100'
                          }`}
                        >
                          Urgent Triage
                        </button>
                      </div>

                      {/* Notification Items List */}
                      <div className="max-h-[380px] overflow-y-auto divide-y divide-slate-100">
                        {filteredNotifications.length === 0 ? (
                          <div className="py-12 px-4 text-center">
                            <div className="w-12 h-12 rounded-full bg-sky-50 text-sky-600 flex items-center justify-center mx-auto mb-2 border border-sky-200">
                              <CheckCircle2 size={24} />
                            </div>
                            <p className="text-sm font-bold text-slate-800">All caught up!</p>
                            <p className="text-xs text-slate-400 mt-0.5">No notifications in this filter.</p>
                          </div>
                        ) : (
                          filteredNotifications.map(notification => {
                            const painMeta = parsePainNotification(notification);
                            return (
                              <div
                                key={notification.id}
                                onClick={() => handleNotificationClick(notification)}
                                className={`p-3.5 hover:bg-blue-50/60 cursor-pointer transition-all flex items-start space-x-3 group relative ${
                                  notification.isUnread ? 'bg-blue-50/30' : 'bg-white'
                                }`}
                              >
                                {/* Type Icon Badge */}
                                <div className={`w-8 h-8 rounded-xl border flex items-center justify-center shrink-0 mt-0.5 ${getIconContainerClass(notification.type)}`}>
                                  {getNotificationIcon(notification.type)}
                                </div>

                                {/* Text Content */}
                                <div className="flex-1 min-w-0 pr-4">
                                  <div className="flex items-center justify-between gap-1 mb-0.5">
                                    <span className="text-[11px] font-bold text-slate-600 truncate">
                                      {notification.patientName} &bull; {notification.patientCondition}
                                    </span>
                                    <span className="text-[10px] text-slate-400 shrink-0 flex items-center">
                                      <Clock size={10} className="mr-1 opacity-70" />
                                      {notification.time}
                                    </span>
                                  </div>

                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <h4 className={`text-xs font-bold leading-snug ${
                                      notification.isUnread ? 'text-slate-900' : 'text-slate-700'
                                    }`}>
                                      {notification.title}
                                    </h4>
                                    {painMeta.isPainNotification && (
                                      <span className={`px-1.5 py-0.2 rounded text-[10px] font-extrabold border ${
                                        painMeta.severity >= 7
                                          ? 'bg-rose-100 text-rose-800 border-rose-200'
                                          : painMeta.severity >= 4
                                            ? 'bg-orange-100 text-orange-800 border-orange-200'
                                            : 'bg-amber-100 text-amber-800 border-amber-200'
                                      }`}>
                                        {painMeta.sensation} &middot; {painMeta.severity}/10
                                      </span>
                                    )}
                                    {painMeta.highPriority && (
                                      <span className="px-1.5 py-0.2 rounded text-[9px] font-black bg-rose-600 text-white uppercase">
                                        High Priority
                                      </span>
                                    )}
                                    {notification.isReviewed && (
                                      <span className="px-1.5 py-0.2 rounded text-[9px] font-black bg-emerald-50 text-emerald-700 border border-emerald-200">
                                        Reviewed
                                      </span>
                                    )}
                                  </div>

                                  <p className="text-xs text-slate-500 leading-relaxed mt-0.5 line-clamp-2">
                                    {notification.message}
                                  </p>
                                  {painMeta.isPainNotification && (
                                    <span className="inline-flex items-center gap-1 mt-1 text-[10px] font-bold text-sky-600">
                                      Inspect body-map &amp; severity chart &rarr;
                                    </span>
                                  )}
                                </div>

                                {/* Unread indicator & Dismiss button */}
                                <div className="flex flex-col items-center justify-between self-stretch shrink-0">
                                  {notification.isUnread && (
                                    <span className="w-2 h-2 rounded-full bg-blue-600 mt-1" title="Unread" />
                                  )}
                                  <button
                                    type="button"
                                    onClick={(e) => removeNotification(e, notification.id)}
                                    className="opacity-0 group-hover:opacity-100 p-1 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded transition-all mt-auto cursor-pointer"
                                    title="Dismiss notification"
                                  >
                                    <X size={12} />
                                  </button>
                                </div>
                              </div>
                            );
                          })
                        )}
                      </div>

                      {/* Footer */}
                      <div className="p-2.5 bg-slate-50 border-t border-slate-100 text-center">
                        <span className="text-[11px] font-bold text-slate-500">
                          Click any notification to open patient chart & telemetry
                        </span>
                      </div>
                    </div>
                  )}
                </div>

                <div className="h-6 w-px bg-slate-200 mx-1 hidden sm:block" />

                {/* Doctor Profile Pill with Dropdown */}
                <div ref={doctorMenuRef} className="relative">
                  <button
                    type="button"
                    onClick={() => setIsDoctorMenuOpen(!isDoctorMenuOpen)}
                    className={`flex items-center gap-2 p-1 pl-1.5 pr-2.5 rounded-2xl border transition-all cursor-pointer group shadow-2xs ${
                      isDoctorMenuOpen
                        ? 'bg-sky-50 border-sky-300 ring-2 ring-sky-500/15'
                        : 'bg-white hover:bg-sky-50/70 border-slate-200 hover:border-sky-300'
                    }`}
                    id="doctor-profile-btn"
                    title="Clinician Account & Credentials"
                  >
                    <div className="w-7 h-7 rounded-xl bg-gradient-to-br from-sky-600 to-blue-700 text-white flex items-center justify-center shrink-0 shadow-xs relative">
                      <Stethoscope size={13} />
                      <span className="w-2 h-2 rounded-full bg-emerald-500 border border-white absolute -bottom-0.5 -right-0.5" title="On Duty" />
                    </div>
                    <div className="hidden sm:flex flex-col text-left">
                      <span className="text-xs font-bold text-slate-800 leading-tight group-hover:text-sky-700 transition-colors">
                        {currentDoctor?.shortName || currentDoctor?.name?.split(',')[0] || 'Dr. Alex Vance'}
                      </span>
                      <span className="text-[10px] text-slate-500 font-semibold leading-none truncate max-w-[120px]">
                        {currentDoctor?.clinic ? currentDoctor.clinic.split(' ')[0] : 'VirtuHeal'} &bull; <span className="text-emerald-600 font-bold">On Duty</span>
                      </span>
                    </div>
                    <ChevronDown size={12} className={`text-slate-400 group-hover:text-slate-600 transition-transform duration-200 ml-0.5 hidden sm:block ${isDoctorMenuOpen ? 'rotate-180 text-sky-600' : ''}`} />
                  </button>

                  {/* Clinician Popover Menu */}
                  {isDoctorMenuOpen && (
                    <div className="absolute right-0 top-full mt-2 w-80 bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden z-50 animate-scale-up">
                      {/* Clinician Header */}
                      <div className="p-4 bg-gradient-to-br from-slate-900 via-slate-800 to-sky-950 text-white">
                        <div className="flex items-center gap-3 mb-2.5">
                          <div className="w-10 h-10 rounded-2xl bg-sky-500/20 border border-sky-400/30 text-sky-300 flex items-center justify-center shrink-0">
                            <Stethoscope size={20} />
                          </div>
                          <div className="min-w-0">
                            <h4 className="text-xs font-black truncate text-white">
                              {currentDoctor?.name || 'Dr. Alex Vance, PT, DPT, PhD'}
                            </h4>
                            <p className="text-[11px] text-sky-200 truncate">
                              {currentDoctor?.title || 'Chief of Physical Rehabilitation'}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center justify-between pt-2 border-t border-white/10 text-[10px] text-slate-300">
                          <span className="truncate max-w-[170px]">{currentDoctor?.clinic || 'VirtuHeal Clinical Center'}</span>
                          <span className="inline-flex items-center gap-1 font-bold text-emerald-400 bg-emerald-500/20 px-2 py-0.5 rounded-full border border-emerald-500/30">
                            <ShieldCheck size={11} />
                            Board Certified
                          </span>
                        </div>
                      </div>

                      {/* Menu Options */}
                      <div className="p-2 space-y-1 text-xs">
                        <button
                          type="button"
                          onClick={() => {
                            setIsDoctorMenuOpen(false);
                            setIsProfileOpen(true);
                          }}
                          className="w-full px-3 py-2.5 rounded-xl hover:bg-sky-50 text-slate-700 hover:text-sky-700 flex items-center justify-between font-bold transition-colors cursor-pointer group"
                        >
                          <div className="flex items-center gap-2.5">
                            <GraduationCap size={16} className="text-sky-600 group-hover:scale-110 transition-transform" />
                            <span>Clinical Credentials & Degrees</span>
                          </div>
                          <ChevronRight size={14} className="text-slate-400 group-hover:translate-x-0.5 transition-transform" />
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setIsDoctorMenuOpen(false);
                            if (onOpenLanding) onOpenLanding();
                            else if (onNavigateEnvironment) onNavigateEnvironment('landing');
                          }}
                          className="w-full px-3 py-2.5 rounded-xl hover:bg-slate-100 text-slate-700 hover:text-slate-900 flex items-center justify-between font-semibold transition-colors cursor-pointer"
                        >
                          <div className="flex items-center gap-2.5">
                            <Globe size={16} className="text-sky-600" />
                            <span>Preview Public Landing Page</span>
                          </div>
                          <ExternalLink size={13} className="text-slate-400" />
                        </button>
                      </div>

                      {/* Logout Row */}
                      {onLogout && (
                        <div className="p-2 border-t border-slate-100 bg-slate-50">
                          <button
                            type="button"
                            onClick={() => {
                              setIsDoctorMenuOpen(false);
                              onLogout();
                            }}
                            className="w-full px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer border border-rose-200"
                          >
                            <LogOut size={14} />
                            <span>Sign Out of Doctor Session</span>
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <div className="h-6 w-px bg-slate-200 mx-0.5 hidden sm:block" />

                {/* Sign Out Button (Doctor Mode) */}
                {onLogout && (
                  <button
                    type="button"
                    onClick={onLogout}
                    className="px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer active:scale-95 shadow-2xs"
                    title="Sign out of Doctor Portal"
                    id="doctor-logout-btn"
                  >
                    <LogOut size={13} />
                    <span>Sign Out</span>
                  </button>
                )}
              </>
            ) : (
              /* ------------------------------------------------------ */
              /* PATIENT VIEW CONTROLS                                  */
              /* ------------------------------------------------------ */
              <>
                {/* Patient Profile & Condition Badge */}
                {activePatient && (
                  <div className="flex items-center gap-2.5 px-3 py-1 bg-sky-50/90 border border-sky-200/80 rounded-full shadow-2xs">
                    <div className="w-7 h-7 rounded-full bg-sky-600 text-white flex items-center justify-center text-[10px] font-black shadow-xs">
                      {activePatient.name?.split(' ').map(n => n[0]).join('') || 'PT'}
                    </div>
                    <div className="flex flex-col text-left">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-black text-slate-900 leading-none">
                          {activePatient.name}
                        </span>
                        <span className="hidden md:inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded-full text-[9px] font-black bg-sky-100 text-sky-800">
                          <Flame size={10} className="text-sky-600" />
                          Active Plan
                        </span>
                      </div>
                      <span className="text-[10px] text-sky-800 font-semibold leading-none mt-0.5 truncate max-w-[150px] sm:max-w-[200px]">
                        {activePatient.condition || 'Physical Therapy Recovery'}
                      </span>
                    </div>
                  </div>
                )}

                {/* Return to Public Landing Page */}
                <button
                  type="button"
                  onClick={() => onOpenLanding ? onOpenLanding() : onNavigateEnvironment && onNavigateEnvironment('landing')}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white/80 hover:bg-white text-slate-700 hover:text-slate-900 border border-sky-900/10 hover:border-sky-500/40 text-xs font-bold transition-all shadow-2xs active:scale-95 cursor-pointer"
                  title="Return to Public Landing Page"
                  id="patient-to-landing-btn"
                >
                  <Globe size={13} className="text-sky-600" />
                  <span className="hidden sm:inline">Landing Page</span>
                </button>

                <div className="h-6 w-px bg-slate-200 mx-0.5" />

                {/* Sign Out Button (Patient Mode) */}
                {onLogout && (
                  <button
                    type="button"
                    onClick={onLogout}
                    className="px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer active:scale-95 shadow-2xs"
                    title="Sign out of Patient Portal"
                    id="patient-logout-btn"
                  >
                    <LogOut size={13} />
                    <span className="hidden sm:inline">Sign Out</span>
                  </button>
                )}
              </>
            )}

          </div>

        </div>

        {/* ============================================================ */}
        {/* MOBILE NAVIGATION DRAWER (FOR DOCTOR MODE ON SMALL SCREENS)  */}
        {/* ============================================================ */}
        {/* Mobile Navigation Menu (Doctor Mode Drawer) */}
        {authRole === 'doctor' && isMobileMenuOpen && (
          <div className="md:hidden border-t border-slate-200 bg-white/98 backdrop-blur-2xl px-4 py-4 space-y-3 animate-fade-in shadow-xl">
            {/* Clinician Identity Banner */}
            <div className="p-3 bg-gradient-to-r from-sky-50 to-blue-50/80 rounded-2xl border border-sky-100 flex items-center justify-between">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-sky-600 to-blue-700 text-white flex items-center justify-center shrink-0 shadow-xs">
                  <Stethoscope size={18} />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-black text-slate-900 truncate">
                    {currentDoctor?.shortName || currentDoctor?.name || 'Dr. Alex Vance'}
                  </div>
                  <div className="text-[10px] text-sky-700 font-semibold truncate">
                    {currentDoctor?.clinic || 'VirtuHeal Clinical Center'}
                  </div>
                </div>
              </div>
              <span className="inline-flex items-center gap-1 text-[9px] font-bold text-emerald-700 bg-emerald-100/90 border border-emerald-200 px-2 py-0.5 rounded-full shrink-0">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                On Duty
              </span>
            </div>

            {/* Quick Search Patient in Mobile */}
            <button
              type="button"
              onClick={() => {
                setIsMobileMenuOpen(false);
                setIsSearchOpen(true);
                setTimeout(() => searchInputRef.current?.focus(), 50);
              }}
              className="w-full p-2.5 rounded-xl bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 flex items-center gap-2.5 text-xs font-semibold transition-all cursor-pointer"
            >
              <Search size={15} className="text-sky-600" />
              <span className="text-slate-500">Search patients by name or ID...</span>
              <kbd className="ml-auto text-[9px] font-mono bg-white border border-slate-200 px-1.5 py-0.5 rounded text-slate-400">
                Ctrl+K
              </kbd>
            </button>

            {/* Navigation Tab Links */}
            <div className="space-y-1.5">
              <button
                type="button"
                onClick={() => {
                  if (onViewChange) onViewChange('dashboard');
                  setIsMobileMenuOpen(false);
                }}
                className={`w-full p-3 rounded-xl text-xs font-bold flex items-center justify-between transition-all cursor-pointer ${
                  currentView === 'dashboard'
                    ? 'bg-sky-50 text-sky-700 border border-sky-200 shadow-2xs'
                    : 'bg-white text-slate-700 hover:bg-slate-50 border border-slate-200/80'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <div className={`w-7 h-7 rounded-lg flex items-center justify-center ${
                    currentView === 'dashboard' ? 'bg-sky-600 text-white' : 'bg-slate-100 text-slate-500'
                  }`}>
                    <LayoutDashboard size={15} />
                  </div>
                  <div className="text-left">
                    <div>Dashboard</div>
                    <div className="text-[10px] font-normal text-slate-400">Daily triage, schedule & cohort adherence</div>
                  </div>
                </div>
                <ChevronRight size={14} className="text-slate-400" />
              </button>

              <button
                type="button"
                onClick={() => {
                  if (onViewChange) onViewChange('patients');
                  setIsMobileMenuOpen(false);
                }}
                className={`w-full p-3 rounded-xl text-xs font-bold flex items-center justify-between transition-all cursor-pointer ${
                  currentView === 'patients'
                    ? 'bg-sky-50 text-sky-700 border border-sky-200 shadow-2xs'
                    : 'bg-white text-slate-700 hover:bg-slate-50 border border-slate-200/80'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <div className={`w-7 h-7 rounded-lg flex items-center justify-center ${
                    currentView === 'patients' ? 'bg-sky-600 text-white' : 'bg-slate-100 text-slate-500'
                  }`}>
                    <Users size={15} />
                  </div>
                  <div className="text-left">
                    <div className="flex items-center gap-1.5">
                      <span>Patients & Workspace</span>
                      {patients.length > 0 && (
                        <span className="px-1.5 py-0.2 rounded-full text-[9px] font-bold bg-sky-100 text-sky-800">
                          {patients.length} active
                        </span>
                      )}
                    </div>
                    <div className="text-[10px] font-normal text-slate-400">Live ROM telemetry, charts & video protocols</div>
                  </div>
                </div>
                <ChevronRight size={14} className="text-slate-400" />
              </button>

              <button
                type="button"
                onClick={() => {
                  if (onViewChange) onViewChange('analytics');
                  setIsMobileMenuOpen(false);
                }}
                className={`w-full p-3 rounded-xl text-xs font-bold flex items-center justify-between transition-all cursor-pointer ${
                  currentView === 'analytics'
                    ? 'bg-sky-50 text-sky-700 border border-sky-200 shadow-2xs'
                    : 'bg-white text-slate-700 hover:bg-slate-50 border border-slate-200/80'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <div className={`w-7 h-7 rounded-lg flex items-center justify-center ${
                    currentView === 'analytics' ? 'bg-sky-600 text-white' : 'bg-slate-100 text-slate-500'
                  }`}>
                    <TrendingUp size={15} />
                  </div>
                  <div className="text-left">
                    <div className="flex items-center gap-1.5">
                      <span>Cohort Analytics</span>
                    </div>
                    <div className="text-[10px] font-normal text-slate-400">Recovery velocity & adherence reports</div>
                  </div>
                </div>
                <ChevronRight size={14} className="text-slate-400" />
              </button>
            </div>

            {/* Additional Actions */}
            <div className="pt-2 border-t border-slate-200 space-y-2 text-xs font-bold">
              <button
                type="button"
                onClick={() => {
                  setIsMobileMenuOpen(false);
                  setIsProfileOpen(true);
                }}
                className="w-full p-2.5 rounded-xl bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 transition-all"
              >
                <GraduationCap size={14} className="text-sky-600" />
                <span>Doctor Credentials & Degrees</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsMobileMenuOpen(false);
                  if (onOpenLanding) onOpenLanding();
                  else if (onNavigateEnvironment) onNavigateEnvironment('landing');
                }}
                className="w-full p-2.5 rounded-xl bg-white text-slate-700 border border-slate-200 flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 transition-all"
              >
                <Globe size={14} className="text-sky-600" />
                <span>Preview Public Landing Page</span>
              </button>

              {onLogout && (
                <button
                  type="button"
                  onClick={() => {
                    setIsMobileMenuOpen(false);
                    onLogout();
                  }}
                  className="w-full p-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 shadow-2xs transition-all"
                  id="mobile-doctor-logout-btn"
                >
                  <LogOut size={14} />
                  <span>Sign Out of Doctor Session</span>
                </button>
              )}
            </div>
          </div>
        )}
      </header>

      {/* Global Patient Command Palette Modal (Spotlight / Raycast style for all screen sizes) */}
      {isSearchOpen && (
        <div 
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-start justify-center pt-16 sm:pt-24 px-4 animate-fade-in"
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsSearchOpen(false);
          }}
        >
          <div 
            ref={searchRef}
            className="bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden w-full max-w-xl animate-scale-up"
          >
            {/* Search Input Bar */}
            <div className="p-4 bg-slate-50/90 border-b border-slate-200 flex items-center gap-3">
              <Search size={18} className="text-sky-600 shrink-0" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search patient by name, ID, or condition..."
                className="w-full bg-transparent text-sm text-slate-900 placeholder-slate-400 focus:outline-none font-semibold"
                autoFocus
              />
              {searchQuery ? (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
                  title="Clear search"
                >
                  <X size={16} />
                </button>
              ) : (
                <kbd className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-mono bg-white border border-slate-200 rounded text-slate-500 shadow-2xs">
                  ESC
                </kbd>
              )}
            </div>

            {/* Patients List Results */}
            <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 p-2">
              {filteredPatients.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-400 space-y-1">
                  <Users size={28} className="mx-auto text-slate-300 mb-2" />
                  <p className="font-bold text-slate-700 text-sm">No patients found</p>
                  <p>No cohort records match "{searchQuery}"</p>
                </div>
              ) : (
                filteredPatients.map(patient => (
                  <div
                    key={patient.id}
                    onClick={() => {
                      if (onSelectPatient) onSelectPatient(patient.id);
                      if (onViewChange) onViewChange('patients');
                      setIsSearchOpen(false);
                      setSearchQuery('');
                    }}
                    className={`p-3 rounded-xl hover:bg-sky-50/80 cursor-pointer transition-all flex items-center justify-between gap-3 group ${
                      patient.id === selectedPatientId ? 'bg-sky-50/60 border border-sky-200/60' : ''
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-sky-500 to-blue-600 text-white font-bold text-xs flex items-center justify-center shrink-0 shadow-xs">
                        {patient.name?.split(' ').map(n => n[0]).join('') || 'PT'}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold text-slate-900 truncate group-hover:text-sky-700 transition-colors">
                            {patient.name}
                          </span>
                          <span className="text-[10px] font-mono text-slate-400 bg-slate-100 px-1.5 py-0.2 rounded">
                            #{patient.id}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 truncate">
                          {patient.condition || 'General Rehabilitation'}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {typeof patient.adherenceScore === 'number' && (
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          patient.adherenceScore >= 80 
                            ? 'bg-emerald-100 text-emerald-800' 
                            : patient.adherenceScore >= 60 
                              ? 'bg-amber-100 text-amber-800' 
                              : 'bg-rose-100 text-rose-800'
                        }`}>
                          {patient.adherenceScore}% Adherence
                        </span>
                      )}
                      {patient.id === selectedPatientId && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-100 text-sky-800 border border-sky-200">
                          Active Chart
                        </span>
                      )}
                      <ChevronRight size={15} className="text-slate-400 group-hover:text-sky-600 group-hover:translate-x-0.5 transition-all" />
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Palette Footer */}
            <div className="p-2.5 bg-slate-50 border-t border-slate-100 text-[11px] text-slate-500 flex items-center justify-between px-4">
              <span>Click or tap to open clinical chart</span>
              <span className="flex items-center gap-1">
                <kbd className="px-1.5 py-0.5 bg-white border border-slate-200 rounded font-mono text-[10px]">ESC</kbd> to close
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Doctor Profile Modal */}
      <DoctorProfileModal
        isOpen={isProfileOpen}
        onClose={() => setIsProfileOpen(false)}
        doctor={currentDoctor}
        onLogout={onLogout}
      />

      {/* Doctor Live Pain Log Popup (Access Pain Log strictly from Notification) */}
      {authRole === 'doctor' && livePainPopup && (
        <div
          className="fixed bottom-5 right-5 z-50 max-w-sm w-[calc(100vw-2.5rem)] bg-white/95 backdrop-blur-2xl rounded-2xl border border-rose-200 shadow-[0_20px_50px_rgba(225,29,72,0.18)] p-4 space-y-2.5 animate-slide-up"
          role="alert"
        >
          <div className="flex items-start justify-between gap-2.5">
            <div className="flex items-start gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-rose-50 text-rose-600 border border-rose-200 flex items-center justify-center shrink-0">
                <HeartPulse size={18} />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-xs font-black text-slate-900 truncate">
                    {livePainPopup.patientName || 'Patient'} &bull; Pain Log
                  </span>
                  {livePainPopup.highPriority && (
                    <span className="px-1.5 py-0.2 rounded text-[9px] font-black bg-rose-600 text-white uppercase">
                      High Priority
                    </span>
                  )}
                </div>
                <p className="text-[11px] font-bold text-rose-700 mt-0.5">
                  {livePainPopup.sensation || 'Pain'} &middot; {livePainPopup.severity || 5}/10
                </p>
                <p className="text-[11px] text-slate-600 line-clamp-2 mt-0.5">
                  {livePainPopup.message}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setLivePainPopup(null)}
              className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer shrink-0"
              aria-label="Dismiss pain alert popup"
            >
              <X size={14} />
            </button>
          </div>
          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                const target = livePainPopup;
                setLivePainPopup(null);
                handleNotificationClick(target);
              }}
              className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-rose-600 to-rose-500 hover:from-rose-500 hover:to-rose-400 text-white text-xs font-extrabold shadow-xs cursor-pointer"
            >
              Inspect Pain Map &amp; Chart
            </button>
          </div>
        </div>
      )}

      {/* Interactive Pain Notification Inspection Drawer / Modal */}
      {inspectedPainNotification && (
        <DoctorPainInspectionModal
          notification={inspectedPainNotification}
          patient={
            patients.find(
              (p) =>
                normalizePatientId(p.id) ===
                normalizePatientId(inspectedPainNotification.patientId)
            ) || null
          }
          onClose={() => setInspectedPainNotification(null)}
          onToggleReviewed={handleToggleReviewed}
          onMessagePatient={(notif) => {
            markAsRead(notif.id);
            const pid = normalizePatientId(notif.patientId);
            if (pid && onSelectPatient) onSelectPatient(pid);
            if (onViewChange) onViewChange('patients');
            onNotificationAction?.({ ...notif, patientId: pid, workspaceTab: 'chat' });
          }}
          onAdjustExercisePlan={(notif) => {
            markAsRead(notif.id);
            const pid = normalizePatientId(notif.patientId);
            if (pid && onSelectPatient) onSelectPatient(pid);
            if (onViewChange) onViewChange('patients');
            onNotificationAction?.({ ...notif, patientId: pid, workspaceTab: 'plan' });
          }}
        />
      )}
    </>
  );
}
