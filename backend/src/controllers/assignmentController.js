import prisma from '../prisma.js';
import {
  VERIFIED_VIDEO_CATALOG,
  VERIFIED_TRACKER_PROFILE_SET,
  canonicalizeTrackerProfile,
  isGymOrLegacyMedia,
} from './videoController.js';

export const assignVideoToPatient = async (req, res) => {
  try {
    const { id: patientId } = req.params;
    const { videoId, youtubeId, title, duration, thumbnail, videoUrl, sets, reps, notes, detectorKey, trackingPreset, configId, trackerProfile, trackingMode, exerciseKey } = req.body;

    if (!title && !videoId) {
      return res.status(400).json({ error: 'videoId or title is required' });
    }

    if (isGymOrLegacyMedia({ title, videoUrl, thumbnail, youtubeId })) {
      return res.status(400).json({
        error: 'Only clinical physical therapy videos mapped to the 4 verified upper-body exercises may be prescribed.',
      });
    }

    const patient = await prisma.patient.findUnique({ where: { id: patientId } });
    if (!patient) {
      return res.status(404).json({ error: 'Patient not found' });
    }

    // 1. Resolve against active Hospital Video Library in DB first
    const canonicalVidLookup = videoId ? canonicalizeTrackerProfile(videoId) || String(videoId) : null;
    let dbVideo = null;
    if (canonicalVidLookup) {
      dbVideo = await prisma.exerciseVideo.findUnique({ where: { id: canonicalVidLookup } });
      if (!dbVideo && videoId && canonicalVidLookup !== String(videoId)) {
        dbVideo = await prisma.exerciseVideo.findUnique({ where: { id: String(videoId) } });
      }
    }
    if (!dbVideo && title) {
      dbVideo = await prisma.exerciseVideo.findFirst({
        where: { title: { equals: String(title), mode: 'insensitive' } },
      });
    }

    const canonicalRequestedTracker = canonicalizeTrackerProfile(
      detectorKey || trackingMode || exerciseKey || trackerProfile || configId || trackingPreset || videoId
    );
    const catalogFallback = !dbVideo
      ? VERIFIED_VIDEO_CATALOG.find(
          (v) =>
            v.id === canonicalRequestedTracker ||
            v.id === canonicalVidLookup ||
            v.title.toLowerCase() === String(title || '').toLowerCase()
        )
      : null;

    if (!dbVideo && !catalogFallback) {
      return res.status(400).json({
        error: 'Only verified videos linked to the 4 AI-tracked upper-body exercises can be prescribed.',
      });
    }

    const resolvedTracker =
      canonicalizeTrackerProfile(dbVideo?.trackerProfile) ||
      canonicalRequestedTracker ||
      catalogFallback?.id;
    if (!resolvedTracker || !VERIFIED_TRACKER_PROFILE_SET.has(resolvedTracker)) {
      return res.status(400).json({
        error: 'Invalid tracker profile. Must map to one of the 4 verified upper-body exercises.',
      });
    }

    if (dbVideo && dbVideo.isActive === false) {
      return res.status(400).json({
        error: 'This library video is currently inactive in Hospital Admin.',
      });
    }

    if (dbVideo && isGymOrLegacyMedia(dbVideo)) {
      return res.status(400).json({
        error: 'Legacy gym/fitness videos are disabled. Please prescribe a verified clinical PT exercise.',
      });
    }

    const sourceVideo = dbVideo || catalogFallback;
    const resolvedVideoId = sourceVideo.id;

    if (!dbVideo && catalogFallback) {
      await prisma.exerciseVideo.upsert({
        where: { id: resolvedVideoId },
        update: {},
        create: catalogFallback,
      });
    }

    const resolvedTitle = title || sourceVideo.title;
    const resolvedUrl = videoUrl || sourceVideo.videoUrl;
    const resolvedThumbnail = thumbnail || sourceVideo.thumbnail;
    const resolvedDuration = duration || sourceVideo.duration || '2:00';
    const resolvedSets = Number(sets) || sourceVideo.defaultSets || 3;
    const resolvedReps = Number(reps) || sourceVideo.defaultReps || 10;
    const resolvedNotes = notes !== undefined ? (notes || null) : (sourceVideo.instructions || null);
    const todayDate = new Date().toISOString().split('T')[0];

    // Strict server-side deduplication by (patientId, resolvedVideoId)
    const existingAssignment = await prisma.assignment.findFirst({
      where: {
        patientId,
        videoId: resolvedVideoId,
        status: 'active',
      },
      orderBy: { createdAt: 'desc' },
    });

    if (existingAssignment) {
      await prisma.assignment.deleteMany({
        where: {
          patientId,
          videoId: resolvedVideoId,
          status: 'active',
          id: { not: existingAssignment.id },
        },
      });

      const updatedAssignment = await prisma.assignment.update({
        where: { id: existingAssignment.id },
        data: {
          title: resolvedTitle,
          duration: resolvedDuration,
          thumbnail: resolvedThumbnail,
          videoUrl: resolvedUrl,
          sets: resolvedSets,
          reps: resolvedReps,
          notes: resolvedNotes,
        },
      });

      const enrichedExisting = {
        ...updatedAssignment,
        detectorKey: resolvedTracker,
        trackerProfile: resolvedTracker,
        trackingMode: resolvedTracker,
        exerciseKey: resolvedTracker,
        trackingPreset: resolvedTracker,
        configId: resolvedTracker,
        ...(youtubeId ? { youtubeId } : {}),
      };

      const io = req.app.get('io');
      if (io) {
        io.to(`patient-${patientId}`).emit('video_assigned', { patientId, assignment: enrichedExisting, message: null });
        io.to('therapist-room').emit('video_assigned', { patientId, assignment: enrichedExisting, message: null });
      }

      return res.status(200).json({
        assignment: enrichedExisting,
        duplicatePrevented: true,
        message: null,
        notification: null,
      });
    }

    const assignmentId = `assign-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

    const assignment = await prisma.assignment.create({
      data: {
        id: assignmentId,
        patientId,
        videoId: resolvedVideoId,
        title: resolvedTitle,
        duration: resolvedDuration,
        thumbnail: resolvedThumbnail,
        videoUrl: resolvedUrl,
        sets: resolvedSets,
        reps: resolvedReps,
        notes: resolvedNotes,
        dateAssigned: todayDate,
        status: 'active',
      },
    });

    const enrichedAssignment = {
      ...assignment,
      detectorKey: resolvedTracker,
      trackerProfile: resolvedTracker,
      trackingMode: resolvedTracker,
      exerciseKey: resolvedTracker,
      trackingPreset: resolvedTracker,
      configId: resolvedTracker,
      ...(youtubeId ? { youtubeId } : {}),
    };

    const messageId = `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const readableTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    const prescriptionText = resolvedNotes
      ? `I've assigned "${resolvedTitle}" (${resolvedSets} sets × ${resolvedReps} reps) to your recovery routine. Instruction: ${resolvedNotes}`
      : `I've assigned "${resolvedTitle}" (${resolvedSets} sets × ${resolvedReps} reps) to your active recovery routine.`;

    const message = await prisma.message.create({
      data: {
        id: messageId,
        patientId,
        sender: 'doctor',
        sender_id: 'doctor',
        receiver_id: patientId,
        text: prescriptionText,
        message_text: prescriptionText,
        videoUrl: resolvedUrl,
        thumbnail: resolvedThumbnail,
        title: resolvedTitle,
        timestamp: readableTime,
      },
    });

    const io = req.app.get('io');
    if (io) {
      io.to(`patient-${patientId}`).emit('video_assigned', { patientId, assignment: enrichedAssignment, message });
      io.to('therapist-room').emit('video_assigned', { patientId, assignment: enrichedAssignment, message });
      io.emit('activity_update', {
        type: 'exercise',
        text: `Assigned "${resolvedTitle}" to ${patient.name}`,
        time: 'Just now',
      });
    }

    res.status(201).json({ assignment: enrichedAssignment, message, notification: null });
  } catch (error) {
    console.error('Error assigning video:', error);
    res.status(500).json({ error: 'Failed to assign video to patient' });
  }
};

export const deleteAssignment = async (req, res) => {
  try {
    const { assignmentId } = req.params;
    await prisma.assignment.delete({
      where: { id: assignmentId },
    });
    res.json({ message: 'Assignment removed', id: assignmentId });
  } catch (error) {
    console.error('Error removing assignment:', error);
    res.status(500).json({ error: 'Failed to remove assignment' });
  }
};
