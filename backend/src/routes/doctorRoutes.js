import { Router } from 'express';
import {
  getDoctorProfile,
  updateDoctorProfile,
  listDoctors,
  loginDoctor,
} from '../controllers/doctorController.js';

const router = Router();

router.get('/', listDoctors);
router.post('/login', loginDoctor);
router.get('/profile', getDoctorProfile);
router.put('/profile', updateDoctorProfile);

export default router;
