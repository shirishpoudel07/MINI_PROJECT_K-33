import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import prisma from '../prisma.js';
import { hashPassword } from '../utils/password.js';
import {
  ensureInitialDoctorsSeeded,
  sanitizeDoctor,
  matchDoctorForPatient,
} from './doctorController.js';
import {
  PROTECTED_DEFAULT_EXERCISE_IDS,
  VERIFIED_TRACKER_PROFILES,
  VERIFIED_TRACKER_PROFILE_SET,
  canonicalizeTrackerProfile,
  ensureInitialVideoLibrarySeeded,
  formatLibraryVideo,
  isGymOrLegacyMedia,
  markSeededVideoDeleted,
  parseVideoMetaDescription,
  serializeVideoMetaDescription,
  sortLibraryTwoTier,
  VERIFIED_VIDEO_CATALOG,
} from './videoController.js';
import {
  formatPatientRecord,
  computeBackendAnalytics,
  formatLogRecord,
  ensureInitialPatientsSeeded,
  markSeededPatientDeleted,
  buildDoctorWelcomeMessage,
} from './patientController.js';
import { cancelPatientAutoReplyTimer } from './messageController.js';
import { isDbConnectionError } from '../utils/dbFallback.js';
import { readLocalStore, mutateLocalStore } from '../utils/localStore.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const UPLOADS_DIR = path.resolve(__dirname, '../../uploads');

function getAdminPasscode() {
  return String(process.env.HOSPITAL_ADMIN_PASSCODE || '').trim();
}

export function requireAdminPasscode(req, res, next) {
  const expected = getAdminPasscode();
  if (!expected) {
    return res.status(503).json({ error: 'Hospital Admin authentication is not configured on the server.' });
  }
  const provided = String(req.headers['x-admin-passcode'] || '').trim();
  if (!provided || provided !== expected) {
    return res.status(401).json({ error: 'Unauthorized: Valid Hospital Admin passcode is required.' });
  }
  next();
}

export const verifyPasscode = async (req, res) => {
  const expected = getAdminPasscode();
  if (!expected) {
    return res.status(503).json({ error: 'Hospital Admin authentication is not configured on the server.' });
  }
  const provided = String(req.body?.passcode || '').trim();
  if (!provided || provided !== expected) {
    return res.status(401).json({ error: 'Invalid Hospital Admin passcode.' });
  }
  return res.json({ unlocked: true });
};

function countPatientsForDoctor(patients, doc, allDoctors = []) {
  const docId = (doc.id || '').toLowerCase();
  return patients.filter((p) => {
    if (p.isActive === false || p.status === 'deactivated') return false;
    const matched = matchDoctorForPatient(p, allDoctors.length > 0 ? allDoctors : [doc]);
    return matched ? (matched.id || '').toLowerCase() === docId : false;
  }).length;
}

function buildAdminOverviewPayload(doctors = [], patients = [], videos = [], notifications = []) {
  const recentCutoffMs = Date.now() - 48 * 60 * 60 * 1000;

  const formattedDoctors = doctors.map((doc) => {
    const docId = (doc.id || '').toLowerCase();
    const docPatients = patients.filter((p) => {
      const matched = matchDoctorForPatient(p, doctors.length > 0 ? doctors : [doc]);
      return matched ? (matched.id || '').toLowerCase() === docId : false;
    });
    const activeDocPatients = docPatients.filter(
      (p) => p.isActive !== false && p.status !== 'deactivated'
    );
    const totalExercisesAllocated = docPatients.reduce(
      (sum, p) => sum + ((p.activeVideos || []).filter((v) => v.status !== 'inactive').length),
      0
    );

    const docPatientIds = new Set(docPatients.map((p) => p.id));
    const lastActiveMs = doc.lastActiveAt ? new Date(doc.lastActiveAt).getTime() : 0;

    const unreadPainNotifs = notifications.filter(
      (n) => n && n.isUnread && n.type === 'pain' && docPatientIds.has(n.patientId)
    ).length;

    const recentUnreviewedPainLogs = docPatients.reduce((count, p) => {
      const logs = Array.isArray(p.painLogs) ? p.painLogs : [];
      return (
        count +
        logs.filter((l) => {
          const ts = l?.createdAt ? new Date(l.createdAt).getTime() : 0;
          return ts >= recentCutoffMs && ts > lastActiveMs;
        }).length
      );
    }, 0);

    const unreviewedPainLogsCount = Math.max(unreadPainNotifs, recentUnreviewedPainLogs);

    return {
      ...sanitizeDoctor(doc),
      assignedPatientCount: activeDocPatients.length,
      totalExercisesAllocated,
      unreviewedPainLogsCount,
      pendingPainAlertsCount: unreviewedPainLogsCount,
    };
  });

  const formattedPatients = patients.map((p) => {
    const base = formatPatientRecord(p);
    const matchedDoc = matchDoctorForPatient(base, doctors);
    const logs = (p.exerciseLogs || []).map(formatLogRecord);
    const analytics = computeBackendAnalytics(logs);
    const sortedPain = [...(p.painLogs || [])].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
    const latestPainLogAt = sortedPain[0]?.createdAt
      ? new Date(sortedPain[0].createdAt).toISOString()
      : null;
    const resolvedDocId = base.doctorId || base.assignedDoctorId || matchedDoc?.id || null;

    return {
      ...base,
      problem: base.problem || base.condition || '',
      isActive: base.isActive !== false && base.status !== 'deactivated',
      doctorId: resolvedDocId,
      assignedDoctorId: resolvedDocId,
      assignedDoctor: base.assignedDoctor || matchedDoc?.name || null,
      doctor: matchedDoc
        ? {
            id: matchedDoc.id,
            name: matchedDoc.name,
            specialty: matchedDoc.specialty || matchedDoc.specialization || 'General Upper-Body',
          }
        : null,
      sessionsCompleted: logs.length,
      latestPainLogAt,
      analytics,
    };
  });

  const formattedVideos = sortLibraryTwoTier(videos.map(formatLibraryVideo));

  const activeDoctorsCount = formattedDoctors.filter(
    (d) => d.isActive !== false && d.status !== 'suspended'
  ).length;
  const unassignedPatientsCount = formattedPatients.filter(
    (p) => !p.assignedDoctorId && !(p.assignedDoctor || '').trim()
  ).length;
  const activeLibraryVideosCount = formattedVideos.filter((v) => v.isActive !== false).length;

  return {
    kpis: {
      totalDoctors: formattedDoctors.length,
      activeDoctors: activeDoctorsCount,
      totalPatients: formattedPatients.length,
      unassignedPatients: unassignedPatientsCount,
      activeLibraryVideos: activeLibraryVideosCount,
    },
    doctors: formattedDoctors,
    patients: formattedPatients,
    videos: formattedVideos,
  };
}

export const getAdminOverview = async (_req, res) => {
  try {
    await ensureInitialDoctorsSeeded();
    await ensureInitialVideoLibrarySeeded();
    await ensureInitialPatientsSeeded();

    const [doctors, patients, videos, notifications] = await Promise.all([
      prisma.doctor.findMany({ orderBy: { createdAt: 'asc' } }),
      prisma.patient.findMany({
        include: {
          activeVideos: { include: { video: true }, orderBy: { createdAt: 'desc' } },
          messages: { orderBy: { createdAt: 'asc' } },
          exerciseLogs: { include: { assignment: true }, orderBy: { completedAt: 'desc' } },
          painLogs: { orderBy: { createdAt: 'desc' } },
        },
        orderBy: { createdAt: 'asc' },
      }),
      prisma.exerciseVideo.findMany({
        where: { trackerProfile: { in: VERIFIED_TRACKER_PROFILES } },
        orderBy: { createdAt: 'asc' },
      }),
      prisma.notification.findMany({
        where: { isUnread: true, type: 'pain' },
      }),
    ]);

    res.json(buildAdminOverviewPayload(doctors, patients, videos, notifications));
  } catch (error) {
    if (isDbConnectionError(error)) {
      const store = await readLocalStore();
      return res.json(
        buildAdminOverviewPayload(
          store.doctors || [],
          store.patients || [],
          store.videos || [],
          store.notifications || []
        )
      );
    }
    console.error('Error fetching admin overview:', error);
    res.status(500).json({ error: 'Failed to load Hospital Admin data.' });
  }
};

// ============================================================================
// TAB 1: DOCTORS (Create, Edit Details, Suspend / Activate)
// ============================================================================

export const createAdminDoctor = async (req, res) => {
  try {
    await ensureInitialDoctorsSeeded();
    const {
      name,
      email,
      password,
      specialization,
      license,
      pin = '',
      clinic = 'VirtuHeal Clinical Center',
    } = req.body;

    const secret = String(password || pin || '').trim();
    if (!name?.trim() || !email?.trim() || !secret || !specialization?.trim() || !license?.trim()) {
      return res.status(400).json({
        error: 'Full Name, Email, Temporary Password, Specialization, and Medical License ID are required.',
      });
    }

    const cleanEmail = String(email).trim().toLowerCase();
    const existing = await prisma.doctor.findUnique({ where: { email: cleanEmail } });
    if (existing) {
      return res.status(409).json({ error: `A clinician with email "${cleanEmail}" already exists.` });
    }

    const cleanName = String(name).trim();
    const rawShort = cleanName.split(',')[0].trim();
    const shortName = rawShort.toLowerCase().startsWith('dr.') ? rawShort : `Dr. ${rawShort}`;

    const doctor = await prisma.doctor.create({
      data: {
        id: `doc_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        name: cleanName,
        shortName,
        email: cleanEmail,
        passwordHash: hashPassword(secret),
        pin: '',
        role: 'doctor',
        specialization: String(specialization).trim(),
        specialty: String(specialization).trim(),
        license: String(license).trim(),
        title: String(specialization).trim(),
        clinic: String(clinic || 'VirtuHeal Clinical Center').trim(),
        status: 'active',
        isActive: true,
        lastActiveAt: null,
      },
    });

    const safe = { ...sanitizeDoctor(doctor), assignedPatientCount: 0 };
    const io = req.app.get('io');
    if (io) io.emit('doctor_updated', safe);

    res.status(201).json(safe);
  } catch (error) {
    if (isDbConnectionError(error)) {
      const { name, email, password, specialization, license, pin = '', clinic = 'VirtuHeal Clinical Center' } = req.body;
      const secret = String(password || pin || '').trim();
      if (!name?.trim() || !email?.trim() || !secret || !specialization?.trim() || !license?.trim()) {
        return res.status(400).json({
          error: 'Full Name, Email, Temporary Password, Specialization, and Medical License ID are required.',
        });
      }
      const cleanEmail = String(email).trim().toLowerCase();
      const cleanName = String(name).trim();
      const rawShort = cleanName.split(',')[0].trim();
      const shortName = rawShort.toLowerCase().startsWith('dr.') ? rawShort : `Dr. ${rawShort}`;
      try {
        const safe = await mutateLocalStore((db) => {
          if (db.doctors.some((d) => (d.email || '').toLowerCase() === cleanEmail)) {
            const dup = new Error(`A clinician with email "${cleanEmail}" already exists.`);
            dup.status = 409;
            throw dup;
          }
          const created = {
            id: `doc_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
            name: cleanName,
            shortName,
            email: cleanEmail,
            passwordHash: hashPassword(secret),
            pin: '',
            role: 'doctor',
            specialization: String(specialization).trim(),
            specialty: String(specialization).trim(),
            license: String(license).trim(),
            title: String(specialization).trim(),
            clinic: String(clinic || 'VirtuHeal Clinical Center').trim(),
            status: 'active',
            isActive: true,
            lastActiveAt: null,
            createdAt: new Date().toISOString(),
          };
          db.doctors.push(created);
          return { ...sanitizeDoctor(created), assignedPatientCount: 0 };
        });
        const io = req.app.get('io');
        if (io) io.emit('doctor_updated', safe);
        return res.status(201).json(safe);
      } catch (localErr) {
        if (localErr.status === 409) return res.status(409).json({ error: localErr.message });
      }
    }
    console.error('Error creating doctor:', error);
    res.status(500).json({ error: 'Failed to onboard clinician.' });
  }
};

export const updateAdminDoctor = async (req, res) => {
  try {
    const { id } = req.params;
    const { name, email, specialization, license, status, password, pin, clinic } = req.body;

    const existing = await prisma.doctor.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ error: 'Doctor not found.' });
    }

    const cleanEmail = email !== undefined ? String(email).trim().toLowerCase() : existing.email;
    if (cleanEmail !== existing.email) {
      const collision = await prisma.doctor.findUnique({ where: { email: cleanEmail } });
      if (collision) {
        return res.status(409).json({ error: `Email "${cleanEmail}" is already assigned to another doctor.` });
      }
    }

    const nextName = name !== undefined ? String(name).trim() : existing.name;
    const rawShort = nextName.split(',')[0].trim();
    const shortName = rawShort.toLowerCase().startsWith('dr.') ? rawShort : `Dr. ${rawShort}`;
    const nextStatus = status !== undefined ? (status === 'suspended' ? 'suspended' : 'active') : existing.status;
    const secret = String(password || pin || '').trim();

    const updated = await prisma.doctor.update({
      where: { id },
      data: {
        name: nextName,
        shortName,
        email: cleanEmail,
        ...(specialization !== undefined && {
          specialization: String(specialization).trim(),
          specialty: String(specialization).trim(),
          title: String(specialization).trim(),
        }),
        ...(license !== undefined && { license: String(license).trim() }),
        ...(clinic !== undefined && { clinic: String(clinic).trim() }),
        ...(secret ? { passwordHash: hashPassword(secret), pin: '' } : {}),
        status: nextStatus,
        isActive: nextStatus === 'active',
      },
    });

    // Update assignedDoctor name string on linked patients if doctor's name changed
    if (nextName !== existing.name) {
      await prisma.patient.updateMany({
        where: { assignedDoctorId: id },
        data: { assignedDoctor: nextName },
      });
    }

    const [allDocs, patients] = await Promise.all([
      prisma.doctor.findMany(),
      prisma.patient.findMany(),
    ]);
    const safe = {
      ...sanitizeDoctor(updated),
      assignedPatientCount: countPatientsForDoctor(patients, updated, allDocs),
    };

    const io = req.app.get('io');
    if (io) io.emit('doctor_updated', safe);

    res.json(safe);
  } catch (error) {
    if (isDbConnectionError(error)) {
      const { id } = req.params;
      const { name, email, specialization, license, status, password, pin, clinic } = req.body;
      try {
        const safe = await mutateLocalStore((db) => {
          const idx = db.doctors.findIndex((d) => d.id === id);
          if (idx === -1) {
            const nf = new Error('Doctor not found.');
            nf.status = 404;
            throw nf;
          }
          const existing = db.doctors[idx];
          const cleanEmail = email !== undefined ? String(email).trim().toLowerCase() : existing.email;
          if (cleanEmail !== existing.email && db.doctors.some((d) => d.id !== id && (d.email || '').toLowerCase() === cleanEmail)) {
            const dup = new Error(`Email "${cleanEmail}" is already assigned to another doctor.`);
            dup.status = 409;
            throw dup;
          }
          const nextName = name !== undefined ? String(name).trim() : existing.name;
          const rawShort = nextName.split(',')[0].trim();
          const shortName = rawShort.toLowerCase().startsWith('dr.') ? rawShort : `Dr. ${rawShort}`;
          const nextStatus = status !== undefined ? (status === 'suspended' ? 'suspended' : 'active') : existing.status;
          const secret = String(password || pin || '').trim();
          const updated = {
            ...existing,
            name: nextName,
            shortName,
            email: cleanEmail,
            ...(specialization !== undefined && { specialization: String(specialization).trim(), specialty: String(specialization).trim(), title: String(specialization).trim() }),
            ...(license !== undefined && { license: String(license).trim() }),
            ...(clinic !== undefined && { clinic: String(clinic).trim() }),
            ...(secret ? { passwordHash: hashPassword(secret), pin: '' } : {}),
            status: nextStatus,
            isActive: nextStatus === 'active',
          };
          db.doctors[idx] = updated;
          if (nextName !== existing.name) {
            db.patients = db.patients.map((p) => (p.assignedDoctorId === id ? { ...p, assignedDoctor: nextName } : p));
          }
          return {
            ...sanitizeDoctor(updated),
            assignedPatientCount: countPatientsForDoctor(db.patients, updated, db.doctors),
          };
        });
        const io = req.app.get('io');
        if (io) io.emit('doctor_updated', safe);
        return res.json(safe);
      } catch (localErr) {
        if (localErr.status) return res.status(localErr.status).json({ error: localErr.message });
      }
    }
    console.error('Error updating doctor:', error);
    res.status(500).json({ error: 'Failed to update clinician.' });
  }
};

export const toggleAdminDoctorStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const existing = await prisma.doctor.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ error: 'Doctor not found.' });
    }

    const currentActive = existing.isActive !== false && existing.status !== 'suspended';
    let nextActive = !currentActive;
    if (typeof req.body?.isActive === 'boolean') {
      nextActive = req.body.isActive;
    } else if (req.body?.status !== undefined) {
      nextActive = req.body.status !== 'suspended' && req.body.status !== 'deactivated';
    }
    const nextStatus = nextActive ? 'active' : 'suspended';

    const updated = await prisma.doctor.update({
      where: { id },
      data: { isActive: nextActive, status: nextStatus },
    });

    const [allDocs, patients] = await Promise.all([
      prisma.doctor.findMany(),
      prisma.patient.findMany(),
    ]);
    const safe = {
      ...sanitizeDoctor(updated),
      assignedPatientCount: countPatientsForDoctor(patients, updated, allDocs),
    };

    const io = req.app.get('io');
    if (io) io.emit('doctor_updated', safe);
    return res.json(safe);
  } catch (error) {
    if (isDbConnectionError(error)) {
      const { id } = req.params;
      try {
        const safe = await mutateLocalStore((db) => {
          const idx = db.doctors.findIndex((d) => d.id === id);
          if (idx === -1) {
            const nf = new Error('Doctor not found.');
            nf.status = 404;
            throw nf;
          }
          const existing = db.doctors[idx];
          const currentActive = existing.isActive !== false && existing.status !== 'suspended';
          let nextActive = !currentActive;
          if (typeof req.body?.isActive === 'boolean') {
            nextActive = req.body.isActive;
          } else if (req.body?.status !== undefined) {
            nextActive = req.body.status !== 'suspended' && req.body.status !== 'deactivated';
          }
          const nextStatus = nextActive ? 'active' : 'suspended';
          db.doctors[idx] = { ...existing, isActive: nextActive, status: nextStatus };
          return {
            ...sanitizeDoctor(db.doctors[idx]),
            assignedPatientCount: countPatientsForDoctor(db.patients, db.doctors[idx], db.doctors),
          };
        });
        const io = req.app.get('io');
        if (io) io.emit('doctor_updated', safe);
        return res.json(safe);
      } catch (localErr) {
        if (localErr.status) return res.status(localErr.status).json({ error: localErr.message });
      }
    }
    console.error('Error toggling doctor status:', error);
    return res.status(500).json({ error: 'Failed to update doctor status.' });
  }
};

// ============================================================================
// TAB 2: PATIENTS & DIRECT EXERCISE ALLOTMENT
// ============================================================================

export const createAdminPatient = async (req, res) => {
  try {
    const {
      name,
      email,
      password,
      diagnosis,
      condition,
      assignedDoctorId = null,
      pin = '',
    } = req.body;

    const diagNote = String(diagnosis || condition || '').trim();
    const secret = String(password || pin || '').trim();
    if (!name?.trim() || !email?.trim() || !secret || !diagNote) {
      return res.status(400).json({
        error: 'Full Name, Email, Temporary Password, and Diagnosis note are required.',
      });
    }

    const cleanEmail = String(email).trim().toLowerCase();
    const existing = await prisma.patient.findUnique({ where: { email: cleanEmail } });
    if (existing) {
      return res.status(409).json({ error: `A patient with email "${cleanEmail}" already exists.` });
    }

    let resolvedDoctorName = null;
    let resolvedDoctorId = null;
    let resolvedDoctorObj = null;
    if (assignedDoctorId && String(assignedDoctorId).trim()) {
      const doc = await prisma.doctor.findUnique({ where: { id: String(assignedDoctorId).trim() } });
      if (!doc) {
        return res.status(404).json({ error: 'Selected doctor does not exist.' });
      }
      if (doc.status === 'suspended') {
        return res.status(400).json({ error: 'Cannot assign a patient to a suspended clinician.' });
      }
      resolvedDoctorId = doc.id;
      resolvedDoctorName = doc.name;
      resolvedDoctorObj = doc;
    }

    const patientId = `p${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
    const welcomeMsg = resolvedDoctorObj
      ? buildDoctorWelcomeMessage(patientId, String(name).trim(), diagNote, resolvedDoctorObj)
      : null;

    const patient = await prisma.patient.create({
      data: {
        id: patientId,
        name: String(name).trim(),
        email: cleanEmail,
        passwordHash: hashPassword(secret),
        pin: '',
        problem: diagNote,
        condition: diagNote,
        doctorId: resolvedDoctorId,
        assignedDoctorId: resolvedDoctorId,
        assignedDoctor: resolvedDoctorName,
        status: 'active',
        isActive: true,
        adherenceScore: 0,
        consistencyStreak: 0,
        ...(welcomeMsg
          ? {
              messages: {
                create: {
                  id: welcomeMsg.id,
                  sender: welcomeMsg.sender,
                  sender_id: welcomeMsg.sender_id,
                  receiver_id: welcomeMsg.receiver_id,
                  text: welcomeMsg.text,
                  message_text: welcomeMsg.message_text,
                  timestamp: welcomeMsg.timestamp,
                },
              },
            }
          : {}),
      },
      include: {
        activeVideos: { include: { video: true } },
        messages: true,
        exerciseLogs: { include: { assignment: true } },
        painLogs: true,
      },
    });

    const formatted = {
      ...formatPatientRecord(patient),
      sessionsCompleted: 0,
      analytics: computeBackendAnalytics([]),
    };

    const io = req.app.get('io');
    if (io) io.emit('patient_created', formatted);

    res.status(201).json(formatted);
  } catch (error) {
    if (isDbConnectionError(error)) {
      const { name, email, password, diagnosis, condition, assignedDoctorId = null, pin = '' } = req.body;
      const diagNote = String(diagnosis || condition || '').trim();
      const secret = String(password || pin || '').trim();
      if (!name?.trim() || !email?.trim() || !secret || !diagNote) {
        return res.status(400).json({
          error: 'Full Name, Email, Temporary Password, and Diagnosis note are required.',
        });
      }
      const cleanEmail = String(email).trim().toLowerCase();
      try {
        const formatted = await mutateLocalStore((db) => {
          if (db.patients.some((p) => (p.email || '').toLowerCase() === cleanEmail)) {
            const dup = new Error(`A patient with email "${cleanEmail}" already exists.`);
            dup.status = 409;
            throw dup;
          }
          let resolvedDoctorName = null;
          let resolvedDoctorId = null;
          let resolvedDoctorObj = null;
          if (assignedDoctorId && String(assignedDoctorId).trim()) {
            const doc = db.doctors.find((d) => d.id === String(assignedDoctorId).trim());
            if (!doc) {
              const nf = new Error('Selected doctor does not exist.');
              nf.status = 404;
              throw nf;
            }
            if (doc.status === 'suspended') {
              const bad = new Error('Cannot assign a patient to a suspended clinician.');
              bad.status = 400;
              throw bad;
            }
            resolvedDoctorId = doc.id;
            resolvedDoctorName = doc.name;
            resolvedDoctorObj = doc;
          }
          const patientId = `p${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
          const welcomeMsg = resolvedDoctorObj
            ? buildDoctorWelcomeMessage(patientId, String(name).trim(), diagNote, resolvedDoctorObj)
            : null;
          const created = {
            id: patientId,
            name: String(name).trim(),
            email: cleanEmail,
            passwordHash: hashPassword(secret),
            pin: '',
            problem: diagNote,
            condition: diagNote,
            doctorId: resolvedDoctorId,
            assignedDoctorId: resolvedDoctorId,
            assignedDoctor: resolvedDoctorName,
            status: 'active',
            isActive: true,
            adherenceScore: 0,
            consistencyStreak: 0,
            activeVideos: [],
            messages: welcomeMsg ? [welcomeMsg] : [],
            exerciseLogs: [],
            painLogs: [],
            createdAt: new Date().toISOString(),
          };
          db.patients.push(created);
          return {
            ...formatPatientRecord(created),
            sessionsCompleted: 0,
            analytics: computeBackendAnalytics([]),
          };
        });
        const io = req.app.get('io');
        if (io) io.emit('patient_created', formatted);
        return res.status(201).json(formatted);
      } catch (localErr) {
        if (localErr.status) return res.status(localErr.status).json({ error: localErr.message });
      }
    }
    console.error('Error registering admin patient:', error);
    res.status(500).json({ error: 'Failed to register patient.' });
  }
};

export const updateAdminPatient = async (req, res) => {
  try {
    const { id } = req.params;
    const { name, email, condition, assignedDoctorId, status, password, pin } = req.body;

    const existing = await prisma.patient.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ error: 'Patient not found.' });
    }

    const updateData = {};

    if (name !== undefined) updateData.name = String(name).trim();
    if (condition !== undefined) {
      updateData.condition = String(condition).trim();
      updateData.problem = String(condition).trim();
    }
    if (status !== undefined) {
      updateData.status = status === 'deactivated' ? 'deactivated' : 'active';
      updateData.isActive = updateData.status === 'active';
    }
    const secret = String(password || pin || '').trim();
    if (secret) {
      updateData.passwordHash = hashPassword(secret);
      updateData.pin = '';
    }

    if (email !== undefined) {
      const cleanEmail = email ? String(email).trim().toLowerCase() : null;
      if (cleanEmail && cleanEmail !== existing.email) {
        const collision = await prisma.patient.findUnique({ where: { email: cleanEmail } });
        if (collision) {
          return res.status(409).json({ error: `Email "${cleanEmail}" is already registered.` });
        }
      }
      updateData.email = cleanEmail;
    }

    if (assignedDoctorId !== undefined) {
      if (!assignedDoctorId || String(assignedDoctorId).trim() === '') {
        updateData.assignedDoctorId = null;
        updateData.doctorId = null;
        updateData.assignedDoctor = null;
      } else {
        const doc = await prisma.doctor.findUnique({ where: { id: String(assignedDoctorId).trim() } });
        if (!doc) {
          return res.status(404).json({ error: 'Target clinician not found.' });
        }
        if (doc.status === 'suspended' || doc.isActive === false) {
          return res.status(400).json({ error: 'Cannot assign patient to a suspended clinician.' });
        }
        updateData.assignedDoctorId = doc.id;
        updateData.doctorId = doc.id;
        updateData.assignedDoctor = doc.name;
      }
    }

    // Update patient without touching historical ExerciseLogs
    const updated = await prisma.patient.update({
      where: { id },
      data: updateData,
      include: {
        activeVideos: { include: { video: true }, orderBy: { createdAt: 'desc' } },
        messages: { orderBy: { createdAt: 'asc' } },
        exerciseLogs: { include: { assignment: true }, orderBy: { completedAt: 'desc' } },
        painLogs: { orderBy: { createdAt: 'desc' } },
      },
    });

    const formatted = {
      ...formatPatientRecord(updated),
      sessionsCompleted: updated.exerciseLogs?.length || 0,
      analytics: computeBackendAnalytics((updated.exerciseLogs || []).map(formatLogRecord)),
    };

    const io = req.app.get('io');
    if (io) io.emit('patient_updated', formatted);

    res.json(formatted);
  } catch (error) {
    if (isDbConnectionError(error)) {
      const { id } = req.params;
      const { name, email, condition, assignedDoctorId, status, password, pin } = req.body;
      try {
        const formatted = await mutateLocalStore((db) => {
          const idx = db.patients.findIndex((p) => p.id === id);
          if (idx === -1) {
            const nf = new Error('Patient not found.');
            nf.status = 404;
            throw nf;
          }
          const existing = db.patients[idx];
          const next = { ...existing };
          if (name !== undefined) next.name = String(name).trim();
          if (condition !== undefined) {
            next.condition = String(condition).trim();
            next.problem = String(condition).trim();
          }
          if (status !== undefined) {
            next.status = status === 'deactivated' ? 'deactivated' : 'active';
            next.isActive = next.status === 'active';
          }
          const secret = String(password || pin || '').trim();
          if (secret) {
            next.passwordHash = hashPassword(secret);
            next.pin = '';
          }
          if (email !== undefined) {
            const cleanEmail = email ? String(email).trim().toLowerCase() : null;
            if (cleanEmail && cleanEmail !== existing.email && db.patients.some((p) => p.id !== id && (p.email || '').toLowerCase() === cleanEmail)) {
              const dup = new Error(`Email "${cleanEmail}" is already registered.`);
              dup.status = 409;
              throw dup;
            }
            next.email = cleanEmail;
          }
          if (assignedDoctorId !== undefined) {
            if (!assignedDoctorId || String(assignedDoctorId).trim() === '') {
              next.assignedDoctorId = null;
              next.doctorId = null;
              next.assignedDoctor = null;
            } else {
              const doc = db.doctors.find((d) => d.id === String(assignedDoctorId).trim());
              if (!doc) {
                const nf = new Error('Target clinician not found.');
                nf.status = 404;
                throw nf;
              }
              if (doc.status === 'suspended' || doc.isActive === false) {
                const bad = new Error('Cannot assign patient to a suspended clinician.');
                bad.status = 400;
                throw bad;
              }
              next.assignedDoctorId = doc.id;
              next.doctorId = doc.id;
              next.assignedDoctor = doc.name;
            }
          }
          db.patients[idx] = next;
          const logs = (next.exerciseLogs || []).map(formatLogRecord);
          return {
            ...formatPatientRecord(next),
            sessionsCompleted: logs.length,
            analytics: computeBackendAnalytics(logs),
          };
        });
        const io = req.app.get('io');
        if (io) io.emit('patient_updated', formatted);
        return res.json(formatted);
      } catch (localErr) {
        if (localErr.status) return res.status(localErr.status).json({ error: localErr.message });
      }
    }
    console.error('Error updating admin patient:', error);
    res.status(500).json({ error: 'Failed to update patient.' });
  }
};

export const toggleAdminPatientStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const existing = await prisma.patient.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ error: 'Patient not found.' });
    }

    const currentActive = existing.isActive !== false && existing.status !== 'deactivated';
    let nextActive = !currentActive;
    if (typeof req.body?.isActive === 'boolean') {
      nextActive = req.body.isActive;
    } else if (req.body?.status !== undefined) {
      nextActive = req.body.status !== 'deactivated';
    }
    const nextStatus = nextActive ? 'active' : 'deactivated';

    const updated = await prisma.patient.update({
      where: { id },
      data: { isActive: nextActive, status: nextStatus },
      include: {
        activeVideos: { include: { video: true }, orderBy: { createdAt: 'desc' } },
        messages: { orderBy: { createdAt: 'asc' } },
        exerciseLogs: { include: { assignment: true }, orderBy: { completedAt: 'desc' } },
        painLogs: { orderBy: { createdAt: 'desc' } },
      },
    });

    const formatted = {
      ...formatPatientRecord(updated),
      sessionsCompleted: updated.exerciseLogs?.length || 0,
      analytics: computeBackendAnalytics((updated.exerciseLogs || []).map(formatLogRecord)),
    };
    const io = req.app.get('io');
    if (io) io.emit('patient_updated', formatted);
    return res.json(formatted);
  } catch (error) {
    if (isDbConnectionError(error)) {
      const { id } = req.params;
      try {
        const formatted = await mutateLocalStore((db) => {
          const idx = db.patients.findIndex((p) => p.id === id);
          if (idx === -1) {
            const nf = new Error('Patient not found.');
            nf.status = 404;
            throw nf;
          }
          const existing = db.patients[idx];
          const currentActive = existing.isActive !== false && existing.status !== 'deactivated';
          let nextActive = !currentActive;
          if (typeof req.body?.isActive === 'boolean') {
            nextActive = req.body.isActive;
          } else if (req.body?.status !== undefined) {
            nextActive = req.body.status !== 'deactivated';
          }
          const nextStatus = nextActive ? 'active' : 'deactivated';
          db.patients[idx] = { ...existing, isActive: nextActive, status: nextStatus };
          const logs = (db.patients[idx].exerciseLogs || []).map(formatLogRecord);
          return {
            ...formatPatientRecord(db.patients[idx]),
            sessionsCompleted: logs.length,
            analytics: computeBackendAnalytics(logs),
          };
        });
        const io = req.app.get('io');
        if (io) io.emit('patient_updated', formatted);
        return res.json(formatted);
      } catch (localErr) {
        if (localErr.status) return res.status(localErr.status).json({ error: localErr.message });
      }
    }
    console.error('Error toggling patient status:', error);
    return res.status(500).json({ error: 'Failed to update patient status.' });
  }
};

export const reassignAdminPatientDoctor = async (req, res) => {
  try {
    const { id } = req.params;
    const rawDocId = req.body?.doctorId !== undefined ? req.body.doctorId : req.body?.assignedDoctorId;
    const cleanDocId = rawDocId ? String(rawDocId).trim() : '';

    const existing = await prisma.patient.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ error: 'Patient not found.' });
    }

    let doc = null;
    if (cleanDocId) {
      doc = await prisma.doctor.findUnique({ where: { id: cleanDocId } });
      if (!doc) {
        return res.status(404).json({ error: 'Target clinician not found.' });
      }
      if (doc.isActive === false || doc.status === 'suspended') {
        return res.status(400).json({ error: 'Cannot assign patient to a deactivated or suspended clinician.' });
      }
    }

    const updated = await prisma.patient.update({
      where: { id },
      data: {
        doctorId: doc ? doc.id : null,
        assignedDoctorId: doc ? doc.id : null,
        assignedDoctor: doc ? doc.name : null,
      },
      include: {
        activeVideos: { include: { video: true }, orderBy: { createdAt: 'desc' } },
        messages: { orderBy: { createdAt: 'asc' } },
        exerciseLogs: { include: { assignment: true }, orderBy: { completedAt: 'desc' } },
        painLogs: { orderBy: { createdAt: 'desc' } },
      },
    });

    const formatted = {
      ...formatPatientRecord(updated),
      doctor: doc
        ? { id: doc.id, name: doc.name, specialty: doc.specialty || doc.specialization || '' }
        : null,
      sessionsCompleted: updated.exerciseLogs?.length || 0,
      analytics: computeBackendAnalytics((updated.exerciseLogs || []).map(formatLogRecord)),
    };
    const io = req.app.get('io');
    if (io) io.emit('patient_updated', formatted);
    return res.json(formatted);
  } catch (error) {
    if (isDbConnectionError(error)) {
      const { id } = req.params;
      const rawDocId = req.body?.doctorId !== undefined ? req.body.doctorId : req.body?.assignedDoctorId;
      const cleanDocId = rawDocId ? String(rawDocId).trim() : '';
      try {
        const formatted = await mutateLocalStore((db) => {
          const idx = db.patients.findIndex((p) => p.id === id);
          if (idx === -1) {
            const nf = new Error('Patient not found.');
            nf.status = 404;
            throw nf;
          }
          let doc = null;
          if (cleanDocId) {
            doc = db.doctors.find((d) => d.id === cleanDocId);
            if (!doc) {
              const nf = new Error('Target clinician not found.');
              nf.status = 404;
              throw nf;
            }
            if (doc.isActive === false || doc.status === 'suspended') {
              const bad = new Error('Cannot assign patient to a deactivated or suspended clinician.');
              bad.status = 400;
              throw bad;
            }
          }
          db.patients[idx] = {
            ...db.patients[idx],
            doctorId: doc ? doc.id : null,
            assignedDoctorId: doc ? doc.id : null,
            assignedDoctor: doc ? doc.name : null,
          };
          const logs = (db.patients[idx].exerciseLogs || []).map(formatLogRecord);
          return {
            ...formatPatientRecord(db.patients[idx]),
            doctor: doc
              ? { id: doc.id, name: doc.name, specialty: doc.specialty || doc.specialization || '' }
              : null,
            sessionsCompleted: logs.length,
            analytics: computeBackendAnalytics(logs),
          };
        });
        const io = req.app.get('io');
        if (io) io.emit('patient_updated', formatted);
        return res.json(formatted);
      } catch (localErr) {
        if (localErr.status) return res.status(localErr.status).json({ error: localErr.message });
      }
    }
    console.error('Error reassigning patient:', error);
    return res.status(500).json({ error: 'Failed to assign clinician.' });
  }
};

export const allotPatientExercises = async (req, res) => {
  try {
    await ensureInitialVideoLibrarySeeded();

    const { id: patientId } = req.params;
    const { exercises = [] } = req.body;

    const patient = await prisma.patient.findUnique({
      where: { id: patientId },
      include: { activeVideos: true },
    });
    if (!patient) {
      return res.status(404).json({ error: 'Patient not found.' });
    }

    // Strict deduplication by canonical videoId / trackerProfile
    const seenVideoIds = new Set();
    const dedupedInputs = [];
    for (const item of Array.isArray(exercises) ? exercises : []) {
      const rawVidId = String(item?.videoId || '').trim();
      const fallbackRef = String(
        item?.exerciseId || item?.trackingMode || item?.exerciseKey || item?.configId || item?.trackerProfile || item?.trackingPreset || item?.id || ''
      ).trim();
      const rawCandidate =
        rawVidId && !rawVidId.startsWith('assign-') && !rawVidId.startsWith('ex-cv-')
          ? rawVidId
          : fallbackRef;
      const vidId = rawCandidate.startsWith('vid_')
        ? rawCandidate
        : (canonicalizeTrackerProfile(rawCandidate) || rawCandidate);
      if (!vidId || seenVideoIds.has(vidId)) continue;
      seenVideoIds.add(vidId);
      dedupedInputs.push({
        videoId: vidId,
        sets: Math.max(1, Number(item.sets) || 3),
        reps: Math.max(1, Number(item.reps) || 10),
        notes: item.notes !== undefined ? String(item.notes).trim() : '',
      });
    }

    const libraryVideos = await prisma.exerciseVideo.findMany({
      where: { id: { in: Array.from(seenVideoIds) } },
    });
    const videoById = new Map(libraryVideos.map((v) => [v.id, v]));

    for (const item of dedupedInputs) {
      const lib = videoById.get(item.videoId);
      const resolvedProfile = lib ? canonicalizeTrackerProfile(lib.trackerProfile) : null;
      if (!lib || !resolvedProfile || !VERIFIED_TRACKER_PROFILE_SET.has(resolvedProfile)) {
        return res.status(400).json({
          error: `Exercise "${item.videoId}" must belong to the verified Video Library with a supported AI tracker profile.`,
        });
      }
    }

    const existingByVideoId = new Map();
    for (const existing of patient.activeVideos || []) {
      if (existing.videoId) existingByVideoId.set(existing.videoId, existing);
    }

    const keepAssignmentIds = new Set();
    const todayDate = new Date().toISOString().split('T')[0];
    const baseTime = Date.now();

    // Upsert kept / newly added exercises with descending createdAt timestamps to preserve exact order
    for (let idx = 0; idx < dedupedInputs.length; idx += 1) {
      const item = dedupedInputs[idx];
      const lib = videoById.get(item.videoId);
      const existing = existingByVideoId.get(item.videoId);
      const orderedCreatedAt = new Date(baseTime - idx * 1000);

      if (existing) {
        keepAssignmentIds.add(existing.id);
        await prisma.assignment.update({
          where: { id: existing.id },
          data: {
            title: lib.title,
            duration: lib.duration,
            thumbnail: lib.thumbnail,
            videoUrl: lib.videoUrl,
            sets: item.sets,
            reps: item.reps,
            notes: item.notes || lib.instructions || null,
            status: 'active',
            createdAt: orderedCreatedAt,
          },
        });
      } else {
        const newId = `assign-${baseTime}-${idx}-${Math.random().toString(36).slice(2, 5)}`;
        keepAssignmentIds.add(newId);
        await prisma.assignment.create({
          data: {
            id: newId,
            patientId,
            videoId: lib.id,
            title: lib.title,
            duration: lib.duration,
            thumbnail: lib.thumbnail,
            videoUrl: lib.videoUrl,
            sets: item.sets,
            reps: item.reps,
            notes: item.notes || lib.instructions || null,
            dateAssigned: todayDate,
            status: 'active',
            createdAt: orderedCreatedAt,
          },
        });
      }
    }

    // Remove deselected exercises without deleting completed ExerciseLogs (SetNull relation)
    const toRemove = (patient.activeVideos || []).filter((a) => !keepAssignmentIds.has(a.id));
    if (toRemove.length > 0) {
      await prisma.assignment.deleteMany({
        where: { id: { in: toRemove.map((a) => a.id) } },
      });
    }

    const refreshed = await prisma.patient.findUnique({
      where: { id: patientId },
      include: {
        activeVideos: { include: { video: true }, orderBy: { createdAt: 'desc' } },
        messages: { orderBy: { createdAt: 'asc' } },
        exerciseLogs: { include: { assignment: true }, orderBy: { completedAt: 'desc' } },
        painLogs: { orderBy: { createdAt: 'desc' } },
      },
    });

    const formatted = {
      ...formatPatientRecord(refreshed),
      sessionsCompleted: refreshed.exerciseLogs?.length || 0,
      analytics: computeBackendAnalytics((refreshed.exerciseLogs || []).map(formatLogRecord)),
    };

    const io = req.app.get('io');
    if (io) io.emit('patient_updated', formatted);

    res.json(formatted);
  } catch (error) {
    if (isDbConnectionError(error)) {
      const { id: patientId } = req.params;
      const { exercises = [] } = req.body;
      try {
        const formatted = await mutateLocalStore((db) => {
          const idx = db.patients.findIndex((p) => p.id === patientId);
          if (idx === -1) {
            const nf = new Error('Patient not found.');
            nf.status = 404;
            throw nf;
          }
          const patient = db.patients[idx];
          const seenVideoIds = new Set();
          const todayDate = new Date().toISOString().split('T')[0];
          const baseTime = Date.now();
          const nextVideos = [];
          for (const item of Array.isArray(exercises) ? exercises : []) {
            const rawVidId = String(item?.videoId || '').trim();
            const fallbackRef = String(
              item?.exerciseId || item?.trackingMode || item?.exerciseKey || item?.configId || item?.trackerProfile || item?.trackingPreset || item?.id || ''
            ).trim();
            const rawCandidate = rawVidId && !rawVidId.startsWith('assign-') && !rawVidId.startsWith('ex-cv-') ? rawVidId : fallbackRef;
            const vidId = rawCandidate.startsWith('vid_') ? rawCandidate : (canonicalizeTrackerProfile(rawCandidate) || rawCandidate);
            if (!vidId || seenVideoIds.has(vidId)) continue;
            const lib = db.videos.find((v) => v.id === vidId);
            const resolvedProfile = lib ? canonicalizeTrackerProfile(lib.trackerProfile) : null;
            if (!lib || !resolvedProfile || !VERIFIED_TRACKER_PROFILE_SET.has(resolvedProfile)) {
              const bad = new Error(`Exercise "${vidId}" must belong to the verified Video Library with a supported AI tracker profile.`);
              bad.status = 400;
              throw bad;
            }
            seenVideoIds.add(vidId);
            nextVideos.push({
              id: `assign-${baseTime}-${nextVideos.length}`,
              patientId,
              videoId: lib.id,
              title: lib.title,
              duration: lib.duration,
              thumbnail: lib.thumbnail,
              videoUrl: lib.videoUrl,
              sets: Math.max(1, Number(item.sets) || 3),
              reps: Math.max(1, Number(item.reps) || 10),
              notes: item.notes !== undefined ? String(item.notes).trim() : (lib.instructions || null),
              dateAssigned: todayDate,
              status: 'active',
              createdAt: new Date(baseTime - nextVideos.length * 1000).toISOString(),
              video: { id: lib.id, trackerProfile: lib.trackerProfile, description: lib.description },
            });
          }
          patient.activeVideos = nextVideos;
          const logs = (patient.exerciseLogs || []).map(formatLogRecord);
          return {
            ...formatPatientRecord(patient),
            sessionsCompleted: logs.length,
            analytics: computeBackendAnalytics(logs),
          };
        });
        const io = req.app.get('io');
        if (io) io.emit('patient_updated', formatted);
        return res.json(formatted);
      } catch (localErr) {
        if (localErr.status) return res.status(localErr.status).json({ error: localErr.message });
      }
    }
    console.error('Error allotting patient exercises:', error);
    res.status(500).json({ error: 'Failed to update patient exercise allotment.' });
  }
};

export const deleteAdminPatient = async (req, res) => {
  try {
    const { id } = req.params;
    const existing = await prisma.patient.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ error: 'Patient not found.' });
    }
    await prisma.patient.delete({ where: { id } });
    markSeededPatientDeleted(id);

    const io = req.app.get('io');
    if (io) io.emit('patient_deleted', { id });

    res.json({ message: 'Patient permanently deleted.', id });
  } catch (error) {
    if (isDbConnectionError(error)) {
      const { id } = req.params;
      const found = await mutateLocalStore((db) => {
        const exists = db.patients.some((p) => p.id === id);
        if (!exists) return false;
        db.patients = db.patients.filter((p) => p.id !== id);
        return true;
      });
      if (!found) return res.status(404).json({ error: 'Patient not found.' });
      markSeededPatientDeleted(id);
      const io = req.app.get('io');
      if (io) io.emit('patient_deleted', { id });
      return res.json({ message: 'Patient permanently deleted.', id });
    }
    console.error('Error deleting patient:', error);
    res.status(500).json({ error: 'Failed to delete patient.' });
  }
};

export const clearAdminPatientMessages = async (req, res) => {
  try {
    const { id } = req.params;
    const existing = await prisma.patient.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ error: 'Patient not found.' });
    }

    cancelPatientAutoReplyTimer(id);
    const deleted = await prisma.message.deleteMany({ where: { patientId: id } });

    const allDoctors = await prisma.doctor.findMany({ orderBy: { createdAt: 'asc' } });
    const assignedDoc =
      matchDoctorForPatient(existing, allDoctors) ||
      allDoctors.find((d) => d.isActive !== false && d.status !== 'suspended') ||
      allDoctors[0] ||
      null;
    const welcomeMsg = buildDoctorWelcomeMessage(
      id,
      existing.name,
      existing.problem || existing.condition || 'Upper-Body Rehabilitation',
      assignedDoc
    );

    const createdWelcome = await prisma.message.create({
      data: {
        id: welcomeMsg.id,
        patientId: id,
        sender: welcomeMsg.sender,
        sender_id: welcomeMsg.sender_id,
        receiver_id: welcomeMsg.receiver_id,
        text: welcomeMsg.text,
        message_text: welcomeMsg.message_text,
        timestamp: welcomeMsg.timestamp,
      },
    });

    const refreshed = await prisma.patient.findUnique({
      where: { id },
      include: {
        activeVideos: { include: { video: true }, orderBy: { createdAt: 'desc' } },
        messages: { orderBy: { createdAt: 'asc' } },
        exerciseLogs: { include: { assignment: true }, orderBy: { completedAt: 'desc' } },
        painLogs: { orderBy: { createdAt: 'desc' } },
      },
    });
    const formatted = refreshed
      ? {
          ...formatPatientRecord(refreshed),
          sessionsCompleted: refreshed.exerciseLogs?.length || 0,
          analytics: computeBackendAnalytics((refreshed.exerciseLogs || []).map(formatLogRecord)),
        }
      : { id, messages: [createdWelcome] };

    const io = req.app.get('io');
    if (io) {
      io.to(`patient-${id}`).emit('chat_cleared', {
        patientId: id,
        messages: [createdWelcome],
        welcomeMessage: createdWelcome,
      });
      io.to('therapist-room').emit('chat_cleared', {
        patientId: id,
        messages: [createdWelcome],
        welcomeMessage: createdWelcome,
      });
      io.emit('chat_cleared', {
        patientId: id,
        messages: [createdWelcome],
        welcomeMessage: createdWelcome,
      });
      io.emit('patient_updated', formatted);
    }

    return res.json({
      message: 'Doctor–patient chat cleared and reset with default welcome message.',
      id,
      clearedCount: deleted?.count || 0,
      messages: [createdWelcome],
      welcomeMessage: createdWelcome,
      patient: formatted,
    });
  } catch (error) {
    if (isDbConnectionError(error)) {
      const { id } = req.params;
      cancelPatientAutoReplyTimer(id);
      try {
        const result = await mutateLocalStore((db) => {
          const idx = db.patients.findIndex((p) => p.id === id);
          if (idx === -1) {
            const nf = new Error('Patient not found.');
            nf.status = 404;
            throw nf;
          }
          const patientRow = db.patients[idx];
          const clearedCount = (patientRow.messages || []).length;
          const assignedDoc =
            matchDoctorForPatient(patientRow, db.doctors) ||
            db.doctors.find((d) => d.isActive !== false && d.status !== 'suspended') ||
            db.doctors[0] ||
            null;
          const welcomeMsg = buildDoctorWelcomeMessage(
            id,
            patientRow.name,
            patientRow.problem || patientRow.condition || 'Upper-Body Rehabilitation',
            assignedDoc
          );
          db.patients[idx] = { ...patientRow, messages: [welcomeMsg] };
          const logs = (db.patients[idx].exerciseLogs || []).map(formatLogRecord);
          return {
            clearedCount,
            welcomeMsg,
            formatted: {
              ...formatPatientRecord(db.patients[idx]),
              sessionsCompleted: logs.length,
              analytics: computeBackendAnalytics(logs),
            },
          };
        });
        const io = req.app.get('io');
        if (io) {
          io.to(`patient-${id}`).emit('chat_cleared', {
            patientId: id,
            messages: [result.welcomeMsg],
            welcomeMessage: result.welcomeMsg,
          });
          io.to('therapist-room').emit('chat_cleared', {
            patientId: id,
            messages: [result.welcomeMsg],
            welcomeMessage: result.welcomeMsg,
          });
          io.emit('chat_cleared', {
            patientId: id,
            messages: [result.welcomeMsg],
            welcomeMessage: result.welcomeMsg,
          });
          io.emit('patient_updated', result.formatted);
        }
        return res.json({
          message: 'Doctor–patient chat cleared and reset with default welcome message.',
          id,
          clearedCount: result.clearedCount,
          messages: [result.welcomeMsg],
          welcomeMessage: result.welcomeMsg,
          patient: result.formatted,
        });
      } catch (localErr) {
        if (localErr.status) return res.status(localErr.status).json({ error: localErr.message });
      }
    }
    console.error('Error clearing patient chat:', error);
    return res.status(500).json({ error: 'Failed to clear patient chat.' });
  }
};

// ============================================================================
// TAB 3: HOSPITAL VIDEO LIBRARY (Controls Doctor Portal Defaults)
// ============================================================================

export const uploadVideoFile = async (req, res) => {
  try {
    if (!req.body || !Buffer.isBuffer(req.body) || req.body.length === 0) {
      return res.status(400).json({ error: 'Empty video file payload.' });
    }

    const rawName = String(req.headers['x-file-name'] || 'exercise.mp4');
    const ext = path.extname(rawName).toLowerCase();
    const safeExt = ['.mp4', '.webm', '.mov', '.m4v'].includes(ext) ? ext : '.mp4';
    const baseName = path
      .basename(rawName, ext)
      .replace(/[^a-zA-Z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'rehab-video';

    await fs.mkdir(UPLOADS_DIR, { recursive: true });
    const fileName = `${baseName}-${Date.now()}${safeExt}`;
    const fullPath = path.join(UPLOADS_DIR, fileName);
    await fs.writeFile(fullPath, req.body);

    res.status(201).json({
      videoUrl: `/uploads/${fileName}`,
      sourceType: 'mp4',
      fileName,
    });
  } catch (error) {
    console.error('Error uploading MP4 file:', error);
    res.status(500).json({ error: 'Failed to save uploaded video file.' });
  }
};

export const createLibraryVideo = async (req, res) => {
  try {
    await ensureInitialVideoLibrarySeeded();

    const {
      title,
      videoUrl,
      thumbnail,
      duration = '2:00',
      sourceType = 'embed',
      detectorKey,
      trackerProfile,
      trackingMode,
      exerciseKey,
      defaultSets = 3,
      defaultReps = 10,
      instructions = '',
      category = 'Upper-Body Rehabilitation',
      allocatedDoctorIds = [],
      isActive = true,
    } = req.body;

    if (!title?.trim() || !videoUrl?.trim()) {
      return res.status(400).json({ error: 'Exercise Title and Video Source (MP4 or embed URL) are required.' });
    }

    const resolvedTrackerProfile = canonicalizeTrackerProfile(detectorKey || trackerProfile || trackingMode || exerciseKey);
    if (!resolvedTrackerProfile || !VERIFIED_TRACKER_PROFILE_SET.has(resolvedTrackerProfile)) {
      return res.status(400).json({
        error: `Linked MediaPipe AI Tracker Profile must be one of: ${VERIFIED_TRACKER_PROFILES.join(', ')}.`,
      });
    }

    if (isGymOrLegacyMedia({ title, videoUrl })) {
      return res.status(400).json({
        error: 'Gym/bodybuilding fitness videos are prohibited. Only clinical upper-body PT demonstration media may be added.',
      });
    }

    // Always derive real YouTube hqdefault thumbnail for YouTube clips
    const ytMatch = String(videoUrl).match(/(?:embed\/|shorts\/|[?&]v=|youtu\.be\/)([a-zA-Z0-9_-]{6,})/);
    const resolvedThumb = ytMatch?.[1]
      ? `https://img.youtube.com/vi/${ytMatch[1]}/hqdefault.jpg`
      : String(thumbnail || '').trim() || VERIFIED_VIDEO_CATALOG[0].thumbnail;

    const created = await prisma.exerciseVideo.create({
      data: {
        id: `vid_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        title: String(title).trim(),
        videoUrl: String(videoUrl).trim(),
        thumbnail: resolvedThumb,
        duration: String(duration || '2:00').trim(),
        sourceType: sourceType === 'mp4' || String(videoUrl).startsWith('/uploads/') ? 'mp4' : 'embed',
        trackerProfile: resolvedTrackerProfile,
        defaultSets: Math.max(1, Number(defaultSets) || 3),
        defaultReps: Math.max(1, Number(defaultReps) || 10),
        instructions: String(instructions || '').trim(),
        category: String(category || 'Upper-Body Rehabilitation').trim(),
        description: serializeVideoMetaDescription(resolvedTrackerProfile, allocatedDoctorIds),
        isActive: Boolean(isActive),
      },
    });

    const formatted = formatLibraryVideo(created);
    const io = req.app.get('io');
    if (io) io.emit('video_library_updated', { action: 'created', video: formatted });

    res.status(201).json(formatted);
  } catch (error) {
    if (isDbConnectionError(error)) {
      const {
        title,
        videoUrl,
        thumbnail,
        duration = '2:00',
        sourceType = 'embed',
        detectorKey,
        trackerProfile,
        trackingMode,
        exerciseKey,
        defaultSets = 3,
        defaultReps = 10,
        instructions = '',
        category = 'Upper-Body Rehabilitation',
        allocatedDoctorIds = [],
        isActive = true,
      } = req.body;
      if (!title?.trim() || !videoUrl?.trim()) {
        return res.status(400).json({ error: 'Exercise Title and Video Source (MP4 or embed URL) are required.' });
      }
      const resolvedTrackerProfile = canonicalizeTrackerProfile(detectorKey || trackerProfile || trackingMode || exerciseKey);
      if (!resolvedTrackerProfile || !VERIFIED_TRACKER_PROFILE_SET.has(resolvedTrackerProfile)) {
        return res.status(400).json({
          error: `Linked MediaPipe AI Tracker Profile must be one of: ${VERIFIED_TRACKER_PROFILES.join(', ')}.`,
        });
      }
      if (isGymOrLegacyMedia({ title, videoUrl })) {
        return res.status(400).json({
          error: 'Gym/bodybuilding fitness videos are prohibited. Only clinical upper-body PT demonstration media may be added.',
        });
      }
      const ytMatch = String(videoUrl).match(/(?:embed\/|shorts\/|[?&]v=|youtu\.be\/)([a-zA-Z0-9_-]{6,})/);
      const resolvedThumb = ytMatch?.[1]
        ? `https://img.youtube.com/vi/${ytMatch[1]}/hqdefault.jpg`
        : String(thumbnail || '').trim() || VERIFIED_VIDEO_CATALOG[0].thumbnail;
      const formatted = await mutateLocalStore((db) => {
        const created = {
          id: `vid_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          title: String(title).trim(),
          videoUrl: String(videoUrl).trim(),
          thumbnail: resolvedThumb,
          duration: String(duration || '2:00').trim(),
          sourceType: sourceType === 'mp4' || String(videoUrl).startsWith('/uploads/') ? 'mp4' : 'embed',
          trackerProfile: resolvedTrackerProfile,
          defaultSets: Math.max(1, Number(defaultSets) || 3),
          defaultReps: Math.max(1, Number(defaultReps) || 10),
          instructions: String(instructions || '').trim(),
          category: String(category || 'Upper-Body Rehabilitation').trim(),
          description: serializeVideoMetaDescription(resolvedTrackerProfile, allocatedDoctorIds),
          isActive: Boolean(isActive),
          createdAt: new Date().toISOString(),
        };
        db.videos.push(created);
        return formatLibraryVideo(created);
      });
      const io = req.app.get('io');
      if (io) io.emit('video_library_updated', { action: 'created', video: formatted });
      return res.status(201).json(formatted);
    }
    console.error('Error creating library video:', error);
    res.status(500).json({ error: 'Failed to create video in Hospital Video Library.' });
  }
};

export const updateLibraryVideo = async (req, res) => {
  try {
    const { id } = req.params;
    const {
      title,
      videoUrl,
      thumbnail,
      duration,
      sourceType,
      detectorKey,
      trackerProfile,
      trackingMode,
      exerciseKey,
      defaultSets,
      defaultReps,
      instructions,
      category,
      allocatedDoctorIds,
      isActive,
    } = req.body;

    const existing = await prisma.exerciseVideo.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ error: 'Library video not found.' });
    }

    if (PROTECTED_DEFAULT_EXERCISE_IDS.has(id) && isActive === false) {
      return res.status(403).json({
        error: 'Core default clinical exercises are permanently protected and cannot be deactivated.',
      });
    }

    const requestedTracker =
      detectorKey !== undefined
        ? detectorKey
        : trackerProfile !== undefined
          ? trackerProfile
          : trackingMode !== undefined
            ? trackingMode
            : exerciseKey;
    const resolvedTrackerProfile = requestedTracker !== undefined ? canonicalizeTrackerProfile(requestedTracker) : undefined;
    if (requestedTracker !== undefined && (!resolvedTrackerProfile || !VERIFIED_TRACKER_PROFILE_SET.has(resolvedTrackerProfile))) {
      return res.status(400).json({
        error: `Linked MediaPipe AI Tracker Profile must be one of: ${VERIFIED_TRACKER_PROFILES.join(', ')}.`,
      });
    }

    if (isGymOrLegacyMedia({ title, videoUrl })) {
      return res.status(400).json({
        error: 'Gym/bodybuilding fitness videos are prohibited. Only clinical upper-body PT demonstration media may be saved.',
      });
    }

    const nextVideoUrl = videoUrl !== undefined ? String(videoUrl).trim() : existing.videoUrl;
    const ytUpdateMatch = String(nextVideoUrl || '').match(/(?:embed\/|shorts\/|[?&]v=|youtu\.be\/)([a-zA-Z0-9_-]{6,})/);
    const forcedYtThumb = ytUpdateMatch?.[1]
      ? `https://img.youtube.com/vi/${ytUpdateMatch[1]}/hqdefault.jpg`
      : undefined;

    const existingMeta = parseVideoMetaDescription(existing.description);
    const nextTracker = resolvedTrackerProfile !== undefined ? resolvedTrackerProfile : existing.trackerProfile;
    const nextAllocatedDoctorIds = PROTECTED_DEFAULT_EXERCISE_IDS.has(id)
      ? []
      : allocatedDoctorIds !== undefined
        ? (Array.isArray(allocatedDoctorIds) ? [...new Set(allocatedDoctorIds.map((d) => String(d).trim()).filter(Boolean))] : [])
        : existingMeta.allocatedDoctorIds;

    const updated = await prisma.exerciseVideo.update({
      where: { id },
      data: {
        ...(title !== undefined && { title: String(title).trim() }),
        ...(videoUrl !== undefined && { videoUrl: nextVideoUrl }),
        ...(forcedYtThumb !== undefined
          ? { thumbnail: forcedYtThumb }
          : thumbnail !== undefined && { thumbnail: String(thumbnail).trim() }),
        ...(duration !== undefined && { duration: String(duration).trim() }),
        ...(sourceType !== undefined && { sourceType }),
        ...(resolvedTrackerProfile !== undefined && { trackerProfile: resolvedTrackerProfile }),
        ...((resolvedTrackerProfile !== undefined || allocatedDoctorIds !== undefined) && {
          description: serializeVideoMetaDescription(nextTracker, nextAllocatedDoctorIds),
        }),
        ...(defaultSets !== undefined && { defaultSets: Math.max(1, Number(defaultSets) || 3) }),
        ...(defaultReps !== undefined && { defaultReps: Math.max(1, Number(defaultReps) || 10) }),
        ...(instructions !== undefined && { instructions: String(instructions).trim() }),
        ...(category !== undefined && { category: String(category).trim() }),
        ...(isActive !== undefined && !PROTECTED_DEFAULT_EXERCISE_IDS.has(id) && { isActive: Boolean(isActive) }),
      },
    });

    const formatted = formatLibraryVideo(updated);
    const io = req.app.get('io');
    if (io) io.emit('video_library_updated', { action: 'updated', video: formatted });

    res.json(formatted);
  } catch (error) {
    if (isDbConnectionError(error)) {
      const { id } = req.params;
      const { title, videoUrl, thumbnail, duration, sourceType, detectorKey, trackerProfile, trackingMode, exerciseKey, defaultSets, defaultReps, instructions, category, allocatedDoctorIds, isActive } = req.body;
      if (PROTECTED_DEFAULT_EXERCISE_IDS.has(id) && isActive === false) {
        return res.status(403).json({
          error: 'Core default clinical exercises are permanently protected and cannot be deactivated.',
        });
      }
      try {
        const formatted = await mutateLocalStore((db) => {
          const idx = db.videos.findIndex((v) => v.id === id);
          if (idx === -1) {
            const nf = new Error('Library video not found.');
            nf.status = 404;
            throw nf;
          }
          const existing = db.videos[idx];
          const requestedTracker = detectorKey ?? trackerProfile ?? trackingMode ?? exerciseKey;
          const resolvedTracker = requestedTracker !== undefined ? canonicalizeTrackerProfile(requestedTracker) : undefined;
          const nextTracker = resolvedTracker ?? existing.trackerProfile;
          const existingMeta = parseVideoMetaDescription(existing.description);
          const nextAlloc = PROTECTED_DEFAULT_EXERCISE_IDS.has(id)
            ? []
            : allocatedDoctorIds !== undefined
              ? (Array.isArray(allocatedDoctorIds) ? [...new Set(allocatedDoctorIds.map((d) => String(d).trim()).filter(Boolean))] : [])
              : existingMeta.allocatedDoctorIds;
          const nextUrl = videoUrl !== undefined ? String(videoUrl).trim() : existing.videoUrl;
          const ytUpdateMatch = String(nextUrl || '').match(/(?:embed\/|shorts\/|[?&]v=|youtu\.be\/)([a-zA-Z0-9_-]{6,})/);
          const updated = {
            ...existing,
            ...(title !== undefined && { title: String(title).trim() }),
            ...(videoUrl !== undefined && { videoUrl: nextUrl }),
            ...(ytUpdateMatch?.[1] ? { thumbnail: `https://img.youtube.com/vi/${ytUpdateMatch[1]}/hqdefault.jpg` } : thumbnail !== undefined && { thumbnail: String(thumbnail).trim() }),
            ...(duration !== undefined && { duration: String(duration).trim() }),
            ...(sourceType !== undefined && { sourceType }),
            ...(resolvedTracker !== undefined && { trackerProfile: resolvedTracker }),
            description: serializeVideoMetaDescription(nextTracker, nextAlloc),
            ...(defaultSets !== undefined && { defaultSets: Math.max(1, Number(defaultSets) || 3) }),
            ...(defaultReps !== undefined && { defaultReps: Math.max(1, Number(defaultReps) || 10) }),
            ...(instructions !== undefined && { instructions: String(instructions).trim() }),
            ...(category !== undefined && { category: String(category).trim() }),
            ...(isActive !== undefined && !PROTECTED_DEFAULT_EXERCISE_IDS.has(id) && { isActive: Boolean(isActive) }),
          };
          db.videos[idx] = updated;
          return formatLibraryVideo(updated);
        });
        const io = req.app.get('io');
        if (io) io.emit('video_library_updated', { action: 'updated', video: formatted });
        return res.json(formatted);
      } catch (localErr) {
        if (localErr.status) return res.status(localErr.status).json({ error: localErr.message });
      }
    }
    console.error('Error updating library video:', error);
    res.status(500).json({ error: 'Failed to update library video.' });
  }
};

export const reorderLibraryVideos = async (req, res) => {
  try {
    const orderedIds = Array.isArray(req.body?.orderedIds)
      ? req.body.orderedIds.map((id) => String(id).trim()).filter(Boolean)
      : [];

    if (orderedIds.length === 0) {
      return res.status(400).json({ error: 'orderedIds array is required to reorder library videos.' });
    }

    const existingVideos = await prisma.exerciseVideo.findMany({
      where: { trackerProfile: { in: VERIFIED_TRACKER_PROFILES } },
      orderBy: { createdAt: 'asc' },
    });

    const existingIdSet = new Set(existingVideos.map((v) => v.id));
    const finalOrder = [
      ...orderedIds.filter((id) => existingIdSet.has(id)),
      ...existingVideos.map((v) => v.id).filter((id) => !orderedIds.includes(id)),
    ];

    const baseTime = Date.now();
    await prisma.$transaction(
      finalOrder.map((videoId, idx) =>
        prisma.exerciseVideo.update({
          where: { id: videoId },
          data: { createdAt: new Date(baseTime + idx * 1000) },
        })
      )
    );

    const refreshed = await prisma.exerciseVideo.findMany({
      where: { trackerProfile: { in: VERIFIED_TRACKER_PROFILES } },
      orderBy: { createdAt: 'asc' },
    });
    const formattedList = sortLibraryTwoTier(refreshed.map(formatLibraryVideo));

    const io = req.app.get('io');
    if (io) io.emit('video_library_updated', { action: 'reordered', videos: formattedList });

    res.json(formattedList);
  } catch (error) {
    if (isDbConnectionError(error)) {
      const orderedIds = Array.isArray(req.body?.orderedIds)
        ? req.body.orderedIds.map((id) => String(id).trim()).filter(Boolean)
        : [];
      const formattedList = await mutateLocalStore((db) => {
        const orderIndex = new Map(orderedIds.map((id, idx) => [id, idx]));
        db.videos.sort((a, b) => (orderIndex.get(a.id) ?? 9999) - (orderIndex.get(b.id) ?? 9999));
        return sortLibraryTwoTier(db.videos.map(formatLibraryVideo));
      });
      const io = req.app.get('io');
      if (io) io.emit('video_library_updated', { action: 'reordered', videos: formattedList });
      return res.json(formattedList);
    }
    console.error('Error reordering library videos:', error);
    res.status(500).json({ error: 'Failed to reorder clinical video library.' });
  }
};

export const deleteLibraryVideo = async (req, res) => {
  try {
    const { id } = req.params;
    if (PROTECTED_DEFAULT_EXERCISE_IDS.has(id)) {
      return res.status(403).json({
        error: 'Core default clinical exercises are permanently protected and cannot be removed.',
      });
    }
    const existing = await prisma.exerciseVideo.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ error: 'Library video not found.' });
    }

    markSeededVideoDeleted(id);
    await prisma.exerciseVideo.delete({ where: { id } });
    const io = req.app.get('io');
    if (io) io.emit('video_library_updated', { action: 'deleted', id });

    res.json({ message: 'Video removed from Hospital Video Library.', id });
  } catch (error) {
    if (isDbConnectionError(error)) {
      const { id } = req.params;
      if (PROTECTED_DEFAULT_EXERCISE_IDS.has(id)) {
        return res.status(403).json({
          error: 'Core default clinical exercises are permanently protected and cannot be removed.',
        });
      }
      const found = await mutateLocalStore((db) => {
        const exists = db.videos.some((v) => v.id === id);
        if (!exists) return false;
        db.videos = db.videos.filter((v) => v.id !== id);
        return true;
      });
      if (!found) return res.status(404).json({ error: 'Library video not found.' });
      markSeededVideoDeleted(id);
      const io = req.app.get('io');
      if (io) io.emit('video_library_updated', { action: 'deleted', id });
      return res.json({ message: 'Video removed from Hospital Video Library.', id });
    }
    console.error('Error deleting library video:', error);
    res.status(500).json({ error: 'Failed to remove library video.' });
  }
};
