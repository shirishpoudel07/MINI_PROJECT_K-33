import prisma from '../prisma.js';
import { isGymOrLegacyMedia } from './videoController.js';
import { parsePainNotification } from '../../../src/utils/painAnalytics.js';

const formatNotificationResponse = (n) => {
  if (!n) return n;
  const parsedDoctorName =
    n.type === 'plan_updated' && n.patientCondition
      ? n.patientCondition
      : n.title?.startsWith('Care Plan Update from ')
        ? n.title.replace('Care Plan Update from ', '')
        : undefined;
  const painMeta = parsePainNotification(n);

  return {
    ...n,
    isRead: !n.isUnread,
    ...(parsedDoctorName ? { doctorName: parsedDoctorName } : {}),
    ...(painMeta.isPainNotification ? painMeta : {}),
  };
};

export const getNotifications = async (req, res) => {
  try {
    const { patientId, unreadOnly, audience, type } = req.query;
    const where = {};

    if (patientId) where.patientId = String(patientId);
    if (unreadOnly === 'true') where.isUnread = true;
    if (type) where.type = String(type);
    if (audience === 'doctor') {
      where.type = { notIn: ['plan_updated', 'plan'] };
    }

    const notifications = await prisma.notification.findMany({
      where,
      orderBy: { createdAt: 'desc' }
    });
    const cleaned = notifications.filter((n) => !isGymOrLegacyMedia(n));
    res.json(cleaned.map(formatNotificationResponse));
  } catch (error) {
    console.error('Error fetching notifications:', error);
    res.status(500).json({ error: 'Failed to fetch notifications' });
  }
};

export const markAsRead = async (req, res) => {
  try {
    const { id } = req.params;
    const notification = await prisma.notification.update({
      where: { id },
      data: { isUnread: false }
    });
    const formatted = formatNotificationResponse(notification);
    const io = req.app.get('io');
    if (io) {
      io.emit('notification_read', formatted);
    }
    res.json(formatted);
  } catch (error) {
    console.error('Error marking notification as read:', error);
    res.status(500).json({ error: 'Failed to update notification' });
  }
};

export const markAllAsRead = async (req, res) => {
  try {
    const { patientId, audience } = req.query;
    const where = { isUnread: true };
    if (patientId) where.patientId = String(patientId);
    if (audience === 'doctor') {
      where.type = { notIn: ['plan_updated', 'plan'] };
    }

    await prisma.notification.updateMany({
      where,
      data: { isUnread: false }
    });
    res.json({ message: 'All notifications marked as read' });
  } catch (error) {
    console.error('Error marking all notifications as read:', error);
    res.status(500).json({ error: 'Failed to update notifications' });
  }
};

export const createNotification = async (req, res) => {
  try {
    const {
      patientId,
      patientName,
      patientCondition,
      doctorName,
      title,
      message,
      type = 'plan_updated',
      time = 'Just now',
      isRead = false,
      createdAt,
    } = req.body;

    if (!message || !String(message).trim()) {
      return res.status(400).json({ error: 'Notification message is required' });
    }

    let resolvedPatientName = patientName || null;
    if (patientId) {
      const existingPatient = await prisma.patient.findUnique({ where: { id: String(patientId) } });
      if (!existingPatient) {
        return res.status(404).json({ error: 'Patient not found' });
      }
      if (!resolvedPatientName) resolvedPatientName = existingPatient.name;
    }

    const id = `n_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const resolvedTitle =
      title ||
      (doctorName ? `Care Plan Update from ${doctorName}` : 'Care Plan Updated');
    const resolvedCondition =
      type === 'plan_updated' && doctorName
        ? String(doctorName)
        : (patientCondition || null);

    const parsedCreatedAt = createdAt ? new Date(createdAt) : new Date();
    const safeCreatedAt = Number.isNaN(parsedCreatedAt.getTime()) ? new Date() : parsedCreatedAt;

    const notification = await prisma.notification.create({
      data: {
        id,
        patientId: patientId ? String(patientId) : null,
        patientName: resolvedPatientName,
        patientCondition: resolvedCondition,
        title: resolvedTitle,
        message: String(message).trim(),
        type: String(type),
        time,
        isUnread: !isRead,
        createdAt: safeCreatedAt,
      }
    });

    const formatted = formatNotificationResponse({
      ...notification,
      ...(doctorName ? { doctorName: String(doctorName) } : {}),
    });

    const io = req.app.get('io');
    if (io) {
      io.emit('new_notification', formatted);
      if (notification.patientId) {
        io.to(`patient-${notification.patientId}`).emit('plan_notification', formatted);
      }
    }

    res.status(201).json(formatted);
  } catch (error) {
    console.error('Error creating notification:', error);
    res.status(500).json({ error: 'Failed to create notification' });
  }
};

