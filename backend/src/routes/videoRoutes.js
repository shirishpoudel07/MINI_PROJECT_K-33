import { Router } from 'express';
import { getVideos, getVideoById, createVideo, searchYouTubeVideos } from '../controllers/videoController.js';

const router = Router();

router.get('/', getVideos);
router.get('/youtube/search', searchYouTubeVideos);
router.post('/', createVideo);
router.get('/:id', getVideoById);

export default router;

