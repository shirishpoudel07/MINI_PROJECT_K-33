import prisma from '../prisma.js';
import {
  VERIFIED_VIDEO_CATALOG,
  VERIFIED_TRACKER_PROFILE_SET,
  canonicalizeTrackerProfile,
  isGymOrLegacyMedia,
} from './videoController.js';
import { isDbConnectionError } from '../utils/dbFallback.js';
import { mutateLocalStore } from '../utils/localStore.js';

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

    const notifyInChat = req.body?.notifyInChat === true;
    let message = null;
    if (notifyInChat) {
      const messageId = `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const readableTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

      const prescriptionText = resolvedNotes
        ? `I've assigned "${resolvedTitle}" (${resolvedSets} sets × ${resolvedReps} reps) to your recovery routine. Instruction: ${resolvedNotes}`
        : `I've assigned "${resolvedTitle}" (${resolvedSets} sets × ${resolvedReps} reps) to your active recovery routine.`;

      message = await prisma.message.create({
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
    }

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
    if (isDbConnectionError(error)) {
      const { id: patientId } = req.params;
      const { videoId, youtubeId, title, duration, thumbnail, videoUrl, sets, reps, notes, detectorKey, trackingPreset, configId, trackerProfile, trackingMode, exerciseKey } = req.body;
      if (!title && !videoId) return res.status(400).json({ error: 'videoId or title is required' });
      if (isGymOrLegacyMedia({ title, videoUrl, thumbnail, youtubeId })) {
        return res.status(400).json({ error: 'Only clinical physical therapy videos mapped to verified upper-body exercises may be prescribed.' });
      }
      try {
        const result = await mutateLocalStore((db) => {
          const patient = db.patients.find((p) => p.id === patientId);
          if (!patient) {
            const nf = new Error('Patient not found');
            nf.status = 404;
            throw nf;
          }
          const canonicalVidLookup = videoId ? canonicalizeTrackerProfile(videoId) || String(videoId) : null;
          const canonicalRequestedTracker = canonicalizeTrackerProfile(
            detectorKey || trackingMode || exerciseKey || trackerProfile || configId || trackingPreset || videoId
          );
          const dbVideo =
            db.videos.find((v) => v.id === canonicalVidLookup || v.id === String(videoId || '')) ||
            db.videos.find((v) => title && (v.title || '').toLowerCase() === String(title).toLowerCase()) ||
            VERIFIED_VIDEO_CATALOG.find((v) => v.id === canonicalRequestedTracker || v.id === canonicalVidLookup);
          if (!dbVideo) {
            const bad = new Error('Only verified videos linked to AI-tracked exercises can be prescribed.');
            bad.status = 400;
            throw bad;
          }
          const resolvedTracker = canonicalizeTrackerProfile(dbVideo.trackerProfile) || canonicalRequestedTracker || dbVideo.id;
          const resolvedVideoId = dbVideo.id;
          const resolvedTitle = title || dbVideo.title;
          const resolvedUrl = videoUrl || dbVideo.videoUrl;
          const resolvedThumbnail = thumbnail || dbVideo.thumbnail;
          const resolvedDuration = duration || dbVideo.duration || '2:00';
          const resolvedSets = Number(sets) || dbVideo.defaultSets || 3;
          const resolvedReps = Number(reps) || dbVideo.defaultReps || 10;
          const resolvedNotes = notes !== undefined ? (notes || null) : (dbVideo.instructions || null);
          const todayDate = new Date().toISOString().split('T')[0];

          patient.activeVideos = patient.activeVideos || [];
          const existing = patient.activeVideos.find((a) => a.videoId === resolvedVideoId && a.status !== 'inactive');
          if (existing) {
            existing.title = resolvedTitle;
            existing.duration = resolvedDuration;
            existing.thumbnail = resolvedThumbnail;
            existing.videoUrl = resolvedUrl;
            existing.sets = resolvedSets;
            existing.reps = resolvedReps;
            existing.notes = resolvedNotes;
            const enrichedExisting = {
              ...existing,
              detectorKey: resolvedTracker,
              trackerProfile: resolvedTracker,
              trackingMode: resolvedTracker,
              exerciseKey: resolvedTracker,
              trackingPreset: resolvedTracker,
              configId: resolvedTracker,
            };
            return { status: 200, assignment: enrichedExisting, duplicatePrevented: true, message: null, patientName: patient.name };
          }

          const assignment = {
            id: `assign-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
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
            createdAt: new Date().toISOString(),
            video: { id: resolvedVideoId, trackerProfile: resolvedTracker },
            detectorKey: resolvedTracker,
            trackerProfile: resolvedTracker,
            trackingMode: resolvedTracker,
            exerciseKey: resolvedTracker,
            trackingPreset: resolvedTracker,
            configId: resolvedTracker,
          };
          patient.activeVideos.unshift(assignment);

          let message = null;
          if (req.body?.notifyInChat === true) {
            const prescriptionText = resolvedNotes
              ? `I've assigned "${resolvedTitle}" (${resolvedSets} sets × ${resolvedReps} reps) to your recovery routine. Instruction: ${resolvedNotes}`
              : `I've assigned "${resolvedTitle}" (${resolvedSets} sets × ${resolvedReps} reps) to your active recovery routine.`;
            message = {
              id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              patientId,
              sender: 'doctor',
              sender_id: 'doctor',
              receiver_id: patientId,
              text: prescriptionText,
              message_text: prescriptionText,
              videoUrl: resolvedUrl,
              thumbnail: resolvedThumbnail,
              title: resolvedTitle,
              timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
              createdAt: new Date().toISOString(),
            };
            patient.messages = [...(patient.messages || []), message];
          }
          return { status: 201, assignment, duplicatePrevented: false, message, patientName: patient.name };
        });
        const io = req.app.get('io');
        if (io) {
          io.to(`patient-${patientId}`).emit('video_assigned', { patientId, assignment: result.assignment, message: result.message });
          io.to('therapist-room').emit('video_assigned', { patientId, assignment: result.assignment, message: result.message });
        }
        return res.status(result.status).json({
          assignment: result.assignment,
          ...(result.duplicatePrevented ? { duplicatePrevented: true } : {}),
          message: result.message,
          notification: null,
        });
      } catch (localErr) {
        if (localErr.status) return res.status(localErr.status).json({ error: localErr.message });
      }
    }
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
    if (isDbConnectionError(error)) {
      const { assignmentId } = req.params;
      await mutateLocalStore((db) => {
        for (const p of db.patients) {
          p.activeVideos = (p.activeVideos || []).filter((a) => a.id !== assignmentId);
        }
      });
      return res.json({ message: 'Assignment removed', id: assignmentId });
    }
    console.error('Error removing assignment:', error);
    res.status(500).json({ error: 'Failed to remove assignment' });
  }
};
