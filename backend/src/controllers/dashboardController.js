import prisma from '../prisma.js';
import { computeBackendAnalytics, toLocalDateKey } from './patientController.js';

export const getDashboardSummary = async (req, res) => {
  try {
    const patients = await prisma.patient.findMany({
      include: {
        activeVideos: true,
        messages: true,
        exerciseLogs: {
          include: { assignment: true },
          orderBy: { completedAt: 'desc' }
        }
      }
    });

    const totalPatients = patients.length;
    const computedPatients = patients.map((p) => ({
      ...p,
      metrics: computeBackendAnalytics(p.exerciseLogs || []),
    }));

    const avgAdherence = totalPatients > 0
      ? Math.round(computedPatients.reduce((sum, p) => sum + p.metrics.adherenceScore, 0) / totalPatients)
      : 0;

    const highRiskPatients = computedPatients.filter((p) => p.metrics.adherenceScore < 60);

    const schedule = await prisma.scheduleItem.findMany({
      orderBy: { id: 'asc' }
    });

    const notifications = await prisma.notification.findMany({
      orderBy: { createdAt: 'desc' },
      take: 5
    });

    const recentLogs = await prisma.exerciseLog.findMany({
      take: 6,
      orderBy: { completedAt: 'desc' },
      include: { patient: true }
    });

    const activityFeed = recentLogs.map((log) => ({
      id: log.id,
      text: `${log.patient?.name || 'Patient'} logged ${log.reps} reps of "${log.title}"`,
      time: toLocalDateKey(log.completedAt) === toLocalDateKey(new Date()) ? 'Today' : toLocalDateKey(log.completedAt),
      type: 'exercise'
    }));

    res.json({
      metrics: {
        activePatients: totalPatients,
        averageAdherence: avgAdherence,
        highRiskCount: highRiskPatients.length,
        completionRate: `${avgAdherence}%`
      },
      needsAttention: notifications.map(n => ({
        id: n.patientId || n.id,
        name: n.patientName || 'Patient',
        reason: n.title,
        time: n.time,
        type: n.type
      })),
      todaySchedule: schedule,
      activityFeed
    });
  } catch (error) {
    console.error('Error fetching dashboard summary:', error);
    res.status(500).json({ error: 'Failed to fetch dashboard summary' });
  }
};

export const getAnalyticsData = async (req, res) => {
  try {
    const patients = await prisma.patient.findMany({
      include: {
        exerciseLogs: {
          include: { assignment: true },
          orderBy: { completedAt: 'desc' }
        }
      }
    });

    const total = patients.length;
    const scored = patients.map((p) => computeBackendAnalytics(p.exerciseLogs || []));
    const highAdherence = scored.filter((m) => m.adherenceScore >= 80).length;
    const mediumAdherence = scored.filter((m) => m.adherenceScore >= 60 && m.adherenceScore < 80).length;
    const lowAdherence = scored.filter((m) => m.adherenceScore < 60).length;

    const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const now = new Date();
    const weeklyTrend = [];

    for (let offset = -6; offset <= 0; offset += 1) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
      const key = toLocalDateKey(d);
      let activePatientsOnDay = 0;
      for (const p of patients) {
        const hadWorkout = (p.exerciseLogs || []).some((l) => toLocalDateKey(l.completedAt) === key);
        if (hadWorkout) activePatientsOnDay += 1;
      }
      weeklyTrend.push({
        date: key,
        day: dayNames[d.getDay()],
        score: total > 0 ? Math.round((activePatientsOnDay / total) * 100) : 0
      });
    }

    const conditionsMap = {};
    for (const p of patients) {
      conditionsMap[p.condition] = (conditionsMap[p.condition] || 0) + 1;
    }
    const conditionBreakdown = Object.entries(conditionsMap).map(([condition, count]) => ({
      condition,
      count
    }));

    res.json({
      summary: {
        totalPatients: total,
        highAdherence,
        mediumAdherence,
        lowAdherence
      },
      weeklyTrend,
      conditionBreakdown
    });
  } catch (error) {
    console.error('Error fetching analytics data:', error);
    res.status(500).json({ error: 'Failed to fetch analytics' });
  }
};
