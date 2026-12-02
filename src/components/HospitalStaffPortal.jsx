import React, { useState, useEffect } from 'react';
import {
  ShieldCheck,
  Stethoscope,
  UserPlus,
  Lock,
  Unlock,
  KeyRound,
  ArrowRight,
  CheckCircle2,
  BadgeCheck,
  X,
  Building2,
  AlertCircle
} from 'lucide-react';

const ADMIN_DEMO_PIN = 'ADMIN-2026';

export default function HospitalStaffPortal({
  isOpen,
  onClose,
  verifiedDoctors = [],
  onDoctorLogin,
  onOnboardDoctor
}) {
  const [activeTab, setActiveTab] = useState('doctor'); // 'doctor' | 'admin'

  // Tab 1: Doctor Login state
  const [docIdentifier, setDocIdentifier] = useState('');
  const [docLoginPin, setDocLoginPin] = useState('');
  const [docLoginError, setDocLoginError] = useState('');

  // Tab 2: Clinical Supervisor (Hospital Admin) gate & onboarding state
  const [adminPinInput, setAdminPinInput] = useState('');
  const [adminGateError, setAdminGateError] = useState('');
  const [isAdminUnlocked, setIsAdminUnlocked] = useState(false);

  const [newDocName, setNewDocName] = useState('');
  const [newDocSpecialty, setNewDocSpecialty] = useState('');
  const [newDocLicense, setNewDocLicense] = useState('');
  const [newDocPin, setNewDocPin] = useState('');
  const [onboardError, setOnboardError] = useState('');
  const [onboardSuccessDoc, setOnboardSuccessDoc] = useState(null);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const findDoctorMatch = (queryRaw) => {
    const query = queryRaw.trim().toLowerCase();
    if (!query) return null;

    // 1. Exact ID or exact full name / short name / license match
    const exact = verifiedDoctors.find((d) =>
      d.id.toLowerCase() === query ||
      d.name.toLowerCase() === query ||
      (d.shortName || '').toLowerCase() === query ||
      (d.license || '').toLowerCase() === query
    );
    if (exact) return exact;

    // 2. Partial match on name / shortName / ID (only if clear match)
    return verifiedDoctors.find((d) =>
      d.name.toLowerCase().includes(query) ||
      (d.shortName || '').toLowerCase().includes(query)
    ) || null;
  };

  const handleDoctorSignInSubmit = (e) => {
    e.preventDefault();
    setDocLoginError('');

    if (!docIdentifier.trim()) {
      setDocLoginError('Please enter your Doctor ID or Full Name.');
      return;
    }

    const matchedDoc = findDoctorMatch(docIdentifier);
    if (!matchedDoc) {
      setDocLoginError(
        `No licensed clinician found matching "${docIdentifier.trim()}". Verify your Doctor ID / Name or onboard via Clinical Supervisor.`
      );
      return;
    }

    const expectedPin = String(matchedDoc.pin || '1234').trim();
    const enteredPin = docLoginPin.trim();
    if (!enteredPin || enteredPin !== expectedPin) {
      setDocLoginError('Invalid clinician PIN. Please verify your assigned staff login PIN.');
      return;
    }

    onDoctorLogin(matchedDoc, 'patients');
    onClose();
  };

  const handleUnlockAdmin = (e) => {
    e.preventDefault();
    setAdminGateError('');

    if (adminPinInput.trim() !== ADMIN_DEMO_PIN) {
      setAdminGateError('Invalid Hospital Admin PIN. Access restricted to Clinical Supervisors.');
      return;
    }

    setIsAdminUnlocked(true);
    setAdminPinInput('');
  };

  const handleOnboardSubmit = (e) => {
    e.preventDefault();
    setOnboardError('');
    setOnboardSuccessDoc(null);

    const name = newDocName.trim();
    const specialization = newDocSpecialty.trim();
    const license = newDocLicense.trim();
    const pin = newDocPin.trim();

    if (!name) {
      setOnboardError('Please enter the licensed doctor’s Full Name (e.g., Dr. Ananya Rao).');
      return;
    }
    if (!specialization) {
      setOnboardError('Please specify the clinical Specialization.');
      return;
    }
    if (!license) {
      setOnboardError('Please enter a valid Medical License Number (e.g., KMC-2026-4821).');
      return;
    }
    if (!pin || pin.length < 4) {
      setOnboardError('Please assign a Login PIN (at least 4 characters).');
      return;
    }

    const duplicate = verifiedDoctors.find(
      (d) =>
        d.name.toLowerCase() === name.toLowerCase() ||
        (d.license && d.license.toLowerCase() === license.toLowerCase())
    );
    if (duplicate) {
      setOnboardError(
        `A clinician with that name or license (${duplicate.license}) is already active on the hospital roster.`
      );
      return;
    }

    const baseName = name.split(',')[0].trim();
    const shortName = /^dr\.?\s/i.test(baseName) ? baseName : `Dr. ${baseName}`;
    const emailHandle = baseName.toLowerCase().replace(/^dr\.?\s*/i, '').replace(/[^a-z0-9]+/g, '.').replace(/^\.+|\.+$/g, '') || 'clinician';

    const newDoctor = {
      id: `doc_${Date.now()}`,
      name,
      shortName,
      title: specialization,
      department: `Department of ${specialization.split(',')[0].trim()}`,
      clinic: 'VirtuHeal Hospital & Tele-Rehabilitation Center',
      location: 'Hospital Main Campus',
      email: `${emailHandle}@virtuheal.med`,
      phone: '+1 (555) 390-4400',
      license,
      npi: `${Math.floor(1000000000 + Math.random() * 9000000000)}`,
      status: 'Active • Hospital Credentialed Clinician',
      avatar: 'https://images.unsplash.com/photo-1559839734-2b71ea197ec2?ixlib=rb-4.0.3&auto=format&fit=crop&w=600&q=80',
      pin,
      specialties: specialization.split(',').map((s) => s.trim()).filter(Boolean),
    };

    onOnboardDoctor(newDoctor);
    setOnboardSuccessDoc(newDoctor);
    setNewDocName('');
    setNewDocSpecialty('');
    setNewDocLicense('');
    setNewDocPin('');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-md animate-fade-in"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="hospital-staff-portal-title"
    >
      <div className="w-full max-w-2xl bg-white rounded-3xl border border-sky-900/15 shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="px-6 py-4 bg-gradient-to-r from-slate-900 via-slate-800 to-sky-950 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-sky-500/20 border border-sky-400/30 text-sky-300 flex items-center justify-center">
              <Building2 size={20} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 id="hospital-staff-portal-title" className="text-base sm:text-lg font-black tracking-tight">
                  Hospital Staff &amp; Admin Portal
                </h2>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-500/20 text-sky-300 border border-sky-400/30">
                  Authorized Staff
                </span>
              </div>
              <p className="text-[11px] text-slate-300">
                Licensed Clinician Sign-In &amp; Hospital Roster Administration
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-slate-200 hover:text-white transition-colors cursor-pointer"
            aria-label="Close Hospital Staff Portal"
          >
            <X size={18} />
          </button>
        </div>

        {/* Tab Navigation */}
        <div className="px-6 pt-4 pb-2 bg-slate-50 border-b border-slate-200 shrink-0">
          <div className="grid grid-cols-2 gap-2 p-1 bg-slate-200/70 rounded-xl text-xs font-bold">
            <button
              type="button"
              onClick={() => setActiveTab('doctor')}
              className={`py-2.5 px-3 rounded-lg transition-all flex items-center justify-center gap-2 cursor-pointer ${
                activeTab === 'doctor'
                  ? 'bg-white text-slate-900 shadow-sm border border-slate-200/80'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Stethoscope size={14} className="text-sky-600" />
              <span>Doctor Login</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('admin')}
              className={`py-2.5 px-3 rounded-lg transition-all flex items-center justify-center gap-2 cursor-pointer ${
                activeTab === 'admin'
                  ? 'bg-white text-slate-900 shadow-sm border border-slate-200/80'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ShieldCheck size={14} className="text-blue-600" />
              <span>Clinical Supervisor (Hospital Admin)</span>
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="p-6 overflow-y-auto space-y-5">
          {/* ========================================================== */}
          {/* TAB 1: DOCTOR LOGIN                                        */}
          {/* ========================================================== */}
          {activeTab === 'doctor' && (
            <form onSubmit={handleDoctorSignInSubmit} className="space-y-4">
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
                    value={docIdentifier}
                    onChange={(e) => {
                      setDocIdentifier(e.target.value);
                      setDocLoginError('');
                    }}
                    placeholder="e.g., Dr. Alex Vance or doc_1"
                    className="w-full pl-10 pr-4 py-2.5 bg-white border border-slate-200 rounded-xl text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20"
                    required
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-bold text-slate-700">
                    Clinician Login PIN *
                  </label>
                  <span className="text-[11px] text-sky-700 font-mono font-semibold bg-sky-50 px-2 py-0.5 rounded-full border border-sky-200">
                    Staff Demo PIN: 1234
                  </span>
                </div>
                <div className="relative">
                  <Lock size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="password"
                    maxLength={12}
                    value={docLoginPin}
                    onChange={(e) => {
                      setDocLoginPin(e.target.value);
                      setDocLoginError('');
                    }}
                    placeholder="Enter your assigned staff PIN"
                    className="w-full pl-10 pr-4 py-2.5 bg-white border border-slate-200 rounded-xl text-xs text-slate-900 placeholder-slate-400 font-mono tracking-widest focus:outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20"
                    required
                  />
                </div>
              </div>

              {/* Active Hospital Roster Quick-Fill Selector */}
              <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wider">
                    Active Hospital Doctor Roster ({verifiedDoctors.length})
                  </span>
                  <span className="text-[10px] text-slate-400">Click to select clinician</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-36 overflow-y-auto pr-1">
                  {verifiedDoctors.map((doc) => {
                    const isSelected =
                      docIdentifier.trim().toLowerCase() === doc.name.toLowerCase() ||
                      docIdentifier.trim().toLowerCase() === doc.id.toLowerCase();
                    return (
                      <button
                        key={doc.id}
                        type="button"
                        onClick={() => {
                          setDocIdentifier(doc.name);
                          setDocLoginError('');
                        }}
                        className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer flex items-center justify-between gap-2 ${
                          isSelected
                            ? 'bg-sky-50 border-sky-500 ring-2 ring-sky-500/20'
                            : 'bg-white hover:bg-sky-50/50 border-slate-200'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-slate-900 truncate">{doc.name}</div>
                          <div className="text-[10px] text-slate-500 truncate">
                            {doc.title} &bull; {doc.license}
                          </div>
                        </div>
                        <span className="text-[10px] font-mono text-slate-400 shrink-0">{doc.id}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <button
                type="submit"
                className="w-full py-3 rounded-xl bg-gradient-to-r from-sky-500 to-blue-600 hover:from-sky-400 hover:to-blue-500 text-white font-black text-xs shadow-lg shadow-sky-600/20 transition-all flex items-center justify-center gap-2 cursor-pointer"
              >
                <KeyRound size={14} />
                <span>Sign In to Doctor Workspace</span>
                <ArrowRight size={14} />
              </button>

              <p className="text-[11px] text-slate-500 text-center italic pt-1">
                Clinician accounts are provisioned exclusively by Hospital Administration.
              </p>
            </form>
          )}

          {/* ========================================================== */}
          {/* TAB 2: CLINICAL SUPERVISOR (HOSPITAL ADMIN)                */}
          {/* ========================================================== */}
          {activeTab === 'admin' && (
            <div className="space-y-4">
              {!isAdminUnlocked ? (
                <form onSubmit={handleUnlockAdmin} className="space-y-4 py-2">
                  <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 flex items-start gap-3">
                    <div className="w-10 h-10 rounded-xl bg-blue-600/10 text-blue-700 border border-blue-200 flex items-center justify-center shrink-0">
                      <Lock size={18} />
                    </div>
                    <div>
                      <h3 className="text-sm font-extrabold text-slate-900">
                        Hospital Administration PIN Required
                      </h3>
                      <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                        Only authorized Clinical Supervisors may credential and onboard new licensed doctors onto the VirtuHeal hospital roster.
                      </p>
                    </div>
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
                      <span className="text-[11px] text-blue-700 font-mono font-semibold bg-blue-50 px-2 py-0.5 rounded-full border border-blue-200">
                        Demo Admin PIN: ADMIN-2026
                      </span>
                    </div>
                    <input
                      type="password"
                      value={adminPinInput}
                      onChange={(e) => {
                        setAdminPinInput(e.target.value);
                        setAdminGateError('');
                      }}
                      placeholder="Enter Hospital Admin PIN (e.g., ADMIN-2026)"
                      className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs text-slate-900 font-mono tracking-wider focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
                      required
                    />
                  </div>

                  <button
                    type="submit"
                    className="w-full py-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-black text-xs shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Unlock size={14} />
                    <span>Unlock Clinical Supervisor Console</span>
                  </button>
                </form>
              ) : (
                <div className="space-y-4">
                  {/* Unlocked Header Pill */}
                  <div className="flex items-center justify-between p-3 rounded-xl bg-sky-50 border border-sky-200">
                    <div className="flex items-center gap-2 text-xs font-bold text-sky-900">
                      <BadgeCheck size={16} className="text-sky-600" />
                      <span>Clinical Supervisor Console Unlocked</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setIsAdminUnlocked(false);
                        setOnboardSuccessDoc(null);
                      }}
                      className="text-[11px] font-bold text-slate-600 hover:text-slate-900 px-2.5 py-1 rounded-lg bg-white border border-slate-200 cursor-pointer"
                    >
                      Lock Console
                    </button>
                  </div>

                  {onboardSuccessDoc && (
                    <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-950 space-y-2">
                      <div className="flex items-start gap-2">
                        <CheckCircle2 size={16} className="text-emerald-600 shrink-0 mt-0.5" />
                        <div className="text-xs">
                          <div className="font-extrabold">
                            {onboardSuccessDoc.name} added to live Hospital Roster!
                          </div>
                          <div className="text-[11px] text-emerald-800 mt-0.5">
                            Doctor ID: <span className="font-mono font-bold">{onboardSuccessDoc.id}</span> &bull; License: <span className="font-mono font-bold">{onboardSuccessDoc.license}</span>. Now selectable in Patient Registration and ready for Doctor Login.
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setDocIdentifier(onboardSuccessDoc.name);
                          setDocLoginPin('');
                          setDocLoginError('');
                          setActiveTab('doctor');
                        }}
                        className="text-[11px] font-bold text-emerald-800 hover:text-emerald-950 underline cursor-pointer"
                      >
                        Go to Doctor Login &rarr;
                      </button>
                    </div>
                  )}

                  {onboardError && (
                    <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-start gap-2">
                      <AlertCircle size={15} className="shrink-0 mt-0.5" />
                      <span>{onboardError}</span>
                    </div>
                  )}

                  {/* Onboard Licensed Doctor Form */}
                  <form onSubmit={handleOnboardSubmit} className="space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="text-[11px] font-bold text-slate-700 block mb-1">
                          Full Name *
                        </label>
                        <input
                          type="text"
                          value={newDocName}
                          onChange={(e) => setNewDocName(e.target.value)}
                          placeholder="e.g., Dr. Ananya Rao"
                          className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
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
                          className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
                          required
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="text-[11px] font-bold text-slate-700 block mb-1">
                          Medical License Number *
                        </label>
                        <input
                          type="text"
                          value={newDocLicense}
                          onChange={(e) => setNewDocLicense(e.target.value)}
                          placeholder="e.g., KMC-2026-4821"
                          className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-900 font-mono focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
                          required
                        />
                      </div>

                      <div>
                        <label className="text-[11px] font-bold text-slate-700 block mb-1">
                          Assigned Login PIN *
                        </label>
                        <input
                          type="password"
                          maxLength={12}
                          value={newDocPin}
                          onChange={(e) => setNewDocPin(e.target.value)}
                          placeholder="Min 4 characters (e.g., 4821)"
                          className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-900 font-mono tracking-widest focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
                          required
                        />
                      </div>
                    </div>

                    <button
                      type="submit"
                      className="w-full py-3 rounded-xl bg-gradient-to-r from-sky-500 to-blue-600 hover:from-sky-400 hover:to-blue-500 text-white font-black text-xs shadow-lg shadow-blue-600/20 transition-all flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <UserPlus size={14} />
                      <span>Onboard Licensed Doctor to Hospital Roster</span>
                    </button>
                  </form>

                  {/* Live Hospital Roster Preview */}
                  <div className="pt-2 border-t border-slate-200 space-y-2">
                    <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">
                      Live Credentialed Roster ({verifiedDoctors.length})
                    </span>
                    <div className="space-y-1.5 max-h-32 overflow-y-auto pr-1">
                      {verifiedDoctors.map((doc) => (
                        <div
                          key={doc.id}
                          className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200/80 flex items-center justify-between text-xs"
                        >
                          <div className="min-w-0">
                            <span className="font-bold text-slate-900">{doc.name}</span>
                            <span className="text-slate-500 ml-2 text-[11px]">{doc.title}</span>
                          </div>
                          <span className="text-[10px] font-mono bg-white px-2 py-0.5 rounded border border-slate-200 text-slate-600 shrink-0">
                            {doc.license}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
