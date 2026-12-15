import prisma from '../prisma.js';
import {
  VERIFIED_VIDEO_CATALOG,
  canonicalizeTrackerProfile,
  ensureInitialVideoLibrarySeeded,
  isGymOrLegacyMedia,
} from './videoController.js';
import {
  ensureInitialDoctorsSeeded,
  matchDoctorForPatient,
  selectLeastLoadedDoctorForProblem,
} from './doctorController.js';
import { hashPassword, verifyPassword, signSessionToken } from '../utils/password.js';
import {
  isDbConnectionError,
  getPatientSeedPin,
  safeCompareSecret,
} from '../utils/dbFallback.js';
import { readLocalStore, mutateLocalStore } from '../utils/localStore.js';

export function buildFallbackPatients() {
  return [
    {
      id: 'p1',
      name: 'Shirish Poudel',
      email: 'shirish.poudel@virtuheal.patient',
      condition: 'Upper-Body Shoulder & Elbow Tele-Rehab',
      assignedDoctor: 'Dr. Alex Vance, PT, DPT, PhD',
      assignedDoctorId: 'doc_1',
      status: 'active',
      adherenceScore: 0,
      consistencyStreak: 0,
      activeVideos: [],
      messages: [],
      exerciseLogs: [],
      painLogs: [],
      progressData: [],
      analytics: computeBackendAnalytics([]),
    },
  ];
}

const deletedSeededPatientIds = new Set();

export function markSeededPatientDeleted(id) {
  if (id) deletedSeededPatientIds.add(id);
}

let patientSeedPromise = null;
let cleanedLegacyAssignmentsOnce = false;

export async function ensureInitialPatientsSeeded() {
  if (deletedSeededPatientIds.has('p1')) return;
  if (patientSeedPromise) return patientSeedPromise;

  patientSeedPromise = (async () => {
    await ensureInitialDoctorsSeeded();
    await ensureInitialVideoLibrarySeeded();

    if (!cleanedLegacyAssignmentsOnce) {
      cleanedLegacyAssignmentsOnce = true;
      try {
        const allAssignments = await prisma.assignment.findMany({
          include: { video: true },
        });
        for (const av of allAssignments) {
          const canonicalId =
            canonicalizeTrackerProfile(av.video?.trackerProfile) ||
            canonicalizeTrackerProfile(av.videoId) ||
            canonicalizeTrackerProfile(av.title);
          if (!canonicalId && (isGymOrLegacyMedia(av) || /shoulder press|quad set|straight leg|wall crawl|scapular/i.test(String(av.title || '')))) {
            await prisma.assignment.delete({ where: { id: av.id } });
            continue;
          }
          const isCoreDefaultMismatch =
            canonicalId &&
            !String(av.videoId || av.id || '').startsWith('vid_') &&
            (canonicalId === 'shoulder_abduction' || canonicalId === 'elbow_flexion') &&
            (() => {
              const match = VERIFIED_VIDEO_CATALOG.find((c) => c.id === canonicalId);
              return match && (av.thumbnail !== match.thumbnail || av.videoUrl !== match.videoUrl);
            })();
          const isStaleShoulderFlexionAssign =
            canonicalId === 'shoulder_flexion' &&
            (String(av.videoUrl || '').includes('wT8gPa-6B-c') || av.title === 'Seated Forward Arm Raise');
          if (isGymOrLegacyMedia(av) || isStaleShoulderFlexionAssign || isCoreDefaultMismatch) {
            const match = canonicalId ? VERIFIED_VIDEO_CATALOG.find((c) => c.id === canonicalId) : null;
            if (match) {
              await prisma.assignment.update({
                where: { id: av.id },
                data: {
                  videoId: match.id,
                  title: match.title,
                  videoUrl: match.videoUrl,
                  thumbnail: match.thumbnail,
                  duration: match.duration,
                },
              });
            } else {
              await prisma.assignment.delete({ where: { id: av.id } });
            }
          }
        }
        const allNotifications = await prisma.notification.findMany();
        for (const n of allNotifications) {
          if (isGymOrLegacyMedia(n)) {
            await prisma.notification.delete({ where: { id: n.id } });
          }
        }
      } catch (cleanupErr) {
        console.warn('Legacy patient assignment cleanup skipped:', cleanupErr.message);
      }
    }

    const existing = await prisma.patient.findFirst({
      where: {
        OR: [
          { id: 'p1' },
          { email: 'shirish.poudel@virtuheal.patient' },
          { name: { equals: 'Shirish Poudel', mode: 'insensitive' } },
        ],
      },
      select: { id: true, passwordHash: true, pin: true },
    });

    const seedSecret = getPatientSeedPin();
    if (existing) {
      const hasHash = Boolean(String(existing.passwordHash || '').trim());
      const hasPin = Boolean(String(existing.pin || '').trim());
      if (!hasHash && !hasPin && seedSecret) {
        await prisma.patient.update({
          where: { id: existing.id },
          data: { passwordHash: hashPassword(seedSecret), pin: '' },
        });
      }
      const existingMsgCount = await prisma.message.count({ where: { patientId: existing.id } });
      if (existingMsgCount === 0) {
        const doc = await prisma.doctor.findUnique({ where: { id: 'doc_1' } });
        const welcomeMsg = buildDoctorWelcomeMessage(
          existing.id,
          'Shirish Poudel',
          'Upper-Body Shoulder & Elbow Tele-Rehab',
          doc
        );
        await prisma.message.create({
          data: {
            id: welcomeMsg.id,
            patientId: existing.id,
            sender: welcomeMsg.sender,
            sender_id: welcomeMsg.sender_id,
            receiver_id: welcomeMsg.receiver_id,
            text: welcomeMsg.text,
            message_text: welcomeMsg.message_text,
            timestamp: welcomeMsg.timestamp,
          },
        });
      }
      return;
    }

    const assignedDoc = await prisma.doctor.findUnique({ where: { id: 'doc_1' } });
    const welcomeMsg = buildDoctorWelcomeMessage(
      'p1',
      'Shirish Poudel',
      'Upper-Body Shoulder & Elbow Tele-Rehab',
      assignedDoc
    );
    await prisma.patient.create({
      data: {
        id: 'p1',
        name: 'Shirish Poudel',
        email: 'shirish.poudel@virtuheal.patient',
        ...(seedSecret ? { passwordHash: hashPassword(seedSecret) } : {}),
        pin: '',
        condition: 'Upper-Body Shoulder & Elbow Tele-Rehab',
        assignedDoctor: assignedDoc?.name || 'Dr. Alex Vance, PT, DPT, PhD',
        assignedDoctorId: assignedDoc?.id || 'doc_1',
        status: 'active',
        adherenceScore: 0,
        consistencyStreak: 0,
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
      },
    });
  })().finally(() => {
    patientSeedPromise = null;
  });

  return patientSeedPromise;
}

export function toLocalDateKey(input = new Date()) {
  if (!input) return '';
  if (typeof input === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input.trim())) {
    return input.trim();
  }
  const d = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(d.getTime())) return '';
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function computeBackendAnalytics(exerciseLogs = [], referenceDate = new Date()) {
  const activeDates = new Set();
  for (const log of exerciseLogs || []) {
    const key = toLocalDateKey(log.date || log.completedAt);
    if (key) activeDates.add(key);
  }

  const addDays = (base, delta) => new Date(base.getFullYear(), base.getMonth(), base.getDate() + delta);
  const todayKey = toLocalDateKey(referenceDate);
  const yesterdayKey = toLocalDateKey(addDays(referenceDate, -1));

  let startOffset = null;
  if (activeDates.has(todayKey)) startOffset = 0;
  else if (activeDates.has(yesterdayKey)) startOffset = -1;

  let consistencyStreak = 0;
  if (startOffset !== null) {
    let offset = startOffset;
    while (activeDates.has(toLocalDateKey(addDays(referenceDate, offset)))) {
      consistencyStreak += 1;
      offset -= 1;
    }
  }

  let activeDaysLast7 = 0;
  for (let offset = -6; offset <= 0; offset += 1) {
    if (activeDates.has(toLocalDateKey(addDays(referenceDate, offset)))) {
      activeDaysLast7 += 1;
    }
  }

  const adherenceScore = Math.round((activeDaysLast7 / 7) * 100);
  return { consistencyStreak, adherenceScore, activeDaysLast7 };
}

export function formatLogRecord(log) {
  return {
    ...log,
    exerciseId: log.assignment?.videoId || log.assignmentId || log.title,
    repsCompleted: Number(log.reps || 0),
    targetReps: Number(log.assignment?.reps || 10),
    date: toLocalDateKey(log.completedAt),
  };
}

export function formatPatientRecord(p) {
  if (!p) return null;
  let medicalReport = p.medicalReport;
  if (typeof p.medicalReport === 'string') {
    try {
      medicalReport = JSON.parse(p.medicalReport);
    } catch {
      medicalReport = { notes: p.medicalReport, fileName: 'Medical_Intake.pdf' };
    }
  }

  const rawExerciseLogs = Array.isArray(p.exerciseLogs)
    ? p.exerciseLogs
    : (Array.isArray(p.logs) ? p.logs : []);
  const logs = rawExerciseLogs.map(formatLogRecord);
  const metrics = computeBackendAnalytics(logs);
  const { passwordHash: _ignoredHash, pin: _ignoredPin, ...safePatient } = p;

  const formattedVideos = (p.activeVideos || [])
    .map((av) => {
      const tracker =
        canonicalizeTrackerProfile(av.video?.trackerProfile) ||
        canonicalizeTrackerProfile(av.video?.description) ||
        canonicalizeTrackerProfile(av.videoId) ||
        undefined;
      const catalogMatch = tracker ? VERIFIED_VIDEO_CATALOG.find((c) => c.id === tracker) : null;
      if (!tracker && isGymOrLegacyMedia(av)) return null;
      const isGymOrLegacy = isGymOrLegacyMedia(av);
      const isCustomVid = String(av.videoId || av.id || '').startsWith('vid_');
      const forceCoreThumb =
        !isCustomVid && catalogMatch && (tracker === 'shoulder_abduction' || tracker === 'elbow_flexion');
      const ytMatch = String(av.videoUrl || '').match(/(?:embed\/|shorts\/|[?&]v=|youtu\.be\/)([a-zA-Z0-9_-]{6,})/);
      const derivedThumb = forceCoreThumb
        ? catalogMatch.thumbnail
        : ytMatch?.[1] && !isGymOrLegacy
          ? `https://img.youtube.com/vi/${ytMatch[1]}/hqdefault.jpg`
          : av.thumbnail;
      return {
        ...av,
        ...(derivedThumb ? { thumbnail: derivedThumb } : {}),
        ...(forceCoreThumb || (isGymOrLegacy && catalogMatch)
          ? {
            title: catalogMatch.title,
            videoUrl: catalogMatch.videoUrl,
            thumbnail: catalogMatch.thumbnail,
          }
          : {}),
        ...(tracker
          ? {
            detectorKey: tracker,
            trackerProfile: tracker,
            trackingMode: tracker,
            exerciseKey: tracker,
            trackingPreset: tracker,
            configId: tracker,
          }
          : {}),
      };
    })
    .filter(Boolean);

  const cleanedMessages = (p.messages || []).filter((m) => !isGymOrLegacyMedia(m));

  return {
    ...safePatient,
    messages: Array.isArray(cleanedMessages) ? cleanedMessages : [],
    problem: p.problem || p.condition || '',
    condition: p.condition || p.problem || '',
    age: p.age ?? medicalReport?.age ?? null,
    gender: p.gender ?? medicalReport?.gender ?? null,
    phone: p.phone ?? medicalReport?.phone ?? null,
    affectedSide: p.affectedSide ?? medicalReport?.affectedSide ?? null,
    doctorId: p.doctorId || p.assignedDoctorId || null,
    assignedDoctorId: p.assignedDoctorId || p.doctorId || null,
    isActive: p.isActive !== false && p.status !== 'deactivated',
    status: p.isActive === false || p.status === 'deactivated' ? 'deactivated' : 'active',
    adherenceScore: metrics.adherenceScore,
    consistencyStreak: metrics.consistencyStreak,
    exerciseLogs: logs,
    logs,
    painLogs: Array.isArray(p.painLogs) ? p.painLogs : [],
    activeVideos: Array.isArray(formattedVideos) ? formattedVideos : [],
    medicalReport,
  };
}

export const getPatients = async (req, res) => {
  try {
    await ensureInitialDoctorsSeeded();
    await ensureInitialVideoLibrarySeeded();
    await ensureInitialPatientsSeeded();

    const [doctors, patients] = await Promise.all([
      prisma.doctor.findMany(),
      prisma.patient.findMany({
        include: {
          activeVideos: {
            include: { video: true },
            orderBy: { createdAt: 'desc' },
          },
          messages: {
            orderBy: { createdAt: 'asc' },
          },
          exerciseLogs: {
            include: { assignment: true },
            orderBy: { completedAt: 'desc' },
          },
          painLogs: {
            orderBy: { createdAt: 'desc' },
          },
        },
        orderBy: { id: 'asc' },
      }),
    ]);

    res.json(
      patients.map((p) => {
        const formatted = formatPatientRecord(p);
        const matchedDoc = matchDoctorForPatient(formatted, doctors);
        return {
          ...formatted,
          assignedDoctorId: formatted.assignedDoctorId || matchedDoc?.id || null,
          assignedDoctor: formatted.assignedDoctor || matchedDoc?.name || null,
        };
      })
    );
  } catch (error) {
    if (isDbConnectionError(error)) {
      const store = await readLocalStore();
      return res.json(
        store.patients.map((p) => {
          const formatted = formatPatientRecord(p);
          const matchedDoc = matchDoctorForPatient(formatted, store.doctors);
          return {
            ...formatted,
            assignedDoctorId: formatted.assignedDoctorId ?? matchedDoc?.id ?? null,
            assignedDoctor: formatted.assignedDoctor ?? matchedDoc?.name ?? null,
          };
        })
      );
    }
    console.error('Error fetching patients:', error);
    res.status(500).json({ error: 'Failed to fetch patients' });
  }
};

export const getPatientById = async (req, res) => {
  try {
    const { id } = req.params;
    const patient = await prisma.patient.findUnique({
      where: { id },
      include: {
        activeVideos: {
          include: { video: true },
          orderBy: { createdAt: 'desc' },
        },
        messages: {
          orderBy: { createdAt: 'asc' },
        },
        exerciseLogs: {
          include: { assignment: true },
          orderBy: { completedAt: 'desc' },
        },
        painLogs: {
          orderBy: { createdAt: 'desc' },
        },
      },
    });

    if (!patient) {
      return res.status(404).json({ error: 'Patient not found' });
    }

    res.json(formatPatientRecord(patient));
  } catch (error) {
    if (isDbConnectionError(error)) {
      const store = await readLocalStore();
      const found = store.patients.find((p) => p.id === req.params.id);
      if (!found) return res.status(404).json({ error: 'Patient not found' });
      return res.json(formatPatientRecord(found));
    }
    console.error('Error fetching patient:', error);
    res.status(500).json({ error: 'Failed to fetch patient' });
  }
};

function matchPatientByIdentifier(patients = [], lookup = '') {
  const clean = String(lookup || '').trim().toLowerCase();
  if (!clean) return null;
  const list = Array.isArray(patients) ? patients : [];

  const exactMatch = list.find((p) => {
    const id = (p.id || '').toLowerCase();
    const pEmail = (p.email || '').toLowerCase();
    const pName = (p.name || '').toLowerCase();
    return id === clean || pEmail === clean || pName === clean;
  });
  if (exactMatch) return exactMatch;

  return (
    list.find((p) => {
      const pName = (p.name || '').toLowerCase();
      return pName.includes(clean);
    }) || null
  );
}

export const loginPatient = async (req, res) => {
  const { identifier, email, patientId, password, pin } = req.body || {};
  const lookup = String(email || identifier || patientId || '').trim().toLowerCase();
  const secret = String(password || pin || '').trim();

  if (!lookup || !secret) {
    return res.status(400).json({ error: 'Patient ID, name, or email and PIN/password are required.' });
  }

  try {
    await ensureInitialPatientsSeeded();
    const patients = await prisma.patient.findMany({
      include: {
        activeVideos: { include: { video: true }, orderBy: { createdAt: 'desc' } },
        messages: { orderBy: { createdAt: 'asc' } },
        exerciseLogs: { include: { assignment: true }, orderBy: { completedAt: 'desc' } },
        painLogs: { orderBy: { createdAt: 'desc' } },
      },
    });

    const matched = matchPatientByIdentifier(patients, lookup);

    if (!matched) {
      return res.status(401).json({ error: 'Patient account not found.' });
    }

    if (matched.isActive === false || matched.status === 'deactivated') {
      return res.status(403).json({
        error: 'Account deactivated by hospital administration.',
      });
    }

    const hasHash = Boolean(String(matched.passwordHash || '').trim());
    const hasPin = Boolean(String(matched.pin || '').trim());
    const matchesPassword = hasHash ? verifyPassword(secret, matched.passwordHash) : false;
    const matchesPin = Boolean(hasPin && safeCompareSecret(secret, matched.pin));
    const fallbackPin = getPatientSeedPin();
    const matchesSeed =
      !hasHash && !hasPin && Boolean(fallbackPin && safeCompareSecret(secret, fallbackPin));

    if (!matchesPassword && !matchesPin && !matchesSeed) {
      return res.status(401).json({ error: 'Invalid patient PIN or password.' });
    }

    if (matchesSeed) {
      try {
        await prisma.patient.update({
          where: { id: matched.id },
          data: { passwordHash: hashPassword(fallbackPin), pin: '' },
        });
      } catch {
        // Non-fatal backfill
      }
    }

    const token = signSessionToken({ sub: matched.id, role: 'patient' });
    return res.json({ patient: formatPatientRecord(matched), token });
  } catch (error) {
    if (isDbConnectionError(error)) {
      const store = await readLocalStore();
      const matched = matchPatientByIdentifier(store.patients, lookup);
      if (!matched) {
        return res.status(401).json({ error: 'Patient account not found.' });
      }
      if (matched.isActive === false || matched.status === 'deactivated') {
        return res.status(403).json({
          error: 'Account deactivated by hospital administration.',
        });
      }
      const hasHash = Boolean(String(matched.passwordHash || '').trim());
      const hasPin = Boolean(String(matched.pin || '').trim());
      const matchesPassword = hasHash ? verifyPassword(secret, matched.passwordHash) : false;
      const matchesPin = Boolean(hasPin && safeCompareSecret(secret, matched.pin));
      const fallbackPin = getPatientSeedPin();
      const matchesSeed =
        !hasHash && !hasPin && Boolean(fallbackPin && safeCompareSecret(secret, fallbackPin));
      if (!matchesPassword && !matchesPin && !matchesSeed) {
        return res.status(401).json({ error: 'Invalid patient PIN or password.' });
      }
      const token = signSessionToken({ sub: matched.id, role: 'patient' });
      return res.json({ patient: formatPatientRecord(matched), token });
    }
    console.error('Error logging in patient:', error);
    res.status(500).json({ error: 'Failed to authenticate patient' });
  }
};

export function buildDoctorWelcomeMessage(patientId, patientName, problem, assignedDoc) {
  const rawName = String(assignedDoc?.shortName || assignedDoc?.name || 'Alex Vance').trim();
  const doctorNameNoPrefix = rawName.replace(/^dr\.?\s+/i, '').trim() || 'Alex Vance';
  const doctorSpecialty = String(
    assignedDoc?.specialty || assignedDoc?.specialization || 'Upper-Body Rehabilitation'
  ).trim();
  const text = `Hello ${patientName}, I'm Dr. ${doctorNameNoPrefix} (${doctorSpecialty}). I've reviewed your ${problem} intake and will allocate your upper-body tele-rehab exercises shortly. Let me know how you're feeling today.`;
  return {
    id: `msg-welcome-${patientId}-${Date.now()}`,
    patientId,
    sender: 'doctor',
    sender_id: assignedDoc?.id || 'doctor',
    receiver_id: patientId,
    text,
    message_text: text,
    timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    createdAt: new Date().toISOString(),
  };
}

export const registerPatient = async (req, res) => {
  const {
    name,
    problem,
    condition,
    pin,
    email,
    phone,
    age,
    gender,
    affectedSide,
    symptomNotes,
  } = req.body || {};
  const cleanName = String(name || '').trim();
  const cleanProblem = String(problem || condition || '').trim();
  const cleanPin = String(pin || '').trim();
  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanPhone = String(phone || '').trim();
  const parsedAge = age !== undefined && age !== null && String(age).trim() !== '' ? Number(age) : null;
  const cleanGender = String(gender || '').trim();
  const cleanAffectedSide = String(affectedSide || '').trim();
  const cleanSymptomNotes = String(symptomNotes || '').trim();

  if (!cleanName) {
    return res.status(400).json({ error: 'Patient full name is required.' });
  }
  if (!cleanProblem) {
    return res.status(400).json({ error: 'Problem category is required.' });
  }
  if (!/^\d{4,6}$/.test(cleanPin)) {
    return res.status(400).json({ error: 'PIN must be 4 to 6 numeric digits.' });
  }
  if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return res.status(400).json({ error: 'Please enter a valid email address.' });
  }
  if (parsedAge !== null && (!Number.isFinite(parsedAge) || parsedAge < 1 || parsedAge > 120)) {
    return res.status(400).json({ error: 'Age must be between 1 and 120.' });
  }

  const intakeSummaryLines = [
    `Primary Rehab Focus: ${cleanProblem}`,
    cleanAffectedSide ? `Affected Side: ${cleanAffectedSide}` : null,
    parsedAge ? `Patient Age: ${parsedAge}` : null,
    cleanGender ? `Gender: ${cleanGender}` : null,
    cleanPhone ? `Contact Phone: ${cleanPhone}` : null,
    cleanEmail ? `Contact Email: ${cleanEmail}` : null,
    cleanSymptomNotes ? `Patient-Reported Symptoms: ${cleanSymptomNotes}` : null,
  ].filter(Boolean);

  const medicalReportObj = {
    fileName: 'Patient_Self_Intake_Summary.pdf',
    fileSize: 'Digital Intake',
    age: parsedAge,
    gender: cleanGender || null,
    phone: cleanPhone || null,
    email: cleanEmail || null,
    affectedSide: cleanAffectedSide || null,
    symptomNotes: cleanSymptomNotes || null,
    notes: intakeSummaryLines.join('\n'),
    submittedAt: new Date().toISOString(),
  };

  const buildCountMap = (doctors = [], patients = []) => {
    const counts = new Map();
    for (const d of doctors) {
      counts.set(d.id, typeof d._count?.patients === 'number' ? d._count.patients : 0);
    }
    // Also count patients linked via assignedDoctorId when doctorId wasn't set on legacy rows
    for (const p of patients) {
      if (p.isActive === false || p.status === 'deactivated') continue;
      const linkedId = p.doctorId || p.assignedDoctorId;
      if (!linkedId) continue;
      if (!p.doctorId && counts.has(linkedId)) {
        counts.set(linkedId, (counts.get(linkedId) || 0) + 1);
      }
    }
    return counts;
  };

  try {
    await ensureInitialDoctorsSeeded();

    if (cleanEmail) {
      const existingByEmail = await prisma.patient.findUnique({ where: { email: cleanEmail } });
      if (existingByEmail) {
        return res.status(409).json({
          error: 'An account with this email already exists. Please sign in instead.',
        });
      }
    }

    const [doctors, activePatients] = await Promise.all([
      prisma.doctor.findMany({
        where: { isActive: true, status: 'active' },
        include: {
          _count: {
            select: {
              patients: { where: { isActive: true } },
            },
          },
        },
        orderBy: { createdAt: 'asc' },
      }),
      prisma.patient.findMany({
        where: { isActive: true },
        select: { id: true, doctorId: true, assignedDoctorId: true, isActive: true, status: true },
      }),
    ]);

    const countMap = buildCountMap(doctors, activePatients);
    const assignedDoc = selectLeastLoadedDoctorForProblem(doctors, cleanProblem, countMap);
    const id = `p${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
    const welcomeMsg = buildDoctorWelcomeMessage(id, cleanName, cleanProblem, assignedDoc);

    const created = await prisma.patient.create({
      data: {
        id,
        name: cleanName,
        email: cleanEmail || null,
        problem: cleanProblem,
        condition: cleanProblem,
        passwordHash: hashPassword(cleanPin),
        pin: '',
        doctorId: assignedDoc?.id || null,
        assignedDoctorId: assignedDoc?.id || null,
        assignedDoctor: assignedDoc?.name || null,
        medicalReport: JSON.stringify(medicalReportObj),
        status: 'active',
        isActive: true,
        adherenceScore: 0,
        consistencyStreak: 0,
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
      },
      include: {
        activeVideos: { include: { video: true } },
        messages: true,
        exerciseLogs: true,
        painLogs: true,
      },
    });

    const formatted = formatPatientRecord(created);
    const token = signSessionToken({ sub: formatted.id, role: 'patient' });
    const io = req.app.get('io');
    if (io) io.emit('patient_created', formatted);

    return res.status(201).json({
      patient: formatted,
      assignedDoctor: assignedDoc
        ? {
            id: assignedDoc.id,
            name: assignedDoc.name,
            specialty: assignedDoc.specialty || assignedDoc.specialization,
          }
        : null,
      token,
    });
  } catch (error) {
    if (error?.code === 'P2002') {
      return res.status(409).json({
        error: 'An account with this email already exists. Please sign in instead.',
      });
    }
    if (isDbConnectionError(error)) {
      const result = await mutateLocalStore((db) => {
        if (cleanEmail && db.patients.some((p) => String(p.email || '').toLowerCase() === cleanEmail)) {
          return { conflict: true };
        }
        const countMap = new Map();
        for (const d of db.doctors) countMap.set(d.id, 0);
        for (const p of db.patients) {
          if (p.isActive === false || p.status === 'deactivated') continue;
          const docKey = p.doctorId || p.assignedDoctorId;
          if (docKey && countMap.has(docKey)) {
            countMap.set(docKey, (countMap.get(docKey) || 0) + 1);
          }
        }
        const assignedDoc = selectLeastLoadedDoctorForProblem(db.doctors, cleanProblem, countMap);
        const id = `p${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
        const welcomeMsg = buildDoctorWelcomeMessage(id, cleanName, cleanProblem, assignedDoc);
        const record = {
          id,
          name: cleanName,
          email: cleanEmail || null,
          problem: cleanProblem,
          condition: cleanProblem,
          passwordHash: hashPassword(cleanPin),
          pin: '',
          doctorId: assignedDoc?.id || null,
          assignedDoctorId: assignedDoc?.id || null,
          assignedDoctor: assignedDoc?.name || null,
          status: 'active',
          isActive: true,
          medicalReport: medicalReportObj,
          adherenceScore: 0,
          consistencyStreak: 0,
          activeVideos: [],
          messages: [welcomeMsg],
          exerciseLogs: [],
          painLogs: [],
          createdAt: new Date().toISOString(),
        };
        db.patients.push(record);
        return {
          patient: formatPatientRecord(record),
          assignedDoctor: assignedDoc
            ? {
                id: assignedDoc.id,
                name: assignedDoc.name,
                specialty: assignedDoc.specialty || assignedDoc.specialization,
              }
            : null,
        };
      });
      if (result?.conflict) {
        return res.status(409).json({
          error: 'An account with this email already exists. Please sign in instead.',
        });
      }
      const token = signSessionToken({ sub: result.patient.id, role: 'patient' });
      const io = req.app.get('io');
      if (io) io.emit('patient_created', result.patient);
      return res.status(201).json({ ...result, token });
    }
    console.error('Error in patient self-registration:', error);
    return res.status(500).json({ error: 'Failed to register patient.' });
  }
};

export const createPatient = async (req, res) => {
  try {
    const {
      name,
      email = null,
      password = null,
      pin = '',
      condition,
      assignedDoctor = null,
      assignedDoctorId = null,
      medicalReport = null,
      messages = [],
      activeVideos = [],
      id: customId,
    } = req.body;

    if (!name || !condition) {
      return res.status(400).json({ error: 'Name and condition are required' });
    }

    const normalizedEmail = email ? String(email).trim().toLowerCase() : null;
    if (normalizedEmail) {
      const existingEmail = await prisma.patient.findUnique({ where: { email: normalizedEmail } });
      if (existingEmail) {
        return res.status(409).json({ error: 'A patient with that email already exists.' });
      }
    }

    const doctors = await prisma.doctor.findMany();
    const matchedDoctor = matchDoctorForPatient({ assignedDoctor, assignedDoctorId }, doctors);
    const resolvedDoctorId = assignedDoctorId || matchedDoctor?.id || null;
    const resolvedDoctorName = assignedDoctor || matchedDoctor?.name || null;

    const id = customId || `p${Date.now()}`;
    const rawInitialMessages = Array.isArray(messages) ? messages.filter((m) => m && m.text) : [];
    const hasDoctorWelcome = rawInitialMessages.some((m) => (m.sender || m.sender_id) === 'doctor');
    const defaultWelcome = !hasDoctorWelcome
      ? buildDoctorWelcomeMessage(
          id,
          String(name).trim(),
          String(condition).trim(),
          matchedDoctor || { id: resolvedDoctorId, name: resolvedDoctorName }
        )
      : null;
    const initialMessages = defaultWelcome ? [defaultWelcome, ...rawInitialMessages] : rawInitialMessages;
    const initialAssignments = Array.isArray(activeVideos) ? activeVideos : [];

    const secretInput = String(password || pin || '').trim();
    const newPatient = await prisma.patient.create({
      data: {
        id,
        name: String(name).trim(),
        email: normalizedEmail,
        passwordHash: secretInput ? hashPassword(secretInput) : null,
        pin: '',
        problem: String(condition).trim(),
        condition: String(condition).trim(),
        assignedDoctor: resolvedDoctorName,
        doctorId: resolvedDoctorId,
        assignedDoctorId: resolvedDoctorId,
        status: 'active',
        isActive: true,
        medicalReport: typeof medicalReport === 'object' && medicalReport !== null ? JSON.stringify(medicalReport) : (medicalReport || null),
        adherenceScore: 0,
        consistencyStreak: 0,
        messages: {
          create: initialMessages.map((m, idx) => ({
            id: m.id || `m_${Date.now()}_${idx}`,
            sender: m.sender || 'doctor',
            sender_id: m.sender_id || (m.sender === 'doctor' ? 'doctor' : id),
            receiver_id: m.receiver_id || (m.sender === 'doctor' ? id : 'doctor'),
            text: m.text || '',
            message_text: m.text || '',
            videoUrl: m.videoUrl || null,
            thumbnail: m.thumbnail || null,
            title: m.title || null,
            timestamp: m.timestamp || new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          })),
        },
        activeVideos: {
          create: initialAssignments.map((v, idx) => ({
            id: v.id || `v_${Date.now()}_${idx}`,
            videoId: v.videoId || null,
            title: v.title,
            duration: v.duration || '2:00',
            thumbnail: v.thumbnail || null,
            videoUrl: v.videoUrl,
            sets: v.sets || 3,
            reps: v.reps || 10,
            notes: v.notes || 'Controlled upper-body rehabilitation routine.',
            dateAssigned: v.dateAssigned || new Date().toISOString().split('T')[0],
          })),
        },
      },
      include: {
        activeVideos: { include: { video: true } },
        messages: true,
        exerciseLogs: { include: { assignment: true } },
        painLogs: true,
      },
    });

    const formattedPatient = {
      ...formatPatientRecord(newPatient),
      progressData: [],
    };

    const io = req.app.get('io');
    if (io) {
      io.emit('patient_created', formattedPatient);
      io.emit('new_notification', {
        id: `notif_${Date.now()}`,
        patientId: formattedPatient.id,
        patientName: formattedPatient.name,
        patientCondition: formattedPatient.condition,
        title: 'New Patient Registration',
        message: `${formattedPatient.name} registered for ${formattedPatient.condition}${assignedDoctor ? ` (Assigned: ${assignedDoctor})` : ' (Unassigned)'}.`,
        time: 'Just now',
        type: 'alert',
        isUnread: true,
      });
    }

    res.status(201).json(formattedPatient);
  } catch (error) {
    if (isDbConnectionError(error)) {
      const {
        name,
        email = null,
        password = null,
        pin = '',
        condition,
        assignedDoctor = null,
        assignedDoctorId = null,
        medicalReport = null,
        messages = [],
        activeVideos = [],
        id: customId,
      } = req.body;
      if (!name || !condition) {
        return res.status(400).json({ error: 'Name and condition are required' });
      }
      const normalizedEmail = email ? String(email).trim().toLowerCase() : null;
      const secretInput = String(password || pin || '').trim();
      const created = await mutateLocalStore((db) => {
        if (normalizedEmail && db.patients.some((p) => p.email === normalizedEmail)) {
          const dup = new Error('A patient with that email already exists.');
          dup.status = 409;
          throw dup;
        }
        const matchedDoctor = matchDoctorForPatient({ assignedDoctor, assignedDoctorId }, db.doctors);
        const id = customId || `p${Date.now()}`;
        const rawLocalMessages = Array.isArray(messages) ? messages.filter((m) => m && m.text) : [];
        const hasDoctorWelcome = rawLocalMessages.some((m) => (m.sender || m.sender_id) === 'doctor');
        const defaultWelcome = !hasDoctorWelcome
          ? buildDoctorWelcomeMessage(
              id,
              String(name).trim(),
              String(condition).trim(),
              matchedDoctor || { id: assignedDoctorId, name: assignedDoctor }
            )
          : null;
        const initialLocalMessages = defaultWelcome ? [defaultWelcome, ...rawLocalMessages] : rawLocalMessages;
        const record = {
          id,
          name: String(name).trim(),
          email: normalizedEmail,
          passwordHash: secretInput ? hashPassword(secretInput) : null,
          pin: '',
          problem: String(condition).trim(),
          condition: String(condition).trim(),
          assignedDoctor: assignedDoctor ?? matchedDoctor?.name ?? null,
          doctorId: assignedDoctorId ?? matchedDoctor?.id ?? null,
          assignedDoctorId: assignedDoctorId ?? matchedDoctor?.id ?? null,
          status: 'active',
          isActive: true,
          medicalReport: medicalReport || null,
          adherenceScore: 0,
          consistencyStreak: 0,
          messages: initialLocalMessages,
          activeVideos: Array.isArray(activeVideos) ? activeVideos : [],
          exerciseLogs: [],
          painLogs: [],
          createdAt: new Date().toISOString(),
        };
        db.patients.push(record);
        return formatPatientRecord(record);
      }).catch((e) => {
        if (e.status === 409) {
          res.status(409).json({ error: e.message });
          return null;
        }
        throw e;
      });
      if (!created) return;
      const formattedPatient = { ...created, progressData: [] };
      const io = req.app.get('io');
      if (io) io.emit('patient_created', formattedPatient);
      return res.status(201).json(formattedPatient);
    }
    console.error('Error creating patient:', error);
    res.status(500).json({ error: 'Failed to create patient' });
  }
};

export const updatePatient = async (req, res) => {
  try {
    const { id } = req.params;
    const { name, condition, assignedDoctor, assignedDoctorId, status } = req.body;

    const updated = await prisma.patient.update({
      where: { id },
      data: {
        ...(name !== undefined && { name }),
        ...(condition !== undefined && { condition }),
        ...(assignedDoctor !== undefined && { assignedDoctor }),
        ...(assignedDoctorId !== undefined && { assignedDoctorId }),
        ...(status !== undefined && { status }),
      },
      include: {
        activeVideos: { include: { video: true }, orderBy: { createdAt: 'desc' } },
        messages: { orderBy: { createdAt: 'asc' } },
        exerciseLogs: {
          include: { assignment: true },
          orderBy: { completedAt: 'desc' },
        },
        painLogs: {
          orderBy: { createdAt: 'desc' },
        },
      },
    });

    const formatted = formatPatientRecord(updated);
    const io = req.app.get('io');
    if (io) {
      io.emit('patient_updated', formatted);
    }

    res.json(formatted);
  } catch (error) {
    if (isDbConnectionError(error)) {
      const { id } = req.params;
      const { name, condition, assignedDoctor, assignedDoctorId, status } = req.body;
      const updated = await mutateLocalStore((db) => {
        const idx = db.patients.findIndex((p) => p.id === id);
        if (idx === -1) return null;
        const curr = db.patients[idx];
        db.patients[idx] = {
          ...curr,
          ...(name !== undefined && { name }),
          ...(condition !== undefined && { condition }),
          ...(assignedDoctor !== undefined && { assignedDoctor }),
          ...(assignedDoctorId !== undefined && { assignedDoctorId }),
          ...(status !== undefined && { status }),
        };
        return formatPatientRecord(db.patients[idx]);
      });
      if (!updated) return res.status(404).json({ error: 'Patient not found' });
      const io = req.app.get('io');
      if (io) io.emit('patient_updated', updated);
      return res.json(updated);
    }
    console.error('Error updating patient:', error);
    res.status(500).json({ error: 'Failed to update patient' });
  }
};

export const deletePatient = async (req, res) => {
  try {
    const { id } = req.params;
    await prisma.patient.delete({ where: { id } });
    markSeededPatientDeleted(id);
    const io = req.app.get('io');
    if (io) {
      io.emit('patient_deleted', { id });
    }
    res.json({ message: 'Patient removed successfully', id });
  } catch (error) {
    if (isDbConnectionError(error)) {
      const { id } = req.params;
      await mutateLocalStore((db) => {
        db.patients = db.patients.filter((p) => p.id !== id);
      });
      markSeededPatientDeleted(id);
      const io = req.app.get('io');
      if (io) io.emit('patient_deleted', { id });
      return res.json({ message: 'Patient removed successfully', id });
    }
    console.error('Error deleting patient:', error);
    res.status(500).json({ error: 'Failed to delete patient' });
  }
};

export const completeExercise = async (req, res) => {
  try {
    const { id: patientId } = req.params;
    const {
      assignmentId,
      exerciseId,
      painLevel = 0,
      sets = 3,
      reps = 10,
      repsCompleted,
      date,
      completedAt,
      notes = '',
      title: fallbackTitle,
    } = req.body;

    const patient = await prisma.patient.findUnique({
      where: { id: patientId },
      include: { activeVideos: true },
    });

    if (!patient) {
      return res.status(404).json({ error: 'Patient not found' });
    }

    const canonicalExerciseId = exerciseId ? (canonicalizeTrackerProfile(exerciseId) || exerciseId) : null;
    let assignment = patient.activeVideos.find(
      (a) =>
        a.id === assignmentId ||
        (canonicalExerciseId && (a.videoId === canonicalExerciseId || a.videoId === exerciseId))
    );

    if (!assignment) {
      const dbVideo = canonicalExerciseId
        ? await prisma.exerciseVideo.findUnique({ where: { id: canonicalExerciseId } })
        : null;
      const catalogMatch =
        dbVideo ||
        VERIFIED_VIDEO_CATALOG.find(
          (v) =>
            v.id === canonicalExerciseId ||
            v.id === exerciseId ||
            v.id === assignmentId ||
            v.title.toLowerCase() === String(fallbackTitle || '').toLowerCase()
        );
      if (!catalogMatch) {
        return res.status(404).json({ error: 'Prescribed verified routine not found for this patient' });
      }
      if (!dbVideo) {
        await prisma.exerciseVideo.upsert({
          where: { id: catalogMatch.id },
          update: {},
          create: catalogMatch,
        });
      }
      assignment = await prisma.assignment.create({
        data: {
          id: assignmentId || `assign-${Date.now()}`,
          patientId,
          videoId: catalogMatch.id,
          title: catalogMatch.title,
          duration: catalogMatch.duration,
          thumbnail: catalogMatch.thumbnail,
          videoUrl: catalogMatch.videoUrl,
          sets: Number(sets) || catalogMatch.defaultSets || 3,
          reps: Number(reps) || catalogMatch.defaultReps || 10,
          dateAssigned: toLocalDateKey(new Date()),
          status: 'active',
        },
      });
    }

    const loggedDateKey = toLocalDateKey(date || completedAt || new Date());
    const completedTimestamp = completedAt
      ? new Date(completedAt)
      : date && /^\d{4}-\d{2}-\d{2}$/.test(date) && date !== toLocalDateKey(new Date())
        ? new Date(`${date}T12:00:00`)
        : new Date();

    const actualRepsCompleted = Math.max(0, Number(repsCompleted ?? reps ?? 0) || 0);

    const logId = `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const createdLog = await prisma.exerciseLog.create({
      data: {
        id: logId,
        patientId,
        assignmentId: assignment.id,
        title: assignment.title,
        painLevel: Number(painLevel) || 0,
        sets: Number(sets) || 3,
        reps: actualRepsCompleted,
        notes: notes || '',
        completedAt: completedTimestamp,
      },
      include: { assignment: true },
    });

    await prisma.assignment.update({
      where: { id: assignment.id },
      data: {
        lastCompletedDate: loggedDateKey,
        completionCount: { increment: 1 },
      },
    });

    const allLogs = await prisma.exerciseLog.findMany({
      where: { patientId },
      include: { assignment: true },
      orderBy: { completedAt: 'desc' },
    });

    const formattedLogs = allLogs.map(formatLogRecord);
    const metrics = computeBackendAnalytics(formattedLogs);

    const updatedPatient = await prisma.patient.update({
      where: { id: patientId },
      data: {
        consistencyStreak: metrics.consistencyStreak,
        adherenceScore: metrics.adherenceScore,
      },
      include: {
        activeVideos: { include: { video: true }, orderBy: { createdAt: 'desc' } },
        messages: { orderBy: { createdAt: 'asc' } },
        exerciseLogs: { include: { assignment: true }, orderBy: { completedAt: 'desc' } },
        painLogs: { orderBy: { createdAt: 'desc' } },
      },
    });

    const cleanUpdatedPatient = formatPatientRecord(updatedPatient);

    const notifId = `n-${Date.now()}`;
    const isHighPain = Number(painLevel) >= 7;
    const readableTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    const notification = await prisma.notification.create({
      data: {
        id: notifId,
        patientId,
        patientName: patient.name,
        patientCondition: patient.condition,
        title: isHighPain ? 'High Pain Flare-up Alert' : 'Exercise Routine Completed',
        message: isHighPain
          ? `Reported high pain (${painLevel}/10) during "${assignment.title}". Notes: ${notes || 'None'}`
          : `Completed ${actualRepsCompleted} reps across ${sets} sets for "${assignment.title}". Pain score: ${painLevel}/10.`,
        type: isHighPain ? 'alert' : 'exercise',
        time: `Today ${readableTime}`,
        isUnread: true,
      },
    });

    const io = req.app.get('io');
    if (io) {
      io.emit('new_notification', notification);
      io.emit('patient_updated', cleanUpdatedPatient);
      io.to(`patient-${patientId}`).emit('exercise_logged', {
        log: formatLogRecord(createdLog),
        patient: cleanUpdatedPatient,
      });
    }

    res.json({
      success: true,
      log: formatLogRecord(createdLog),
      patient: cleanUpdatedPatient,
      notification,
    });
  } catch (error) {
    if (isDbConnectionError(error)) {
      const { id: patientId } = req.params;
      const {
        assignmentId,
        exerciseId,
        painLevel = 0,
        sets = 3,
        reps = 10,
        repsCompleted,
        date,
        completedAt,
        notes = '',
        title: fallbackTitle,
      } = req.body;
      const result = await mutateLocalStore((db) => {
        const idx = db.patients.findIndex((p) => p.id === patientId);
        if (idx === -1) return null;
        const patient = db.patients[idx];
        const canonicalExerciseId = exerciseId ? (canonicalizeTrackerProfile(exerciseId) || exerciseId) : null;
        const assignment = (patient.activeVideos || []).find(
          (a) => a.id === assignmentId || (canonicalExerciseId && (a.videoId === canonicalExerciseId || a.videoId === exerciseId))
        ) || {
          id: assignmentId || canonicalExerciseId || `assign-${Date.now()}`,
          videoId: canonicalExerciseId || exerciseId,
          title: fallbackTitle || canonicalExerciseId || 'Physical Therapy Routine',
        };
        const completedTimestamp = completedAt ? new Date(completedAt).toISOString() : new Date().toISOString();
        const actualRepsCompleted = Math.max(0, Number(repsCompleted ?? reps ?? 0) || 0);
        const log = {
          id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          patientId,
          assignmentId: assignment.id,
          exerciseId: canonicalExerciseId || assignment.videoId || exerciseId,
          title: assignment.title,
          painLevel: Number(painLevel) || 0,
          sets: Number(sets) || 3,
          reps: actualRepsCompleted,
          repsCompleted: actualRepsCompleted,
          notes: notes || '',
          completedAt,
          date: toLocalDateKey(date || completedTimestamp),
        };
        patient.exerciseLogs = [log, ...(patient.exerciseLogs || [])];
        const cleanUpdatedPatient = formatPatientRecord(patient);
        const isHighPain = Number(painLevel) >= 7;
        const notification = {
          id: `n-${Date.now()}`,
          patientId,
          patientName: patient.name,
          patientCondition: patient.condition,
          title: isHighPain ? 'High Pain Flare-up Alert' : 'Exercise Routine Completed',
          message: `Completed ${actualRepsCompleted} reps across ${sets} sets for "${assignment.title}". Pain score: ${painLevel}/10.`,
          type: isHighPain ? 'alert' : 'exercise',
          time: `Today ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
          isUnread: true,
        };
        return { log, cleanUpdatedPatient, notification };
      });
      if (!result) return res.status(404).json({ error: 'Patient not found' });
      return res.json({
        success: true,
        log: result.log,
        patient: result.cleanUpdatedPatient,
        notification: result.notification,
      });
    }
    console.error('Error completing exercise:', error);
    res.status(500).json({ error: 'Failed to record exercise completion' });
  }
};
