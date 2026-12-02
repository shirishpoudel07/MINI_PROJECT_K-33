import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

const initialPatients = [
  {
    id: 'p1',
    name: 'Shirish Poudel',
    condition: 'Upper Body & Cervical Physical Therapy Rehab',
    adherenceScore: 92,
    consistencyStreak: 14,
    activeVideos: [
      { id: 'ex-cv-001', videoId: 'ex-cv-001', title: 'Seated Active Shoulder Abduction', dateAssigned: '2026-11-16', thumbnail: 'https://img.youtube.com/vi/F_e3U4-Hbr8/hqdefault.jpg', videoUrl: 'https://www.youtube.com/embed/F_e3U4-Hbr8', duration: '2:00', category: 'Shoulder Mobility', target: 'Deltoids, Shoulder Joint', instructions: 'Sit up straight facing the camera. Raise either arm smoothly out to the side until your wrist reaches shoulder level or higher, then lower back down.', sets: 2, reps: 10 },
      { id: 'ex-cv-002', videoId: 'ex-cv-002', title: 'Seated Elbow Flexion', dateAssigned: '2026-11-17', thumbnail: 'https://img.youtube.com/vi/Hs6FQNoI2TM/hqdefault.jpg', videoUrl: 'https://www.youtube.com/embed/Hs6FQNoI2TM', duration: '1:45', category: 'Elbow Mobility', target: 'Shoulder-Elbow-Wrist angle (flexion <= 85°, extension >= 125°)', instructions: 'Keep your upper arm steady at your side. Curl your hand up toward your shoulder (<= 85°), then extend smoothly back down (>= 125°).', sets: 3, reps: 12 },
      { id: 'ex-cv-003', videoId: 'ex-cv-003', title: 'Seated Overhead Reach', dateAssigned: '2026-11-18', thumbnail: 'https://img.youtube.com/vi/QBm72rJ9pnA/hqdefault.jpg', videoUrl: 'https://www.youtube.com/embed/QBm72rJ9pnA', duration: '2:00', category: 'Shoulder Range of Motion', target: 'Overhead wrist elevation above shoulder level', instructions: 'Start with your hand at comfortable resting height. Reach smoothly upward past shoulder level, then lower back down with control.', sets: 3, reps: 10 },
      { id: 'ex-cv-005', videoId: 'ex-cv-005', title: 'Seated Scapular Retraction', dateAssigned: '2026-11-18', thumbnail: 'https://img.youtube.com/vi/hJffqKmfnfA/hqdefault.jpg', videoUrl: 'https://www.youtube.com/embed/hJffqKmfnfA', duration: '2:15', category: 'Posture & Strengthening', target: 'Upper-body posture & shoulder alignment hold', instructions: 'Sit tall facing the camera. Gently squeeze your shoulder blades back and together while keeping shoulders relaxed, hold 2 seconds, then release.', sets: 3, reps: 10 },
      { id: 'ex-cv-004', videoId: 'ex-cv-004', title: 'Shoulder Wall Crawls', dateAssigned: '2026-11-18', thumbnail: 'https://img.youtube.com/vi/kuJjYd-rdww/hqdefault.jpg', videoUrl: 'https://www.youtube.com/embed/kuJjYd-rdww', duration: '2:10', category: 'Range of Motion', target: 'Controlled upward shoulder/wrist elevation', instructions: 'Sit or stand angled to the camera/wall. Walk or elevate your hand smoothly upward past shoulder height, then lower slowly back down.', sets: 3, reps: 8 },
      { id: 'vid_8', videoId: 'vid_8', title: 'Shoulder External Rotation Drill', dateAssigned: '2026-11-18', thumbnail: 'https://img.youtube.com/vi/MD-ddObx9QA/hqdefault.jpg', videoUrl: 'https://www.youtube.com/embed/MD-ddObx9QA', duration: '1:50', category: 'Rotator Cuff Stabilization', target: 'Infraspinatus, Teres Minor, Rotator Cuff', instructions: 'Keep elbow pinned at 90 degrees against ribs, rotate forearm outward smoothly, then return cleanly.', sets: 3, reps: 10 }
    ],
    messages: [
      { id: 'm1', sender: 'doctor', text: 'Hi Shirish, welcome to your upper-body physical therapy program. How are your shoulders and elbows feeling today?', timestamp: '09:00 AM' },
      { id: 'm2', sender: 'patient', text: 'Hi Dr. Vance, my shoulder mobility is improving, and doing the seated scapular retractions has been helping my posture a lot.', timestamp: '10:15 AM' },
      {
        id: 'm3',
        sender: 'doctor',
        text: "Excellent progress Shirish! I've assigned your upper-body routine starting with Seated Active Shoulder Abduction. Follow the real-time AI biomechanics coach for rep tracking.",
        youtubeId: 'F_e3U4-Hbr8',
        videoUrl: 'https://www.youtube.com/embed/F_e3U4-Hbr8',
        thumbnail: 'https://img.youtube.com/vi/F_e3U4-Hbr8/hqdefault.jpg',
        title: 'Seated Active Shoulder Abduction',
        timestamp: '10:30 AM'
      }
    ],
    progressData: [
      { day: 'Mon', score: 72, sortOrder: 0 }, { day: 'Tue', score: 78, sortOrder: 1 }, { day: 'Wed', score: 82, sortOrder: 2 },
      { day: 'Thu', score: 85, sortOrder: 3 }, { day: 'Fri', score: 88, sortOrder: 4 }, { day: 'Sat', score: 92, sortOrder: 5 }, { day: 'Sun', score: 88, sortOrder: 6 }
    ]
  }
];

const availableVideos = [
  { id: 'ex-cv-001', title: 'Seated Active Shoulder Abduction', duration: '2:00', thumbnail: 'https://img.youtube.com/vi/F_e3U4-Hbr8/hqdefault.jpg', videoUrl: 'https://www.youtube.com/embed/F_e3U4-Hbr8', category: 'Shoulder Mobility' },
  { id: 'ex-cv-002', title: 'Seated Elbow Flexion', duration: '1:45', thumbnail: 'https://img.youtube.com/vi/Hs6FQNoI2TM/hqdefault.jpg', videoUrl: 'https://www.youtube.com/embed/Hs6FQNoI2TM', category: 'Elbow Mobility' },
  { id: 'ex-cv-003', title: 'Seated Overhead Reach', duration: '2:00', thumbnail: 'https://img.youtube.com/vi/QBm72rJ9pnA/hqdefault.jpg', videoUrl: 'https://www.youtube.com/embed/QBm72rJ9pnA', category: 'Shoulder Range of Motion' },
  { id: 'ex-cv-005', title: 'Seated Scapular Retraction', duration: '2:15', thumbnail: 'https://img.youtube.com/vi/hJffqKmfnfA/hqdefault.jpg', videoUrl: 'https://www.youtube.com/embed/hJffqKmfnfA', category: 'Posture & Strengthening' },
  { id: 'ex-cv-004', title: 'Shoulder Wall Crawls', duration: '2:10', thumbnail: 'https://img.youtube.com/vi/kuJjYd-rdww/hqdefault.jpg', videoUrl: 'https://www.youtube.com/embed/kuJjYd-rdww', category: 'Range of Motion' },
  { id: 'vid_8', title: 'Shoulder External Rotation Drill', duration: '1:50', thumbnail: 'https://img.youtube.com/vi/MD-ddObx9QA/hqdefault.jpg', videoUrl: 'https://www.youtube.com/embed/MD-ddObx9QA', category: 'Rotator Cuff Stabilization' }
];

const initialNotifications = [
  {
    id: 'n1',
    patientId: 'p1',
    patientName: 'Shirish Poudel',
    patientCondition: 'Upper Body & Cervical Physical Therapy Rehab',
    title: 'Exercise Routine Completed',
    message: 'Completed 2 sets of Seated Active Shoulder Abductions with 96% form compliance.',
    time: '12 mins ago',
    type: 'exercise',
    isUnread: true
  },
  {
    id: 'n2',
    patientId: 'p1',
    patientName: 'Shirish Poudel',
    patientCondition: 'Upper Body & Cervical Physical Therapy Rehab',
    title: 'Recovery Milestone Achieved',
    message: 'Shirish reached a 14-day adherence streak under Dr. Alex Vance.',
    time: '45 mins ago',
    type: 'milestone',
    isUnread: true
  },
  {
    id: 'n3',
    patientId: 'p1',
    patientName: 'Shirish Poudel',
    patientCondition: 'ACL Reconstruction & Knee Recovery',
    title: 'Patient Message',
    message: '"Hi Dr. Alex, the swelling is reducing nicely after today\'s heel slides."',
    time: '1 hour ago',
    type: 'message',
    isUnread: false
  }
];

const initialSchedule = [
  { patientId: 'p1', name: 'Shirish Poudel', type: 'Telehealth Evaluation & ROM Check', time: '10:00 AM', status: 'upcoming' }
];

async function seed() {
  console.log('🌱 Starting physical therapy database seed...');

  // Clean existing tables in reverse dependency order
  await prisma.notification.deleteMany();
  await prisma.scheduleItem.deleteMany();
  await prisma.progress.deleteMany();
  await prisma.message.deleteMany();
  await prisma.assignment.deleteMany();
  await prisma.exerciseVideo.deleteMany();
  await prisma.patient.deleteMany();
  await prisma.doctorProfile.deleteMany();

  // 1. Seed Doctor Profile
  await prisma.doctorProfile.create({
    data: {
      id: 'doc-1',
      name: 'Dr. Alex Mercer, PT, DPT',
      title: 'Chief Physical Therapist & Clinic Director',
      avatar: 'https://images.unsplash.com/photo-1622253692010-333f2da6031d?auto=format&fit=crop&w=400&q=80',
      clinic: 'VirtuHeal Orthopedic & Sports Rehabilitation',
      email: 'alex.mercer@virtuheal.clinic',
      phone: '+1 (555) 349-8821',
      license: 'PT-CA-889421',
      specialties: 'Post-Surgical ACL, Total Joint Arthroplasty, Rotator Cuff Rehabilitation, Spinal Mechanics',
      workingHours: 'Monday - Friday: 08:00 AM - 05:30 PM',
      bio: 'Board-certified clinical specialist with over 12 years of sports orthopedic and complex post-operative physical rehabilitation experience.'
    }
  });

  // 2. Seed Real Physiotherapy Exercise Videos
  for (const video of availableVideos) {
    await prisma.exerciseVideo.create({
      data: video
    });
  }
  console.log(`✅ Seeded ${availableVideos.length} genuine physiotherapy videos.`);

  // 3. Seed Patients, Assignments, Messages, and Progress
  for (const patient of initialPatients) {
    const { activeVideos, messages, progressData, ...patientInfo } = patient;
    
    await prisma.patient.create({
      data: {
        ...patientInfo,
        activeVideos: {
          create: activeVideos.map(v => ({
            id: v.id,
            videoId: v.videoId || null,
            title: v.title,
            duration: v.duration,
            thumbnail: v.thumbnail,
            videoUrl: v.videoUrl,
            dateAssigned: v.dateAssigned,
            status: 'active'
          }))
        },
        messages: {
          create: messages.map(m => ({
            id: m.id,
            sender: m.sender,
            text: m.text,
            videoUrl: m.videoUrl || null,
            thumbnail: m.thumbnail || null,
            title: m.title || null,
            timestamp: m.timestamp
          }))
        },
        progressData: {
          create: progressData.map(p => ({
            day: p.day,
            score: p.score,
            sortOrder: p.sortOrder
          }))
        }
      }
    });
  }
  console.log(`✅ Seeded ${initialPatients.length} patients with authentic clinical recovery plans.`);

  // 4. Seed Notifications
  for (const notif of initialNotifications) {
    await prisma.notification.create({
      data: notif
    });
  }
  console.log(`✅ Seeded ${initialNotifications.length} clinical notifications.`);

  // 5. Seed Schedule
  for (const item of initialSchedule) {
    await prisma.scheduleItem.create({
      data: item
    });
  }
  console.log(`✅ Seeded ${initialSchedule.length} schedule items.`);

  console.log('🎉 Physical therapy database seeding completed successfully!');
}

seed()
  .catch((e) => {
    console.error('❌ Seeding error:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
