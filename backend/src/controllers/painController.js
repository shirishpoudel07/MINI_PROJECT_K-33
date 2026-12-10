import prisma from '../prisma.js';
import {
  VALID_ZONE_IDS,
  VALID_SENSATIONS,
  VALID_SEVERITIES,
  UPPER_BODY_ZONE_MAP,
  resolveZoneId,
  normalizePatientId,
  filterPainLogsByTimeframe,
  evaluatePainRedFlags,
  isHighPriorityPainLog,
  buildPainNotificationFromLogs,
} from '../../../src/utils/painAnalytics.js';
import { ensureInitialPatientsSeeded } from './patientController.js';
import { isDbConnectionError } from '../utils/dbFallback.js';
import { readLocalStore, mutateLocalStore } from '../utils/localStore.js';

function normalizeSensationInput(raw) {
  const clean = String(raw || '').trim().toLowerCase();
  if (clean === 'sharp') return 'Sharp';
  if (clean === 'stiff') return 'Stiff';
  if (clean === 'sore') return 'Sore';
  return String(raw || '').trim();
}

function normalizeSeverityInput(raw) {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return Math.round(raw);
  }
  if (/^\d+(\.\d+)?$/.test(String(raw || '').trim())) {
    return Math.round(Number(raw));
  }
  const clean = String(raw || '').trim().toLowerCase();
  if (clean === 'mild') return 2;
  if (clean === 'moderate') return 5;
  if (clean === 'severe') return 8;
  return Number(raw);
}

function enrichPainLogRecord(log, extra = {}) {
  const zoneMeta = UPPER_BODY_ZONE_MAP[log.zoneId];
  return {
    ...log,
    patientName: extra.patientName || '',
    doctorId: extra.doctorId || null,
    region: zoneMeta?.label || log.zoneId,
    bodyPart: zoneMeta?.label || log.zoneId,
    highPriority: isHighPriorityPainLog(log),
  };
}

export const getPainLogs = async (req, res) => {
  try {
    const { patientId, timeframe = 'all' } = req.query;
    const cleanPatientId = normalizePatientId(patientId);
    if (!cleanPatientId) {
      return res.status(400).json({ error: 'patientId query parameter is required.' });
    }

    const [patient, allLogs] = await Promise.all([
      prisma.patient.findUnique({
        where: { id: cleanPatientId },
        select: { id: true, name: true, assignedDoctorId: true, assignedDoctor: true },
      }),
      prisma.painLog.findMany({
        where: { patientId: cleanPatientId },
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    const enrichedLogs = allLogs.map((l) =>
      enrichPainLogRecord(l, {
        patientName: patient?.name || '',
        doctorId: patient?.assignedDoctorId || patient?.assignedDoctor || null,
      })
    );

    const filtered = filterPainLogsByTimeframe(enrichedLogs, String(timeframe || 'all'));
    const redFlag = evaluatePainRedFlags(enrichedLogs);

    res.json({
      logs: filtered,
      allLogsCount: enrichedLogs.length,
      redFlag,
    });
  } catch (error) {
    if (isDbConnectionError(error)) {
      const cleanPatientId = normalizePatientId(req.query.patientId);
      const store = await readLocalStore();
      const patient = store.patients.find((p) => p.id === cleanPatientId);
      const enrichedLogs = (patient?.painLogs || []).map((l) =>
        enrichPainLogRecord(l, {
          patientName: patient?.name || '',
          doctorId: patient?.assignedDoctorId || patient?.assignedDoctor || null,
        })
      );
      return res.json({
        logs: filterPainLogsByTimeframe(enrichedLogs, String(req.query.timeframe || 'all')),
        allLogsCount: enrichedLogs.length,
        redFlag: evaluatePainRedFlags(enrichedLogs),
      });
    }
    console.error('Error fetching pain logs:', error);
    res.status(500).json({ error: 'Failed to fetch pain logs.' });
  }
};

export const createPainLog = async (req, res) => {
  try {
    const {
      patientId,
      patientName,
      doctorId,
      exerciseId = null,
      zoneId,
      zoneIds,
      region,
      bodyPart,
      sensation,
      severity,
      notes = '',
      createdAt,
    } = req.body;

    const cleanPatientId = normalizePatientId(patientId);
    if (!cleanPatientId) {
      return res.status(400).json({ error: 'patientId is required.' });
    }

    await ensureInitialPatientsSeeded();

    const zonesInput = Array.isArray(zoneIds) && zoneIds.length > 0
      ? zoneIds
      : [zoneId, region, bodyPart].filter(Boolean);

    const uniqueZones = Array.from(
      new Set(zonesInput.map((z) => resolveZoneId(z)).filter(Boolean))
    );

    if (uniqueZones.length === 0) {
      return res.status(400).json({ error: 'At least one valid upper-body anatomical zone must be selected.' });
    }

    for (const z of uniqueZones) {
      if (!VALID_ZONE_IDS.has(z)) {
        return res.status(400).json({ error: `Invalid zoneId: "${z}".` });
      }
    }

    const cleanSensation = normalizeSensationInput(sensation);
    if (!VALID_SENSATIONS.has(cleanSensation)) {
      return res.status(400).json({ error: 'sensation must be "Sharp", "Stiff", or "Sore".' });
    }

    const numSeverity = normalizeSeverityInput(severity);
    if (!VALID_SEVERITIES.has(numSeverity)) {
      return res.status(400).json({ error: 'severity must be an integer between 1 and 10.' });
    }

    const cleanNotes = notes ? String(notes).trim().slice(0, 250) : null;

    const patient = await prisma.patient.findUnique({ where: { id: cleanPatientId } });
    if (!patient) {
      return res.status(404).json({ error: `Patient "${cleanPatientId}" was not found in the database.` });
    }

    const timestampDate =
      createdAt && !Number.isNaN(new Date(createdAt).getTime())
        ? new Date(createdAt)
        : new Date();
    const cleanExerciseId = exerciseId ? String(exerciseId).trim() : null;
    const resolvedPatientName = patient.name || String(patientName || 'Patient').trim();
    const resolvedDoctorId = patient.assignedDoctorId || doctorId || patient.assignedDoctor || null;

    const createdLogsRaw = await prisma.$transaction(
      uniqueZones.map((z, idx) =>
        prisma.painLog.create({
          data: {
            id: `pain_${timestampDate.getTime()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
            patientId: cleanPatientId,
            exerciseId: cleanExerciseId,
            zoneId: z,
            sensation: cleanSensation,
            severity: numSeverity,
            notes: cleanNotes || null,
            createdAt: timestampDate,
          },
        })
      )
    );

    const allLogsRaw = await prisma.painLog.findMany({
      where: { patientId: cleanPatientId },
      orderBy: { createdAt: 'desc' },
    });

    const createdLogs = createdLogsRaw.map((l) =>
      enrichPainLogRecord(l, { patientName: resolvedPatientName, doctorId: resolvedDoctorId })
    );
    const allLogs = allLogsRaw.map((l) =>
      enrichPainLogRecord(l, { patientName: resolvedPatientName, doctorId: resolvedDoctorId })
    );

    const redFlag = evaluatePainRedFlags(allLogs);

    // Always persist a linked clinician notification when a pain check-in is saved
    const notifPayload = buildPainNotificationFromLogs(createdLogs, {
      id: cleanPatientId,
      name: resolvedPatientName,
      condition: patient.condition,
      assignedDoctorId: resolvedDoctorId,
    });

    let clinicianNotification = null;
    if (notifPayload) {
      const createdNotif = await prisma.notification.create({
        data: {
          id: notifPayload.id,
          patientId: cleanPatientId,
          patientName: resolvedPatientName,
          patientCondition: notifPayload.patientCondition,
          title: notifPayload.title,
          message: notifPayload.message,
          type: notifPayload.type,
          time: 'Just now',
          isUnread: true,
        },
      });
      clinicianNotification = {
        ...createdNotif,
        doctorId: resolvedDoctorId,
        zoneId: notifPayload.zoneId,
        region: notifPayload.region,
        bodyPart: notifPayload.bodyPart,
        sensation: cleanSensation,
        severity: numSeverity,
        notes: cleanNotes,
        highPriority: notifPayload.highPriority,
        painLogId: notifPayload.painLogId,
      };
    }

    const io = req.app.get('io');
    if (io) {
      io.to(`patient-${cleanPatientId}`).emit('pain_logs_updated', {
        patientId: cleanPatientId,
        createdLogs,
        painLogs: allLogs,
        redFlag,
      });
      io.to('therapist-room').emit('pain_logs_updated', {
        patientId: cleanPatientId,
        createdLogs,
        painLogs: allLogs,
        redFlag,
      });
      io.emit('pain_logs_updated', {
        patientId: cleanPatientId,
        createdLogs,
        painLogs: allLogs,
        redFlag,
      });
      if (clinicianNotification) {
        io.emit('new_notification', clinicianNotification);
      }
    }

    res.status(201).json({
      created: createdLogs,
      painLogs: allLogs,
      redFlag,
      notification: clinicianNotification,
    });
  } catch (error) {
    if (isDbConnectionError(error)) {
      const { patientId, patientName, doctorId, exerciseId = null, zoneId, zoneIds, region, bodyPart, sensation, severity, notes = '', createdAt } = req.body;
      const cleanPatientId = normalizePatientId(patientId);
      const zonesInput = Array.isArray(zoneIds) && zoneIds.length > 0 ? zoneIds : [zoneId, region, bodyPart].filter(Boolean);
      const uniqueZones = Array.from(new Set(zonesInput.map((z) => resolveZoneId(z)).filter(Boolean)));
      const cleanSensation = normalizeSensationInput(sensation);
      const numSeverity = normalizeSeverityInput(severity);
      if (!cleanPatientId || uniqueZones.length === 0 || !VALID_SENSATIONS.has(cleanSensation) || !VALID_SEVERITIES.has(numSeverity)) {
        return res.status(400).json({ error: 'Valid patientId, upper-body zone, sensation, and severity (1-10) are required.' });
      }
      const cleanNotes = notes ? String(notes).trim().slice(0, 250) : null;
      const timestampIso = (createdAt && !Number.isNaN(new Date(createdAt).getTime()) ? new Date(createdAt) : new Date()).toISOString();
      try {
        const result = await mutateLocalStore((db) => {
          const patient = db.patients.find((p) => p.id === cleanPatientId);
          if (!patient) {
            const nf = new Error(`Patient "${cleanPatientId}" was not found.`);
            nf.status = 404;
            throw nf;
          }
          const resolvedPatientName = patient.name || String(patientName || 'Patient').trim();
          const resolvedDoctorId = patient.assignedDoctorId || doctorId || patient.assignedDoctor || null;
          const rawCreated = uniqueZones.map((z, idx) => ({
            id: `pain_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
            patientId: cleanPatientId,
            exerciseId: exerciseId ? String(exerciseId).trim() : null,
            zoneId: z,
            sensation: cleanSensation,
            severity: numSeverity,
            notes: cleanNotes || null,
            createdAt: timestampIso,
          }));
          patient.painLogs = [...rawCreated, ...(patient.painLogs || [])];
          const createdLogs = rawCreated.map((l) => enrichPainLogRecord(l, { patientName: resolvedPatientName, doctorId: resolvedDoctorId }));
          const allLogs = patient.painLogs.map((l) => enrichPainLogRecord(l, { patientName: resolvedPatientName, doctorId: resolvedDoctorId }));
          const redFlag = evaluatePainRedFlags(allLogs);
          const notifPayload = buildPainNotificationFromLogs(createdLogs, {
            id: cleanPatientId,
            name: resolvedPatientName,
            condition: patient.condition,
            assignedDoctorId: resolvedDoctorId,
          });
          let clinicianNotification = null;
          if (notifPayload) {
            const savedNotif = {
              id: notifPayload.id,
              patientId: cleanPatientId,
              patientName: resolvedPatientName,
              patientCondition: notifPayload.patientCondition,
              title: notifPayload.title,
              message: notifPayload.message,
              type: notifPayload.type,
              time: 'Just now',
              isUnread: true,
              createdAt: timestampIso,
            };
            db.notifications = [savedNotif, ...(db.notifications || [])];
            clinicianNotification = {
              ...savedNotif,
              doctorId: resolvedDoctorId,
              zoneId: notifPayload.zoneId,
              region: notifPayload.region,
              bodyPart: notifPayload.bodyPart,
              sensation: cleanSensation,
              severity: numSeverity,
              notes: cleanNotes,
              highPriority: notifPayload.highPriority,
              painLogId: notifPayload.painLogId,
            };
          }
          return { createdLogs, allLogs, redFlag, clinicianNotification };
        });
        const io = req.app.get('io');
        if (io) {
          io.emit('pain_logs_updated', { patientId: cleanPatientId, createdLogs: result.createdLogs, painLogs: result.allLogs, redFlag: result.redFlag });
          if (result.clinicianNotification) io.emit('new_notification', result.clinicianNotification);
        }
        return res.status(201).json({ created: result.createdLogs, painLogs: result.allLogs, redFlag: result.redFlag, notification: result.clinicianNotification });
      } catch (localErr) {
        if (localErr.status) return res.status(localErr.status).json({ error: localErr.message });
      }
    }
    console.error('[painController.createPainLog] Error saving pain log:', {
      message: error?.message,
      code: error?.code,
      meta: error?.meta,
      stack: error?.stack,
      patientId: req.body?.patientId,
      zoneIds: req.body?.zoneIds || req.body?.zoneId || req.body?.region,
    });
    res.status(500).json({
      error: error?.code
        ? `Failed to save pain log (${error.code}): ${error.message || 'Database error'}`
        : error?.message || 'Failed to save pain log.',
    });
  }
};
