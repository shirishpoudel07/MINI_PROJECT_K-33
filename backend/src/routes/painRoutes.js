import { Router } from 'express';
import { getPainLogs, createPainLog, respondToPainLog } from '../controllers/painController.js';

const router = Router();

router.get('/', getPainLogs);
router.post('/', createPainLog);
router.patch('/:id/respond', respondToPainLog);

export default router;
