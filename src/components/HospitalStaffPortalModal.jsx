import React, { useState, useEffect } from 'react';
import {
  X,
  Stethoscope,
  Lock,
  KeyRound,
  ArrowRight,
  AlertCircle,
  ShieldCheck,
} from 'lucide-react';
import { loginDoctor } from '../api/client';

export default function HospitalStaffPortalModal({
  isOpen,
  onClose,
  verifiedDoctors = [],
  onDoctorLogin,
  onOpenAdmin = null,
}) {
  const [docQuery, setDocQuery] = useState('');
  const [docSecret, setDocSecret] = useState('');
  const [docLoginError, setDocLoginError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const activeDoctors = verifiedDoctors.filter((d) => d.status !== 'suspended');

  useEffect(() => {
    if (!isOpen) return undefined;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleDoctorLoginSubmit = async (e) => {
    e.preventDefault();
    setDocLoginError('');

    const q = docQuery.trim();
    const secret = docSecret.trim();
    if (!q || !secret) {
      setDocLoginError('Please enter your Email / Name and Password or PIN.');
      return;
    }

    setIsSubmitting(true);
    try {
      const response = await loginDoctor({ identifier: q, password: secret });
      if (response?.doctor) {
        onDoctorLogin(response.doctor, 'patients');
        onClose();
        return;
      }
      setDocLoginError('Authentication failed. Please verify your clinician credentials.');
    } catch (err) {
      const msg = (err.message || '').toLowerCase();
      if (
        typeof err.status === 'number' && err.status < 500
      ) {
        setDocLoginError(err.message || 'Invalid clinician credentials.');
      } else if (
        msg.includes('failed to fetch') ||
        msg.includes('network') ||
        msg.includes('econnrefused') ||
        err.status >= 500
      ) {
        setDocLoginError(
          'Unable to reach the VirtuHeal backend server. Please run "npm run server" and verify your clinician credentials.'
        );
      } else {
        setDocLoginError(err.message || 'Authentication failed. Please try again.');
      }
    } finally {
      setIsSubmitting(false);
    }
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
      <div className="bg-[#fcfaf5] rounded-3xl max-w-lg w-full border border-sky-900/15 shadow-2xl overflow-hidden flex flex-col max-h-[90vh] animate-scale-up">
        {/* Header */}
        <div className="px-6 py-4 bg-gradient-to-r from-sky-900/10 via-[#faf8f2] to-blue-900/5 border-b border-sky-900/10 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-sky-600 to-blue-700 text-white flex items-center justify-center shadow-md shadow-sky-600/20">
              <Stethoscope size={19} />
            </div>
            <div>
              <h2 id="hospital-staff-portal-title" className="text-base font-black text-slate-900 tracking-tight">
                Clinician Sign In
              </h2>
              <p className="text-[11px] text-slate-500">
                Authorized physician &amp; physiotherapist access (/doctor)
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-slate-500 hover:text-slate-900 hover:bg-slate-200/60 transition-colors cursor-pointer"
            aria-label="Close Clinician Sign In"
          >
            <X size={18} />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleDoctorLoginSubmit} className="p-6 overflow-y-auto space-y-4">
          {docLoginError && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-start gap-2">
              <AlertCircle size={15} className="shrink-0 mt-0.5" />
              <span>{docLoginError}</span>
            </div>
          )}

          <div>
            <label className="text-xs font-bold text-slate-700 block mb-1.5">
              Clinician Email, ID, or Full Name *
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
                placeholder="e.g., dr.vance@virtuheal.med or Dr. Alex Vance"
                className="w-full bg-white border border-slate-200 rounded-xl pl-10 pr-3.5 py-2.5 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20"
                required
              />
            </div>
          </div>

          <div>
            <label className="text-xs font-bold text-slate-700 block mb-1.5">
              Password or Clinician PIN *
            </label>
            <div className="relative">
              <Lock size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="password"
                value={docSecret}
                onChange={(e) => {
                  setDocSecret(e.target.value);
                  setDocLoginError('');
                }}
                placeholder="Enter assigned password or PIN"
                className="w-full bg-white border border-slate-200 rounded-xl pl-10 pr-3.5 py-2.5 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20 font-mono"
                required
              />
            </div>
          </div>

          {/* Active Roster Quick Chips */}
          {activeDoctors.length > 0 && (
            <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-2">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
                Active Clinician Roster ({activeDoctors.length}) — Click to fill:
              </span>
              <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                {activeDoctors.map((doc) => {
                  const selected =
                    docQuery.trim().toLowerCase() === (doc.email || '').toLowerCase() ||
                    docQuery.trim().toLowerCase() === (doc.name || '').toLowerCase();
                  return (
                    <button
                      key={doc.id}
                      type="button"
                      onClick={() => {
                        setDocQuery(doc.email || doc.name);
                        setDocLoginError('');
                      }}
                      className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition-all cursor-pointer text-left ${
                        selected
                          ? 'bg-sky-600 text-white border-sky-600 shadow-sm'
                          : 'bg-white hover:bg-sky-50 text-slate-700 border-slate-200'
                      }`}
                    >
                      {doc.shortName || doc.name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full py-3 rounded-xl bg-gradient-to-r from-sky-600 to-blue-700 hover:from-sky-500 hover:to-blue-600 text-white font-black text-xs shadow-lg shadow-sky-700/25 transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-95 disabled:opacity-60"
          >
            <KeyRound size={14} />
            <span>{isSubmitting ? 'Signing In...' : 'Sign In to Doctor Portal'}</span>
            <ArrowRight size={14} />
          </button>

          <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row items-center justify-between gap-2 text-[11px] text-slate-500">
            <span className="italic">Provisioned by Hospital Administration.</span>
            {onOpenAdmin && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenAdmin();
                }}
                className="inline-flex items-center gap-1 font-bold text-slate-700 hover:text-sky-700 cursor-pointer"
              >
                <ShieldCheck size={12} />
                <span>Open Hospital Admin (/admin)</span>
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
