import { io } from 'socket.io-client';

const rawApiUrl = (import.meta.env.VITE_API_URL || '').trim().replace(/\/+$/, '');

export const SOCKET_URL = rawApiUrl ? rawApiUrl.replace(/\/api$/, '') : '/';

export const API_BASE = rawApiUrl
  ? (rawApiUrl.endsWith('/api') ? rawApiUrl : `${rawApiUrl}/api`)
  : '/api';

let socket = null;
export function getSocket() {
  if (!socket && typeof window !== 'undefined') {
    socket = io(SOCKET_URL, {
      transports: ['websocket', 'polling'],
      autoConnect: true,
    });
  }
  return socket;
}

function getStoredAdminPasscode(explicitPasscode) {
  if (explicitPasscode) return String(explicitPasscode).trim();
  if (typeof window !== 'undefined') {
    try {
      return window.sessionStorage.getItem('virtuheal_admin_passcode') || '';
    } catch {
      return '';
    }
  }
  return '';
}

async function request(endpoint, options = {}) {
  const url = `${API_BASE}${endpoint}`;
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };

  try {
    const response = await fetch(url, { ...options, headers });
    if (!response.ok) {
      const errorBody = await response.json().catch(() => ({}));
      const err = new Error(errorBody.error || `HTTP error! status: ${response.status}`);
      err.status = response.status;
      throw err;
    }
    return await response.json();
  } catch (error) {
    console.warn(`API request error (${endpoint}):`, error.message);
    throw error;
  }
}

// Patients API
export const fetchPatients = () => request('/patients');
export const fetchPatientById = (id) => request(`/patients/${id}`);
export const loginPatient = (credentials) =>
  request('/patients/login', {
    method: 'POST',
    body: JSON.stringify(credentials),
  });
export const createPatient = (patientData) =>
  request('/patients', {
    method: 'POST',
    body: JSON.stringify(patientData),
  });
export const updatePatient = (id, data) =>
  request(`/patients/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  });

// Exercises / Assignments API
export const fetchVideos = (params = {}) => {
  const cleanParams = Object.fromEntries(
    Object.entries(params).filter(([, value]) => value !== undefined && value !== null && value !== '')
  );
  const query = new URLSearchParams(cleanParams).toString();
  return request(`/videos${query ? `?${query}` : ''}`);
};

export const assignVideo = (patientId, videoData) =>
  request(`/patients/${patientId}/assignments`, {
    method: 'POST',
    body: JSON.stringify(videoData),
  });

export const syncPatientExercises = (patientId, exercises) =>
  request(`/patients/${patientId}/exercises`, {
    method: 'PUT',
    body: JSON.stringify({ exercises }),
  });

export const completeExercise = (patientId, completionData) =>
  request(`/patients/${patientId}/complete-exercise`, {
    method: 'POST',
    body: JSON.stringify(completionData),
  });

export const removeAssignment = (assignmentId) =>
  request(`/assignments/${assignmentId}`, {
    method: 'DELETE',
  });

// Messages API
export const fetchMessages = (patientId) => request(`/patients/${patientId}/messages`);
export const sendMessage = (patientId, messageData) =>
  request(`/patients/${patientId}/messages`, {
    method: 'POST',
    body: JSON.stringify(messageData),
  });

// Dashboard & Analytics API
export const fetchDashboardSummary = () => request('/dashboard/summary');
export const fetchAnalyticsData = () => request('/dashboard/analytics');

// Doctors API
export const fetchDoctors = (params = {}) => {
  const cleanParams = Object.fromEntries(
    Object.entries(params).filter(([, value]) => value !== undefined && value !== null && value !== '')
  );
  const query = new URLSearchParams(cleanParams).toString();
  return request(`/doctors${query ? `?${query}` : ''}`);
};
export const loginDoctor = (credentials) =>
  request('/doctors/login', {
    method: 'POST',
    body: JSON.stringify(credentials),
  });
export const fetchDoctorProfile = () => request('/doctor/profile');
export const updateDoctorProfile = (data) =>
  request('/doctor/profile', {
    method: 'PUT',
    body: JSON.stringify(data),
  });

// Notifications API
export const fetchNotifications = (params = {}) => {
  const cleanParams = Object.fromEntries(
    Object.entries(params).filter(([, value]) => value !== undefined && value !== null && value !== '')
  );
  const query = new URLSearchParams(cleanParams).toString();
  return request(`/notifications${query ? `?${query}` : ''}`);
};
export const createNotification = (notificationData) =>
  request('/notifications', {
    method: 'POST',
    body: JSON.stringify(notificationData),
  });
export const markNotificationRead = (id) =>
  request(`/notifications/${id}/read`, {
    method: 'PATCH',
  });
export const markAllNotificationsRead = (params = {}) => {
  const cleanParams = Object.fromEntries(
    Object.entries(params).filter(([, value]) => value !== undefined && value !== null && value !== '')
  );
  const query = new URLSearchParams(cleanParams).toString();
  return request(`/notifications/read-all${query ? `?${query}` : ''}`, {
    method: 'PATCH',
  });
};

// Pain Body-Map Logs API (/api/pain-logs)
export const fetchPainLogs = (patientId, timeframe = 'all') => {
  const query = new URLSearchParams({ patientId, timeframe }).toString();
  return request(`/pain-logs?${query}`);
};

export const createPainLog = (painData) =>
  request('/pain-logs', {
    method: 'POST',
    body: JSON.stringify(painData),
  });

// Hospital Admin API (/api/admin)
const adminHeaders = (passcode) => ({
  'x-admin-passcode': getStoredAdminPasscode(passcode),
});

export const verifyAdminPasscode = (passcode) =>
  request('/admin/verify', {
    method: 'POST',
    body: JSON.stringify({ passcode }),
  });

export const fetchAdminOverview = (passcode) =>
  request('/admin/overview', {
    headers: adminHeaders(passcode),
  });

export const createAdminDoctor = (doctorData, passcode) =>
  request('/admin/doctors', {
    method: 'POST',
    headers: adminHeaders(passcode),
    body: JSON.stringify(doctorData),
  });

export const updateAdminDoctor = (id, data, passcode) =>
  request(`/admin/doctors/${id}`, {
    method: 'PATCH',
    headers: adminHeaders(passcode),
    body: JSON.stringify(data),
  });

export const createAdminPatient = (patientData, passcode) =>
  request('/admin/patients', {
    method: 'POST',
    headers: adminHeaders(passcode),
    body: JSON.stringify(patientData),
  });

export const updateAdminPatient = (id, data, passcode) =>
  request(`/admin/patients/${id}`, {
    method: 'PATCH',
    headers: adminHeaders(passcode),
    body: JSON.stringify(data),
  });

export const allotPatientExercises = (patientId, exercises, passcode) =>
  request(`/admin/patients/${patientId}/exercises`, {
    method: 'PUT',
    headers: adminHeaders(passcode),
    body: JSON.stringify({ exercises }),
  });

export const deleteAdminPatient = (id, passcode) =>
  request(`/admin/patients/${id}`, {
    method: 'DELETE',
    headers: adminHeaders(passcode),
  });

export const uploadAdminVideoFile = async (file, passcode) => {
  const response = await fetch(`${API_BASE}/admin/videos/upload`, {
    method: 'POST',
    headers: {
      'Content-Type': file.type || 'video/mp4',
      'x-file-name': file.name || 'exercise.mp4',
      ...adminHeaders(passcode),
    },
    body: file,
  });
  if (!response.ok) {
    const errorBody = await response.json().catch(() => ({}));
    throw new Error(errorBody.error || `Upload failed with status ${response.status}`);
  }
  return response.json();
};

export const createAdminVideo = (videoData, passcode) =>
  request('/admin/videos', {
    method: 'POST',
    headers: adminHeaders(passcode),
    body: JSON.stringify(videoData),
  });

export const updateAdminVideo = (id, data, passcode) =>
  request(`/admin/videos/${id}`, {
    method: 'PATCH',
    headers: adminHeaders(passcode),
    body: JSON.stringify(data),
  });

export const reorderAdminVideos = (orderedIds, passcode) =>
  request('/admin/videos/reorder', {
    method: 'PUT',
    headers: adminHeaders(passcode),
    body: JSON.stringify({ orderedIds }),
  });

export const deleteAdminVideo = (id, passcode) =>
  request(`/admin/videos/${id}`, {
    method: 'DELETE',
    headers: adminHeaders(passcode),
    body: JSON.stringify({}),
  });
