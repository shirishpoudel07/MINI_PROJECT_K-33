import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hashPassword } from './password.js';
import { getDoctorSeedPin, getPatientSeedPin } from './dbFallback.js';
import { INITIAL_HOSPITAL_DOCTORS } from '../controllers/doctorController.js';
import { VERIFIED_VIDEO_CATALOG } from '../controllers/videoController.js';
import { buildDoctorWelcomeMessage } from '../controllers/patientController.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const STORE_PATH = path.resolve(__dirname, '../../.local-db.json');

let storeQueue = Promise.resolve();

function buildInitialStore() {
  const doctorPin = getDoctorSeedPin();
  const patientPin = getPatientSeedPin();
  const now = new Date().toISOString();
  const defaultDoc = INITIAL_HOSPITAL_DOCTORS[0];
  const initialWelcomeMsg = buildDoctorWelcomeMessage(
    'p1',
    'Shirish Poudel',
    'Shoulder Rehab',
    defaultDoc
  );

  return {
    doctors: INITIAL_HOSPITAL_DOCTORS.map((d) => ({
      ...d,
      pin: '',
      isActive: true,
      lastActiveAt: null,
      passwordHash: doctorPin ? hashPassword(doctorPin) : null,
      createdAt: now,
    })),
    patients: [
      {
        id: 'p1',
        name: 'Shirish Poudel',
        email: 'shirish.poudel@virtuheal.patient',
        pin: '',
        passwordHash: patientPin ? hashPassword(patientPin) : null,
        problem: 'Shoulder Rehab',
        condition: 'Upper-Body Shoulder & Elbow Tele-Rehab',
        assignedDoctor: 'Dr. Alex Vance, PT, DPT, PhD',
        assignedDoctorId: 'doc_1',
        doctorId: 'doc_1',
        status: 'active',
        isActive: true,
        adherenceScore: 0,
        consistencyStreak: 0,
        medicalReport: null,
        activeVideos: [],
        messages: [initialWelcomeMsg],
        exerciseLogs: [],
        painLogs: [],
        createdAt: now,
      },
    ],
    videos: VERIFIED_VIDEO_CATALOG.map((v, idx) => ({
      ...v,
      isActive: true,
      createdAt: new Date(1700000000000 + idx * 100).toISOString(),
    })),
    notifications: [],
  };
}

export async function readLocalStore() {
  try {
    const raw = await fs.readFile(STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed && Array.isArray(parsed.doctors) && Array.isArray(parsed.patients) && Array.isArray(parsed.videos)) {
      return parsed;
    }
  } catch {}

  const fresh = buildInitialStore();
  await fs.writeFile(STORE_PATH, JSON.stringify(fresh, null, 2), 'utf8');
  return fresh;
}

export function mutateLocalStore(mutator) {
  const next = storeQueue.then(async () => {
    const db = await readLocalStore();
    const result = await mutator(db);
    await fs.writeFile(STORE_PATH, JSON.stringify(db, null, 2), 'utf8');
    return result;
  });
  storeQueue = next.catch(() => {});
  return next;
}
