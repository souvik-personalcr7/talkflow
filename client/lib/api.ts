import axios from 'axios';

const api = axios.create({
  baseURL: process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api',
  withCredentials: true,
  timeout: 60000, // 60s timeout to accommodate cloud cold starts (e.g. Render free tier)
});

export const getApiErrorMessage = (error: any, fallback = 'Unable to reach the server. Please try again.'): string => {
  if (error?.response?.data?.message) {
    return error.response.data.message;
  }
  if (error?.code === 'ECONNABORTED') {
    return 'Request timed out. The server may be waking up or unreachable—please try again.';
  }
  return fallback;
};

// Immediately pre-warm the backend server on cloud deployment (e.g. Render free tier cold starts)
if (typeof window !== 'undefined') {
  // Fire-and-forget lightweight health check to trigger spin-up as early as possible
  api.get('/health', { timeout: 15000 }).catch(() => {});
}

const AUTH_PUBLIC_ENDPOINTS = [
  '/auth/login',
  '/auth/register',
  '/auth/me',
  '/auth/forgot-password',
  '/auth/verify-reset-otp',
  '/auth/resend-reset-otp',
  '/auth/reset-password',
];

api.interceptors.response.use(
  (response) => response,
  (error) => {
    const requestUrl = error.config?.url || '';
    const isExemptAuthEndpoint = AUTH_PUBLIC_ENDPOINTS.some((endpoint) =>
      requestUrl.includes(endpoint)
    );

    // If we receive a 401 Unauthorized on a protected endpoint, notify auth hooks
    // to clear session state and redirect to login.
    if (error.response?.status === 401 && !isExemptAuthEndpoint) {
      if (typeof window !== 'undefined') {
        // We dispatch a custom event to notify our auth hooks to clear state securely
        window.dispatchEvent(new Event('auth:unauthorized'));
      }
    }
    return Promise.reject(error);
  }
);

export const uploadMessageImage = async (file: File): Promise<string> => {
  const formData = new FormData();
  formData.append('image', file);

  const response = await api.post('/messages/upload-image', formData, {
    headers: {
      'Content-Type': 'multipart/form-data',
    },
  });

  return response.data.data.url;
};

export const uploadMessageFile = async (file: File): Promise<{
  url: string;
  publicId: string;
  name: string;
  size: number;
  mimeType: string;
}> => {
  const formData = new FormData();
  formData.append('file', file);

  const response = await api.post('/messages/upload-file', formData, {
    headers: {
      'Content-Type': 'multipart/form-data',
    },
  });

  return response.data.data;
};

export default api;
