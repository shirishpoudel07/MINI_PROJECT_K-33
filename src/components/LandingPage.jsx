import React, { useState, useRef, useEffect } from 'react';
import {
  ActivitySquare,
  Stethoscope,
  UserPlus,
  KeyRound,
  ShieldCheck,
  ArrowRight,
  Lock,
  CheckCircle2,
  Camera,
  Mail,
  Phone,
  MapPin,
  Menu,
  X,
  Send,
  Activity,
  Flame,
  HeartPulse,
  Eye,
  EyeOff,
  FileText,
} from 'lucide-react';
import { createPatient, loginPatient } from '../api/client';
import HospitalStaffPortalModal from './HospitalStaffPortalModal';
import AuraBackground from './AuraBackground';

const createPatientId = () => `p${Date.now()}`;
const PAIN_PILL_OPTIONS = [
  { id: 'Sore', badgeClass: 'bg-amber-50/95 text-amber-900 border-amber-200 hover:bg-amber-100', activeClass: 'bg-amber-500 text-white border-amber-600 shadow-sm' },
  { id: 'Stiff', badgeClass: 'bg-orange-50/95 text-orange-900 border-orange-200 hover:bg-orange-100', activeClass: 'bg-orange-500 text-white border-orange-600 shadow-sm' },
  { id: 'Sharp', badgeClass: 'bg-rose-50/95 text-rose-900 border-rose-200 hover:bg-rose-100', activeClass: 'bg-rose-600 text-white border-rose-700 shadow-sm' },
];

const HERO_JOINT_PRESETS = {
  right_shoulder: {
    id: 'right_shoulder',
    label: 'R Shoulder',
    fullName: 'Right Shoulder',
    protocol: 'Seated Active Shoulder Abduction',
    dosage: '2 Sets × 10 Reps',
    angle: '86°',
    romPct: 92,
    cue: 'Hip (24) → Shoulder (12) → Elbow (14)',
    shoulderTarget: 'right_shoulder',
    leftPct: '51%',
    topPct: '47.5%',
  },
  right_elbow: {
    id: 'right_elbow',
    label: 'R Elbow',
    fullName: 'Right Elbow',
    protocol: 'Seated Elbow Flexion',
    dosage: '3 Sets × 12 Reps',
    angle: '52°',
    romPct: 95,
    cue: 'Shoulder (12) → Elbow (14) → Wrist (16)',
    shoulderTarget: null,
    leftPct: '32.5%',
    topPct: '44.5%',
  },
  left_shoulder: {
    id: 'left_shoulder',
    label: 'L Shoulder',
    fullName: 'Left Shoulder',
    protocol: 'Seated Shoulder Flexion Mobility',
    dosage: '3 Sets × 10 Reps',
    angle: '88°',
    romPct: 90,
    cue: 'Hip (23) → Shoulder (11) → Wrist (15)',
    shoulderTarget: 'left_shoulder',
    leftPct: '81.5%',
    topPct: '48%',
  },
};

function HeroPrescribedHudCard({ activeJointKey }) {
  const preset = HERO_JOINT_PRESETS[activeJointKey] || HERO_JOINT_PRESETS.right_shoulder;
  return (
    <div className="flex items-start gap-2.5 p-3 rounded-2xl bg-white/80 backdrop-blur-xl border border-white/95 shadow-lg shadow-sky-950/10 hover:-translate-y-1 hover:bg-white/90 transition-all duration-300 h-full">
      <div className="w-8 h-8 rounded-xl bg-sky-500/15 text-sky-700 border border-sky-300/60 flex items-center justify-center shrink-0">
        <Stethoscope size={15} />
      </div>
      <div className="min-w-0">
        <span className="text-[10px] font-black uppercase tracking-wider text-sky-800 block">
          Clinician Prescribed
        </span>
        <p className="text-[11px] font-extrabold text-slate-900 leading-snug mt-0.5">
          {preset.protocol} &bull; {preset.dosage}
        </p>
      </div>
    </div>
  );
}

function HeroInteractivePainHudCard({
  selectedShoulder,
  onSelectShoulder,
  selectedSensation,
  onSelectSensation,
  shoulderLabel,
}) {
  return (
    <div className="p-3 rounded-2xl bg-white/82 backdrop-blur-xl border border-white/95 shadow-lg shadow-sky-950/10 hover:-translate-y-1 hover:bg-white/90 transition-all duration-300 space-y-2 h-full">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase tracking-wider text-slate-800">
          <HeartPulse size={12} className="text-rose-500" />
          <span>Pain Check-In</span>
        </span>
        <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-sky-50 text-sky-900 border border-sky-200/80 whitespace-nowrap">
          {shoulderLabel} &bull; {selectedSensation}
        </span>
      </div>

      {/* Mini Interactive Upper-Body Shoulder Selector (tappable R / L shoulder dots) */}
      <div className="flex items-center justify-between gap-1.5 px-2 py-1.5 rounded-xl bg-slate-50/95 border border-slate-200/80">
        <button
          type="button"
          onClick={() => onSelectShoulder('right_shoulder')}
          aria-label="Select Right Shoulder"
          className={`flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-extrabold transition-all cursor-pointer whitespace-nowrap ${selectedShoulder === 'right_shoulder'
            ? 'bg-sky-600 text-white shadow-sm'
            : 'text-slate-700 hover:bg-white'
            }`}
        >
          <span
            className={`w-2.5 h-2.5 rounded-full border shrink-0 ${selectedShoulder === 'right_shoulder'
              ? 'bg-amber-300 border-white animate-pulse'
              : 'bg-sky-300/75 border-sky-600'
              }`}
          />
          <span>R Shoulder</span>
        </button>

        <div className="flex items-center gap-0.5 opacity-80 shrink-0" aria-hidden="true">
          <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
          <span className="w-3 sm:w-4 h-0.5 rounded-full bg-slate-300" />
          <span className="w-2 h-2 rounded-full border border-slate-500 bg-white" />
          <span className="w-3 sm:w-4 h-0.5 rounded-full bg-slate-300" />
          <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
        </div>

        <button
          type="button"
          onClick={() => onSelectShoulder('left_shoulder')}
          aria-label="Select Left Shoulder"
          className={`flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-extrabold transition-all cursor-pointer whitespace-nowrap ${selectedShoulder === 'left_shoulder'
            ? 'bg-sky-600 text-white shadow-sm'
            : 'text-slate-700 hover:bg-white'
            }`}
        >
          <span>L Shoulder</span>
          <span
            className={`w-2.5 h-2.5 rounded-full border shrink-0 ${selectedShoulder === 'left_shoulder'
              ? 'bg-amber-300 border-white animate-pulse'
              : 'bg-sky-300/75 border-sky-600'
              }`}
          />
        </button>
      </div>

      <div className="flex items-center gap-1.5">
        {PAIN_PILL_OPTIONS.map((pill) => {
          const active = selectedSensation === pill.id;
          return (
            <button
              key={pill.id}
              type="button"
              onClick={() => onSelectSensation(pill.id)}
              className={`flex-1 px-2.5 py-1 rounded-lg text-[11px] font-extrabold border transition-all cursor-pointer ${active ? pill.activeClass : pill.badgeClass
                }`}
            >
              {pill.id}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function HeroDailyStreakHudCard() {
  return (
    <div className="flex items-center gap-2.5 p-3 rounded-2xl bg-white/82 backdrop-blur-xl border border-white/95 shadow-lg shadow-sky-950/10 hover:-translate-y-1 hover:bg-white/90 transition-all duration-300 h-full">
      <div className="w-8 h-8 rounded-xl bg-amber-100/95 text-amber-700 border border-amber-300/80 flex items-center justify-center shrink-0">
        <Flame size={15} className="fill-amber-500" />
      </div>
      <div>
        <span className="text-[10px] font-black uppercase tracking-wider text-slate-600 block">
          Daily Streak
        </span>
        <span className="text-xs font-extrabold text-slate-900">Consistent &amp; steady</span>
      </div>
    </div>
  );
}

export default function LandingPage({
  verifiedDoctors = [],
  onPatientLogin,
  onPatientRegister,
  onDoctorLogin,
  onOpenAdmin = null,
}) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isScrolled, setIsScrolled] = useState(false);
  const [activeSection, setActiveSection] = useState('hero');
  const [selectedHudSensation, setSelectedHudSensation] = useState('Stiff');
  const [selectedHudShoulder, setSelectedHudShoulder] = useState('right_shoulder');
  const [selectedHeroJoint, setSelectedHeroJoint] = useState('right_shoulder');
  const heroStageRef = useRef(null);

  const handleSelectHeroJoint = (jointId) => {
    setSelectedHeroJoint(jointId);
    const preset = HERO_JOINT_PRESETS[jointId];
    if (preset?.shoulderTarget) {
      setSelectedHudShoulder(preset.shoulderTarget);
    }
  };

  const handleSelectHudShoulder = (shoulderId) => {
    setSelectedHudShoulder(shoulderId);
    if (shoulderId === 'right_shoulder' || shoulderId === 'left_shoulder') {
      setSelectedHeroJoint(shoulderId);
    }
  };

  const selectedHudShoulderLabel =
    selectedHudShoulder === 'right_shoulder' ? 'Right Shoulder' : 'Left Shoulder';

  const handleHeroMouseMove = (e) => {
    if (e.pointerType === 'touch') return;
    if (
      typeof window !== 'undefined' &&
      window.matchMedia &&
      !window.matchMedia('(hover: hover) and (pointer: fine)').matches
    ) {
      return;
    }
    const stage = heroStageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const normX = Math.max(-1, Math.min(1, ((e.clientX - rect.left) / rect.width - 0.5) * 2));
    const normY = Math.max(-1, Math.min(1, ((e.clientY - rect.top) / rect.height - 0.5) * 2));
    stage.style.setProperty('--hx', normX.toFixed(3));
    stage.style.setProperty('--hy', normY.toFixed(3));
  };

  const handleHeroMouseLeave = () => {
    const stage = heroStageRef.current;
    if (!stage) return;
    stage.style.setProperty('--hx', '0');
    stage.style.setProperty('--hy', '0');
  };

  useEffect(() => {
    const sentinel = document.getElementById('scroll-sentinel');
    let scrollObserver = null;
    let fallbackScroll = null;

    if (sentinel && 'IntersectionObserver' in window) {
      scrollObserver = new IntersectionObserver(
        ([entry]) => {
          setIsScrolled(!entry.isIntersecting);
        },
        { threshold: 0 }
      );
      scrollObserver.observe(sentinel);
    } else {
      fallbackScroll = () => {
        const scrolled = window.scrollY > 40;
        setIsScrolled((prev) => (prev !== scrolled ? scrolled : prev));
      };
      window.addEventListener('scroll', fallbackScroll, { passive: true });
    }

    const sections = ['hero', 'patient-portal', 'how-it-works', 'mission', 'clinical-safety', 'care-team'];
    const sectionElements = sections.map((id) => document.getElementById(id)).filter(Boolean);
    let sectionObserver = null;

    if ('IntersectionObserver' in window && sectionElements.length > 0) {
      sectionObserver = new IntersectionObserver(
        (entries) => {
          const visible = entries.filter((e) => e.isIntersecting);
          if (visible.length > 0) {
            visible.sort((a, b) => b.intersectionRatio - a.intersectionRatio);
            setActiveSection(visible[0].target.id);
          }
        },
        {
          rootMargin: '-20% 0px -55% 0px',
          threshold: [0, 0.2, 0.45, 0.7],
        }
      );
      sectionElements.forEach((el) => sectionObserver.observe(el));
    }

    return () => {
      if (scrollObserver) scrollObserver.disconnect();
      if (sectionObserver) sectionObserver.disconnect();
      if (fallbackScroll) window.removeEventListener('scroll', fallbackScroll);
    };
  }, []);

  // Patient Recovery Portal sub-tab: 'signin' | 'register'
  const [patientTab, setPatientTab] = useState('signin');

  // Dedicated Hospital Staff Modal (synced with /staff route)
  const [isStaffPortalOpen, setIsStaffPortalOpen] = useState(() => {
    try {
      return typeof window !== 'undefined' && window.location.pathname === '/staff';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    const handlePopState = () => {
      try {
        setIsStaffPortalOpen(window.location.pathname === '/staff');
      } catch {
        // Ignore navigation errors
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const openStaffPortal = () => {
    setMobileMenuOpen(false);
    setIsStaffPortalOpen(true);
    try {
      if (window.location.pathname !== '/staff') {
        window.history.pushState({ staffPortal: true }, '', '/staff');
      }
    } catch {
      // Ignore history API issues
    }
  };

  const closeStaffPortal = () => {
    setIsStaffPortalOpen(false);
    try {
      if (window.location.pathname === '/staff') {
        window.history.replaceState(null, '', '/');
      }
    } catch {
      // Ignore history API issues
    }
  };

  const entryHubRef = useRef(null);

  // Patient Card: Sign In State
  const [patLoginId, setPatLoginId] = useState('');
  const [patLoginPin, setPatLoginPin] = useState('');
  const [showLoginPin, setShowLoginPin] = useState(false);
  const [patLoginError, setPatLoginError] = useState('');

  // Patient Card: Register State
  const [patName, setPatName] = useState('');
  const [patAge, setPatAge] = useState('28');
  const [patCondition, setPatCondition] = useState('Upper-Body Shoulder & Elbow Rehab');
  const [patPain, setPatPain] = useState(4);
  const [patDoctor, setPatDoctor] = useState(verifiedDoctors[0]?.name || 'Dr. Alex Vance, PT, DPT, PhD');
  const [patRegPin, setPatRegPin] = useState('');
  const [showRegPin, setShowRegPin] = useState(false);
  const [patUploadedFile, setPatUploadedFile] = useState(null);
  const [patNotes] = useState(
    'Clinical Discharge Summary: Patient cleared for outpatient guided upper-body mobility rehabilitation.'
  );
  const [patError, setPatError] = useState('');
  const [isPatSubmitting, setIsPatSubmitting] = useState(false);

  const activeDoctors = verifiedDoctors.filter((d) => d.status !== 'suspended');
  const effectivePatDoctor =
    patDoctor && activeDoctors.some((d) => d.name === patDoctor)
      ? patDoctor
      : activeDoctors[0]?.name || 'Dr. Alex Vance, PT, DPT, PhD';

  // Inquiry Form State
  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactRole, setContactRole] = useState('patient');
  const [contactMessage, setContactMessage] = useState('');
  const [contactSubmitted, setContactSubmitted] = useState(false);

  const scrollToSection = (id) => {
    setMobileMenuOpen(false);
    const element = document.getElementById(id);
    if (element) {
      element.scrollIntoView({ behavior: 'smooth' });
    }
  };

  const navigateToPatientPortal = (tab = 'signin') => {
    setPatientTab(tab);
    setMobileMenuOpen(false);
    if (entryHubRef.current) {
      entryHubRef.current.scrollIntoView({ behavior: 'smooth' });
    } else {
      const el = document.getElementById('patient-portal');
      if (el) el.scrollIntoView({ behavior: 'smooth' });
    }
  };

  const handlePatientSignInSubmit = async (e) => {
    e.preventDefault();
    setPatLoginError('');

    const query = patLoginId.trim();
    const enteredSecret = patLoginPin.trim();
    if (!query) {
      setPatLoginError('Please enter your Medical ID, Email, or Full Name.');
      return;
    }
    if (!enteredSecret) {
      setPatLoginError('Please enter your Patient Password or PIN.');
      return;
    }

    try {
      const res = await loginPatient({ identifier: query, password: enteredSecret });
      if (res?.patient) {
        onPatientLogin(res.patient.id);
        return;
      }
      setPatLoginError('Authentication failed. Please check your credentials.');
    } catch (err) {
      const msg = (err.message || '').toLowerCase();
      if (typeof err.status === 'number' && err.status < 500) {
        setPatLoginError(err.message || 'Incorrect Patient Password or PIN.');
      } else if (
        msg.includes('failed to fetch') ||
        msg.includes('network') ||
        msg.includes('econnrefused') ||
        err.status >= 500
      ) {
        setPatLoginError('Unable to reach authentication server. Please verify the backend service is running.');
      } else {
        setPatLoginError(err.message || 'Incorrect Patient Password or PIN.');
      }
    }
  };

  const handleRegisterPatientSubmit = async (e) => {
    e.preventDefault();
    setPatError('');

    if (!patName.trim()) {
      setPatError('Please enter your full legal name.');
      return;
    }
    if (!patCondition.trim()) {
      setPatError('Please specify your physical injury or condition.');
      return;
    }
    const cleanPin = patRegPin.trim();
    if (!cleanPin || cleanPin.length < 4) {
      setPatError('Please set a Patient Login PIN of at least 4 characters.');
      return;
    }

    setIsPatSubmitting(true);
    const patientId = createPatientId();
    const matchedDoctor = activeDoctors.find((d) => d.name === effectivePatDoctor);

    const payload = {
      id: patientId,
      name: patName.trim(),
      pin: cleanPin,
      condition: patCondition.trim(),
      assignedDoctor: effectivePatDoctor,
      assignedDoctorId: matchedDoctor?.id || null,
      status: 'active',
      adherenceScore: 0,
      consistencyStreak: 0,
      exerciseLogs: [],
      progressData: [],
      recoveryTimeline: [],
      medicalReport:
        patUploadedFile || patNotes.trim()
          ? {
            fileName: patUploadedFile?.name || 'Hospital_Intake_Summary.pdf',
            fileSize: patUploadedFile?.size || '1.0 MB',
            notes: patNotes.trim(),
          }
          : null,
      messages: [],
      activeVideos: [],
    };

    try {
      const serverPatient = await createPatient(payload);
      const mergedPatient = {
        ...payload,
        ...(serverPatient?.id ? serverPatient : {}),
        assignedDoctor: serverPatient?.assignedDoctor || payload.assignedDoctor,
        medicalReport:
          serverPatient?.medicalReport && typeof serverPatient.medicalReport === 'object'
            ? serverPatient.medicalReport
            : payload.medicalReport,
        progressData:
          serverPatient?.progressData && serverPatient.progressData.length > 0
            ? serverPatient.progressData
            : payload.progressData,
      };
      onPatientRegister(mergedPatient);
    } catch {
      onPatientRegister(payload);
    } finally {
      setIsPatSubmitting(false);
    }
  };

  const handlePatientFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const sizeLabel =
      file.size >= 1024 * 1024
        ? `${(file.size / (1024 * 1024)).toFixed(1)} MB`
        : `${Math.max(1, Math.round(file.size / 1024))} KB`;
    setPatUploadedFile({
      name: file.name,
      size: sizeLabel,
      type: file.type || 'application/pdf',
    });
  };

  const handleContactSubmit = (e) => {
    e.preventDefault();
    setContactSubmitted(true);
    setTimeout(() => {
      setContactName('');
      setContactEmail('');
      setContactMessage('');
    }, 1500);
  };

  return (
    <div
      className="min-h-screen bg-[#faf8f2] text-slate-800 flex flex-col font-sans relative overflow-x-clip selection:bg-sky-600 selection:text-white scroll-smooth"
    >
      {/* Continuous 4-Layer Ice Sheet Aura Backdrop (z-index: 0) */}
      <AuraBackground isFixed />

      {/* Zero-reflow scroll sentinel (triggers compact smart glass capsule past 40px) */}
      <div
        id="scroll-sentinel"
        className="absolute top-0 left-0 w-full h-[40px] pointer-events-none -z-50"
        aria-hidden="true"
      />

      {/* z-index: 1 Content Wrapper */}
      <div className="relative z-[1] flex flex-col min-h-screen w-full">
        {/* ============================================================== */}
        {/* 1. FLOATING FROSTED-GLASS CAPSULE NAVBAR                       */}
        {/* ============================================================== */}
        <div className="sticky top-4 z-50 px-3 sm:px-6 lg:px-8 w-full pointer-events-none">
          <header
            className={`pointer-events-auto max-w-7xl mx-auto rounded-2xl flex items-center justify-between gap-3 transition-all duration-300 ${isScrolled
              ? 'bg-white/85 backdrop-blur-2xl border border-white/95 px-3.5 sm:px-5 py-1.5 shadow-xl shadow-sky-950/10 ring-1 ring-sky-900/5'
              : 'bg-white/70 backdrop-blur-xl border border-white/85 px-4 sm:px-6 py-2.5 shadow-md shadow-sky-950/5'
              }`}
          >
            {/* Brand Logo */}
            <button
              type="button"
              onClick={() => scrollToSection('hero')}
              className="flex items-center gap-2.5 cursor-pointer group select-none text-left shrink-0"
            >
              <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-sky-500 to-blue-600 text-white flex items-center justify-center shadow-md shadow-sky-600/20 group-hover:scale-105 transition-transform duration-200">
                <ActivitySquare size={19} className="stroke-[2.4]" />
              </div>
              <div className="flex items-center gap-2">
                <span className="text-base font-extrabold text-slate-900 tracking-tight">
                  VirtuHeal
                </span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-sky-500/15 text-sky-800 border border-sky-500/30 whitespace-nowrap">
                  v2.0 Clinical
                </span>
              </div>
            </button>

            {/* Desktop Nav Section Links */}
            <nav className="hidden lg:flex items-center gap-0.5 bg-white/50 backdrop-blur-md p-1 rounded-xl border border-white/80">
              {[
                { id: 'patient-portal', label: 'Patient Portal' },
                { id: 'how-it-works', label: 'How It Works' },
                { id: 'mission', label: 'Our Mission' },
                { id: 'clinical-safety', label: 'Recovery Flow' },
                { id: 'care-team', label: 'Care Team' },
              ].map((link) => (
                <button
                  key={link.id}
                  type="button"
                  onClick={() => scrollToSection(link.id)}
                  className={`px-2.5 xl:px-3 py-1.5 rounded-lg text-[11px] xl:text-xs transition-all cursor-pointer select-none whitespace-nowrap ${activeSection === link.id
                    ? 'text-sky-900 bg-white font-extrabold shadow-sm border border-sky-200/80 ring-1 ring-sky-400/20'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-white/75 font-semibold'
                    }`}
                >
                  {link.label}
                </button>
              ))}
            </nav>

            {/* Desktop Action CTAs */}
            <div className="hidden sm:flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => navigateToPatientPortal('signin')}
                className={`px-4 py-2 rounded-xl text-xs font-bold text-white bg-gradient-to-r from-sky-500 to-blue-600 hover:from-sky-400 hover:to-blue-500 shadow-md shadow-sky-600/20 transition-all flex items-center gap-1.5 cursor-pointer active:scale-95 whitespace-nowrap ${activeSection === 'patient-portal' ? 'ring-2 ring-sky-400/50 ring-offset-1 ring-offset-white/60' : ''
                  }`}
              >
                <KeyRound size={13} />
                <span>Patient Login</span>
              </button>
            </div>

            {/* Mobile Hamburger Button */}
            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              className="lg:hidden p-2 rounded-xl bg-white/80 border border-white/90 text-slate-700 hover:text-slate-900 focus:outline-none cursor-pointer shadow-sm"
              aria-label="Toggle navigation menu"
            >
              {mobileMenuOpen ? <X size={19} /> : <Menu size={19} />}
            </button>
          </header>

          {/* Mobile Drawer Menu */}
          {mobileMenuOpen && (
            <div className="pointer-events-auto lg:hidden mt-2 max-w-7xl mx-auto rounded-2xl bg-white/90 border border-white/90 backdrop-blur-2xl p-4 space-y-3 shadow-2xl animate-fade-in">
              <nav className="flex flex-col space-y-1 text-xs font-bold text-slate-700">
                {[
                  { id: 'patient-portal', label: 'Patient Portal' },
                  { id: 'how-it-works', label: 'How It Works' },
                  { id: 'mission', label: 'Our Mission' },
                  { id: 'clinical-safety', label: 'Recovery Flow' },
                  { id: 'care-team', label: 'Care Team' },
                ].map((link) => (
                  <button
                    key={link.id}
                    type="button"
                    onClick={() => scrollToSection(link.id)}
                    className={`text-left px-3 py-2.5 rounded-xl transition-colors cursor-pointer ${activeSection === link.id
                      ? 'bg-sky-500/15 text-sky-900 border border-sky-500/25'
                      : 'hover:bg-sky-50/70'
                      }`}
                  >
                    {link.label}
                  </button>
                ))}
              </nav>

              <div className="pt-2 border-t border-slate-200/70 text-xs font-bold">
                <button
                  type="button"
                  onClick={() => navigateToPatientPortal('signin')}
                  className="w-full py-2.5 px-3 rounded-xl bg-gradient-to-r from-sky-500 to-blue-600 text-white shadow-sm flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <KeyRound size={13} />
                  <span>Patient Login</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* ============================================================== */}
        {/* 2. HERO SECTION (SPLIT GRID + 3D GLASS KINEMATIC VISUAL)       */}
        {/* ============================================================== */}
        <section
          id="hero"
          className="relative pt-6 pb-12 md:pt-8 md:pb-16 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto w-full"
        >
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-6 items-center">
            {/* LEFT COLUMN: Headline, CTAs & Clinical Trust Strip */}
            <div className="lg:col-span-6 lg:-mt-8 xl:-mt-12 space-y-5 text-center lg:text-left">
              <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/70 backdrop-blur-xl border border-white/90 text-sky-900 text-[11px] font-black tracking-wider uppercase shadow-sm">
                <span className="text-sky-600">✦</span>
                <span>CLINICAL TELE-REHABILITATION</span>
              </div>

              <h1 className="text-4xl sm:text-5xl xl:text-[3.35rem] font-extrabold text-slate-900 tracking-tight leading-[1.12]">
                Physical therapy, guided by{' '}
                <span className="whitespace-nowrap text-transparent bg-clip-text bg-gradient-to-r from-sky-700 via-blue-700 to-cyan-700">
                  real-time
                </span>{' '}
                AI.
              </h1>

              <p className="text-slate-700 text-sm sm:text-base leading-relaxed max-w-xl mx-auto lg:mx-0 font-normal">
                Hospital-supervised upper-body rehabilitation right inside your browser. Perform
                seated shoulder abduction, elbow flexion, overhead reach, and seated shoulder
                flexion mobility with live webcam joint tracking and clinician-synced pain alerts.
              </p>

              {/* Primary CTAs — NO Google Sign-In */}
              <div className="flex flex-col sm:flex-row items-center justify-center lg:justify-start gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => navigateToPatientPortal('signin')}
                  className="w-full sm:w-auto px-6 py-3.5 rounded-2xl bg-gradient-to-r from-sky-500 to-blue-600 hover:from-sky-400 hover:to-blue-500 text-white font-bold text-sm shadow-lg shadow-sky-600/25 flex items-center justify-center gap-2 transition-all cursor-pointer active:scale-[0.98]"
                  id="hero-start-cta"
                >
                  <span>Patient Login</span>
                  <ArrowRight size={16} />
                </button>

                <button
                  type="button"
                  onClick={() => navigateToPatientPortal('register')}
                  className="w-full sm:w-auto px-6 py-3.5 rounded-2xl bg-white/75 hover:bg-white backdrop-blur-xl text-slate-800 border border-white/90 hover:border-sky-300 font-bold text-sm shadow-sm flex items-center justify-center gap-2 transition-all cursor-pointer active:scale-[0.98]"
                  id="hero-register-cta"
                >
                  <UserPlus size={16} className="text-sky-600" />
                  <span>Patient Registration</span>
                </button>
              </div>

              {/* 3 Trust Items */}
              <div className="flex items-center justify-center lg:justify-start gap-x-6 gap-y-2.5 pt-2 flex-wrap text-xs sm:text-[13px] text-slate-700 font-semibold">
                <span className="inline-flex items-center gap-1.5">
                  <span className="text-sky-600 font-black">✓</span>
                  <span>No Sensors Required</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="text-sky-600 font-black">✓</span>
                  <span>100% In-Browser Privacy</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="text-cyan-700 font-black">✓</span>
                  <span>Clinician Connected</span>
                </span>
              </div>
            </div>

            {/* RIGHT COLUMN: Enlarged Interactive 3D Glass Kinematic Visual + Responsive HUD Layout */}
            <div className="lg:col-span-6 relative flex flex-col items-center justify-center pt-2 pb-4 sm:py-4">
              {/* Feathered Ice Sheet stage + CSS custom properties (--hx, --hy) for smooth desktop-only parallax */}
              <div
                ref={heroStageRef}
                onMouseMove={handleHeroMouseMove}
                onMouseLeave={handleHeroMouseLeave}
                className="relative w-full max-w-[660px] flex items-center justify-center overflow-visible"
                style={{
                  '--hx': 0,
                  '--hy': 0,
                  background:
                    'radial-gradient(ellipse 72% 70% at 52% 48%, rgba(224, 242, 254, 0.8) 0%, rgba(186, 230, 253, 0.38) 50%, rgba(250, 248, 242, 0) 86%)',
                }}
              >
                {/* Synchronized floating wrapper so model + clickable joint hotspots breathe together */}
                <div className="animate-hero-float relative w-full max-w-[440px] sm:max-w-[530px] lg:max-w-[580px] xl:max-w-[630px] -my-10 sm:-my-14 xl:-my-16">
                  {/* Radial perimeter feather + vertical torso waist fade into #faf8f2 / Ice Sheet */}
                  <div className="w-full [mask-image:radial-gradient(ellipse_82%_84%_at_50%_48%,black_66%,transparent_100%)] [-webkit-mask-image:radial-gradient(ellipse_82%_84%_at_50%_48%,black_66%,transparent_100%)]">
                    <img
                      src="/assets/image.png"
                      alt="3D glass upper-body AI biomechanical shoulder abduction tracking model"
                      className="w-full h-auto object-contain select-none pointer-events-none mix-blend-multiply [mask-image:linear-gradient(to_bottom,black_84%,transparent_100%)] [-webkit-mask-image:linear-gradient(to_bottom,black_84%,transparent_100%)]"
                      style={{ mixBlendMode: 'multiply' }}
                    />
                  </div>

                  {/* Interactive Joint Hotspots directly over the 3D Glass Landmarks */}
                  {Object.values(HERO_JOINT_PRESETS).map((joint) => {
                    const isSelected = selectedHeroJoint === joint.id;
                    return (
                      <button
                        key={joint.id}
                        type="button"
                        onClick={() => handleSelectHeroJoint(joint.id)}
                        aria-label={`Inspect ${joint.fullName}: ${joint.protocol}`}
                        style={{ left: joint.leftPct, top: joint.topPct }}
                        className="group/node absolute -translate-x-1/2 -translate-y-1/2 z-20 p-2 rounded-full cursor-pointer focus:outline-none"
                      >
                        {isSelected && (
                          <span className="absolute inset-1 rounded-full bg-sky-400/50 animate-ping pointer-events-none" />
                        )}
                        <span
                          className={`relative flex items-center justify-center w-6 h-6 sm:w-7 sm:h-7 rounded-full border-2 transition-all duration-300 shadow-md ${isSelected
                            ? 'bg-sky-500/90 border-white scale-115 ring-4 ring-sky-400/35'
                            : 'bg-white/80 border-sky-400/90 hover:scale-110 hover:bg-sky-500/85 hover:border-white'
                            }`}
                        >
                          <span
                            className={`w-2 h-2 rounded-full transition-colors ${isSelected ? 'bg-white' : 'bg-sky-600 group-hover/node:bg-white'
                              }`}
                          />
                        </span>

                        {/* Crisp floating joint callout pill */}
                        <span
                          className={`pointer-events-none absolute left-1/2 -translate-x-1/2 -top-7 px-2 py-0.5 rounded-full text-[10px] font-extrabold whitespace-nowrap shadow-md border backdrop-blur-md transition-all duration-200 ${isSelected
                            ? 'opacity-100 translate-y-0 bg-slate-900/85 text-white border-sky-400/50'
                            : 'opacity-0 translate-y-1 group-hover/node:opacity-100 group-hover/node:translate-y-0 bg-white/95 text-slate-800 border-slate-200'
                            }`}
                        >
                          {joint.label} &bull; {joint.angle}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* HUD Card 1 (xl+ Perimeter Only — Top-Left Above Raised Arm, Parallax ±6px) */}
                <div
                  className="hidden xl:block absolute top-2 -left-6 max-w-[238px] z-30 transition-transform duration-300 ease-out"
                  style={{
                    transform: 'translate3d(calc(var(--hx, 0) * 6px), calc(var(--hy, 0) * 6px), 0)',
                  }}
                >
                  <HeroPrescribedHudCard activeJointKey={selectedHeroJoint} />
                </div>

                {/* HUD Card 2 (xl+ Perimeter Only — Below Raised Arm, Above Fold, Counter Parallax ±8px) */}
                <div
                  className="hidden xl:block absolute bottom-14 -left-8 w-[268px] z-30 transition-transform duration-300 ease-out"
                  style={{
                    transform: 'translate3d(calc(var(--hx, 0) * -8px), calc(var(--hy, 0) * -8px), 0)',
                  }}
                >
                  <HeroInteractivePainHudCard
                    selectedShoulder={selectedHudShoulder}
                    onSelectShoulder={handleSelectHudShoulder}
                    selectedSensation={selectedHudSensation}
                    onSelectSensation={setSelectedHudSensation}
                    shoulderLabel={selectedHudShoulderLabel}
                  />
                </div>

                {/* HUD Card 3 (xl+ Perimeter Only — Upper-Right Clear Perimeter, Parallax ±10px) */}
                <div
                  className="hidden xl:block absolute top-8 -right-6 z-30 transition-transform duration-300 ease-out"
                  style={{
                    transform: 'translate3d(calc(var(--hx, 0) * 10px), calc(var(--hy, 0) * 10px), 0)',
                  }}
                >
                  <HeroDailyStreakHudCard />
                </div>
              </div>

              {/* Mobile & Tablet Compact 3-Card Grid (< xl screens, zero overlap with face or raised arm) */}
              <div className="xl:hidden grid grid-cols-1 md:grid-cols-3 gap-3 w-full max-w-2xl mt-3 relative z-20">
                <HeroPrescribedHudCard activeJointKey={selectedHeroJoint} />
                <HeroInteractivePainHudCard
                  selectedShoulder={selectedHudShoulder}
                  onSelectShoulder={handleSelectHudShoulder}
                  selectedSensation={selectedHudSensation}
                  onSelectSensation={setSelectedHudSensation}
                  shoulderLabel={selectedHudShoulderLabel}
                />
                <HeroDailyStreakHudCard />
              </div>
            </div>
          </div>
        </section>

        {/* ============================================================== */}
        {/* 3. PATIENT ACCESS PORTAL (#patient-portal)                     */}
        {/* ============================================================== */}
        <section
          id="patient-portal"
          ref={entryHubRef}
          className="pt-8 pb-14 md:pt-10 md:pb-20 px-4 sm:px-6 lg:px-8 relative scroll-mt-24 overflow-hidden border-y border-sky-200/70 bg-gradient-to-b from-sky-100/65 via-[#e7f2fc]/90 to-[#dceafa]/80"
        >
          {/* Rich Layered Clinical Instrumentation Background Behind Form */}
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-0">
            {/* Crisp Fine Clinical Coordinate Grid */}
            <div
              className="absolute inset-0 [mask-image:radial-gradient(ellipse_85%_80%_at_50%_50%,black_40%,transparent_100%)] [-webkit-mask-image:radial-gradient(ellipse_85%_80%_at_50%_50%,black_40%,transparent_100%)]"
              style={{
                backgroundImage:
                  'linear-gradient(to right, rgba(2, 132, 199, 0.09) 1px, transparent 1px), linear-gradient(to bottom, rgba(2, 132, 199, 0.09) 1px, transparent 1px), radial-gradient(rgba(3, 105, 161, 0.25) 1.25px, transparent 1.25px)',
                backgroundSize: '40px 40px, 40px 40px, 40px 40px',
                backgroundPosition: 'center center',
              }}
            />

            {/* Soft Sculptural Ice Aura Spotlights Framing the Card */}
            <div className="absolute left-1/2 top-[55%] -translate-x-1/2 -translate-y-1/2 w-[820px] h-[460px] rounded-full bg-gradient-to-tr from-sky-400/25 via-cyan-300/20 to-indigo-300/25 blur-3xl" />
            <div className="hidden md:block absolute -left-16 top-12 w-80 h-80 rounded-full bg-cyan-300/30 blur-3xl" />
            <div className="hidden md:block absolute -right-16 bottom-8 w-80 h-80 rounded-full bg-blue-300/30 blur-3xl" />

            {/* Bespoke Kinematic Goniometer Arcs & Biomechanical Ribbons SVG */}
            <svg
              viewBox="0 0 1440 720"
              fill="none"
              preserveAspectRatio="xMidYMid slice"
              className="w-full h-full"
            >
              {/* Crisp Sweeping Motion Arcs Across Midground */}
              <path
                d="M-60 410 C 170 300, 340 500, 580 390 C 800 290, 990 470, 1220 365 C 1340 312, 1415 340, 1500 365"
                stroke="rgba(2, 132, 199, 0.22)"
                strokeWidth="1.8"
              />
              <path
                d="M-60 455 C 190 365, 360 545, 610 435 C 825 342, 1015 510, 1245 415 C 1355 368, 1425 388, 1500 408"
                stroke="rgba(8, 145, 178, 0.20)"
                strokeWidth="1.35"
                strokeDasharray="6 6"
              />

              {/* Left Concentric Goniometer Rings */}
              <g transform="translate(195 375)">
                <circle r="205" stroke="rgba(2, 132, 199, 0.18)" strokeWidth="1.4" />
                <circle r="150" stroke="rgba(14, 165, 233, 0.24)" strokeWidth="1.4" strokeDasharray="5 7" />
                <circle r="95" stroke="rgba(8, 145, 178, 0.20)" strokeWidth="1.2" />
                <line x1="-205" y1="0" x2="205" y2="0" stroke="rgba(2, 132, 199, 0.12)" strokeWidth="1" />
                <line x1="0" y1="-205" x2="0" y2="205" stroke="rgba(2, 132, 199, 0.12)" strokeWidth="1" />
                <circle cx="106" cy="-106" r="5" fill="rgba(2, 132, 199, 0.40)" />
                <circle cx="106" cy="-106" r="12" stroke="rgba(2, 132, 199, 0.25)" strokeWidth="1.2" />
                <circle cx="-142" cy="52" r="4" fill="rgba(6, 182, 212, 0.40)" />
              </g>

              {/* Right Concentric Goniometer Rings */}
              <g transform="translate(1245 355)">
                <circle r="215" stroke="rgba(2, 132, 199, 0.18)" strokeWidth="1.4" />
                <circle r="160" stroke="rgba(14, 165, 233, 0.24)" strokeWidth="1.4" strokeDasharray="5 7" />
                <circle r="102" stroke="rgba(8, 145, 178, 0.20)" strokeWidth="1.2" />
                <line x1="-215" y1="0" x2="215" y2="0" stroke="rgba(2, 132, 199, 0.12)" strokeWidth="1" />
                <line x1="0" y1="-215" x2="0" y2="215" stroke="rgba(2, 132, 199, 0.12)" strokeWidth="1" />
                <circle cx="-112" cy="-112" r="5" fill="rgba(2, 132, 199, 0.40)" />
                <circle cx="-112" cy="-112" r="12" stroke="rgba(2, 132, 199, 0.25)" strokeWidth="1.2" />
                <circle cx="150" cy="58" r="4" fill="rgba(6, 182, 212, 0.40)" />
              </g>
            </svg>

            {/* Left Flanking Visual Telemetry Cards (Desktop xl+ — Balanced Architectural Context, Zero Demo Users) */}
            <div className="hidden xl:flex flex-col gap-3.5 absolute left-8 2xl:left-14 top-1/2 -translate-y-1/2 w-[250px] opacity-90">
              <div className="p-4 rounded-2xl bg-white/95 border border-sky-200/80 shadow-[0_14px_35px_-10px_rgba(14,116,144,0.14)] space-y-2.5">
                <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-wider text-sky-800">
                  <span className="flex items-center gap-1.5">
                    <Activity size={12} className="text-sky-600" />
                    <span>ROM Calibration</span>
                  </span>
                  <span className="text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded-full">
                    4 Detectors
                  </span>
                </div>
                <div className="space-y-1.5 text-[11px]">
                  {[
                    { label: 'Shoulder Abduction', pct: 82, val: '35°–80°+' },
                    { label: 'Elbow Flexion', pct: 90, val: '140°–55°' },
                    { label: 'Overhead Reach', pct: 76, val: '45°–140°+' },
                  ].map((row) => (
                    <div key={row.label} className="space-y-1">
                      <div className="flex justify-between font-semibold text-slate-700">
                        <span>{row.label}</span>
                        <span className="font-mono text-[10px] text-sky-700">{row.val}</span>
                      </div>
                      <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-sky-500 to-cyan-500"
                          style={{ width: `${row.pct}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="px-3.5 py-2.5 rounded-2xl bg-white/95 border border-sky-200/80 shadow-sm flex items-center gap-2.5">
                <div className="w-7 h-7 rounded-xl bg-sky-50 text-sky-700 border border-sky-200 flex items-center justify-center shrink-0">
                  <Camera size={13} />
                </div>
                <div className="min-w-0">
                  <div className="text-[11px] font-extrabold text-slate-900">Zero Video Upload</div>
                  <div className="text-[10px] text-slate-500">Pose tracks locally in browser</div>
                </div>
              </div>
            </div>

            {/* Right Flanking Visual Telemetry Cards (Desktop xl+) */}
            <div className="hidden xl:flex flex-col gap-3.5 absolute right-8 2xl:right-14 top-1/2 -translate-y-1/2 w-[250px] opacity-90">
              <div className="p-4 rounded-2xl bg-white/95 border border-sky-200/80 shadow-[0_14px_35px_-10px_rgba(14,116,144,0.14)] space-y-2.5">
                <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-wider text-slate-800">
                  <span className="flex items-center gap-1.5">
                    <HeartPulse size={12} className="text-rose-500" />
                    <span>Pain Map Sync</span>
                  </span>
                  <span className="text-sky-700 font-bold">8 Zones</span>
                </div>
                <p className="text-[11px] text-slate-600 leading-snug">
                  Post-session Sharp, Stiff &amp; Sore reports plot straight onto your clinician&apos;s heatmap.
                </p>
                <div className="flex items-center gap-1.5 pt-0.5 text-[10px] font-bold">
                  <span className="flex-1 text-center py-1 rounded-lg bg-amber-50 text-amber-800 border border-amber-200">
                    Mild
                  </span>
                  <span className="flex-1 text-center py-1 rounded-lg bg-orange-50 text-orange-800 border border-orange-200">
                    Moderate
                  </span>
                  <span className="flex-1 text-center py-1 rounded-lg bg-rose-50 text-rose-700 border border-rose-200">
                    Severe
                  </span>
                </div>
              </div>

              <div className="px-3.5 py-2.5 rounded-2xl bg-white/95 border border-sky-200/80 shadow-sm flex items-center gap-2.5">
                <div className="w-7 h-7 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center justify-center shrink-0">
                  <ShieldCheck size={13} />
                </div>
                <div className="min-w-0">
                  <div className="text-[11px] font-extrabold text-slate-900">Strict Patient Isolation</div>
                  <div className="text-[10px] text-slate-500">{activeDoctors.length} active hospital clinicians</div>
                </div>
              </div>
            </div>
          </div>

          <div className="max-w-xl mx-auto w-full space-y-5 relative z-10">
            <div className="text-center space-y-2">
              <span className="inline-flex px-3 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider bg-white text-sky-800 border border-slate-200 shadow-sm">
                Patient Portal
              </span>
              <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
                Access Your Care Plan
              </h2>
              <p className="text-slate-600 text-xs sm:text-sm leading-relaxed">
                Sign in with your Medical ID and PIN, or register as a new patient with your
                hospital clinician.
              </p>
            </div>

            {(() => {
              const selectedDocObj =
                activeDoctors.find((d) => d.name === effectivePatDoctor) || activeDoctors[0];
              const painLabel =
                patPain === 0
                  ? 'No Pain'
                  : patPain <= 3
                    ? 'Mild'
                    : patPain <= 6
                      ? 'Moderate'
                      : 'Severe';

              return (
                <div className="rounded-2xl border border-slate-200/90 bg-white shadow-[0_20px_50px_-12px_rgba(15,23,42,0.08)] overflow-hidden">
                  {/* Card Header */}
                  <div className="px-6 sm:px-8 pt-6 pb-5 border-b border-slate-100 flex items-center justify-between gap-3">
                    <div>
                      <h3 className="text-base sm:text-lg font-extrabold text-slate-900">
                        {patientTab === 'signin' ? 'Patient Sign In' : 'New Patient Registration'}
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {patientTab === 'signin'
                          ? 'Continue your clinician-supervised upper-body sessions.'
                          : 'Set up your isolated rehabilitation profile and login PIN.'}
                      </p>
                    </div>
                    <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-slate-50 text-slate-600 border border-slate-200 shrink-0">
                      <ShieldCheck size={12} className="text-sky-600" />
                      <span>Private &amp; Encrypted</span>
                    </span>
                  </div>

                  {/* Clean Hairline Underline Tabs */}
                  <div className="grid grid-cols-2 border-b border-slate-200 bg-slate-50/70 text-xs font-semibold">
                    <button
                      type="button"
                      onClick={() => setPatientTab('signin')}
                      className={`py-3 px-4 transition-colors flex items-center justify-center gap-1.5 cursor-pointer border-b-2 -mb-px ${patientTab === 'signin'
                        ? 'bg-white text-slate-950 border-sky-600 font-bold'
                        : 'text-slate-500 hover:text-slate-800 border-transparent'
                        }`}
                    >
                      <KeyRound size={13} className={patientTab === 'signin' ? 'text-sky-600' : 'text-slate-400'} />
                      <span>Patient Login</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPatientTab('register')}
                      className={`py-3 px-4 transition-colors flex items-center justify-center gap-1.5 cursor-pointer border-b-2 -mb-px ${patientTab === 'register'
                        ? 'bg-white text-slate-950 border-sky-600 font-bold'
                        : 'text-slate-500 hover:text-slate-800 border-transparent'
                        }`}
                    >
                      <UserPlus size={13} className={patientTab === 'register' ? 'text-sky-600' : 'text-slate-400'} />
                      <span>Patient Registration</span>
                    </button>
                  </div>

                  <div className="p-6 sm:p-8">
                    {/* TAB A: Clean Sign In */}
                    {patientTab === 'signin' && (
                      <form onSubmit={handlePatientSignInSubmit} className="space-y-4">
                        {patLoginError && (
                          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
                            {patLoginError}
                          </div>
                        )}

                        <div>
                          <label className="text-xs font-semibold text-slate-700 block mb-1.5">
                            Medical ID or Full Name
                          </label>
                          <input
                            type="text"
                            value={patLoginId}
                            onChange={(e) => setPatLoginId(e.target.value)}
                            placeholder="Enter your Medical ID or full name"
                            className="w-full h-11 rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-600/15 transition-colors"
                          />
                        </div>

                        <div>
                          <label className="text-xs font-semibold text-slate-700 block mb-1.5">
                            Access PIN
                          </label>
                          <div className="relative">
                            <input
                              type={showLoginPin ? 'text' : 'password'}
                              value={patLoginPin}
                              onChange={(e) => setPatLoginPin(e.target.value)}
                              placeholder="Enter 4–6 digit PIN"
                              className="w-full h-11 rounded-xl border border-slate-300 bg-white pl-3.5 pr-10 text-sm text-slate-900 placeholder:text-slate-400 font-mono tracking-widest focus:outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-600/15 transition-colors"
                            />
                            <button
                              type="button"
                              onClick={() => setShowLoginPin((prev) => !prev)}
                              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer p-1"
                              aria-label={showLoginPin ? 'Hide PIN' : 'Show PIN'}
                            >
                              {showLoginPin ? <EyeOff size={16} /> : <Eye size={16} />}
                            </button>
                          </div>
                        </div>

                        <button
                          type="submit"
                          className="w-full h-11 rounded-xl bg-sky-600 hover:bg-sky-700 text-white font-semibold text-sm shadow-sm transition-colors flex items-center justify-center gap-2 cursor-pointer mt-1"
                        >
                          <span>Continue to Patient Portal</span>
                          <ArrowRight size={15} />
                        </button>

                        <p className="text-center text-xs text-slate-500 pt-1">
                          New to VirtuHeal?{' '}
                          <button
                            type="button"
                            onClick={() => setPatientTab('register')}
                            className="text-sky-700 hover:text-sky-900 font-semibold underline cursor-pointer"
                          >
                            Register your profile
                          </button>
                        </p>
                      </form>
                    )}

                    {/* TAB B: Clean Registration */}
                    {patientTab === 'register' && (
                      <form onSubmit={handleRegisterPatientSubmit} className="space-y-4">
                        {patError && (
                          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
                            {patError}
                          </div>
                        )}

                        <div className="grid grid-cols-12 gap-3">
                          <div className="col-span-8">
                            <label className="text-xs font-semibold text-slate-700 block mb-1.5">
                              Full Legal Name
                            </label>
                            <input
                              type="text"
                              value={patName}
                              onChange={(e) => setPatName(e.target.value)}
                              placeholder="e.g. Ananya Rao"
                              className="w-full h-10 rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-600/15"
                              required
                            />
                          </div>
                          <div className="col-span-4">
                            <label className="text-xs font-semibold text-slate-700 block mb-1.5">
                              Age
                            </label>
                            <input
                              type="number"
                              min={12}
                              max={110}
                              value={patAge}
                              onChange={(e) => setPatAge(e.target.value)}
                              className="w-full h-10 rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-600/15"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="text-xs font-semibold text-slate-700 block mb-1.5">
                            Primary Rehabilitation Focus / Diagnosis
                          </label>
                          <input
                            type="text"
                            value={patCondition}
                            onChange={(e) => setPatCondition(e.target.value)}
                            placeholder="e.g. Rotator Cuff Rehab or Elbow Mobility"
                            className="w-full h-10 rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-600/15"
                            required
                          />
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label className="text-xs font-semibold text-slate-700 block mb-1.5">
                              Assigned Clinician
                            </label>
                            <select
                              value={effectivePatDoctor}
                              onChange={(e) => setPatDoctor(e.target.value)}
                              className="w-full h-10 rounded-xl border border-slate-300 bg-white px-3 text-xs sm:text-sm text-slate-900 focus:outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-600/15 cursor-pointer"
                            >
                              {activeDoctors.map((doc) => (
                                <option key={doc.id} value={doc.name}>
                                  {doc.name}
                                </option>
                              ))}
                            </select>
                            {selectedDocObj?.specialization && (
                              <span className="text-[11px] text-slate-500 mt-1 block truncate">
                                {selectedDocObj.specialization}
                              </span>
                            )}
                          </div>

                          <div>
                            <div className="flex items-center justify-between mb-1.5">
                              <label className="text-xs font-semibold text-slate-700">
                                Create Access PIN
                              </label>
                              <span className="text-[11px] text-slate-400">4–6 digits</span>
                            </div>
                            <div className="relative">
                              <input
                                type={showRegPin ? 'text' : 'password'}
                                maxLength={6}
                                value={patRegPin}
                                onChange={(e) => setPatRegPin(e.target.value)}
                                placeholder="••••"
                                className="w-full h-10 rounded-xl border border-slate-300 bg-white pl-3 pr-9 text-sm text-slate-900 font-mono tracking-widest focus:outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-600/15"
                                required
                              />
                              <button
                                type="button"
                                onClick={() => setShowRegPin((prev) => !prev)}
                                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer p-0.5"
                                aria-label={showRegPin ? 'Hide PIN' : 'Show PIN'}
                              >
                                {showRegPin ? <EyeOff size={15} /> : <Eye size={15} />}
                              </button>
                            </div>
                          </div>
                        </div>

                        {/* Clean Clinical VAS Scale (0-10) */}
                        <div>
                          <div className="flex justify-between items-center text-xs mb-1.5">
                            <span className="font-semibold text-slate-700">
                              Baseline Pain Score (VAS 0–10)
                            </span>
                            <span className="font-semibold text-slate-600">
                              {patPain} / 10 &bull; {painLabel}
                            </span>
                          </div>
                          <div className="grid grid-cols-11 gap-1">
                            {Array.from({ length: 11 }, (_, score) => {
                              const isActive = patPain === score;
                              return (
                                <button
                                  key={score}
                                  type="button"
                                  onClick={() => setPatPain(score)}
                                  className={`py-2 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${isActive
                                    ? 'bg-slate-900 text-white border-slate-900'
                                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                                    }`}
                                >
                                  {score}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {/* Optional Clinical Intake Document Upload */}
                        <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50/70">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <FileText size={15} className="text-slate-500 shrink-0" />
                            <span className="text-xs text-slate-700 font-medium truncate">
                              {patUploadedFile
                                ? `${patUploadedFile.name} (${patUploadedFile.size})`
                                : 'Medical Clearance / Discharge PDF (Optional)'}
                            </span>
                          </div>
                          {patUploadedFile ? (
                            <button
                              type="button"
                              onClick={() => setPatUploadedFile(null)}
                              className="text-xs font-semibold text-rose-600 hover:text-rose-800 cursor-pointer shrink-0"
                            >
                              Remove
                            </button>
                          ) : (
                            <label className="px-2.5 py-1 rounded-lg bg-white border border-slate-300 hover:border-slate-400 text-xs font-semibold text-slate-700 cursor-pointer shrink-0 transition-colors">
                              <span>Upload</span>
                              <input
                                type="file"
                                accept=".pdf,image/*"
                                onChange={handlePatientFileChange}
                                className="hidden"
                              />
                            </label>
                          )}
                        </div>

                        <button
                          type="submit"
                          disabled={isPatSubmitting}
                          className="w-full h-11 rounded-xl bg-sky-600 hover:bg-sky-700 text-white font-semibold text-sm shadow-sm transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                        >
                          <span>
                            {isPatSubmitting
                              ? 'Creating Profile...'
                              : 'Complete Registration & Continue'}
                          </span>
                          <ArrowRight size={15} />
                        </button>
                      </form>
                    )}
                  </div>
                </div>
              );
            })()}
          </div>
        </section>

        {/* ============================================================== */}
        {/* 4. HOW IT WORKS (#how-it-works)                                */}
        {/* ============================================================== */}
        <section
          id="how-it-works"
          className="section-optimized py-16 md:py-20 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto w-full scroll-mt-24"
        >
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
            <div className="lg:col-span-5 space-y-4">
              <span className="inline-flex px-3 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider bg-white text-sky-800 border border-slate-200">
                How It Works
              </span>
              <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
                Guided Clinical Precision From Your Laptop Camera
              </h2>
              <p className="text-slate-700 text-xs sm:text-sm leading-relaxed">
                VirtuHeal tracks upper-body joint angles locally inside your browser using
                MediaPipe PoseLandmarker. Every repetition, session streak, and upper-body pain
                check-in syncs directly with your assigned clinician&apos;s workspace.
              </p>
            </div>

            <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-4">
              {[
                {
                  icon: <Camera size={18} />,
                  color: 'text-sky-700 bg-sky-500/15 border-sky-300/60',
                  title: 'Browser-Native Pose Vision',
                  desc: 'Runs in real time on your webcam with WebAssembly. Zero wearables and zero raw camera video stored on servers.',
                },
                {
                  icon: <Stethoscope size={18} />,
                  color: 'text-blue-700 bg-blue-500/15 border-blue-300/60',
                  title: 'Doctor-Prescribed Dosage',
                  desc: 'Clinicians prescribe exact upper-body sets, reps, and care notes synced straight to your personal portal.',
                },
                {
                  icon: <Activity size={18} />,
                  color: 'text-indigo-700 bg-indigo-500/15 border-indigo-300/60',
                  title: 'Real-Time Angle & Form Cues',
                  desc: 'Smoothing filters and Left/Right active arm toggles count only full range-of-motion repetitions.',
                },
                {
                  icon: <HeartPulse size={18} />,
                  color: 'text-rose-600 bg-rose-500/10 border-rose-300/60',
                  title: '1–10 Pain Body-Map Check-In',
                  desc: 'Log Sharp, Stiff, or Sore discomfort across 8 anatomical upper-body zones to alert your care team right away.',
                },
              ].map((card) => (
                <div
                  key={card.title}
                  className="p-5 rounded-2xl bg-white border border-slate-200/90 shadow-sm hover:shadow-md transition-shadow space-y-2.5"
                >
                  <div
                    className={`w-10 h-10 rounded-xl border flex items-center justify-center ${card.color}`}
                  >
                    {card.icon}
                  </div>
                  <h3 className="text-sm font-extrabold text-slate-900">{card.title}</h3>
                  <p className="text-xs text-slate-600 leading-relaxed">{card.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* ============================================================== */}
        {/* 5. OUR MISSION (#mission)                                      */}
        {/* ============================================================== */}
        <section
          id="mission"
          className="section-optimized py-16 md:py-20 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto w-full scroll-mt-24"
        >
          <div className="space-y-10">
            <div className="text-center max-w-2xl mx-auto space-y-2.5">
              <span className="inline-flex px-3 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider bg-white text-sky-800 border border-slate-200">
                Our Mission
              </span>
              <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
                Accessible, Clinical-Grade Recovery Between Clinic Visits
              </h2>
              <p className="text-slate-700 text-xs sm:text-sm leading-relaxed">
                Bridging hospital physical medicine and everyday home recovery with safe biomechanics
                and continuous doctor visibility.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
              {[
                {
                  num: '01',
                  grad: 'from-sky-500 to-blue-600',
                  title: 'Zero Extra Hardware',
                  body: 'Turn any standard front-facing laptop or webcam into a clinical movement guide without costly sensors.',
                },
                {
                  num: '02',
                  grad: 'from-blue-600 to-indigo-600',
                  title: 'Strict Joint Amplitude',
                  body: 'Angle gates enforce complete down-up-down cycles so partial twitches never count toward recovery goals.',
                },
                {
                  num: '03',
                  grad: 'from-cyan-500 to-sky-600',
                  title: 'Clinician Continuity',
                  body: 'AI coaches your form while your attending doctor monitors pain trends, consistency, and care messages.',
                },
                {
                  num: '04',
                  grad: 'from-sky-600 to-cyan-600',
                  title: 'Honest Recovery Telemetry',
                  body: 'Every streak, weekly graph, and pain chart reflects strictly recorded sessions—never simulated metrics.',
                },
              ].map((item) => (
                <div
                  key={item.num}
                  className="p-5 rounded-2xl bg-white border border-slate-200/90 shadow-sm hover:shadow-md transition-shadow space-y-2.5"
                >
                  <div
                    className={`w-10 h-10 rounded-2xl bg-gradient-to-tr ${item.grad} text-white flex items-center justify-center font-black text-sm shadow-sm`}
                  >
                    {item.num}
                  </div>
                  <h3 className="text-sm font-extrabold text-slate-900">{item.title}</h3>
                  <p className="text-xs text-slate-600 leading-relaxed">{item.body}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* ============================================================== */}
        {/* 6. CLINICAL WORKFLOW & PATIENT SAFETY (#clinical-safety)       */}
        {/* ============================================================== */}
        <section
          id="clinical-safety"
          className="section-optimized py-16 md:py-20 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto w-full scroll-mt-24"
        >
          <div className="space-y-10">
            <div className="text-center max-w-2xl mx-auto space-y-2.5">
              <span className="inline-flex px-3 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider bg-white text-sky-800 border border-slate-200">
                Clinical Recovery Architecture
              </span>
              <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
                From Intake to Clinician-Verified Recovery
              </h2>
              <p className="text-slate-700 text-xs sm:text-sm leading-relaxed">
                Every patient profile starts clean with strict clinical isolation—unlocking
                AI-guided upper-body sessions only after specialist prescription.
              </p>
            </div>

            {/* 3-Phase Recovery Pathway */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
              {[
                {
                  step: 'Phase 01',
                  icon: Stethoscope,
                  accent: 'bg-sky-50 text-sky-700 border-sky-200',
                  title: 'Isolated Intake & Prescription',
                  body: 'New patients onboard directly under their hospital doctor with zero unprescribed defaults. Only your attending clinician prescribes your sets, reps, and care notes.',
                  meta: 'Per-Patient Data Isolation',
                },
                {
                  step: 'Phase 02',
                  icon: Camera,
                  accent: 'bg-indigo-50 text-indigo-700 border-indigo-200',
                  title: 'Pose-Verified Rep Counting',
                  body: 'MediaPipe PoseLandmarker runs locally inside your browser—enforcing strict joint visibility (> 0.6), EMA smoothing, Left/Right arm selection, and complete movement cycles.',
                  meta: 'On-Device WebAssembly Vision',
                },
                {
                  step: 'Phase 03',
                  icon: HeartPulse,
                  accent: 'bg-rose-50 text-rose-600 border-rose-200',
                  title: '8-Zone Pain Check-In & Alerts',
                  body: 'After every guided session, log Sharp, Stiff, or Sore discomfort across 8 upper-body zones (1–10 scale) so urgent pain trends surface immediately on your clinician’s heatmap.',
                  meta: 'Direct Clinical Red-Flag Escalation',
                },
              ].map((phase) => {
                const PhaseIcon = phase.icon;
                return (
                  <div
                    key={phase.step}
                    className="rounded-2xl bg-white border border-slate-200/90 shadow-sm p-6 flex flex-col justify-between space-y-5 hover:shadow-md transition-shadow"
                  >
                    <div className="space-y-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className={`w-10 h-10 rounded-xl border flex items-center justify-center ${phase.accent}`}>
                          <PhaseIcon size={18} />
                        </div>
                        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-slate-100 text-slate-700 border border-slate-200">
                          {phase.step}
                        </span>
                      </div>
                      <h3 className="text-base font-extrabold text-slate-900">{phase.title}</h3>
                      <p className="text-xs text-slate-600 leading-relaxed">{phase.body}</p>
                    </div>
                    <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-[11px] font-bold text-sky-800">
                      <span className="flex items-center gap-1.5">
                        <CheckCircle2 size={13} className="text-emerald-600" />
                        <span>{phase.meta}</span>
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Clinical Safety & Governance Banner */}
            <div className="rounded-2xl bg-slate-950 text-white p-6 sm:p-8 shadow-lg grid grid-cols-1 md:grid-cols-3 gap-6 items-center border border-slate-800">
              <div className="md:col-span-1 space-y-1.5">
                <span className="inline-flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-widest text-sky-300">
                  <ShieldCheck size={13} />
                  <span>Clinical Governance</span>
                </span>
                <h3 className="text-base sm:text-lg font-extrabold text-white">
                  Built for real hospital workflows—zero simulated telemetry.
                </h3>
              </div>
              <div className="md:col-span-2 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                {[
                  {
                    label: 'Camera Privacy',
                    value: '100% Local',
                    sub: 'No raw video uploaded',
                  },
                  {
                    label: 'Adherence Metrics',
                    value: 'Verified Logs',
                    sub: 'Zero dummy streaks',
                  },
                  {
                    label: 'Clinician Oversight',
                    value: 'Hospital Roster',
                    sub: 'Admin-governed portal',
                  },
                ].map((stat) => (
                  <div
                    key={stat.label}
                    className="p-3.5 rounded-xl bg-white/[0.06] border border-white/10 space-y-0.5"
                  >
                    <div className="text-[10px] font-bold uppercase tracking-wider text-sky-200">
                      {stat.label}
                    </div>
                    <div className="text-sm font-extrabold text-white">{stat.value}</div>
                    <div className="text-[11px] text-slate-300">{stat.sub}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* ============================================================== */}
        {/* 7. CARE TEAM & CLINICAL INQUIRIES (#care-team)                 */}
        {/* ============================================================== */}
        <section
          id="care-team"
          className="section-optimized py-16 md:py-20 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto w-full scroll-mt-24"
        >
          <div className="space-y-12">
            <div className="text-center max-w-2xl mx-auto space-y-2.5">
              <span className="inline-flex px-3 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider bg-white text-sky-800 border border-slate-200">
                Care Team
              </span>
              <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
                Licensed Physical Rehabilitation Specialists
              </h2>
              <p className="text-slate-700 text-xs sm:text-sm leading-relaxed">
                Select your attending specialist during patient registration or connect with our
                clinical team below.
              </p>
            </div>

            {/* Active Hospital Clinicians */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              {activeDoctors.map((doc) => (
                <div
                  key={doc.id}
                  className="p-5 rounded-2xl bg-white border border-slate-200/90 shadow-sm flex items-start gap-3.5 hover:shadow-md transition-shadow"
                >
                  {doc.avatar ? (
                    <img
                      src={doc.avatar}
                      alt={doc.name}
                      className="w-12 h-12 rounded-2xl object-cover border border-sky-200 shrink-0"
                    />
                  ) : (
                    <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-sky-500 to-blue-600 text-white font-black text-sm flex items-center justify-center shrink-0">
                      {doc.name
                        .split(' ')
                        .map((n) => n[0])
                        .slice(0, 2)
                        .join('')}
                    </div>
                  )}
                  <div className="min-w-0">
                    <h3 className="text-sm font-extrabold text-slate-900 truncate">{doc.name}</h3>
                    <p className="text-[11px] font-semibold text-sky-800 line-clamp-2 mt-0.5">
                      {doc.title || doc.specialization}
                    </p>
                    <p className="text-[11px] text-slate-500 mt-1 flex items-center gap-1">
                      <ShieldCheck size={12} className="text-sky-600 shrink-0" />
                      <span className="truncate">{doc.department || 'Physical Rehabilitation'}</span>
                    </p>
                  </div>
                </div>
              ))}
            </div>

            {/* Frosted Contact Block */}
            <div id="contact" className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start scroll-mt-24">
              <div className="lg:col-span-5 space-y-4">
                <div className="p-4 rounded-2xl bg-white border border-slate-200/90 shadow-sm flex items-start gap-3.5">
                  <div className="w-9 h-9 rounded-xl bg-sky-500/15 text-sky-700 flex items-center justify-center shrink-0">
                    <Mail size={17} />
                  </div>
                  <div>
                    <h3 className="text-xs font-bold text-slate-900">
                      Clinical &amp; Partner Inquiries
                    </h3>
                    <p className="text-xs text-slate-600 mt-0.5">clinical-partners@virtuheal.med</p>
                  </div>
                </div>

                <div className="p-4 rounded-2xl bg-white border border-slate-200/90 shadow-sm flex items-start gap-3.5">
                  <div className="w-9 h-9 rounded-xl bg-sky-500/15 text-sky-700 flex items-center justify-center shrink-0">
                    <Phone size={17} />
                  </div>
                  <div>
                    <h3 className="text-xs font-bold text-slate-900">Patient Support Hotline</h3>
                    <p className="text-xs text-slate-600 mt-0.5">+1 (800) 847-8843 (VIRTU-HEAL)</p>
                  </div>
                </div>

                <div className="p-4 rounded-2xl bg-white border border-slate-200/90 shadow-sm flex items-start gap-3.5">
                  <div className="w-9 h-9 rounded-xl bg-cyan-500/15 text-cyan-700 flex items-center justify-center shrink-0">
                    <MapPin size={17} />
                  </div>
                  <div>
                    <h3 className="text-xs font-bold text-slate-900">Clinical Innovation Center</h3>
                    <p className="text-xs text-slate-600 mt-0.5">
                      450 Lexington Avenue, Suite 1800, New York, NY
                    </p>
                  </div>
                </div>
              </div>

              <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200/90 p-6 sm:p-7 shadow-sm">
                {contactSubmitted ? (
                  <div className="py-10 text-center space-y-3">
                    <div className="w-12 h-12 rounded-2xl bg-sky-500/20 text-sky-700 flex items-center justify-center mx-auto border border-sky-500/30">
                      <CheckCircle2 size={24} />
                    </div>
                    <h3 className="text-lg font-black text-slate-900">Message Delivered</h3>
                    <p className="text-slate-600 text-xs max-w-sm mx-auto leading-relaxed">
                      Thank you for contacting VirtuHeal. Our clinical coordination team will reply
                      shortly.
                    </p>
                  </div>
                ) : (
                  <form onSubmit={handleContactSubmit} className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="text-xs font-bold text-slate-700 block mb-1.5">
                          Your Full Name
                        </label>
                        <input
                          type="text"
                          value={contactName}
                          onChange={(e) => setContactName(e.target.value)}
                          placeholder="e.g. Dr. Emily Thorne"
                          className="w-full bg-white/95 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20"
                          required
                        />
                      </div>
                      <div>
                        <label className="text-xs font-bold text-slate-700 block mb-1.5">
                          Your Email Address
                        </label>
                        <input
                          type="email"
                          value={contactEmail}
                          onChange={(e) => setContactEmail(e.target.value)}
                          placeholder="e.g. emily@hospital.org"
                          className="w-full bg-white/95 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20"
                          required
                        />
                      </div>
                    </div>

                    <div>
                      <label className="text-xs font-bold text-slate-700 block mb-1.5">
                        I am reaching out as a:
                      </label>
                      <select
                        value={contactRole}
                        onChange={(e) => setContactRole(e.target.value)}
                        className="w-full bg-white/95 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs text-slate-900 focus:outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20"
                      >
                        <option value="patient">Patient Seeking Rehabilitation</option>
                        <option value="doctor">Physical Therapist / Physician</option>
                        <option value="clinic">Hospital / Clinical Director</option>
                        <option value="research">Academic / Research Partner</option>
                        <option value="other">General Inquiry</option>
                      </select>
                    </div>

                    <div>
                      <label className="text-xs font-bold text-slate-700 block mb-1.5">
                        Your Message
                      </label>
                      <textarea
                        rows={3}
                        value={contactMessage}
                        onChange={(e) => setContactMessage(e.target.value)}
                        placeholder="How can VirtuHeal assist your rehabilitation or clinical workflow?"
                        className="w-full bg-white/95 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20 resize-none"
                        required
                      />
                    </div>

                    <button
                      type="submit"
                      className="w-full py-3 rounded-xl bg-gradient-to-r from-sky-500 to-blue-600 hover:from-sky-400 hover:to-blue-500 text-white font-black text-xs shadow-lg shadow-sky-600/25 transition-all flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <Send size={14} />
                      <span>Send Message to Clinical Team</span>
                    </button>
                  </form>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* ============================================================== */}
        {/* 8. CLEAN FROSTED-GLASS FOOTER                                  */}
        {/* ============================================================== */}
        <footer className="mt-auto px-4 sm:px-8 py-9 bg-white border-t border-slate-200/80 text-slate-600 text-xs overflow-hidden">
          <div className="max-w-5xl mx-auto flex flex-col items-center justify-center gap-4 min-w-0">
            <nav
              aria-label="Footer navigation"
              className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2.5 text-xs sm:text-[13px] font-medium"
            >
              <button
                type="button"
                onClick={() => scrollToSection('hero')}
                className="text-slate-600 hover:text-slate-900 transition-colors cursor-pointer whitespace-nowrap"
              >
                Home
              </button>
              <button
                type="button"
                onClick={() => scrollToSection('how-it-works')}
                className="text-slate-600 hover:text-slate-900 transition-colors cursor-pointer whitespace-nowrap"
              >
                About
              </button>
              <button
                type="button"
                onClick={() => scrollToSection('mission')}
                className="text-slate-600 hover:text-slate-900 transition-colors cursor-pointer whitespace-nowrap"
              >
                Mission
              </button>
              <button
                type="button"
                onClick={() => scrollToSection('clinical-safety')}
                className="text-slate-600 hover:text-slate-900 transition-colors cursor-pointer whitespace-nowrap"
              >
                Recovery
              </button>
              <button
                type="button"
                onClick={() => scrollToSection('contact')}
                className="text-slate-600 hover:text-slate-900 transition-colors cursor-pointer whitespace-nowrap"
              >
                Contact
              </button>
              <button
                type="button"
                onClick={() => navigateToPatientPortal('signin')}
                className="text-sky-700 hover:text-sky-900 font-bold transition-colors cursor-pointer whitespace-nowrap"
              >
                Patient Portal
              </button>
              <button
                type="button"
                onClick={openStaffPortal}
                className="text-slate-500 hover:text-slate-800 transition-colors inline-flex items-center gap-1.5 cursor-pointer font-medium whitespace-nowrap"
              >
                <Lock size={12} className="text-slate-400" />
                <span>Clinical Staff</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (onOpenAdmin) onOpenAdmin();
                }}
                className="text-slate-500 hover:text-sky-800 transition-colors inline-flex items-center gap-1.5 cursor-pointer font-medium whitespace-nowrap"
                title="Hospital Admin Portal"
              >
                <ShieldCheck size={12} className="text-slate-400" />
                <span>Admin</span>
              </button>
            </nav>

            <p className="text-[11px] text-slate-500 text-center">
              &copy; 2026 VirtuHeal Inc. &bull; Upper-Body Clinical Tele-Rehabilitation
            </p>
          </div>
        </footer>
      </div>

      {/* Clinician Staff Portal Modal */}
      {isStaffPortalOpen && (
        <HospitalStaffPortalModal
          isOpen={isStaffPortalOpen}
          onClose={closeStaffPortal}
          verifiedDoctors={activeDoctors}
          onDoctorLogin={onDoctorLogin}
          onOpenAdmin={onOpenAdmin}
        />
      )}
    </div>
  );
}
