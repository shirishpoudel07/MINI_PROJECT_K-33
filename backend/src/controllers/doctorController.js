import prisma from '../prisma.js';
import { hashPassword, verifyPassword, signSessionToken } from '../utils/password.js';
import {
  isDbConnectionError,
  getDoctorSeedPin,
  safeCompareSecret,
} from '../utils/dbFallback.js';
import { readLocalStore, mutateLocalStore } from '../utils/localStore.js';

export const INITIAL_HOSPITAL_DOCTORS = [
  {
    id: 'doc_1',
    name: 'Dr. Alex Vance, PT, DPT, PhD',
    shortName: 'Dr. Alex Vance',
    email: 'dr.vance@virtuheal.med',
    role: 'doctor',
    specialization: 'Orthopedic Biomechanics & Post-Surgical Rehab',
    specialty: 'Shoulder Rehab',
    license: 'NY-PT-049821',
    title: 'Chief of Physical Rehabilitation & Orthopedic Biomechanics',
    department: 'Department of Sports Medicine & Restorative Kinetics',
    clinic: 'VirtuHeal Center for Advanced Human Performance',
    avatar: 'https://images.unsplash.com/photo-1622253692010-333f2da6031d?ixlib=rb-4.0.3&auto=format&fit=crop&w=600&q=80',
    status: 'active',
    isActive: true,
    lastActiveAt: null,
  },
  {
    id: 'doc_2',
    name: 'Dr. Sarah Lin, MD',
    shortName: 'Dr. Sarah Lin',
    email: 'dr.lin@metropolitanortho.med',
    role: 'doctor',
    specialization: 'Orthopedic Surgery & Sports Medicine',
    specialty: 'Post-Op Upper Body',
    license: 'MA-MD-088192',
    title: 'Orthopedic Surgeon & Sports Medicine Director',
    department: 'Department of Orthopedic Surgery & Joint Preservation',
    clinic: 'Metropolitan Orthopedic Institute',
    avatar: '/assets/dr-sarah-lin.jpg',
    status: 'active',
    isActive: true,
    lastActiveAt: null,
  },
  {
    id: 'doc_3',
    name: 'Dr. David Miller, PT, OCS',
    shortName: 'Dr. David Miller',
    email: 'dr.miller@spinejointpt.com',
    role: 'doctor',
    specialization: 'Upper Extremity & Neuromuscular Rehabilitation',
    specialty: 'Elbow & Arm Mobility',
    license: 'IL-PT-031940',
    title: 'Senior Clinical Physical Therapist',
    department: 'Upper Extremity & Neuromuscular Care',
    clinic: 'Spine & Joint Physical Therapy Group',
    avatar: 'https://images.unsplash.com/photo-1537368910025-700350fe46c7?ixlib=rb-4.0.3&auto=format&fit=crop&w=600&q=80',
    status: 'active',
    isActive: true,
    lastActiveAt: null,
  },
];

export function isDoctorActive(doc) {
  return Boolean(doc && doc.isActive !== false && doc.status !== 'suspended' && doc.status !== 'deactivated');
}

export function sanitizeDoctor(doc) {
  if (!doc) return null;
  const { passwordHash: _ignoredHash, pin: _ignoredPin, ...safe } = doc;
  const active = isDoctorActive(doc);
  const resolvedSpecialty = doc.specialty || doc.specialization || 'General Upper-Body';
  const rawAvatar = String(doc.avatar || '').trim();
  const safeAvatar =
    doc.id === 'doc_2' && (!rawAvatar || rawAvatar.includes('1594824813511'))
      ? '/assets/dr-sarah-lin.jpg'
      : rawAvatar;
  return {
    ...safe,
    avatar: safeAvatar,
    specialty: resolvedSpecialty,
    isActive: active,
    status: active ? 'active' : 'suspended',
    lastActiveAt: doc.lastActiveAt || null,
    shortName: doc.shortName || (doc.name ? doc.name.split(',')[0].trim() : ''),
    specialties: doc.specialization ? [doc.specialization] : [resolvedSpecialty],
    logs: Array.isArray(doc.logs) ? doc.logs : [],
  };
}

const PROBLEM_SPECIALTY_RULES = [
  { pattern: /shoulder/i, matchers: [/shoulder/i, /rotator/i] },
  { pattern: /elbow|arm/i, matchers: [/elbow/i, /arm/i, /upper\s*extremity/i, /neuromuscular/i] },
  { pattern: /post[\s-]*op/i, matchers: [/post[\s-]*op/i, /post[\s-]*surgical/i, /surgery/i, /arthroplasty/i] },
  { pattern: /general/i, matchers: [/general/i, /upper/i, /rehab/i, /physical/i] },
];

export function doctorMatchesProblem(doc, problem = '') {
  const cleanProblem = String(problem || '').trim();
  if (!cleanProblem) return false;
  const hay = `${doc.specialty || ''} ${doc.specialization || ''} ${doc.title || ''} ${doc.department || ''}`.trim();
  if (!hay) return false;
  if (hay.toLowerCase().includes(cleanProblem.toLowerCase())) return true;
  const rule = PROBLEM_SPECIALTY_RULES.find((r) => r.pattern.test(cleanProblem));
  if (rule) {
    return rule.matchers.some((rx) => rx.test(hay));
  }
  return false;
}

/**
 * Select the active doctor whose specialty matches the problem and who has the fewest active patients.
 * Priority: exact specialty/specialization match -> keyword specialty match -> any active doctor.
 */
export function selectLeastLoadedDoctorForProblem(doctors = [], problem = '', activeCountByDoctorId = new Map()) {
  const activeDoctors = (Array.isArray(doctors) ? doctors : []).filter(isDoctorActive);
  if (activeDoctors.length === 0) return null;

  const cleanProblem = String(problem || '').trim().toLowerCase();
  const exactMatches = cleanProblem
    ? activeDoctors.filter((d) => {
        const spec = String(d.specialty || '').trim().toLowerCase();
        const specl = String(d.specialization || '').trim().toLowerCase();
        return spec === cleanProblem || specl === cleanProblem;
      })
    : [];

  const specialtyMatches = exactMatches.length > 0
    ? exactMatches
    : activeDoctors.filter((d) => doctorMatchesProblem(d, problem));

  const pool = specialtyMatches.length > 0 ? specialtyMatches : activeDoctors;

  const getLoad = (d) => {
    if (activeCountByDoctorId instanceof Map && activeCountByDoctorId.has(d.id)) {
      return activeCountByDoctorId.get(d.id) || 0;
    }
    if (typeof d._count?.patients === 'number') return d._count.patients;
    return 0;
  };

  return [...pool].sort((a, b) => getLoad(a) - getLoad(b))[0] || null;
}

export function matchDoctorForPatient(patient, doctors = []) {
  if (!patient || !Array.isArray(doctors) || doctors.length === 0) return null;

  const pDocId = (patient.assignedDoctorId || '').toLowerCase().trim();
  if (pDocId) {
    const byId = doctors.find((d) => (d.id || '').toLowerCase() === pDocId);
    if (byId) return byId;
  }

  const pDoc = (patient.assignedDoctor || '').toLowerCase().trim();
  if (!pDoc) return null;

  return (
    doctors.find((doc) => {
      const docName = (doc.name || '').toLowerCase().trim();
      const docShort = (doc.shortName || (doc.name ? doc.name.split(',')[0] : '')).toLowerCase().trim();
      if (docShort && pDoc.includes(docShort)) return true;
      if (docName && (pDoc.includes(docName) || docName.includes(pDoc))) return true;
      const cleanDoc = docShort.replace(/^dr\.?\s*/i, '').replace(/,/g, '').trim();
      const docTokens = cleanDoc.split(/\s+/).filter((t) => t.length > 2);
      const surname = docTokens[docTokens.length - 1];
      return Boolean(surname && pDoc.includes(surname));
    }) || null
  );
}

let doctorSeedPromise = null;
let migratedDoctorPinsOnce = false;

export function matchDoctorByIdentifier(doctors = [], lookup = '') {
  const clean = String(lookup || '').trim().toLowerCase();
  if (!clean) return null;
  const list = Array.isArray(doctors) ? doctors : [];

  const exactMatch = list.find((d) => {
    const id = (d.id || '').toLowerCase();
    const docEmail = (d.email || '').toLowerCase();
    const docName = (d.name || '').toLowerCase();
    const docShort = (d.shortName || '').toLowerCase();
    return id === clean || docEmail === clean || docName === clean || docShort === clean;
  });
  if (exactMatch) return exactMatch;

  return (
    list.find((d) => {
      const docName = (d.name || '').toLowerCase();
      const docShort = (d.shortName || '').toLowerCase();
      return docName.includes(clean) || docShort.includes(clean);
    }) || null
  );
}

export async function ensureInitialDoctorsSeeded() {
  if (doctorSeedPromise) return doctorSeedPromise;
  doctorSeedPromise = (async () => {
    const existing = await prisma.doctor.findMany({
      select: { id: true, email: true, pin: true, passwordHash: true, avatar: true },
    });
    const existingById = new Map(existing.map((d) => [d.id, d]));
    const existingEmails = new Set(existing.map((d) => (d.email || '').toLowerCase()));

    const seedSecret = getDoctorSeedPin();
    for (const d of INITIAL_HOSPITAL_DOCTORS) {
      const cleanEmail = (d.email || '').toLowerCase();
      const found = existingById.get(d.id);
      if (found) {
        if (
          d.id === 'doc_2' &&
          (!found.avatar || String(found.avatar).includes('1594824813511'))
        ) {
          await prisma.doctor.update({
            where: { id: found.id },
            data: { avatar: d.avatar },
          });
        }
        const hasHash = Boolean(String(found.passwordHash || '').trim());
        const hasPin = Boolean(String(found.pin || '').trim());

        // Backfill seeded clinicians that were created before SEED_DOCTOR_PIN was configured
        if (!hasHash && !hasPin && seedSecret) {
          await prisma.doctor.update({
            where: { id: found.id },
            data: { passwordHash: hashPassword(seedSecret), pin: '' },
          });
        } else if (
          // Migrate legacy plaintext-seeded initial clinicians to current server SEED_DOCTOR_PIN
          !migratedDoctorPinsOnce &&
          seedSecret &&
          hasPin &&
          (!hasHash || verifyPassword(found.pin, found.passwordHash)) &&
          !verifyPassword(seedSecret, found.passwordHash || '')
        ) {
          await prisma.doctor.update({
            where: { id: found.id },
            data: { passwordHash: hashPassword(seedSecret), pin: '' },
          });
        }
        continue;
      }
      if (cleanEmail && existingEmails.has(cleanEmail)) {
        continue;
      }
      await prisma.doctor.create({
        data: {
          ...d,
          pin: '',
          ...(seedSecret ? { passwordHash: hashPassword(seedSecret) } : {}),
        },
      });
      existingById.set(d.id, { id: d.id });
      if (cleanEmail) existingEmails.add(cleanEmail);
    }
    migratedDoctorPinsOnce = true;
  })().finally(() => {
    doctorSeedPromise = null;
  });
  return doctorSeedPromise;
}

export const listDoctors = async (req, res) => {
  try {
    await ensureInitialDoctorsSeeded();
    const { activeOnly } = req.query;
    const doctors = await prisma.doctor.findMany({
      where: activeOnly === 'true' ? { isActive: true, status: 'active' } : {},
      orderBy: { createdAt: 'asc' },
    });
    res.json(doctors.map(sanitizeDoctor));
  } catch (error) {
    if (isDbConnectionError(error)) {
      const { activeOnly } = req.query;
      const store = await readLocalStore();
      const list = activeOnly === 'true'
        ? store.doctors.filter(isDoctorActive)
        : store.doctors;
      return res.json(list.map(sanitizeDoctor));
    }
    console.error('Error listing doctors:', error);
    res.status(500).json({ error: 'Failed to load clinicians roster' });
  }
};

export const loginDoctor = async (req, res) => {
  const { identifier, email, doctorId, password, pin } = req.body || {};
  const lookup = String(email || identifier || doctorId || '').trim().toLowerCase();
  const secret = String(password || pin || '').trim();

  if (!lookup || !secret) {
    return res.status(400).json({ error: 'Clinician identifier/email and password or PIN are required.' });
  }

  try {
    await ensureInitialDoctorsSeeded();
    const doctors = await prisma.doctor.findMany();
    const matched = matchDoctorByIdentifier(doctors, lookup);

    if (!matched) {
      return res.status(401).json({ error: 'No clinician account found matching those credentials.' });
    }

    if (!isDoctorActive(matched)) {
      return res.status(403).json({
        error: 'Account deactivated by hospital administration.',
      });
    }

    const hasHash = Boolean(String(matched.passwordHash || '').trim());
    const hasPin = Boolean(String(matched.pin || '').trim());
    const matchesPassword = hasHash ? verifyPassword(secret, matched.passwordHash) : false;
    const matchesPin = Boolean(hasPin && safeCompareSecret(secret, matched.pin));
    const fallbackPin = getDoctorSeedPin();
    const matchesSeed =
      !hasHash && !hasPin && Boolean(fallbackPin && safeCompareSecret(secret, fallbackPin));

    if (!matchesPassword && !matchesPin && !matchesSeed) {
      return res.status(401).json({ error: 'Invalid clinician password or PIN.' });
    }

    let finalDoctor = matched;
    const now = new Date();
    try {
      finalDoctor = await prisma.doctor.update({
        where: { id: matched.id },
        data: {
          lastActiveAt: now,
          ...(matchesSeed ? { passwordHash: hashPassword(fallbackPin), pin: '' } : {}),
        },
      });
    } catch {
      finalDoctor = { ...matched, lastActiveAt: now };
    }

    const token = signSessionToken({ sub: finalDoctor.id, role: 'doctor', email: finalDoctor.email });
    return res.json({ doctor: sanitizeDoctor(finalDoctor), token });
  } catch (error) {
    if (isDbConnectionError(error)) {
      const store = await readLocalStore();
      const matched = matchDoctorByIdentifier(store.doctors, lookup);
      if (!matched) {
        return res.status(401).json({ error: 'No clinician account found matching those credentials.' });
      }
      if (!isDoctorActive(matched)) {
        return res.status(403).json({
          error: 'Account deactivated by hospital administration.',
        });
      }
      const matchesHash = matched.passwordHash ? verifyPassword(secret, matched.passwordHash) : false;
      const matchesPin = Boolean(matched.pin && safeCompareSecret(secret, matched.pin));
      const fallbackPin = getDoctorSeedPin();
      const matchesSeed = !matched.passwordHash && !matched.pin && fallbackPin && safeCompareSecret(secret, fallbackPin);
      if (!matchesHash && !matchesPin && !matchesSeed) {
        return res.status(401).json({ error: 'Invalid clinician password or PIN.' });
      }
      const nowIso = new Date().toISOString();
      const updated = await mutateLocalStore((db) => {
        const idx = db.doctors.findIndex((d) => d.id === matched.id);
        if (idx >= 0) {
          db.doctors[idx] = {
            ...db.doctors[idx],
            lastActiveAt: nowIso,
            ...(matchesSeed ? { passwordHash: hashPassword(fallbackPin), pin: '' } : {}),
          };
          return db.doctors[idx];
        }
        return { ...matched, lastActiveAt: nowIso };
      });
      const token = signSessionToken({ sub: updated.id, role: 'doctor', email: updated.email });
      return res.json({ doctor: sanitizeDoctor(updated), token });
    }
    console.error('Error authenticating doctor:', error);
    res.status(500).json({ error: 'Authentication failed' });
  }
};

export const getDoctorProfile = async (req, res) => {
  try {
    let profile = await prisma.doctorProfile.findFirst();
    if (!profile) {
      profile = await prisma.doctorProfile.create({
        data: {
          id: 'doc-1',
          name: 'Dr. Alex Mercer, PT, DPT',
          title: 'Chief Physical Therapist & Clinic Director',
          avatar: 'https://images.unsplash.com/photo-1622253692010-333f2da6031d?ixlib=rb-4.0.3&auto=format&fit=crop&w=400&q=80',
          clinic: 'VirtuHeal Orthopedic & Sports Rehabilitation',
          email: 'alex.mercer@virtuheal.clinic',
          phone: '+1 (555) 349-8821',
          license: 'PT-CA-889421',
          specialties: 'Upper-Body Biomechanics, Shoulder Rehabilitation, Post-Surgical Elbow Mobility',
          workingHours: 'Monday - Friday: 08:00 AM - 05:30 PM',
          bio: 'Board-certified clinical specialist in upper-body orthopedic telerehabilitation.',
        },
      });
    }
    res.json(profile);
  } catch (error) {
    console.error('Error fetching doctor profile:', error);
    res.status(500).json({ error: 'Failed to fetch doctor profile' });
  }
};

export const updateDoctorProfile = async (req, res) => {
  try {
    let profile = await prisma.doctorProfile.findFirst();
    const data = req.body;

    if (!profile) {
      profile = await prisma.doctorProfile.create({
        data: {
          id: 'doc-1',
          ...data,
        },
      });
    } else {
      profile = await prisma.doctorProfile.update({
        where: { id: profile.id },
        data,
      });
    }

    res.json(profile);
  } catch (error) {
    console.error('Error updating doctor profile:', error);
    res.status(500).json({ error: 'Failed to update doctor profile' });
  }
};

/**
 * Resolve a clinician by doctorId, doctorName, or a patient's assigned clinician and stamp lastActiveAt = now.
 */
export async function touchDoctorActivity({ doctorId = null, doctorName = null, patientId = null, io = null } = {}) {
  const now = new Date();
  try {
    let targetDoctor = null;

    if (doctorId) {
      targetDoctor = await prisma.doctor.findUnique({ where: { id: String(doctorId).trim() } });
    }

    if (!targetDoctor && patientId) {
      const patient = await prisma.patient.findUnique({
        where: { id: String(patientId).trim() },
        select: { doctorId: true, assignedDoctorId: true, assignedDoctor: true },
      });
      const resolvedDocId = patient?.doctorId || patient?.assignedDoctorId;
      if (resolvedDocId) {
        targetDoctor = await prisma.doctor.findUnique({ where: { id: resolvedDocId } });
      }
      if (!targetDoctor && patient?.assignedDoctor) {
        const allDoctors = await prisma.doctor.findMany();
        targetDoctor = matchDoctorByIdentifier(allDoctors, patient.assignedDoctor);
      }
    }

    if (!targetDoctor && doctorName) {
      const allDoctors = await prisma.doctor.findMany();
      targetDoctor = matchDoctorByIdentifier(allDoctors, doctorName);
    }

    if (!targetDoctor) return null;

    const updated = await prisma.doctor.update({
      where: { id: targetDoctor.id },
      data: { lastActiveAt: now },
    });
    const safe = sanitizeDoctor(updated);
    if (io) io.emit('doctor_updated', safe);
    return safe;
  } catch (error) {
    if (isDbConnectionError(error)) {
      const nowIso = now.toISOString();
      const safe = await mutateLocalStore((db) => {
        let targetIdx = doctorId
          ? db.doctors.findIndex((d) => d.id === String(doctorId).trim())
          : -1;
        if (targetIdx === -1 && patientId) {
          const patient = db.patients.find((p) => p.id === String(patientId).trim());
          const resolvedDocId = patient?.doctorId || patient?.assignedDoctorId;
          if (resolvedDocId) {
            targetIdx = db.doctors.findIndex((d) => d.id === resolvedDocId);
          }
          if (targetIdx === -1 && patient?.assignedDoctor) {
            const matched = matchDoctorByIdentifier(db.doctors, patient.assignedDoctor);
            if (matched) targetIdx = db.doctors.findIndex((d) => d.id === matched.id);
          }
        }
        if (targetIdx === -1 && doctorName) {
          const matched = matchDoctorByIdentifier(db.doctors, doctorName);
          if (matched) targetIdx = db.doctors.findIndex((d) => d.id === matched.id);
        }
        if (targetIdx === -1) return null;
        db.doctors[targetIdx] = { ...db.doctors[targetIdx], lastActiveAt: nowIso };
        return sanitizeDoctor(db.doctors[targetIdx]);
      }).catch(() => null);
      if (safe && io) io.emit('doctor_updated', safe);
      return safe;
    }
    return null;
  }
}
