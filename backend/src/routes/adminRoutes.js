import express, { Router } from 'express';
import {
  verifyPasscode,
  requireAdminPasscode,
  getAdminOverview,
  createAdminDoctor,
  updateAdminDoctor,
  toggleAdminDoctorStatus,
  createAdminPatient,
  updateAdminPatient,
  toggleAdminPatientStatus,
  reassignAdminPatientDoctor,
  allotPatientExercises,
  clearAdminPatientMessages,
  deleteAdminPatient,
  uploadVideoFile,
  createLibraryVideo,
  updateLibraryVideo,
  reorderLibraryVideos,
  deleteLibraryVideo,
} from '../controllers/adminController.js';

const router = Router();

router.post('/verify', verifyPasscode);

// Protected Hospital Admin routes (requires x-admin-passcode header)
router.use(requireAdminPasscode);

router.get('/overview', getAdminOverview);

// Tab 1: Doctors
router.post('/doctors', createAdminDoctor);
router.patch('/doctors/:id', updateAdminDoctor);
router.patch('/doctors/:id/status', toggleAdminDoctorStatus);

// Tab 2: Patients & Allotment
router.post('/patients', createAdminPatient);
router.patch('/patients/:id', updateAdminPatient);
router.patch('/patients/:id/status', toggleAdminPatientStatus);
router.patch('/patients/:id/assign', reassignAdminPatientDoctor);
router.put('/patients/:id/exercises', allotPatientExercises);
router.delete('/patients/:id/messages', clearAdminPatientMessages);
router.delete('/patients/:id', deleteAdminPatient);

// Tab 3: Video Library
router.post(
  '/videos/upload',
  express.raw({ type: ['video/*', 'application/octet-stream'], limit: '100mb' }),
  uploadVideoFile
);
router.post('/videos', createLibraryVideo);
router.put('/videos/reorder', reorderLibraryVideos);
router.patch('/videos/:id', updateLibraryVideo);
router.delete('/videos/:id', deleteLibraryVideo);

export default router;
