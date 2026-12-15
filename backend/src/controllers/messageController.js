import prisma from '../prisma.js';
import { touchDoctorActivity } from './doctorController.js';
import { isDbConnectionError } from '../utils/dbFallback.js';
import { readLocalStore, mutateLocalStore } from '../utils/localStore.js';

export function buildPlayfulFirstInteractionReply(patientName = 'there', doctorName = 'Dr. Alex Vance') {
  const firstName = String(patientName || 'there').trim().split(/\s+/)[0] || 'there';
  const rawDoc = String(doctorName || 'Your Care Team').split(',')[0].trim();
  const docShort = rawDoc || 'Your Care Team';
  return `Hey ${firstName}! 👋 ${docShort} here — welcome to your recovery corner! Promise we won't make you do any superhero backflips today 😄 Tell me how you're feeling right now, and then the real rehab work begins!`;
}

export function generateDoctorReply(patientText, patientCondition = 'Rehabilitation') {
  const text = (patientText || '').toLowerCase();

  if (text.includes('pain') || text.includes('hurt') || text.includes('ache') || text.includes('sore') || text.includes('sharp')) {
    return `Thank you for reporting this. If you are experiencing sharp pain or anything above 5/10, please pause that drill immediately. Apply an ice pack wrapped in a cloth for 15 minutes, keep the joint elevated, and let me know if it eases while resting.`;
  }
  if (text.includes('ice') || text.includes('heat') || text.includes('cold') || text.includes('swelling') || text.includes('swollen')) {
    return `Great question. For post-rehabilitation recovery, ice is preferred for 15–20 minutes to minimize joint swelling. Avoid heat immediately after exercise as it dilates vessels and can increase localized inflammation.`;
  }
  if (text.includes('done') || text.includes('finish') || text.includes('completed') || text.includes('did my') || text.includes('all sets')) {
    return `Outstanding work! Consistently completing your prescribed routine is the single most important factor for full recovery. Please record your pain score below so we can track your progress curve.`;
  }
  if (text.includes('form') || text.includes('camera') || text.includes('angle') || text.includes('coach') || text.includes('doing it right')) {
    return `Your AI Motion Coach metrics show solid joint positioning. Remember to move in a slow, controlled tempo and avoid locking out your joints at the end of the range. Focus on muscle engagement over speed!`;
  }
  if (text.includes('rep') || text.includes('set') || text.includes('how many') || text.includes('count') || text.includes('dosage')) {
    return `Follow our prescribed protocol: 3 sets of 10–12 controlled repetitions, taking a 45-to-60 second rest between sets. If fatigue begins to compromise your form, stop the set early.`;
  }
  if (text.includes('hello') || text.includes('hi') || text.includes('hey') || text.includes('morning') || text.includes('afternoon')) {
    return `Hello! I am monitoring your recovery chart today. How is your joint mobility and comfort level feeling right now?`;
  }
  return `I have reviewed your message regarding your ${patientCondition}. I've logged this in your clinical progress chart. Please continue with your gentle mobility exercises, listen to your body, and text me right away if you notice any sudden tightness or pain flare-up.`;
}

const activeAutoReplyTimers = new Map();

export function cancelPatientAutoReplyTimer(patientId) {
  if (!patientId) return;
  const existingTimer = activeAutoReplyTimers.get(patientId);
  if (existingTimer) {
    clearTimeout(existingTimer.typingTimer);
    clearTimeout(existingTimer.replyTimer);
    activeAutoReplyTimers.delete(patientId);
  }
}

export async function scheduleDoctorAutoReply(io, patientId, patientText, patientCondition) {
  if (!io || !patientId) return;

  // Debounce per patient: prevent rapid-fire multiple auto-replies
  const existingTimer = activeAutoReplyTimers.get(patientId);
  if (existingTimer) {
    clearTimeout(existingTimer.typingTimer);
    clearTimeout(existingTimer.replyTimer);
  }

  // 1. Show typing indicator after 700ms
  const typingTimer = setTimeout(() => {
    io.to(`patient-${patientId}`).emit('user_typing', {
      patientId,
      sender: 'doctor',
      name: 'Dr. Alex Vance, PT, DPT'
    });
  }, 700);

  // 2. Deliver actual clinical reply after 2200ms
  const replyTimer = setTimeout(async () => {
    activeAutoReplyTimers.delete(patientId);
    try {
      io.to(`patient-${patientId}`).emit('user_stop_typing', {
        patientId,
        sender: 'doctor'
      });

      const patientObj = await prisma.patient.findUnique({ where: { id: patientId } });
      const replyText = generateDoctorReply(patientText, patientCondition);

      // Deduplication guard: do not create duplicate auto-replies within 6 seconds
      const recentAutoReply = await prisma.message.findFirst({
        where: {
          patientId,
          sender: 'doctor',
          text: replyText,
          createdAt: { gte: new Date(Date.now() - 6000) }
        }
      });
      if (recentAutoReply) return;

      const doctorMessage = await prisma.message.create({
        data: {
          id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          patientId,
          sender: 'doctor',
          sender_id: 'doctor',
          receiver_id: patientId,
          text: replyText,
          message_text: replyText,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        }
      });

      io.to(`patient-${patientId}`).emit('new_message', doctorMessage);
      io.to('therapist-room').emit('new_message', doctorMessage);
      io.emit('global_message', { patientId, message: doctorMessage });
      if (patientObj) {
        await touchDoctorActivity({
          doctorId: patientObj.doctorId || patientObj.assignedDoctorId,
          doctorName: patientObj.assignedDoctor,
          patientId,
          io,
        });
      }
    } catch (err) {
      if (isDbConnectionError(err)) {
        try {
          const fallbackMsg = await mutateLocalStore((db) => {
            const pat = db.patients.find((p) => p.id === patientId);
            if (!pat) return null;
            const replyText = generateDoctorReply(patientText, pat.condition || patientCondition);
            const msg = {
              id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              patientId,
              sender: 'doctor',
              sender_id: 'doctor',
              receiver_id: patientId,
              text: replyText,
              message_text: replyText,
              timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
              createdAt: new Date().toISOString(),
            };
            pat.messages = [...(pat.messages || []), msg];
            return msg;
          });
          if (fallbackMsg) {
            io.to(`patient-${patientId}`).emit('new_message', fallbackMsg);
            io.to('therapist-room').emit('new_message', fallbackMsg);
            io.emit('global_message', { patientId, message: fallbackMsg });
          }
          return;
        } catch {
          // Ignore secondary fallback errors
        }
      }
      console.error('Error generating auto doctor reply:', err);
    }
  }, 2200);

  activeAutoReplyTimers.set(patientId, { typingTimer, replyTimer });
}

export const getPatientMessages = async (req, res) => {
  try {
    const { id: patientId } = req.params;
    const messages = await prisma.message.findMany({
      where: { patientId },
      orderBy: { createdAt: 'asc' }
    });
    res.json(messages);
  } catch (error) {
    if (isDbConnectionError(error)) {
      const store = await readLocalStore();
      const pat = store.patients.find((p) => p.id === req.params.id);
      return res.json(pat?.messages || []);
    }
    console.error('Error fetching messages:', error);
    res.status(500).json({ error: 'Failed to fetch messages' });
  }
};

export const sendMessage = async (req, res) => {
  try {
    const { id: patientId } = req.params;
    const { sender = 'doctor', text, videoUrl = null, thumbnail = null, title = null, doctorId = null, doctorName = null } = req.body;

    if (!text && !videoUrl) {
      return res.status(400).json({ error: 'Message text or video is required' });
    }

    const messageId = req.body.id || `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const readableTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const trimmedText = (text || '').trim();

    // Deduplication guard 1: Check by ID
    const existingById = await prisma.message.findUnique({ where: { id: messageId } });
    if (existingById) {
      return res.status(200).json(existingById);
    }

    // Deduplication guard 2: Check by content, sender, and recency (within 4 seconds) unless explicitly allowed (e.g. re-notifying plan)
    if (!req.body?.allowDuplicate) {
      const existingContent = await prisma.message.findFirst({
        where: {
          patientId,
          sender,
          text: trimmedText,
          videoUrl: videoUrl || null,
          createdAt: { gte: new Date(Date.now() - 4000) }
        }
      });
      if (existingContent) {
        return res.status(200).json(existingContent);
      }
    }

    const existingDoctorCount = sender === 'patient'
      ? await prisma.message.count({ where: { patientId, sender: 'doctor' } })
      : 0;

    const message = await prisma.message.create({
      data: {
        id: messageId,
        patientId,
        sender,
        text: trimmedText,
        videoUrl,
        thumbnail,
        title,
        timestamp: readableTime
      }
    });

    let notification = null;
    let patientObj = null;
    let instantReply = null;
    if (sender === 'patient') {
      patientObj = await prisma.patient.findUnique({ where: { id: patientId } });
      if (patientObj) {
        notification = await prisma.notification.create({
          data: {
            id: `n-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            patientId,
            patientName: patientObj.name,
            patientCondition: patientObj.condition,
            title: 'New Patient Question',
            message: `"${trimmedText ? trimmedText.slice(0, 90) : 'Sent an attachment'}"`,
            type: 'message',
            time: 'Just now',
            isUnread: true
          }
        });

        // First interaction: instantly send playful welcome message from the doctor before real rehab work begins
        if (existingDoctorCount === 0) {
          const playfulText = buildPlayfulFirstInteractionReply(
            patientObj.name,
            patientObj.assignedDoctor || 'Dr. Alex Vance'
          );
          instantReply = await prisma.message.create({
            data: {
              id: `msg-welcome-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              patientId,
              sender: 'doctor',
              sender_id: 'doctor',
              receiver_id: patientId,
              text: playfulText,
              message_text: playfulText,
              timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
            }
          });
        }
      }
    }

    const io = req.app.get('io');
    if (sender === 'doctor') {
      await touchDoctorActivity({ doctorId, doctorName, patientId, io });
    }
    if (io) {
      io.to(`patient-${patientId}`).emit('new_message', message);
      io.to('therapist-room').emit('new_message', message);
      io.emit('global_message', { patientId, message });
      if (instantReply) {
        io.to(`patient-${patientId}`).emit('new_message', instantReply);
        io.to('therapist-room').emit('new_message', instantReply);
        io.emit('global_message', { patientId, message: instantReply });
      }
      if (notification) {
        io.emit('new_notification', notification);
      }

      // Subsequent patient interactions: real clinical guidance auto-reply
      if (sender === 'patient' && !instantReply) {
        scheduleDoctorAutoReply(io, patientId, trimmedText, patientObj?.condition || 'Rehabilitation');
      }
    }

    res.status(201).json(instantReply ? { ...message, instantReply } : message);
  } catch (error) {
    if (isDbConnectionError(error)) {
      const { id: patientId } = req.params;
      const { sender = 'doctor', text, videoUrl = null, thumbnail = null, title = null } = req.body;
      if (!text && !videoUrl) return res.status(400).json({ error: 'Message text or video is required' });
      const messageId = req.body.id || `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const trimmedText = (text || '').trim();
      const result = await mutateLocalStore((db) => {
        const pat = db.patients.find((p) => p.id === patientId);
        if (!pat) return null;
        pat.messages = pat.messages || [];
        const existing = pat.messages.find((m) => m.id === messageId);
        if (existing) return { created: existing, instantReply: null, condition: pat.condition };
        const priorDoctorCount = pat.messages.filter((m) => m.sender === 'doctor' || m.sender_id === 'doctor').length;
        const created = {
          id: messageId,
          patientId,
          sender,
          sender_id: sender === 'doctor' ? 'doctor' : patientId,
          receiver_id: sender === 'doctor' ? patientId : 'doctor',
          text: trimmedText,
          message_text: trimmedText,
          videoUrl,
          thumbnail,
          title,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          createdAt: new Date().toISOString(),
        };
        pat.messages.push(created);

        let instantReply = null;
        if (sender === 'patient' && priorDoctorCount === 0) {
          const playfulText = buildPlayfulFirstInteractionReply(
            pat.name,
            pat.assignedDoctor || 'Dr. Alex Vance'
          );
          instantReply = {
            id: `msg-welcome-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            patientId,
            sender: 'doctor',
            sender_id: 'doctor',
            receiver_id: patientId,
            text: playfulText,
            message_text: playfulText,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            createdAt: new Date().toISOString(),
          };
          pat.messages.push(instantReply);
        }

        return { created, instantReply, condition: pat.condition || 'Rehabilitation' };
      });
      if (!result) return res.status(404).json({ error: 'Patient not found' });
      const { created: message, instantReply, condition } = result;
      const io = req.app.get('io');
      if (sender === 'doctor') {
        await touchDoctorActivity({
          doctorId: req.body?.doctorId,
          doctorName: req.body?.doctorName,
          patientId,
          io,
        });
      }
      if (io) {
        io.to(`patient-${patientId}`).emit('new_message', message);
        io.to('therapist-room').emit('new_message', message);
        io.emit('global_message', { patientId, message });
        if (instantReply) {
          io.to(`patient-${patientId}`).emit('new_message', instantReply);
          io.to('therapist-room').emit('new_message', instantReply);
          io.emit('global_message', { patientId, message: instantReply });
        } else if (sender === 'patient') {
          scheduleDoctorAutoReply(io, patientId, trimmedText, condition);
        }
      }
      return res.status(201).json(instantReply ? { ...message, instantReply } : message);
    }
    console.error('Error sending message:', error);
    res.status(500).json({ error: 'Failed to send message' });
  }
};

