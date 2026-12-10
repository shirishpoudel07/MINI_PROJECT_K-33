import { Router } from 'express';
import { getPainLogs, createPainLog } from '../controllers/painController.js';

const router = Router();

router.get('/', getPainLogs);
router.post('/', createPainLog);

export default router;
