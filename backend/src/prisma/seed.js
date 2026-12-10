import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { INITIAL_HOSPITAL_DOCTORS } from '../controllers/doctorController.js';
import { VERIFIED_VIDEO_CATALOG } from '../controllers/videoController.js';
import { hashPassword } from '../utils/password.js';
import { getDoctorSeedPin, getPatientSeedPin } from '../utils/dbFallback.js';

const prisma = new PrismaClient();
const doctorSeedSecret = getDoctorSeedPin();
const patientSeedSecret = getPatientSeedPin();

const initialPatients = [
  {
    id: 'p1',
    name: 'Shirish Poudel',
    email: 'shirish.poudel@virtuheal.patient',
    pin: '',
    condition: 'Upper-Body Shoulder & Elbow Tele-Rehab',
    assignedDoctor: 'Dr. Alex Vance, PT, DPT, PhD',
    assignedDoctorId: 'doc_1',
    status: 'active',
    adherenceScore: 0,
    consistencyStreak: 0,
    activeVideos: VERIFIED_VIDEO_CATALOG.map((v) => ({
      id: v.id,
      videoId: v.id,
      title: v.title,
      dateAssigned: '2026-11-18',
      thumbnail: v.thumbnail,
      videoUrl: v.videoUrl,
      duration: v.duration,
      sets: v.defaultSets,
      reps: v.defaultReps,
      notes: v.instructions,
    })),
    messages: [],
    progressData: [],
  },
];

async function seed() {
  console.log('🌱 Starting VirtuHeal PostgreSQL seed...');

  await prisma.notification.deleteMany();
  await prisma.scheduleItem.deleteMany();
  await prisma.exerciseLog.deleteMany();
  await prisma.progress.deleteMany();
  await prisma.message.deleteMany();
  await prisma.assignment.deleteMany();
  await prisma.exerciseVideo.deleteMany();
  await prisma.patient.deleteMany();
  await prisma.doctor.deleteMany();
  await prisma.doctorProfile.deleteMany();

  // 1. Seed Hospital Doctors Roster
  for (const doc of INITIAL_HOSPITAL_DOCTORS) {
    await prisma.doctor.create({
      data: {
        ...doc,
        pin: '',
        ...(doctorSeedSecret ? { passwordHash: hashPassword(doctorSeedSecret) } : {}),
      },
    });
  }
  console.log(`✅ Seeded ${INITIAL_HOSPITAL_DOCTORS.length} hospital doctors.`);

  // 2. Seed Single DoctorProfile for legacy compatibility
  await prisma.doctorProfile.create({
    data: {
      id: 'doc-1',
      name: 'Dr. Alex Vance, PT, DPT, PhD',
      title: 'Chief of Physical Rehabilitation & Orthopedic Biomechanics',
      avatar: 'https://images.unsplash.com/photo-1622253692010-333f2da6031d?ixlib=rb-4.0.3&auto=format&fit=crop&w=600&q=80',
      clinic: 'VirtuHeal Center for Advanced Human Performance',
      email: 'dr.vance@virtuheal.med',
      phone: '+1 (555) 382-9012',
      license: 'NY-PT-049821',
      specialties: 'Upper-Body Biomechanics, Shoulder Rehabilitation, Post-Surgical Elbow Mobility',
      workingHours: 'Monday - Friday: 08:00 AM - 05:30 PM',
      bio: 'Board-certified clinical specialist in upper-body orthopedic telerehabilitation.',
    },
  });

  // 3. Seed Master Hospital Video Library (strictly 4 verified upper-body tracker profiles)
  for (const video of VERIFIED_VIDEO_CATALOG) {
    await prisma.exerciseVideo.create({
      data: video,
    });
  }
  console.log(`✅ Seeded ${VERIFIED_VIDEO_CATALOG.length} active video library entries.`);

  // 4. Seed Shirish Poudel demo patient with zero fake messages/logs
  for (const patient of initialPatients) {
    const { activeVideos, messages, progressData, ...patientInfo } = patient;
    await prisma.patient.create({
      data: {
        ...patientInfo,
        pin: '',
        ...(patientSeedSecret ? { passwordHash: hashPassword(patientSeedSecret) } : {}),
        activeVideos: {
          create: activeVideos.map((v) => ({
            id: v.id,
            videoId: v.videoId || null,
            title: v.title,
            duration: v.duration,
            thumbnail: v.thumbnail,
            videoUrl: v.videoUrl,
            sets: v.sets || 3,
            reps: v.reps || 10,
            notes: v.notes || null,
            dateAssigned: v.dateAssigned,
            status: 'active',
          })),
        },
        messages: { create: messages },
        progressData: { create: progressData },
      },
    });
  }
  console.log(`✅ Seeded ${initialPatients.length} patient profile cleanly.`);
}

seed()
  .catch((e) => {
    console.error('❌ Seeding error:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
