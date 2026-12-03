/**
 * Centralized API Client for Digital Health Record (DHR)
 * Ensures all requests send the Authorization Bearer token from localStorage
 */

// Use direct backend URL on port 5000 in dev, or VITE_API_URL if configured
const API_BASE_URL =
  (import.meta as any).env?.VITE_API_URL ||
  (typeof window !== 'undefined' && window.location.origin
    ? window.location.port === '3000' || window.location.port === '5173'
      ? 'http://localhost:5000/api'
      : `${window.location.origin}/api`
    : 'http://localhost:5000/api');

export interface ApiResponse<T = any> {
  success: boolean;
  message?: string;
  data: T;
  videos?: any;
  nextPageToken?: string;
  [key: string]: any;
  pagination?: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
}

import { safeLocalStorageSet, safeLocalStorageRemove } from '../utils/safeStorage';

export const parseJwtRole = (token: string): string | null => {
  try {
    const parts = token.split('.');
    if (parts.length === 3 && parts[1]) {
      const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
      const payload = JSON.parse(atob(padded));
      return payload.role ? String(payload.role).toUpperCase() : null;
    }
  } catch {}
  return null;
};

const getPortalContext = (pathLower: string) => {
  const isDoctorPortal = pathLower.startsWith('/doctor');
  const isNursePortal = pathLower.startsWith('/nurse');
  const isPharmaPortal = pathLower.startsWith('/pharmacist');
  const isCaregiverPortal = pathLower.startsWith('/caregiver');
  const isInsurancePortal = pathLower.startsWith('/insurance');
  const isHospitalPortal = pathLower.startsWith('/hospital');
  const isAdminPortal =
    pathLower.startsWith('/admin') ||
    pathLower.startsWith('/superadmin') ||
    pathLower.startsWith('/super-admin') ||
    pathLower.startsWith('/super_admin');
  const isAuthScreen =
    pathLower === '/login' ||
    pathLower === '/register' ||
    pathLower === '/forgot-password' ||
    pathLower.endsWith('/login') ||
    pathLower.endsWith('/register');
  const isUserPortal =
    pathLower.startsWith('/user') ||
    (!isDoctorPortal &&
      !isNursePortal &&
      !isPharmaPortal &&
      !isCaregiverPortal &&
      !isInsurancePortal &&
      !isAdminPortal &&
      !isHospitalPortal &&
      !isAuthScreen);

  return {
    isDoctorPortal,
    isNursePortal,
    isPharmaPortal,
    isCaregiverPortal,
    isInsurancePortal,
    isHospitalPortal,
    isAdminPortal,
    isAuthScreen,
    isUserPortal,
  };
};

export const doesRoleMatchCurrentPortal = (role: string | null, pathLower?: string): boolean => {
  if (!role) return false;
  const r = role.toUpperCase();
  const ctx = getPortalContext((pathLower ?? (typeof window !== 'undefined' ? window.location.pathname : '')).toLowerCase());
  if (ctx.isAuthScreen) return false;
  if (ctx.isUserPortal) return r === 'PATIENT';
  if (ctx.isDoctorPortal) return r === 'DOCTOR';
  if (ctx.isPharmaPortal) return r === 'PHARMACIST';
  if (ctx.isNursePortal) return r === 'NURSE';
  if (ctx.isCaregiverPortal) return r === 'CAREGIVER';
  if (ctx.isInsurancePortal) return r === 'INSURANCE_PROVIDER' || r === 'INSURANCE';
  if (ctx.isHospitalPortal) return r === 'ADMIN' || r === 'SUPER_ADMIN' || r === 'HOSPITAL_ADMIN';
  if (ctx.isAdminPortal) return r === 'ADMIN' || r === 'SUPER_ADMIN';
  return true;
};

export const getAuthToken = (): string | null => {
  if (typeof window === 'undefined') return null;
  const path = window.location.pathname.toLowerCase();
  const {
    isDoctorPortal,
    isNursePortal,
    isPharmaPortal,
    isCaregiverPortal,
    isInsurancePortal,
    isHospitalPortal,
    isAdminPortal,
    isAuthScreen,
    isUserPortal,
  } = getPortalContext(path);

  if (isAuthScreen) {
    return null;
  }

  // 1. Prefer per-tab sessionStorage token when its role matches the active portal
  try {
    const tabToken = sessionStorage.getItem('tab_auth_token');
    if (tabToken) {
      const tabRole = parseJwtRole(tabToken);
      if (doesRoleMatchCurrentPortal(tabRole, path)) {
        return tabToken;
      }
    }
  } catch {}

  // 2. Check role-specific localStorage token ONLY if its JWT role claim matches the portal
  if (isUserPortal) {
    const pt = localStorage.getItem('patient_token');
    if (pt && parseJwtRole(pt) === 'PATIENT') return pt;
  } else if (isDoctorPortal) {
    const dt = localStorage.getItem('doctor_token');
    if (dt && parseJwtRole(dt) === 'DOCTOR') return dt;
  } else if (isPharmaPortal) {
    const pht = localStorage.getItem('pharmacist_token');
    if (pht && parseJwtRole(pht) === 'PHARMACIST') return pht;
  } else if (isNursePortal) {
    const nt = localStorage.getItem('nurse_token');
    if (nt && parseJwtRole(nt) === 'NURSE') return nt;
  } else if (isCaregiverPortal) {
    const ct = localStorage.getItem('caregiver_token');
    if (ct && parseJwtRole(ct) === 'CAREGIVER') return ct;
  } else if (isInsurancePortal) {
    const it = localStorage.getItem('insurance_token');
    const ir = it ? parseJwtRole(it) : null;
    if (it && (ir === 'INSURANCE_PROVIDER' || ir === 'INSURANCE')) return it;
  } else if (isHospitalPortal) {
    const ht = localStorage.getItem('hospital_token') || localStorage.getItem('hospital_admin_token');
    const hr = ht ? parseJwtRole(ht) : null;
    if (ht && (hr === 'ADMIN' || hr === 'SUPER_ADMIN' || hr === 'HOSPITAL_ADMIN')) return ht;
  } else if (isAdminPortal) {
    const st = localStorage.getItem('super_admin_token');
    if (st && parseJwtRole(st) === 'SUPER_ADMIN') return st;
    const at = localStorage.getItem('admin_token');
    const ar = at ? parseJwtRole(at) : null;
    if (at && (ar === 'ADMIN' || ar === 'SUPER_ADMIN')) return at;
  }

  const primary =
    localStorage.getItem('auth_token') ||
    localStorage.getItem('token') ||
    localStorage.getItem('jwt') ||
    null;

  if (primary) {
    const role = parseJwtRole(primary);
    // Strict portal token match: NEVER leak another role's token into a mismatched portal
    if (isUserPortal && role && role !== 'PATIENT') {
      return localStorage.getItem('patient_token') || null;
    }
    if (isDoctorPortal && role && role !== 'DOCTOR') {
      return localStorage.getItem('doctor_token') || null;
    }
    if (isPharmaPortal && role && role !== 'PHARMACIST') {
      return localStorage.getItem('pharmacist_token') || null;
    }
    if (isNursePortal && role && role !== 'NURSE') {
      return localStorage.getItem('nurse_token') || null;
    }
    if (isCaregiverPortal && role && role !== 'CAREGIVER') {
      return localStorage.getItem('caregiver_token') || null;
    }
    if (isInsurancePortal && role && role !== 'INSURANCE_PROVIDER' && role !== 'INSURANCE') {
      return localStorage.getItem('insurance_token') || null;
    }
    if (isAdminPortal && role && role !== 'ADMIN' && role !== 'SUPER_ADMIN') {
      return localStorage.getItem('super_admin_token') || localStorage.getItem('admin_token') || null;
    }
    return primary;
  }

  return null;
};

export const setAuthToken = (token: string): void => {
  if (typeof window !== 'undefined') {
    try {
      sessionStorage.setItem('tab_auth_token', token);
    } catch {}
    safeLocalStorageSet('auth_token', token);
    safeLocalStorageSet('token', token);
    const role = parseJwtRole(token);
    if (role) {
      if (role === 'INSURANCE_PROVIDER' || role === 'INSURANCE') {
        safeLocalStorageSet('insurance_token', token);
      } else if (role === 'SUPER_ADMIN') {
        safeLocalStorageSet('super_admin_token', token);
        safeLocalStorageSet('admin_token', token);
      } else {
        safeLocalStorageSet(`${role.toLowerCase()}_token`, token);
      }
    }
  }
};

export const clearPortalAuthToken = (pathLower?: string): void => {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.removeItem('tab_auth_token');
    sessionStorage.removeItem('tab_app_user');
    sessionStorage.removeItem('tab_is_logged_in');
  } catch {}

  const p = (pathLower ?? window.location.pathname).toLowerCase();
  const ctx = getPortalContext(p);

  const removeIfMatches = (expectedRoles: string[]) => {
    for (const key of ['auth_token', 'token', 'jwt']) {
      const val = localStorage.getItem(key);
      const r = val ? parseJwtRole(val) : null;
      if (!r || expectedRoles.includes(r)) {
        safeLocalStorageRemove(key);
      }
    }
  };

  if (ctx.isDoctorPortal) {
    safeLocalStorageRemove('doctor_token');
    safeLocalStorageRemove('doctor_user');
    removeIfMatches(['DOCTOR']);
  } else if (ctx.isPharmaPortal) {
    safeLocalStorageRemove('pharmacist_token');
    removeIfMatches(['PHARMACIST']);
  } else if (ctx.isNursePortal) {
    safeLocalStorageRemove('nurse_token');
    removeIfMatches(['NURSE']);
  } else if (ctx.isCaregiverPortal) {
    safeLocalStorageRemove('caregiver_token');
    removeIfMatches(['CAREGIVER']);
  } else if (ctx.isInsurancePortal) {
    safeLocalStorageRemove('insurance_token');
    removeIfMatches(['INSURANCE_PROVIDER', 'INSURANCE']);
  } else if (ctx.isHospitalPortal) {
    safeLocalStorageRemove('hospital_token');
    safeLocalStorageRemove('hospital_admin_token');
    removeIfMatches(['ADMIN', 'SUPER_ADMIN', 'HOSPITAL_ADMIN']);
  } else if (ctx.isAdminPortal) {
    safeLocalStorageRemove('admin_token');
    safeLocalStorageRemove('super_admin_token');
    removeIfMatches(['ADMIN', 'SUPER_ADMIN']);
  } else {
    safeLocalStorageRemove('patient_token');
    safeLocalStorageRemove('patient_user');
    removeIfMatches(['PATIENT']);
  }
};

export const clearAuthToken = (): void => {
  if (typeof window !== 'undefined') {
    try {
      sessionStorage.removeItem('tab_auth_token');
      sessionStorage.removeItem('tab_app_user');
      sessionStorage.removeItem('tab_is_logged_in');
    } catch {}
    safeLocalStorageRemove('auth_token');
    safeLocalStorageRemove('token');
    safeLocalStorageRemove('jwt');
    safeLocalStorageRemove('user');
    safeLocalStorageRemove('patient_token');
    safeLocalStorageRemove('doctor_token');
    safeLocalStorageRemove('pharmacist_token');
    safeLocalStorageRemove('nurse_token');
    safeLocalStorageRemove('caregiver_token');
    safeLocalStorageRemove('insurance_token');
    safeLocalStorageRemove('hospital_token');
    safeLocalStorageRemove('hospital_admin_token');
    safeLocalStorageRemove('admin_token');
    safeLocalStorageRemove('super_admin_token');
  }
};

export async function apiRequest<T = any>(
  endpoint: string,
  options: RequestInit & { _isRetry?: boolean } = {}
): Promise<ApiResponse<T>> {
  const token = getAuthToken();

  const headers: Record<string, string> = {
    ...(options.headers as Record<string, string>),
  };

  if (!(options.body instanceof FormData)) {
    headers['Content-Type'] = headers['Content-Type'] || 'application/json';
  }

  const path = typeof window !== 'undefined' ? window.location.pathname.toLowerCase() : '';
  const isDoctorPortal = path.startsWith('/doctor');
  const isNursePortal = path.startsWith('/nurse');
  const isPharmaPortal = path.startsWith('/pharmacist');
  const isCaregiverPortal = path.startsWith('/caregiver');
  const isInsurancePortal = path.startsWith('/insurance');
  const isAdminPortal = path.startsWith('/admin') || path.startsWith('/hospital');

  let portalRole = 'PATIENT';
  if (isDoctorPortal) portalRole = 'DOCTOR';
  else if (isNursePortal) portalRole = 'NURSE';
  else if (isPharmaPortal) portalRole = 'PHARMACIST';
  else if (isCaregiverPortal) portalRole = 'CAREGIVER';
  else if (isInsurancePortal) portalRole = 'INSURANCE_PROVIDER';
  else if (isAdminPortal) portalRole = 'ADMIN';

  headers['x-portal-role'] = headers['x-portal-role'] || portalRole;
  if (isDoctorPortal) {
    let docEmail = '';
    try {
      const storedDoctorUser = localStorage.getItem('doctor_user') || localStorage.getItem('app_user') || localStorage.getItem('user');
      if (storedDoctorUser) {
        const parsed = JSON.parse(storedDoctorUser);
        if (parsed.email) docEmail = parsed.email;
      }
    } catch {}
    if (docEmail) {
      headers['x-doctor-email'] = headers['x-doctor-email'] || docEmail;
    }
  }

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const url = endpoint.startsWith('http') ? endpoint : `${API_BASE_URL}${endpoint.startsWith('/') ? '' : '/'}${endpoint}`;

  let response: Response;
  try {
    response = await fetch(url, {
      ...options,
      headers,
    });
  } catch (_netErr: any) {
    throw new Error('Unable to connect to the backend server. Please ensure the backend service is running on port 5000.');
  }

  if (response.status === 401 && !endpoint.includes('/auth/login') && !endpoint.includes('/auth/register')) {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('auth:session_expired'));
    }
  }

  let text = '';
  try {
    text = await response.text();
  } catch {
    text = '';
  }

  let data: any = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }

  if (!response.ok) {
    const errorMsg =
      response.status === 401
        ? (data?.message || 'Invalid credentials. Please verify your email and password.')
        : response.status === 403
        ? (data?.message || 'Access denied. You do not have permission for this resource.')
        : response.status === 502 || response.status === 504
        ? (data?.message || 'Backend service is currently unreachable (Port 5000). Please start the backend server.')
        : (data?.message || `Request failed (Status ${response.status})`);
    const err = new Error(errorMsg) as Error & { status?: number; data?: any };
    err.status = response.status;
    err.data = data;
    throw err;
  }

  if (!data) {
    return { success: true, data: {} as T };
  }

  return data;
}

export const apiClient = {
  get: <T = any>(endpoint: string, headers?: Record<string, string>) =>
    apiRequest<T>(endpoint, { method: 'GET', headers }),

  post: <T = any>(endpoint: string, body?: any, headers?: Record<string, string>) =>
    apiRequest<T>(endpoint, {
      method: 'POST',
      body: body ? JSON.stringify(body) : undefined,
      headers,
    }),

  patch: <T = any>(endpoint: string, body?: any, headers?: Record<string, string>) =>
    apiRequest<T>(endpoint, {
      method: 'PATCH',
      body: body ? JSON.stringify(body) : undefined,
      headers,
    }),

  put: <T = any>(endpoint: string, body?: any, headers?: Record<string, string>) =>
    apiRequest<T>(endpoint, {
      method: 'PUT',
      body: body ? JSON.stringify(body) : undefined,
      headers,
    }),

  delete: <T = any>(endpoint: string, body?: any, headers?: Record<string, string>) =>
    apiRequest<T>(endpoint, {
      method: 'DELETE',
      body: body ? JSON.stringify(body) : undefined,
      headers,
    }),
};

/**
 * Downloads a protected document using the Authorization Bearer header (never ?token= query params)
 * and saves it cleanly via a temporary Blob object URL.
 */
export async function downloadAuthenticatedFile(
  fileUrl: string,
  suggestedFileName?: string
): Promise<void> {
  const cleanUrl = fileUrl.trim();
  let targetUrl = cleanUrl;
  if (cleanUrl.startsWith('/uploads/')) {
    targetUrl = `${API_BASE_URL}${cleanUrl}`;
  } else if (cleanUrl.startsWith('/api/')) {
    targetUrl = `${API_BASE_URL}${cleanUrl.slice('/api'.length)}`;
  }

  const token = getAuthToken();
  const headers: Record<string, string> = {};
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const response = await fetch(targetUrl, { method: 'GET', headers });
  if (!response.ok) {
    let errMsg = `Failed to download document (Status ${response.status})`;
    try {
      const json = await response.json();
      if (json?.message) errMsg = json.message;
    } catch {
      // Non-JSON error body
    }
    throw new Error(errMsg);
  }

  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);
  try {
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = suggestedFileName || cleanUrl.split('/').pop() || 'medical-document';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
