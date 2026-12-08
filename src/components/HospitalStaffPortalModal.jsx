import React, { useState, useEffect } from 'react';
import {
  X,
  Stethoscope,
  ShieldCheck,
  Lock,
  KeyRound,
  UserPlus,
  CheckCircle2,
  ArrowRight,
  Award,
  Building2,
  AlertCircle,
  Unlock,
} from 'lucide-react';

const HOSPITAL_ADMIN_PIN = 'ADMIN-2026';

export default function HospitalStaffPortalModal({
  isOpen,
  onClose,
  verifiedDoctors = [],
  onDoctorLogin,
  onDoctorOnboard,
  initialTab = 'doctor',
}) {
  const [activeTab, setActiveTab] = useState(initialTab);

  // Tab 1: Doctor Login state
  const [docQuery, setDocQuery] = useState('');
  const [docLoginPin, setDocLoginPin] = useState('');
  const [docLoginError, setDocLoginError] = useState('');

  // Tab 2: Clinical Supervisor (Hospital Admin) gate + form state
  const [adminPinInput, setAdminPinInput] = useState('');
  const [adminGateError, setAdminGateError] = useState('');
  const [isAdminUnlocked, setIsAdminUnlocked] = useState(false);

  const [newDocName, setNewDocName] = useState('');
  const [newDocSpecialty, setNewDocSpecialty] = useState('');
  const [newDocLicense, setNewDocLicense] = useState('');
  const [newDocPin, setNewDocPin] = useState('');
  const [onboardError, setOnboardError] = useState('');
  const [onboardSuccess, setOnboardSuccess] = useState(null);

  useEffect(() => {
    if (!isOpen) return undefined;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleDoctorLoginSubmit = (e) => {
    e.preventDefault();
    setDocLoginError('');

    const q = docQuery.trim().toLowerCase();
    if (!q) {
      setDocLoginError('Please enter your Doctor ID or Full Name.');
      return;
    }

    const matched = verifiedDoctors.find((doc) => {
      const id = (doc.id || '').toLowerCase();
      const name = (doc.name || '').toLowerCase();
      const shortName = (doc.shortName || '').toLowerCase();
      return (
        id === q ||
        name === q ||
        shortName === q ||
        name.includes(q) ||
        shortName.includes(q)
      );
    });

    if (!matched) {
      setDocLoginError(
        `No licensed clinician found matching "${docQuery.trim()}". Ask Hospital Administration to onboard your profile.`
      );
      return;
    }

    const enteredPin = docLoginPin.trim();
    const expectedPin = (matched.pin || '1234').trim();
    if (!enteredPin || enteredPin !== expectedPin) {
      setDocLoginError('Invalid clinician PIN. Please verify your assigned login PIN.');
      return;
    }

    onDoctorLogin(matched, 'patients');
    onClose();
  };

  const handleAdminUnlockSubmit = (e) => {
    e.preventDefault();
    setAdminGateError('');
    if (adminPinInput.trim() !== HOSPITAL_ADMIN_PIN) {
      setAdminGateError('Invalid Hospital Admin PIN. Check with Clinical Supervision.');
      return;
    }
    setIsAdminUnlocked(true);
    setAdminPinInput('');
  };

  const handleOnboardDoctorSubmit = (e) => {
    e.preventDefault();
    setOnboardError('');
    setOnboardSuccess(null);

    const cleanName = newDocName.trim();
    const cleanSpecialty = newDocSpecialty.trim();
    const cleanLicense = newDocLicense.trim();
    const cleanPin = newDocPin.trim();

    if (!cleanName) {
      setOnboardError('Please enter the clinician full name (e.g., Dr. Ananya Rao).');
      return;
    }
    if (!cleanSpecialty) {
      setOnboardError('Please enter a clinical specialization.');
      return;
    }
    if (!cleanLicense) {
      setOnboardError('Please enter a valid Medical License Number.');
      return;
    }
    if (!cleanPin || cleanPin.length < 4) {
      setOnboardError('Please assign a login PIN of at least 4 characters.');
      return;
    }

    const duplicate = verifiedDoctors.some(
      (d) =>
        (d.license || '').toLowerCase() === cleanLicense.toLowerCase() ||
        (d.name || '').toLowerCase() === cleanName.toLowerCase()
    );
    if (duplicate) {
      setOnboardError('A clinician with this name or medical license number is already in the roster.');
      return;
    }

    const prefixedName = cleanName.startsWith('Dr.') ? cleanName : `Dr. ${cleanName}`;
    const short = prefixedName.split(',')[0].trim();
    const slug = short.toLowerCase().replace(/[^a-z0-9]/g, '') || 'clinician';

    const newDoctor = {
      id: `doc_${Date.now()}`,
      name: prefixedName,
      shortName: short,
      title: cleanSpecialty,
      department: `Department of ${cleanSpecialty.split(',')[0].trim()}`,
      clinic: 'VirtuHeal Hospital Rehabilitation Center',
      location: 'Main Hospital Campus',
      email: `${slug}@virtuheal.med`,
      phone: '+1 (555) 382-9012',
      license: cleanLicense,
      npi: `${Math.floor(1000000000 + Math.random() * 9000000000)}`,
      status: 'Active • Hospital Credentialed Clinician',
      avatar:
        'https://images.unsplash.com/photo-1559839734-2b71ea197ec2?ixlib=rb-4.0.3&auto=format&fit=crop&w=600&q=80',
      pin: cleanPin,
      specialties: cleanSpecialty
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    };

    onDoctorOnboard(newDoctor);
    setOnboardSuccess(newDoctor);
    setNewDocName('');
    setNewDocSpecialty('');
    setNewDocLicense('');
    setNewDocPin('');
  };

  const handleTestDoctorSignIn = (doc) => {
    setDocQuery(doc.name);
    setDocLoginPin('');
    setDocLoginError('');
    setActiveTab('doctor');
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="hospital-staff-portal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="relative w-full max-w-xl bg-white rounded-3xl border border-sky-900/15 shadow-2xl overflow-hidden max-h-[92vh] flex flex-col">
        {/* Top Accent */}
        <div className="h-1.5 w-full bg-gradient-to-r from-sky-500 via-blue-600 to-indigo-600" />

        {/* Modal Header */}
        <div className="px-6 py-4 bg-slate-50/90 border-b border-slate-200/80 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-sky-600 to-blue-700 text-white flex items-center justify-center shadow-sm">
              <Building2 size={20} />
            </div>
            <div>
              <h2 id="hospital-staff-portal-title" className="text-base sm:text-lg font-extrabold text-slate-900 leading-tight">
                Hospital Staff &amp; Admin Portal
              </h2>
              <p className="text-[11px] text-slate-500">
                Authorized clinician workspace access &amp; hospital roster supervision
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-slate-500 hover:text-slate-900 hover:bg-slate-200/60 transition-colors cursor-pointer"
            aria-label="Close Hospital Staff Portal"
          >
            <X size={18} />
          </button>
        </div>

        {/* Two-Tab Navigation */}
        <div className="px-6 pt-4">
          <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 rounded-xl border border-slate-200/80 text-xs font-bold">
            <button
              type="button"
              onClick={() => {
                setActiveTab('doctor');
                setDocLoginError('');
              }}
              className={`py-2.5 px-3 rounded-lg transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                activeTab === 'doctor'
                  ? 'bg-gradient-to-r from-sky-600 to-blue-700 text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Stethoscope size={14} />
              <span>Doctor Login</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('supervisor');
                setAdminGateError('');
              }}
              className={`py-2.5 px-3 rounded-lg transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                activeTab === 'supervisor'
                  ? 'bg-gradient-to-r from-slate-800 to-slate-900 text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ShieldCheck size={14} />
              <span>Clinical Supervisor</span>
            </button>
          </div>
        </div>

        {/* Modal Body */}
        <div className="p-6 overflow-y-auto space-y-5">
          {/* ============================================================== */}
          {/* TAB 1: DOCTOR LOGIN                                            */}
          {/* ============================================================== */}
          {activeTab === 'doctor' && (
            <form onSubmit={handleDoctorLoginSubmit} className="space-y-4">
              {docLoginError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-start gap-2">
                  <AlertCircle size={15} className="shrink-0 mt-0.5" />
                  <span>{docLoginError}</span>
                </div>
              )}

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1.5">
                  Doctor ID or Full Name *
                </label>
                <div className="relative">
                  <Stethoscope size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={docQuery}
                    onChange={(e) => {
                      setDocQuery(e.target.value);
                      setDocLoginError('');
                    }}
                    placeholder="e.g., Dr. Alex Vance or doc_1"
                    className="w-full bg-white border border-slate-200 rounded-xl pl-10 pr-3.5 py-2.5 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20"
                    required
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-bold text-slate-700">
                    Clinician Security PIN *
                  </label>
                  <span className="text-[10px] font-mono font-bold text-sky-700 bg-sky-50 px-2 py-0.5 rounded-md border border-sky-200">
                    Demo PIN: 1234
                  </span>
                </div>
                <div className="relative">
                  <Lock size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="password"
                    value={docLoginPin}
                    onChange={(e) => {
                      setDocLoginPin(e.target.value);
                      setDocLoginError('');
                    }}
                    placeholder="Enter assigned clinician PIN"
                    className="w-full bg-white border border-slate-200 rounded-xl pl-10 pr-3.5 py-2.5 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20 font-mono tracking-widest"
                    required
                  />
                </div>
              </div>

              {/* Active Hospital Roster Quick Select Chips */}
              <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
                  Active Hospital Doctor Roster ({verifiedDoctors.length}) — Click to fill ID:
                </span>
                <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                  {verifiedDoctors.map((doc) => {
                    const selected = docQuery.trim().toLowerCase() === (doc.name || '').toLowerCase() || docQuery.trim().toLowerCase() === (doc.id || '').toLowerCase();
                    return (
                      <button
                        key={doc.id}
                        type="button"
                        onClick={() => {
                          setDocQuery(doc.name);
                          setDocLoginError('');
                        }}
                        className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition-all cursor-pointer text-left ${
                          selected
                            ? 'bg-sky-600 text-white border-sky-600 shadow-2xs'
                            : 'bg-white hover:bg-sky-50 text-slate-700 border-slate-200'
                        }`}
                      >
                        {doc.shortName || doc.name} <span className="opacity-70">({doc.id})</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <button
                type="submit"
                className="w-full py-3 rounded-xl bg-gradient-to-r from-sky-600 to-blue-700 hover:from-sky-500 hover:to-blue-600 text-white font-black text-xs shadow-lg shadow-sky-700/25 transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-98"
              >
                <KeyRound size={14} />
                <span>Sign In to Doctor /admin Workspace</span>
                <ArrowRight size={14} />
              </button>

              <p className="text-[11px] text-slate-500 text-center pt-2 border-t border-slate-100 italic">
                Clinician accounts are provisioned exclusively by Hospital Administration.
              </p>
            </form>
          )}

          {/* ============================================================== */}
          {/* TAB 2: CLINICAL SUPERVISOR (HOSPITAL ADMIN)                    */}
          {/* ============================================================== */}
          {activeTab === 'supervisor' && !isAdminUnlocked && (
            <form onSubmit={handleAdminUnlockSubmit} className="space-y-4">
              <div className="p-4 rounded-2xl bg-slate-900 text-white space-y-1.5">
                <div className="flex items-center gap-2 text-sky-400 text-xs font-bold uppercase tracking-wider">
                  <ShieldCheck size={15} />
                  <span>Hospital Administration Gate</span>
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Enter the Clinical Supervisor authorization PIN to credential and onboard licensed physicians or physical therapists into the hospital roster.
                </p>
              </div>

              {adminGateError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-start gap-2">
                  <AlertCircle size={15} className="shrink-0 mt-0.5" />
                  <span>{adminGateError}</span>
                </div>
              )}

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-bold text-slate-700">
                    Hospital Admin PIN *
                  </label>
                  <span className="text-[10px] font-mono font-bold text-slate-700 bg-slate-100 px-2 py-0.5 rounded-md border border-slate-200">
                    Demo PIN: ADMIN-2026
                  </span>
                </div>
                <div className="relative">
                  <Lock size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="password"
                    value={adminPinInput}
                    onChange={(e) => {
                      setAdminPinInput(e.target.value);
                      setAdminGateError('');
                    }}
                    placeholder="Enter ADMIN-2026"
                    className="w-full bg-white border border-slate-200 rounded-xl pl-10 pr-3.5 py-2.5 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-slate-800 focus:ring-2 focus:ring-slate-900/15 font-mono tracking-wider"
                    required
                  />
                </div>
              </div>

              <button
                type="submit"
                className="w-full py-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-black text-xs shadow-lg transition-all flex items-center justify-center gap-2 cursor-pointer"
              >
                <Unlock size={14} />
                <span>Unlock Clinical Supervisor Console</span>
              </button>
            </form>
          )}

          {activeTab === 'supervisor' && isAdminUnlocked && (
            <div className="space-y-4">
              <div className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs">
                <div className="flex items-center gap-2 font-bold">
                  <CheckCircle2 size={15} className="text-emerald-600" />
                  <span>Hospital Admin Session Unlocked</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setIsAdminUnlocked(false);
                    setOnboardSuccess(null);
                  }}
                  className="text-[11px] font-bold text-emerald-800 hover:underline cursor-pointer"
                >
                  Lock Session
                </button>
              </div>

              {onboardSuccess && (
                <div className="p-3.5 rounded-2xl bg-sky-50 border border-sky-200 text-sky-950 space-y-2">
                  <div className="flex items-start gap-2 text-xs">
                    <CheckCircle2 size={16} className="text-sky-600 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-extrabold">
                        {onboardSuccess.name} added to live hospital roster!
                      </p>
                      <p className="text-[11px] text-sky-800 mt-0.5">
                        License: <span className="font-mono font-bold">{onboardSuccess.license}</span> &bull; Ready for Doctor Login and Patient Doctor Selection.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleTestDoctorSignIn(onboardSuccess)}
                    className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Stethoscope size={12} />
                    <span>Sign In as {onboardSuccess.shortName}</span>
                  </button>
                </div>
              )}

              <form onSubmit={handleOnboardDoctorSubmit} className="space-y-3">
                {onboardError && (
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-start gap-2">
                    <AlertCircle size={15} className="shrink-0 mt-0.5" />
                    <span>{onboardError}</span>
                  </div>
                )}

                <div>
                  <label className="text-[11px] font-bold text-slate-700 block mb-1">
                    Full Name *
                  </label>
                  <input
                    type="text"
                    value={newDocName}
                    onChange={(e) => setNewDocName(e.target.value)}
                    placeholder="e.g., Dr. Ananya Rao"
                    className="w-full bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20"
                    required
                  />
                </div>

                <div>
                  <label className="text-[11px] font-bold text-slate-700 block mb-1">
                    Specialization *
                  </label>
                  <input
                    type="text"
                    value={newDocSpecialty}
                    onChange={(e) => setNewDocSpecialty(e.target.value)}
                    placeholder="e.g., Orthopedic Physiotherapy, Neuro Rehab"
                    className="w-full bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20"
                    required
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-[11px] font-bold text-slate-700 block mb-1">
                      Medical License Number *
                    </label>
                    <div className="relative">
                      <Award size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                      <input
                        type="text"
                        value={newDocLicense}
                        onChange={(e) => setNewDocLicense(e.target.value)}
                        placeholder="e.g., KMC-2026-4821"
                        className="w-full bg-white border border-slate-200 rounded-xl pl-9 pr-3 py-2.5 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20 font-mono"
                        required
                      />
                    </div>
                  </div>

                  <div>
                    <label className="text-[11px] font-bold text-slate-700 block mb-1">
                      Assigned Login PIN *
                    </label>
                    <div className="relative">
                      <Lock size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                      <input
                        type="password"
                        maxLength={12}
                        value={newDocPin}
                        onChange={(e) => setNewDocPin(e.target.value)}
                        placeholder="Set clinician PIN"
                        className="w-full bg-white border border-slate-200 rounded-xl pl-9 pr-3 py-2.5 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20 font-mono tracking-widest"
                        required
                      />
                    </div>
                  </div>
                </div>

                <button
                  type="submit"
                  className="w-full py-3 rounded-xl bg-gradient-to-r from-sky-600 to-blue-700 hover:from-sky-500 hover:to-blue-600 text-white font-black text-xs shadow-lg shadow-sky-600/25 transition-all flex items-center justify-center gap-2 cursor-pointer mt-1"
                >
                  <UserPlus size={14} />
                  <span>Provision Doctor &amp; Add to Hospital Roster</span>
                </button>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
