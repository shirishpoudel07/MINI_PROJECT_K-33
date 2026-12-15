import { Router } from 'express';
import {
  getPatients,
  getPatientById,
  createPatient,
  updatePatient,
  deletePatient,
  completeExercise,
  loginPatient,
  registerPatient,
} from '../controllers/patientController.js';
import { assignVideoToPatient } from '../controllers/assignmentController.js';
import { allotPatientExercises } from '../controllers/adminController.js';
import { getPatientMessages, sendMessage } from '../controllers/messageController.js';

const router = Router();

// Patient auth & CRUD
router.post('/register', registerPatient);
router.post('/login', loginPatient);
router.get('/', getPatients);
router.post('/', createPatient);
router.get('/:id', getPatientById);
router.patch('/:id', updatePatient);
router.delete('/:id', deletePatient);

// Nested resource: Exercises / Assignments
router.post('/:id/assignments', assignVideoToPatient);
router.put('/:id/exercises', allotPatientExercises);
router.post('/:id/complete-exercise', completeExercise);

// Nested resource: Messages / Chat
router.get('/:id/messages', getPatientMessages);
router.post('/:id/messages', sendMessage);

export default router;
