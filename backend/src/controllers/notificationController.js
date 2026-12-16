import prisma from '../prisma.js';
import { touchDoctorActivity } from './doctorController.js';
import { isGymOrLegacyMedia } from './videoController.js';
import { parsePainNotification } from '../../../src/utils/painAnalytics.js';
import { isDbConnectionError } from '../utils/dbFallback.js';
import { readLocalStore, mutateLocalStore } from '../utils/localStore.js';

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
      where.type = { in: ['pain', 'alert'] };
    }

    const notifications = await prisma.notification.findMany({
      where,
      orderBy: { createdAt: 'desc' }
    });
    const cleaned = notifications
      .filter((n) => !isGymOrLegacyMedia(n))
      .map(formatNotificationResponse)
      .filter((n) =>
        audience === 'doctor'
          ? Boolean(n.isPainNotification && Number(n.severity || 0) >= 7)
          : true
      );
    res.json(cleaned);
  } catch (error) {
    if (isDbConnectionError(error)) {
      const { patientId, unreadOnly, audience, type } = req.query;
      const store = await readLocalStore();
      let list = (store.notifications || []).filter((n) => !isGymOrLegacyMedia(n));
      if (patientId) list = list.filter((n) => n.patientId === String(patientId));
      if (unreadOnly === 'true') list = list.filter((n) => n.isUnread);
      if (type) list = list.filter((n) => n.type === String(type));
      let formatted = list.map(formatNotificationResponse);
      if (audience === 'doctor') {
        formatted = formatted.filter((n) =>
          Boolean(n.isPainNotification && Number(n.severity || 0) >= 7)
        );
      }
      return res.json(formatted);
    }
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
    if (req.body?.doctorId || req.query?.doctorId || notification?.type === 'pain') {
      await touchDoctorActivity({
        doctorId: req.body?.doctorId || req.query?.doctorId || null,
        doctorName: req.body?.doctorName || null,
        patientId: notification?.patientId || null,
        io,
      });
    }
    if (io) {
      io.emit('notification_read', formatted);
      if ((formatted?.type === 'pain' || formatted?.type === 'alert') && formatted?.patientId) {
        const clearedPayload = { patientId: formatted.patientId, clearedAt: new Date().toISOString(), reason: 'pain_reviewed' };
        io.to(`patient-${formatted.patientId}`).emit('pain_lock_cleared', clearedPayload);
        io.emit('pain_lock_cleared', clearedPayload);
      }
    }
    res.json(formatted);
  } catch (error) {
    if (isDbConnectionError(error)) {
      const updated = await mutateLocalStore((db) => {
        const idx = (db.notifications || []).findIndex((n) => n.id === req.params.id);
        if (idx === -1) return null;
        db.notifications[idx].isUnread = false;
        return formatNotificationResponse(db.notifications[idx]);
      });
      if (!updated) return res.status(404).json({ error: 'Notification not found' });
      const io = req.app.get('io');
      if (req.body?.doctorId || req.query?.doctorId || updated?.type === 'pain') {
        await touchDoctorActivity({
          doctorId: req.body?.doctorId || req.query?.doctorId || null,
          doctorName: req.body?.doctorName || null,
          patientId: updated?.patientId || null,
          io,
        });
      }
      if (io) {
        io.emit('notification_read', updated);
        if ((updated?.type === 'pain' || updated?.type === 'alert') && updated?.patientId) {
          const clearedPayload = { patientId: updated.patientId, clearedAt: new Date().toISOString(), reason: 'pain_reviewed' };
          io.to(`patient-${updated.patientId}`).emit('pain_lock_cleared', clearedPayload);
          io.emit('pain_lock_cleared', clearedPayload);
        }
      }
      return res.json(updated);
    }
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
    if (isDbConnectionError(error)) {
      const { patientId, audience } = req.query;
      await mutateLocalStore((db) => {
        for (const n of db.notifications || []) {
          if (patientId && n.patientId !== String(patientId)) continue;
          if (audience === 'doctor' && ['plan_updated', 'plan'].includes(n.type)) continue;
          n.isUnread = false;
        }
      });
      return res.json({ message: 'All notifications marked as read' });
    }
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
    if (type === 'plan_updated' || req.body?.doctorId) {
      await touchDoctorActivity({
        doctorId: req.body?.doctorId || null,
        doctorName: doctorName || null,
        patientId: notification.patientId || null,
        io,
      });
    }
    if (io) {
      io.emit('new_notification', formatted);
      if (notification.patientId) {
        io.to(`patient-${notification.patientId}`).emit('plan_notification', formatted);
        if (notification.type === 'plan_updated' || notification.type === 'plan') {
          const clearedPayload = { patientId: notification.patientId, clearedAt: new Date().toISOString(), reason: 'plan_updated' };
          io.to(`patient-${notification.patientId}`).emit('pain_lock_cleared', clearedPayload);
          io.emit('pain_lock_cleared', clearedPayload);
        }
      }
    }

    res.status(201).json(formatted);
  } catch (error) {
    if (isDbConnectionError(error)) {
      const { patientId, patientName, patientCondition, doctorName, title, message, type = 'plan_updated', time = 'Just now', isRead = false, createdAt } = req.body;
      if (!message || !String(message).trim()) return res.status(400).json({ error: 'Notification message is required' });
      const formatted = await mutateLocalStore((db) => {
        const pat = patientId ? db.patients.find((p) => p.id === String(patientId)) : null;
        const resolvedTitle = title || (doctorName ? `Care Plan Update from ${doctorName}` : 'Care Plan Updated');
        const resolvedCondition = type === 'plan_updated' && doctorName ? String(doctorName) : (patientCondition || null);
        const created = {
          id: `n_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          patientId: patientId ? String(patientId) : null,
          patientName: patientName || pat?.name || null,
          patientCondition: resolvedCondition,
          title: resolvedTitle,
          message: String(message).trim(),
          type: String(type),
          time,
          isUnread: !isRead,
          createdAt: createdAt || new Date().toISOString(),
        };
        db.notifications = [created, ...(db.notifications || [])];
        return formatNotificationResponse({ ...created, ...(doctorName ? { doctorName: String(doctorName) } : {}) });
      });
      const io = req.app.get('io');
      if (req.body?.type === 'plan_updated' || req.body?.doctorId || req.body?.doctorName) {
        await touchDoctorActivity({
          doctorId: req.body?.doctorId || null,
          doctorName: req.body?.doctorName || null,
          patientId: formatted.patientId || null,
          io,
        });
      }
      if (io) {
        io.emit('new_notification', formatted);
        if (formatted.patientId) {
          io.to(`patient-${formatted.patientId}`).emit('plan_notification', formatted);
          if (formatted.type === 'plan_updated' || formatted.type === 'plan') {
            const clearedPayload = { patientId: formatted.patientId, clearedAt: new Date().toISOString(), reason: 'plan_updated' };
            io.to(`patient-${formatted.patientId}`).emit('pain_lock_cleared', clearedPayload);
            io.emit('pain_lock_cleared', clearedPayload);
          }
        }
      }
      return res.status(201).json(formatted);
    }
    console.error('Error creating notification:', error);
    res.status(500).json({ error: 'Failed to create notification' });
  }
};

