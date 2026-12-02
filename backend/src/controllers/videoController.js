import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import prisma from '../prisma.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * Resolve the YouTube Data API v3 key dynamically from process.env, backend/.env, or root .env
 * so adding/updating the key works without needing stale Vite caches.
 */
function resolveYouTubeApiKey() {
  let key = (process.env.YOUTUBE_API_KEY || process.env.VITE_YOUTUBE_API_KEY || '').trim();
  if (!key) {
    const candidates = [
      path.resolve(__dirname, '../../.env'),
      path.resolve(__dirname, '../../../.env'),
    ];
    for (const envPath of candidates) {
      dotenv.config({ path: envPath, override: true });
    }
    key = (process.env.YOUTUBE_API_KEY || process.env.VITE_YOUTUBE_API_KEY || '').trim();
  }
  return key;
}

export const searchYouTubeVideos = async (req, res) => {
  try {
    const query = String(req.query.q || '').trim();
    if (!query) {
      return res.status(400).json({ error: 'Search query is required.' });
    }

    const apiKey = resolveYouTubeApiKey();
    if (!apiKey) {
      return res.status(503).json({
        error: 'YouTube Data API v3 key is not configured in .env or backend/.env.',
      });
    }

    const url = `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&videoEmbeddable=true&safeSearch=strict&maxResults=6&q=${encodeURIComponent(
      `${query} physical therapy rehabilitation exercise`
    )}&key=${encodeURIComponent(apiKey)}`;

    const response = await fetch(url);
    const data = await response.json();

    if (!response.ok) {
      const reason = data?.error?.errors?.[0]?.reason || '';
      const rawMsg = data?.error?.message || '';
      if (response.status === 403 || reason.includes('quota') || reason.includes('Limit')) {
        return res.status(403).json({
          error:
            'YouTube Data API quota exceeded or key restricted. Please try again later or prescribe from the curated Clinical Video Library below.',
        });
      }
      return res.status(response.status).json({
        error: rawMsg || `YouTube search failed (HTTP ${response.status}).`,
      });
    }

    return res.json({ items: data?.items || [] });
  } catch (error) {
    console.error('Error proxying YouTube search:', error);
    return res.status(500).json({ error: 'Failed to search YouTube rehabilitation videos.' });
  }
};

export const getVideos = async (req, res) => {
  try {
    const { category, search } = req.query;
    const where = {};

    if (category) {
      where.category = category;
    }

    if (search) {
      where.title = {
        contains: search,
        mode: 'insensitive'
      };
    }

    const videos = await prisma.exerciseVideo.findMany({
      where,
      orderBy: { id: 'asc' }
    });
    res.json(videos);
  } catch (error) {
    console.error('Error fetching videos:', error);
    res.status(500).json({ error: 'Failed to fetch exercise videos' });
  }
};

export const getVideoById = async (req, res) => {
  try {
    const { id } = req.params;
    const video = await prisma.exerciseVideo.findUnique({
      where: { id }
    });

    if (!video) {
      return res.status(404).json({ error: 'Video not found' });
    }

    res.json(video);
  } catch (error) {
    console.error('Error fetching video:', error);
    res.status(500).json({ error: 'Failed to fetch video' });
  }
};

export const createVideo = async (req, res) => {
  try {
    const { title, duration, thumbnail, videoUrl, category, description } = req.body;
    if (!title || !videoUrl) {
      return res.status(400).json({ error: 'Title and videoUrl are required' });
    }

    const id = `vid_${Date.now()}`;
    const video = await prisma.exerciseVideo.create({
      data: {
        id,
        title,
        duration: duration || '2:00',
        thumbnail: thumbnail || 'https://images.unsplash.com/photo-1571019614242-c5c5dee9f50b?auto=format&fit=crop&w=800&q=80',
        videoUrl,
        category: category || 'General Rehabilitation',
        description: description || ''
      }
    });

    res.status(201).json(video);
  } catch (error) {
    console.error('Error creating video:', error);
    res.status(500).json({ error: 'Failed to create exercise video' });
  }
};

