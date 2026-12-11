import prisma from '../prisma.js';
import { hashPassword, verifyPassword } from '../utils/password.js';
import {
  isDbConnectionError,
  getDoctorSeedPin,
  safeCompareSecret,
} from '../utils/dbFallback.js';
import { readLocalStore } from '../utils/localStore.js';

export const INITIAL_HOSPITAL_DOCTORS = [
  {
    id: 'doc_1',
    name: 'Dr. Alex Vance, PT, DPT, PhD',
    shortName: 'Dr. Alex Vance',
    email: 'dr.vance@virtuheal.med',
    role: 'doctor',
    specialization: 'Orthopedic Biomechanics & Post-Surgical Rehab',
    license: 'NY-PT-049821',
    title: 'Chief of Physical Rehabilitation & Orthopedic Biomechanics',
    department: 'Department of Sports Medicine & Restorative Kinetics',
    clinic: 'VirtuHeal Center for Advanced Human Performance',
    avatar: 'https://images.unsplash.com/photo-1622253692010-333f2da6031d?ixlib=rb-4.0.3&auto=format&fit=crop&w=600&q=80',
    status: 'active',
  },
  {
    id: 'doc_2',
    name: 'Dr. Sarah Lin, MD',
    shortName: 'Dr. Sarah Lin',
    email: 'dr.lin@metropolitanortho.med',
    role: 'doctor',
    specialization: 'Orthopedic Surgery & Sports Medicine',
    license: 'MA-MD-088192',
    title: 'Orthopedic Surgeon & Sports Medicine Director',
    department: 'Department of Orthopedic Surgery & Joint Preservation',
    clinic: 'Metropolitan Orthopedic Institute',
    avatar: 'https://images.unsplash.com/photo-1594824813511-6677f547c87c?auto=format&fit=crop&w=800&q=80',
    status: 'active',
  },
  {
    id: 'doc_3',
    name: 'Dr. David Miller, PT, OCS',
    shortName: 'Dr. David Miller',
    email: 'dr.miller@spinejointpt.com',
    role: 'doctor',
    specialization: 'Upper Extremity & Neuromuscular Rehabilitation',
    license: 'IL-PT-031940',
    title: 'Senior Clinical Physical Therapist',
    department: 'Upper Extremity & Neuromuscular Care',
    clinic: 'Spine & Joint Physical Therapy Group',
    avatar: 'https://images.unsplash.com/photo-1537368910025-700350fe46c7?ixlib=rb-4.0.3&auto=format&fit=crop&w=600&q=80',
    status: 'active',
  },
];

export function sanitizeDoctor(doc) {
  if (!doc) return null;
  const { passwordHash: _ignoredHash, pin: _ignoredPin, ...safe } = doc;
  return {
    ...safe,
    status: doc.status === 'suspended' ? 'suspended' : 'active',
    shortName: doc.shortName || (doc.name ? doc.name.split(',')[0].trim() : ''),
    specialties: doc.specialization ? [doc.specialization] : [],
    logs: Array.isArray(doc.logs) ? doc.logs : [],
  };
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
      select: { id: true, email: true, pin: true, passwordHash: true },
    });
    const existingById = new Map(existing.map((d) => [d.id, d]));
    const existingEmails = new Set(existing.map((d) => (d.email || '').toLowerCase()));

    const seedSecret = getDoctorSeedPin();
    for (const d of INITIAL_HOSPITAL_DOCTORS) {
      const cleanEmail = (d.email || '').toLowerCase();
      const found = existingById.get(d.id);
      if (found) {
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
      where: activeOnly === 'true' ? { status: 'active' } : {},
      orderBy: { createdAt: 'asc' },
    });
    res.json(doctors.map(sanitizeDoctor));
  } catch (error) {
    if (isDbConnectionError(error)) {
      const { activeOnly } = req.query;
      const store = await readLocalStore();
      const list = activeOnly === 'true'
        ? store.doctors.filter((d) => d.status !== 'suspended')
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

    if (matched.status === 'suspended') {
      return res.status(403).json({
        error: 'This clinician account has been suspended by Hospital Administration and cannot access /doctor.',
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

    if (matchesSeed) {
      try {
        await prisma.doctor.update({
          where: { id: matched.id },
          data: { passwordHash: hashPassword(fallbackPin), pin: '' },
        });
      } catch {
        // Non-fatal backfill
      }
    }

    return res.json({ doctor: sanitizeDoctor(matched) });
  } catch (error) {
    if (isDbConnectionError(error)) {
      const store = await readLocalStore();
      const matched = matchDoctorByIdentifier(store.doctors, lookup);
      if (!matched) {
        return res.status(401).json({ error: 'No clinician account found matching those credentials.' });
      }
      if (matched.status === 'suspended') {
        return res.status(403).json({
          error: 'This clinician account has been suspended by Hospital Administration and cannot access /doctor.',
        });
      }
      const matchesHash = matched.passwordHash ? verifyPassword(secret, matched.passwordHash) : false;
      const matchesPin = Boolean(matched.pin && safeCompareSecret(secret, matched.pin));
      const fallbackPin = getDoctorSeedPin();
      const matchesSeed = !matched.passwordHash && !matched.pin && fallbackPin && safeCompareSecret(secret, fallbackPin);
      if (!matchesHash && !matchesPin && !matchesSeed) {
        return res.status(401).json({ error: 'Invalid clinician password or PIN.' });
      }
      return res.json({ doctor: sanitizeDoctor(matched) });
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
