import React, { useState } from 'react';
import { ThemeProvider } from './components/theme/ThemeProvider';
import { LanguageProvider } from './context/LanguageContext';
import { GlobalToastManager } from './components/common/GlobalToastManager';
import { Header } from './components/landing/Header';
import { Hero } from './components/landing/Hero';
import { AboutHospital } from './components/landing/AboutHospital';
import { FeaturesSection } from './components/landing/FeaturesSection';
import { DoctorSection } from './components/landing/DoctorSection';
import { ABHASection } from './components/landing/ABHASection';
import { PartnerLoopSection } from './components/landing/PartnerLoopSection';
import { FinalCTA } from './components/landing/FinalCTA';
import { Footer } from './components/landing/Footer';
import { AboutUsPage } from './pages/AboutUsPage';
import { LoginPage } from './pages/LoginPage';
import { RegisterPage } from './pages/RegisterPage';
import { DashboardPage } from './pages/DashboardPage';
import { PharmacistDashboardPage } from './pages/PharmacistDashboardPage';
import { DoctorDashboardPage } from './pages/DoctorDashboardPage';
import { NurseDashboardPage } from './pages/NurseDashboardPage';
import { InsuranceDashboardPage } from './pages/InsuranceDashboardPage';
import { CaregiverDashboardPage } from './pages/CaregiverDashboardPage';
import { AdminDashboardPage } from './pages/AdminDashboardPage';
import { HospitalDashboardPage } from './pages/HospitalDashboardPage';
import { AdminLoginPage } from './pages/AdminLoginPage';
import { HospitalAuthPage } from './pages/HospitalAuthPage';

import { ABHAModal } from './components/modals/ABHAModal';
import { ConsentModal } from './components/modals/ConsentModal';
import { EmergencyQRModal } from './components/modals/EmergencyQRModal';
import { AuthModal } from './components/modals/AuthModal';
import { authApi } from './services/dhrApis';
import { clearAuthToken, clearPortalAuthToken, doesRoleMatchCurrentPortal, getAuthToken, parseJwtRole } from './services/apiClient';
import { socketService } from './services/socketService';
import { showGlobalToast } from './components/common/GlobalToastManager';
import { GlobalNotificationListener } from './components/common/GlobalNotificationListener';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { useSiteConfig } from './context/ConfigContext';

const NAV_MAP: Record<string, string> = {
  'family-connect': 'family',
  'family': 'family',
  'video-consultation': 'consultation',
  'consultation': 'consultation',
  'health-analytics': 'analytics',
  'analytics': 'analytics',
  'health-checkup': 'checkup',
  'checkup': 'checkup',
  'nearby-hospitals': 'hospitals',
  'hospitals': 'hospitals',
  'insurance': 'insurance',
  'more-features': 'more-features',
  'emergency-sos': 'emergency',
  'emergency': 'emergency',
  'sos': 'emergency',
  'abha': 'abha',
  'doctors': 'appointments',
  'services': 'dashboard',
  'features': 'dashboard',
  'about': 'about',
  'settings': 'settings',
  'system-config': 'system-config',
  'ai-assistant': 'ai-assistant',
  'assistant': 'ai-assistant',
  'notifications': 'notifications',
  'notification': 'notifications',
  'reminder': 'reminders',
  'reminders': 'reminders',
  'appointment': 'appointments',
  'appointments': 'appointments',
  'medicine': 'medicines',
  'medicines': 'medicines',
  'pharmacy': 'pharmacy',
  'pharmacy-tracking': 'pharmacy',
  'profile': 'profile',
  'records': 'records',
  'scan': 'scan',
  'dashboard': 'dashboard',
  'orders': 'orders',
  'prescriptions': 'prescriptions',
  'patients': 'patients',
  'lab-tests': 'lab-test',
  'lab-test': 'lab-test',
  'diet-plans': 'diet-plan',
  'diet-plan': 'diet-plan',
  'insights': 'report-insights',
  'report-insights': 'report-insights',
  'nurse-booking': 'nurse-booking',
  'caregiver-booking': 'caregiver-booking',
  'janitor-booking': 'janitor-booking',
  'security': 'security-privacy',
  'security-privacy': 'security-privacy',
  'medical-records': 'records',
  'caregiver': 'caregiver-booking',
  'caregiver-portal': 'caregiver-booking',
  'caregiver-features': 'caregiver-booking',
  'pharmacists': 'pharmacists',
  'caregivers': 'caregivers'
};

export const normalizeRole = (role?: string): string => {
  if (!role) return 'Patient';
  const r = role.toUpperCase().replace(/[\s-]+/g, '_');
  switch (r) {
    case 'DOCTOR':
      return 'Doctor';
    case 'PATIENT':
      return 'Patient';
    case 'NURSE':
      return 'Nurse';
    case 'PHARMACIST':
      return 'Pharmacist';
    case 'CAREGIVER':
      return 'Caregiver';
    case 'INSURANCE_PROVIDER':
    case 'INSURANCE':
      return 'Insurance';
    case 'ADMIN':
      return 'Admin';
    case 'SUPER_ADMIN':
      return 'Super Admin';
    default:
      if (role.toLowerCase() === 'doctor') return 'Doctor';
      if (role.toLowerCase() === 'patient') return 'Patient';
      if (role.toLowerCase() === 'nurse') return 'Nurse';
      if (role.toLowerCase() === 'pharmacist') return 'Pharmacist';
      if (role.toLowerCase() === 'caregiver') return 'Caregiver';
      if (role.toLowerCase() === 'insurance') return 'Insurance';
      if (role.toLowerCase() === 'admin') return 'Admin';
      if (role.toLowerCase() === 'super admin' || role.toLowerCase() === 'super_admin') return 'Super Admin';
      return role;
  }
};

const AUTH_ROUTE_SEGMENTS = new Set([
  'login',
  'register',
  'forgot-password',
  'hospital-login',
  'hospital-register',
  'admin-login',
]);

const sanitizeDashboardNav = (nav?: string | null): string => {
  const clean = (nav || '').trim().toLowerCase().replace(/^\/+|\/+$/g, '');
  if (!clean || AUTH_ROUTE_SEGMENTS.has(clean)) {
    return 'dashboard';
  }
  return clean;
};

export const getPortalFromPathOrRole = (
  path: string,
  userRole?: string,
  preferRole: boolean = false
): 'admin' | 'hospital' | 'pharmacist' | 'doctor' | 'nurse' | 'insurance' | 'caregiver' | 'user' => {
  const p = path.toLowerCase();
  const normalizedRole = userRole ? normalizeRole(userRole) : '';

  if (preferRole && normalizedRole) {
    if (normalizedRole === 'Doctor') return 'doctor';
    if (normalizedRole === 'Pharmacist') return 'pharmacist';
    if (normalizedRole === 'Nurse') return 'nurse';
    if (normalizedRole === 'Insurance') return 'insurance';
    if (normalizedRole === 'Caregiver') return 'caregiver';
    if (normalizedRole === 'Patient') return 'user';
    if (normalizedRole === 'Admin' || normalizedRole === 'Super Admin') {
      if (p.startsWith('/hospital') || p.startsWith('/hospital-admin')) return 'hospital';
      return 'admin';
    }
  }

  if (p.startsWith('/hospital') || p.startsWith('/hospital-admin')) return 'hospital';
  if (p.startsWith('/admin') || p.startsWith('/superadmin') || p.startsWith('/super-admin') || p.startsWith('/super_admin')) return 'admin';
  if (p.startsWith('/doctor')) return 'doctor';
  if (p.startsWith('/pharmacist')) return 'pharmacist';
  if (p.startsWith('/nurse')) return 'nurse';
  if (p.startsWith('/insurance')) return 'insurance';
  if (p.startsWith('/caregiver')) return 'caregiver';
  if (p.startsWith('/user')) return 'user';
  
  const role = normalizedRole || normalizeRole(userRole);
  if (role === 'Admin' || role === 'Super Admin') return 'admin';
  if (role === 'Doctor') return 'doctor';
  if (role === 'Pharmacist') return 'pharmacist';
  if (role === 'Nurse') return 'nurse';
  if (role === 'Insurance') return 'insurance';
  if (role === 'Caregiver') return 'caregiver';
  return 'user';
};

const getURLPathForRoute = (page: string, navId?: string, userRole: string = 'Patient', currentPath: string = '') => {
  if (page === 'about') return '/about';
  if (page === 'hospital-login') return '/hospital/login';
  if (page === 'hospital-register') return '/hospital/register';
  const pathLower = (currentPath || (typeof window !== 'undefined' ? window.location.pathname : '')).toLowerCase();

  // Keep sub-paths inside hospital dashboard ONLY when authenticated user is actually Admin/Hospital Admin on dashboard
  if (
    page === 'dashboard' &&
    (userRole === 'Admin' || userRole === 'Super Admin') &&
    (pathLower.startsWith('/hospital') || pathLower.startsWith('/hospital-admin'))
  ) {
    if (
      pathLower === '/hospital/login' ||
      pathLower === '/hospital/register' ||
      pathLower === '/hospital-login' ||
      pathLower === '/hospital-register'
    ) {
      return '/hospital/dashboard';
    }
    return currentPath || '/hospital/dashboard';
  }

  if (page === 'login') {
    if (pathLower.startsWith('/superadmin') || pathLower.startsWith('/super-admin') || pathLower.startsWith('/super_admin')) return '/superadmin/login';
    if (pathLower.startsWith('/admin')) return '/admin/login';
    if (pathLower.startsWith('/hospital')) return '/hospital/login';
    if (pathLower.startsWith('/doctor')) return '/doctor/login';
    if (pathLower.startsWith('/pharmacist')) return '/pharmacist/login';
    if (pathLower.startsWith('/nurse')) return '/nurse/login';
    if (pathLower.startsWith('/insurance')) return '/insurance/login';
    if (pathLower.startsWith('/caregiver')) return '/caregiver/login';
    if (pathLower.startsWith('/user')) return '/user/login';
    return '/login';
  }
  if (page === 'register') {
    if (pathLower.startsWith('/hospital')) return '/hospital/register';
    if (pathLower.startsWith('/doctor')) return '/doctor/register';
    if (pathLower.startsWith('/pharmacist')) return '/pharmacist/register';
    if (pathLower.startsWith('/nurse')) return '/nurse/register';
    if (pathLower.startsWith('/insurance')) return '/insurance/register';
    if (pathLower.startsWith('/caregiver')) return '/caregiver/register';
    if (pathLower.startsWith('/user')) return '/user/register';
    return '/register';
  }
  if (page === 'dashboard') {
    const nav = sanitizeDashboardNav(navId);
    const portal = getPortalFromPathOrRole(pathLower, userRole, true);

    if (portal === 'hospital') return `/hospital/${nav}`;
    if (portal === 'admin') {
      if (
        userRole === 'Super Admin' ||
        pathLower.startsWith('/superadmin') ||
        pathLower.startsWith('/super-admin') ||
        pathLower.startsWith('/super_admin')
      ) {
        return `/superadmin/${nav}`;
      }
      return `/admin/${nav}`;
    }
    if (portal === 'doctor') return `/doctor/${nav}`;
    if (portal === 'pharmacist') return `/pharmacist/${nav}`;
    if (portal === 'nurse') return `/nurse/${nav}`;
    if (portal === 'insurance') return `/insurance/${nav}`;
    if (portal === 'caregiver') return `/caregiver/${nav}`;
    
    // Patient/User routes
    if (nav === 'family' || nav === 'family-connect') return '/user/family-connect';
    if (nav === 'consultation' || nav === 'video-consultation') return '/user/video-consultation';
    if (nav === 'analytics' || nav === 'health-analytics') return '/user/health-analytics';
    if (nav === 'checkup' || nav === 'health-checkup') return '/user/health-checkup';
    if (nav === 'notifications' || nav === 'notification') return '/user/notifications';
    if (nav === 'reminders' || nav === 'reminder') return '/user/reminders';
    if (nav === 'appointments' || nav === 'appointment') return '/user/appointments';
    if (nav === 'medicines' || nav === 'medicine') return '/user/medicines';
    if (nav === 'pharmacy' || nav === 'orders' || nav === 'pharmacy-tracking') return '/user/pharmacy';
    if (nav === 'lab-test') return '/user/lab-tests';
    if (nav === 'diet-plan') return '/user/diet-plans';
    if (nav === 'report-insights') return '/user/insights';
    if (nav === 'nurse-booking') return '/user/nurse-booking';
    if (nav === 'caregiver-booking') return '/user/caregiver-booking';
    if (nav === 'janitor-booking') return '/user/janitor-booking';
    if (nav === 'security-privacy') return '/user/security';
    return `/user/${nav}`;
  }
  return '/';
};

const getInitialAppState = () => {
  const path = window.location.pathname.toLowerCase();
  const rawHash = window.location.hash.replace('#', '').replace('/', '').toLowerCase();

  const isSuperAdminPath = path.startsWith('/superadmin') || path.startsWith('/super-admin') || path.startsWith('/super_admin');
  const isAdminPath = path.startsWith('/admin') || isSuperAdminPath;
  const isHospitalPath = path.startsWith('/hospital') || path.startsWith('/hospital-admin');
  const isUserPath = path.startsWith('/user');
  const isPharmacistPath = path.startsWith('/pharmacist');
  const isDoctorPath = path.startsWith('/doctor');
  const isNursePath = path.startsWith('/nurse');
  const isInsurancePath = path.startsWith('/insurance');
  const isCaregiverPath = path.startsWith('/caregiver');

  const target = isHospitalPath ? path.replace('/hospital-admin', '').replace('/hospital/', '').replace('/hospital', '')
    : isSuperAdminPath ? path.replace('/super-admin/', '').replace('/super-admin', '').replace('/superadmin/', '').replace('/superadmin', '').replace('/super_admin/', '').replace('/super_admin', '')
    : isAdminPath ? path.replace('/admin/', '').replace('/admin', '')
    : isUserPath ? path.replace('/user/', '').replace('/user', '')
    : isPharmacistPath ? path.replace('/pharmacist/', '').replace('/pharmacist', '')
    : isDoctorPath ? path.replace('/doctor/', '').replace('/doctor', '')
    : isNursePath ? path.replace('/nurse/', '').replace('/nurse', '')
    : isInsurancePath ? path.replace('/insurance/', '').replace('/insurance', '')
    : isCaregiverPath ? path.replace('/caregiver/', '').replace('/caregiver', '')
    : (rawHash.startsWith('user/') ? rawHash.replace('user/', '') : rawHash.startsWith('pharmacist/') ? rawHash.replace('pharmacist/', '') : rawHash);

  const savedNav = localStorage.getItem('app_active_nav_id');
  const token = getAuthToken();
  const tokenRole = token ? parseJwtRole(token) : null;

  let savedUser: string | null = null;
  try {
    const tabUser = sessionStorage.getItem('tab_app_user');
    if (tabUser) {
      const parsedTab = JSON.parse(tabUser);
      if (!tokenRole || doesRoleMatchCurrentPortal(parsedTab?.role || tokenRole, path)) {
        savedUser = tabUser;
      }
    }
  } catch {}
  if (!savedUser) {
    if (isDoctorPath) savedUser = localStorage.getItem('doctor_user');
    else if (isPharmacistPath) savedUser = localStorage.getItem('pharmacist_user');
    else if (isUserPath) savedUser = localStorage.getItem('patient_user');
  }
  if (!savedUser) {
    savedUser = localStorage.getItem('app_user');
  }

  let savedLoggedIn: string | null = null;
  try {
    savedLoggedIn = sessionStorage.getItem('tab_is_logged_in');
  } catch {}
  if (savedLoggedIn === null) {
    savedLoggedIn = localStorage.getItem('app_is_logged_in');
  }

  let loggedIn = false;
  let userData: any = null;

  try {
    if (savedUser && token) {
      userData = JSON.parse(savedUser);
      if (userData && userData.role) {
        userData.role = normalizeRole(userData.role);
      }
      if (savedLoggedIn !== null) {
        loggedIn = (savedLoggedIn === 'true' || JSON.parse(savedLoggedIn) === true) && !!token;
      } else {
        loggedIn = !!token && !!userData;
      }
    }
  } catch {
    userData = null;
    loggedIn = false;
  }

  if (!token || !userData) {
    loggedIn = false;
    userData = null;
  }

  // Enforce strict portal-role isolation: never fabricate personas for mismatched portal URLs
  let roleMatchesPortal = true;
  if (loggedIn && userData) {
    const r = (userData.role || '').toLowerCase();
    const isAdminUser = r === 'admin' || r === 'super admin' || r === 'super_admin';
    if (isPharmacistPath && r !== 'pharmacist' && !isAdminUser) roleMatchesPortal = false;
    else if (isDoctorPath && r !== 'doctor' && !isAdminUser) roleMatchesPortal = false;
    else if (isNursePath && r !== 'nurse' && !isAdminUser) roleMatchesPortal = false;
    else if (isCaregiverPath && r !== 'caregiver' && !isAdminUser) roleMatchesPortal = false;
    else if (isInsurancePath && r !== 'insurance' && r !== 'insurance_provider' && !isAdminUser) roleMatchesPortal = false;
    else if (isUserPath && r !== 'patient' && !isAdminUser) roleMatchesPortal = false;
  }

  let page: 'home' | 'about' | 'login' | 'register' | 'dashboard' | 'hospital-login' | 'hospital-register' = 'home';
  const rawNav = target ? (NAV_MAP[target] || target) : (savedNav || 'dashboard');
  let nav = sanitizeDashboardNav(rawNav);

  // Role detection for authentication forms
  let targetRole: 'patient' | 'doctor' | 'caregiver' | 'pharmacist' | 'nurse' | 'insurance' = 'patient';
  if (isDoctorPath) targetRole = 'doctor';
  else if (isNursePath) targetRole = 'nurse';
  else if (isInsurancePath) targetRole = 'insurance';
  else if (isCaregiverPath) targetRole = 'caregiver';
  else if (isPharmacistPath) targetRole = 'pharmacist';

  // ROUTE DETERMINATION DERIVED FROM URL PATH
  if (path === '/' || path === '' || path === '/home' || path === '/index.html') {
    page = 'home';
  } else if (path === '/about') {
    page = 'about';
  } else if (path === '/hospital/login' || path === '/hospital-login') {
    page = 'hospital-login';
  } else if (path === '/hospital/register' || path === '/hospital-register') {
    page = 'hospital-register';
  } else if (path === '/login' || path === '/doctor/login' || path === '/nurse/login' || path === '/pharmacist/login' || path === '/insurance/login' || path === '/caregiver/login' || path === '/user/login' || path === '/admin/login' || isSuperAdminPath) {
    page = 'login';
  } else if (path === '/register' || path === '/doctor/register' || path === '/nurse/register' || path === '/pharmacist/register' || path === '/insurance/register' || path === '/caregiver/register' || path === '/user/register') {
    page = 'register';
  } else if (isHospitalPath || isAdminPath || isDoctorPath || isNursePath || isInsurancePath || isCaregiverPath || isPharmacistPath || isUserPath || (target && NAV_MAP[target]) || path === '/emergency' || path === '/sos' || path === '/abha' || path === '/features' || path === '/doctors' || path === '/services') {
    if (isHospitalPath) {
      if (path === '/hospital/login' || path === '/hospital-login') {
        page = 'hospital-login';
      } else if (path === '/hospital/register' || path === '/hospital-register') {
        page = 'hospital-register';
      } else if (loggedIn && userData) {
        page = 'dashboard';
        if (target) nav = target;
      } else {
        page = 'hospital-login';
      }
    } else if (loggedIn && userData) {
      // For admin paths, verify the logged-in user actually has admin role
      if (isAdminPath) {
        const userRole = (userData.role || '').toLowerCase();
        if (userRole !== 'admin' && userRole !== 'super admin' && userRole !== 'super_admin') {
          // Non-admin user trying to access admin panel — force admin login
          page = 'login';
        } else {
          page = 'dashboard';
          if (target) {
            nav = target;
          }
        }
      } else if (!roleMatchesPortal) {
        page = 'login';
      } else {
        page = 'dashboard';
        if (target) {
          nav = NAV_MAP[target] || target;
        }
      }
    } else {
      page = 'login';
    }
  } else {
    page = loggedIn ? 'home' : 'login';
  }

  return { page, nav, loggedIn, userData, targetRole };
};


export const App: React.FC = () => {
  const { landing } = useSiteConfig();
  const initialState = getInitialAppState();

  // Page & User States
  const [currentPage, setCurrentPage] = useState<'home' | 'about' | 'login' | 'register' | 'dashboard' | 'hospital-login' | 'hospital-register'>(initialState.page as any);
  const [selectedAuthRole, setSelectedAuthRole] = useState<'patient' | 'doctor' | 'caregiver' | 'pharmacist' | 'nurse' | 'insurance'>(initialState.targetRole);
  const [isLoggedIn, setIsLoggedIn] = useState(initialState.loggedIn);
  const [user, setUser] = useState<{
    name: string;
    email: string;
    role: string;
    abhaId?: string;
    bloodGroup?: string;
    age?: number;
  } | null>(initialState.userData);
  const [initialNavId, setInitialNavId] = useState<string>(initialState.nav);

  // Initialize Global Appearance Settings on Mount
  React.useEffect(() => {
    const savedAppear = localStorage.getItem('user_settings_appearance');
    if (savedAppear) {
      try {
        const appearance = JSON.parse(savedAppear);
        const sizes: Record<string, string> = { 'Small': '14px', 'Medium': '16px', 'Large': '18px', 'Extra Large': '20px' };
        document.documentElement.style.fontSize = sizes[appearance.fontSize] || '16px';

        const colors: Record<string, string> = { Teal: '#00a896', Blue: '#4f46e5', Cyan: '#06b6d4', Violet: '#7c3aed', Rose: '#e11d48' };
        const hex = colors[appearance.accentColor] || '#00a896';
        
        let styleEl = document.getElementById('dynamic-accent-style');
        if (!styleEl) {
          styleEl = document.createElement('style');
          styleEl.id = 'dynamic-accent-style';
          document.head.appendChild(styleEl);
        }
        styleEl.innerHTML = `
          .bg-\\[\\#00a896\\] { background-color: ${hex} !important; }
          .text-\\[\\#00a896\\] { color: ${hex} !important; }
          .border-\\[\\#00a896\\] { border-color: ${hex} !important; }
          .fill-\\[\\#00a896\\] { fill: ${hex} !important; }
          .ring-\\[\\#00a896\\] { --tw-ring-color: ${hex} !important; }
        `;
      } catch (e) {
        console.error('Failed to parse appearance settings', e);
      }
    }
  }, []);

  // Session Restoration & Backend User Validation on Mount
  React.useEffect(() => {
    const pathLower = window.location.pathname.toLowerCase();
    const isHospitalPath = pathLower.startsWith('/hospital') || pathLower.startsWith('/hospital-admin');
    const isAdminPath = pathLower.startsWith('/admin');

    const token = getAuthToken();
    if (token) {
      authApi.getCurrentUser()
        .then((res) => {
          if (res && res.data) {
            const u = res.data;
            const profile: any = u.profile || {};
            const normalizedRole = normalizeRole(u.role);
            if (pathLower.startsWith('/pharmacist') && normalizedRole !== 'Pharmacist') return;
            if (pathLower.startsWith('/doctor') && normalizedRole !== 'Doctor') return;
            if (pathLower.startsWith('/nurse') && normalizedRole !== 'Nurse') return;
            if (pathLower.startsWith('/caregiver') && normalizedRole !== 'Caregiver') return;
            if (pathLower.startsWith('/insurance') && normalizedRole !== 'Insurance') return;
            if (pathLower.startsWith('/user') && normalizedRole !== 'Patient') return;

            const refreshedUser = {
              id: u.id,
              profileId: profile.id,
              name: profile.fullName || profile.providerName || u.email.split('@')[0],
              email: u.email,
              role: normalizedRole,
              abhaId: u.abhaId || profile.abhaId,
              bloodGroup: profile.bloodGroup || 'O+',
              age: profile.dateOfBirth ? Math.max(1, new Date().getFullYear() - new Date(profile.dateOfBirth).getFullYear()) : 30,
              phone: u.phoneNumber || profile.phone,
              emergencyContact: profile.emergencyContactPhone,
              emergencyContactName: profile.emergencyContactName,
              emergencyContactPhone: profile.emergencyContactPhone,
              address: profile.address,
              gender: profile.gender,
              dateOfBirth: profile.dateOfBirth,
              familyPhone: profile.familyPhone,
              heightCm: profile.heightCm,
              specialization: profile.speciality,
              hospitalAffiliation: profile.hospital || (user as any)?.hospitalAffiliation || undefined,
            };
            setUser(refreshedUser);
            try {
              sessionStorage.setItem('tab_app_user', JSON.stringify(refreshedUser));
              sessionStorage.setItem('tab_is_logged_in', 'true');
            } catch {}
            localStorage.setItem('app_user', JSON.stringify(refreshedUser));
            if (normalizedRole === 'Patient') {
              localStorage.setItem('patient_user', JSON.stringify(refreshedUser));
              localStorage.setItem('patient_user_name', refreshedUser.name);
            } else if (normalizedRole === 'Doctor') {
              localStorage.setItem('doctor_user', JSON.stringify(refreshedUser));
            } else if (normalizedRole === 'Pharmacist') {
              localStorage.setItem('pharmacist_user', JSON.stringify(refreshedUser));
            }
            localStorage.setItem('app_is_logged_in', 'true');
          }
        })
        .catch((err: any) => {
          console.warn('Session verification failed, resetting session:', err?.message);
          if (err?.status === 401 || err?.status === 403 || (!isHospitalPath && !isAdminPath)) {
            handleLogout();
          }
        });

      // Connect Socket.IO for global authenticated features (like real-time notifications)
      socketService.connect(token);
    } else if (isLoggedIn && !isHospitalPath && !isAdminPath) {
      handleLogout();
    }
  }, []);

  // Subscribe to Global Real-Time Notifications (ONLY when authenticated and inside Dashboard)
  React.useEffect(() => {
    if (!isLoggedIn || currentPage !== 'dashboard') return;

    const currentRole = normalizeRole(user?.role);
    const isPatient = currentRole === 'Patient';
    const isDoctor = currentRole === 'Doctor';

    const unsubscribeNotif = socketService.subscribeToNotifications((notification: any) => {
      if (notification.title && notification.message) {
        const isAccessReq =
          notification.type === 'ACCESS_REQUEST' ||
          notification.category === 'Clinical Access' ||
          notification.relatedModule === 'health-share' ||
          (/access request/i.test(notification.title) && !/approved|rejected|declined/i.test(notification.title)) ||
          /requested access to your health records/i.test(notification.message);

        const isAccessApproved =
          notification.type === 'ACCESS_APPROVED' ||
          /approved your (health record|medical record|access)/i.test(notification.message) ||
          /access request approved/i.test(notification.title);

        const isAccessRejected =
          notification.type === 'ACCESS_REJECTED' ||
          /declined your (request|access)/i.test(notification.message) ||
          /access request (rejected|declined)/i.test(notification.title);

        if (isPatient && isAccessReq) {
          // Handled exclusively by subscribeToHealthShareEvents below to avoid duplicate toasts
        } else if (isDoctor && isAccessApproved) {
          showGlobalToast(notification.message, 'success', 'Access Request Approved');
        } else if (isDoctor && isAccessRejected) {
          showGlobalToast(notification.message, 'warning', 'Access Request Declined');
        } else if (!isDoctor && !isAccessReq) {
          showGlobalToast(`${notification.title}\n${notification.message}`, 'info');
        }
      }
      
      // Dispatch event to update the NotificationPopover badge immediately
      window.dispatchEvent(new Event('notifications_updated'));
    });

    const handleHealthShareEvent = (payload: any) => {
      const eventType = payload.event || payload.type || '';
      const isApproved = eventType.includes('approved') || payload.status === 'APPROVED';
      const isRejected = eventType.includes('rejected') || payload.status === 'REJECTED';
      const isCreated =
        payload.status === 'PENDING' ||
        eventType.includes('request-created') ||
        eventType.includes('request_created');

      if (isPatient && isCreated) {
        const docData = payload.data || payload;
        const reqId = payload.requestId || docData.requestId || docData.id;
        const rawDocName = docData.doctorName || docData.doctor?.fullName || 'Doctor';
        const formattedDoctorName = /^dr\.?\s+/i.test(rawDocName.trim()) ? rawDocName.trim() : `Dr. ${rawDocName.trim()}`;
        showGlobalToast(
          `${formattedDoctorName} has requested access to your health records for ${docData.purpose || 'Consultation'}.`,
          'info',
          'Medical Record Access Request',
          `access-req-${reqId}`,
          'Review Request',
          () => {
            window.dispatchEvent(new CustomEvent('open_access_requests_modal'));
          },
          {
            isAccessRequest: true,
            duration: 15000,
            doctorName: formattedDoctorName,
            doctorSpeciality: docData.doctorSpeciality || docData.doctor?.speciality,
            doctorHospital: docData.doctorHospital || docData.doctor?.hospital,
            purpose: docData.purpose || 'Patient Consultation',
            permissionScope: docData.permissionScope || ['Vitals', 'Medical Records', 'Prescriptions', 'Lab Reports'],
            requestedAt: docData.requestedAt || new Date().toISOString(),
            requestId: reqId,
            onReview: () => {
              window.dispatchEvent(new CustomEvent('open_access_requests_modal'));
            },
          }
        );
        window.dispatchEvent(new Event('notifications_updated'));
      } else if (isDoctor && isApproved) {
        const patientName = payload.data?.patientName || 'Patient';
        showGlobalToast(
          `✓ ${patientName} approved your medical record access request. Clinical records are now unlocked.`,
          'success',
          'Access Request Approved'
        );
      } else if (isDoctor && isRejected) {
        showGlobalToast(
          'The patient declined your medical record access request.',
          'warning',
          'Access Request Declined'
        );
      }
    };

    const unsubscribeHealth = socketService.subscribeToHealthShareEvents(handleHealthShareEvent);

    // Cross-tab BroadcastChannel listener
    let crossBc: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        crossBc = new BroadcastChannel('health_share_channel');
        crossBc.onmessage = (event) => {
          if (event.data) {
            handleHealthShareEvent(event.data);
          }
        };
      } catch {}
    }

    // Window event listener for local dispatches
    const handleLocalHealthEvent = (e: any) => {
      if (e.detail) {
        handleHealthShareEvent({
          event: 'health-share:request-created',
          status: 'PENDING',
          data: e.detail,
          requestId: e.detail.id,
        });
      }
    };
    window.addEventListener('health-share:request-created', handleLocalHealthEvent);

    return () => {
      unsubscribeNotif();
      unsubscribeHealth();
      crossBc?.close();
      window.removeEventListener('health-share:request-created', handleLocalHealthEvent);
    };
  }, [isLoggedIn, user?.role, currentPage]);

  // Listen for local profile/user updates (strictly scoped to the active portal/role of this tab)
  React.useEffect(() => {
    const handleUserUpdated = (evt: Event) => {
      const detail = (evt as CustomEvent<any>)?.detail;
      let tabUserRaw: string | null = null;
      try {
        tabUserRaw = sessionStorage.getItem('tab_app_user');
      } catch {}
      const candidate =
        detail?.user ||
        (() => {
          const raw = tabUserRaw || localStorage.getItem('app_user');
          if (!raw) return null;
          try {
            return JSON.parse(raw);
          } catch {
            return null;
          }
        })();
      if (!candidate || !candidate.name) return;

      setUser((prev: any) => {
        const prevRole = prev?.role ? normalizeRole(prev.role) : null;
        const nextRole = candidate?.role ? normalizeRole(candidate.role) : prevRole;
        const expectedRole = detail?.expectedRole ? normalizeRole(detail.expectedRole) : null;
        // Never allow another tab's/role's profile update to overwrite this tab's active role
        if (prevRole && nextRole && prevRole !== nextRole) {
          return prev;
        }
        if (prevRole && expectedRole && prevRole !== expectedRole) {
          return prev;
        }
        if (!doesRoleMatchCurrentPortal(nextRole || prevRole, window.location.pathname)) {
          return prev;
        }
        return {
          ...(prev || {}),
          ...candidate,
          role: prevRole || nextRole || prev?.role,
        };
      });
    };
    window.addEventListener('app_user_updated', handleUserUpdated);
    return () => window.removeEventListener('app_user_updated', handleUserUpdated);
  }, []);

  // Sync state to per-tab sessionStorage, role-scoped localStorage & URL path on change
  React.useEffect(() => {
    localStorage.setItem('app_current_page', currentPage);
    localStorage.setItem('app_active_nav_id', initialNavId);
    localStorage.setItem('app_is_logged_in', JSON.stringify(isLoggedIn));
    try {
      sessionStorage.setItem('tab_is_logged_in', JSON.stringify(isLoggedIn));
      if (user) {
        sessionStorage.setItem('tab_app_user', JSON.stringify(user));
      } else {
        sessionStorage.removeItem('tab_app_user');
      }
    } catch {}
    if (user) {
      localStorage.setItem('app_user', JSON.stringify(user));
      const norm = normalizeRole(user.role);
      if (norm === 'Patient') localStorage.setItem('patient_user', JSON.stringify(user));
      else if (norm === 'Doctor') localStorage.setItem('doctor_user', JSON.stringify(user));
      else if (norm === 'Pharmacist') localStorage.setItem('pharmacist_user', JSON.stringify(user));
    } else {
      localStorage.removeItem('app_user');
    }

    const activePortal = user?.role ? getPortalFromPathOrRole(window.location.pathname, user.role, true) : null;
    const pathLowerNow = window.location.pathname.toLowerCase();
    const isAlreadyInActivePortalSubRoute =
      currentPage === 'dashboard' &&
      isLoggedIn &&
      activePortal &&
      !pathLowerNow.endsWith('/login') &&
      !pathLowerNow.endsWith('/register') &&
      ((activePortal === 'pharmacist' && pathLowerNow.startsWith('/pharmacist/')) ||
        (activePortal === 'doctor' && pathLowerNow.startsWith('/doctor/')) ||
        (activePortal === 'nurse' && pathLowerNow.startsWith('/nurse/')) ||
        (activePortal === 'caregiver' && pathLowerNow.startsWith('/caregiver/')) ||
        (activePortal === 'insurance' && pathLowerNow.startsWith('/insurance/')) ||
        (activePortal === 'user' && pathLowerNow.startsWith('/user/')) ||
        (activePortal === 'hospital' && pathLowerNow.startsWith('/hospital/')) ||
        (activePortal === 'admin' &&
          (pathLowerNow.startsWith('/admin/') ||
            pathLowerNow.startsWith('/superadmin/') ||
            pathLowerNow.startsWith('/super-admin/') ||
            pathLowerNow.startsWith('/super_admin/'))));

    const targetUrl = isAlreadyInActivePortalSubRoute
      ? window.location.pathname
      : getURLPathForRoute(currentPage, initialNavId, user?.role || 'Patient', window.location.pathname);
    if (window.location.pathname !== targetUrl) {
      window.history.pushState(null, '', targetUrl);
    }
  }, [currentPage, initialNavId, isLoggedIn, user]);

  // Handle Browser Back / Forward buttons (popstate)
  React.useEffect(() => {
    const handlePopState = () => {
      const path = window.location.pathname.toLowerCase();
      const rawHash = window.location.hash.replace('#', '').replace('/', '').toLowerCase();

      const isSuperAdminPath = path.startsWith('/superadmin') || path.startsWith('/super-admin') || path.startsWith('/super_admin');
      const isAdminPath = path.startsWith('/admin') || isSuperAdminPath;
      const isHospitalPath = path.startsWith('/hospital') || path.startsWith('/hospital-admin');
      const isUserPath = path.startsWith('/user');
      const isPharmacistPath = path.startsWith('/pharmacist');
      const isDoctorPath = path.startsWith('/doctor');
      const isNursePath = path.startsWith('/nurse');
      const isInsurancePath = path.startsWith('/insurance');
      const isCaregiverPath = path.startsWith('/caregiver');

      const target = isHospitalPath
        ? path.replace('/hospital-admin', '').replace('/hospital/', '').replace('/hospital', '')
        : isSuperAdminPath
        ? path.replace('/super-admin/', '').replace('/super-admin', '').replace('/superadmin/', '').replace('/superadmin', '').replace('/super_admin/', '').replace('/super_admin', '')
        : isAdminPath
        ? path.replace('/admin/', '').replace('/admin', '')
        : isPharmacistPath
        ? path.replace('/pharmacist/', '').replace('/pharmacist', '')
        : isUserPath
        ? path.replace('/user/', '').replace('/user', '')
        : isDoctorPath
        ? path.replace('/doctor/', '').replace('/doctor', '')
        : isNursePath
        ? path.replace('/nurse/', '').replace('/nurse', '')
        : isInsurancePath
        ? path.replace('/insurance/', '').replace('/insurance', '')
        : isCaregiverPath
        ? path.replace('/caregiver/', '').replace('/caregiver', '')
        : (rawHash.startsWith('user/') ? rawHash.replace('user/', '') : rawHash.startsWith('pharmacist/') ? rawHash.replace('pharmacist/', '') : rawHash);

      const savedLoggedIn = localStorage.getItem('app_is_logged_in');
      let loggedIn = false;
      try {
        if (savedLoggedIn !== null) {
          loggedIn = savedLoggedIn === 'true' || JSON.parse(savedLoggedIn) === true;
        }
      } catch {
        loggedIn = savedLoggedIn === 'true';
      }

      let popRole: 'patient' | 'doctor' | 'caregiver' | 'pharmacist' | 'nurse' | 'insurance' = 'patient';
      if (isDoctorPath) popRole = 'doctor';
      else if (isNursePath) popRole = 'nurse';
      else if (isInsurancePath) popRole = 'insurance';
      else if (isCaregiverPath) popRole = 'caregiver';
      else if (isPharmacistPath) popRole = 'pharmacist';
      setSelectedAuthRole(popRole);

      if (path === '/' || path === '' || path === '/home' || path === '/index.html') {
        setCurrentPage('home');
      } else if (path === '/about') {
        setCurrentPage('about');
      } else if (path === '/hospital/login' || path === '/hospital-login') {
        setCurrentPage('hospital-login');
      } else if (path === '/hospital/register' || path === '/hospital-register') {
        setCurrentPage('hospital-register');
      } else if (path === '/login' || path === '/doctor/login' || path === '/nurse/login' || path === '/pharmacist/login' || path === '/insurance/login' || path === '/caregiver/login' || path === '/user/login' || path === '/admin/login' || isSuperAdminPath) {
        setCurrentPage('login');
      } else if (path === '/register' || path === '/doctor/register' || path === '/nurse/register' || path === '/pharmacist/register' || path === '/insurance/register' || path === '/caregiver/register' || path === '/user/register') {
        setCurrentPage('register');
      } else if (path.startsWith('/hospital') || path.startsWith('/hospital-admin')) {
        if (loggedIn) {
          setCurrentPage('dashboard');
          if (target) {
            setInitialNavId(target);
          }
        } else {
          setCurrentPage('hospital-login');
        }
      } else if (isAdminPath) {
        if (loggedIn) {
          setCurrentPage('dashboard');
          if (target) {
            setInitialNavId(target);
          }
        } else {
          setCurrentPage('login');
        }
      } else if (isDoctorPath || isNursePath || isInsurancePath || isCaregiverPath || isPharmacistPath || isUserPath || (target && NAV_MAP[target]) || path === '/emergency' || path === '/sos' || path === '/abha' || path === '/features' || path === '/doctors' || path === '/services') {
        if (loggedIn) {
          setCurrentPage('dashboard');
          if (target) {
            setInitialNavId(sanitizeDashboardNav(NAV_MAP[target] || target));
          }
        } else {
          setCurrentPage('login');
        }
      } else {
        setCurrentPage(loggedIn ? 'home' : 'login');
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [abhaModalOpen, setAbhaModalOpen] = useState(false);
  const [consentModalOpen, setConsentModalOpen] = useState(false);
  const [emergencyModalOpen, setEmergencyModalOpen] = useState(false);

  const handleSuccessLogin = (userData: { 
    name: string; 
    email: string; 
    role?: string;
    abhaId?: string;
    bloodGroup?: string;
    age?: number;
    phone?: string;
    emergencyContact?: string;
    specialization?: string;
    hospitalAffiliation?: string;
  }) => {
    const userRole = normalizeRole(userData.role);

    const newUser = {
      name: userData.name || 'User',
      email: userData.email || 'user@abdm.in',
      role: userRole,
      abhaId: userData.abhaId || `91-${Math.floor(1000 + Math.random()*9000)}-${Math.floor(1000 + Math.random()*9000)}@abdm`,
      bloodGroup: userData.bloodGroup || 'O+',
      age: userData.age || 30,
      phone: userData.phone || '+91 98765 43210',
      emergencyContact: userData.emergencyContact || '+91 98765 11223',
      specialization: userData.specialization,
      hospitalAffiliation: userData.hospitalAffiliation
    };

    const pendingNav = localStorage.getItem('pending_nav_target');
    const mappedPending = pendingNav ? (NAV_MAP[pendingNav] || pendingNav) : 'dashboard';
    const targetNav = sanitizeDashboardNav(mappedPending);
    if (pendingNav) {
      localStorage.removeItem('pending_nav_target');
    }

    const authRoleKeyMap: Record<string, 'patient' | 'doctor' | 'caregiver' | 'pharmacist' | 'nurse' | 'insurance'> = {
      Patient: 'patient',
      Doctor: 'doctor',
      Caregiver: 'caregiver',
      Pharmacist: 'pharmacist',
      Nurse: 'nurse',
      Insurance: 'insurance',
    };
    if (authRoleKeyMap[userRole]) {
      setSelectedAuthRole(authRoleKeyMap[userRole]);
    }

    const nextUrl = getURLPathForRoute('dashboard', targetNav, userRole, window.location.pathname);
    if (nextUrl && window.location.pathname !== nextUrl) {
      window.history.pushState(null, '', nextUrl);
    }

    setIsLoggedIn(true);
    setUser(newUser);
    setCurrentPage('dashboard');
    setInitialNavId(targetNav);
    localStorage.setItem('app_current_page', 'dashboard');
    localStorage.setItem('app_active_nav_id', targetNav);
    localStorage.setItem('app_is_logged_in', 'true');
    localStorage.setItem('app_user', JSON.stringify(newUser));
    try {
      sessionStorage.setItem('tab_is_logged_in', 'true');
      sessionStorage.setItem('tab_app_user', JSON.stringify(newUser));
    } catch {}
    if (userRole === 'Patient') {
      localStorage.setItem('patient_user', JSON.stringify(newUser));
      localStorage.setItem('patient_user_name', newUser.name);
    } else if (userRole === 'Doctor') {
      localStorage.setItem('doctor_user', JSON.stringify(newUser));
    } else if (userRole === 'Pharmacist') {
      localStorage.setItem('pharmacist_user', JSON.stringify(newUser));
    }
    window.scrollTo({ top: 0, behavior: 'instant' });
  };

  const handleHospitalLoginSuccess = (hospital: any) => {
    const adminUser = {
      name: hospital?.adminName || 'Hospital Administrator',
      email: hospital?.adminEmail || hospital?.email || 'admin@hospital.in',
      role: 'Admin',
      hospitalAffiliation: hospital?.name || 'Hospital',
    };
    handleSuccessLogin(adminUser);
    setCurrentPage('dashboard');
    setInitialNavId('dashboard');
    window.history.pushState(null, '', '/hospital/dashboard');
    window.scrollTo({ top: 0, behavior: 'instant' });
  };

  const handleLogout = () => {
    // Revoke server-side UserSession in MySQL before clearing ONLY this portal's local token
    authApi.logout().catch(() => {});

    // If currently logging out from the hospital management portal, route back to hospital login
    const isHospitalPath = window.location.pathname.toLowerCase().startsWith('/hospital');

    clearPortalAuthToken();
    setSelectedAuthRole('patient');
    setIsLoggedIn(false);
    setUser(null);

    if (isHospitalPath) {
      setCurrentPage('hospital-login');
      setInitialNavId('dashboard');
      localStorage.removeItem('app_user');
      localStorage.setItem('app_is_logged_in', 'false');
      localStorage.setItem('app_current_page', 'hospital-login');
      localStorage.setItem('app_active_nav_id', 'dashboard');
      window.history.pushState(null, '', '/hospital/login');
      window.scrollTo({ top: 0, behavior: 'instant' });
      return;
    }

    setCurrentPage('home');
    setInitialNavId('dashboard');
    localStorage.removeItem('app_user');
    localStorage.setItem('app_is_logged_in', 'false');
    localStorage.setItem('app_current_page', 'home');
    localStorage.setItem('app_active_nav_id', 'dashboard');
    window.history.pushState(null, '', '/');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const scrollToSection = (sectionId: string) => {
    if (sectionId === 'home') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    const element = document.getElementById(sectionId) || document.getElementById(`${sectionId}-section`);
    if (element) {
      const topOffset = 80;
      const elementPosition = element.getBoundingClientRect().top;
      const offsetPosition = elementPosition + window.pageYOffset - topOffset;
      window.scrollTo({
        top: offsetPosition,
        behavior: 'smooth'
      });
    }
  };

  const handleNavigate = (id: string) => {
    // 1. Explicit public page destinations
    if (id === 'hospital-login' || id === 'hospital/login') {
      try {
        window.dispatchEvent(new Event('clear_all_toasts'));
      } catch {}
      setCurrentPage('hospital-login');
      window.history.pushState(null, '', '/hospital/login');
      window.scrollTo({ top: 0, behavior: 'instant' });
      return;
    }
    if (id === 'hospital-register' || id === 'hospital/register') {
      try {
        window.dispatchEvent(new Event('clear_all_toasts'));
      } catch {}
      setCurrentPage('hospital-register');
      window.history.pushState(null, '', '/hospital/register');
      window.scrollTo({ top: 0, behavior: 'instant' });
      return;
    }
    if (id === 'hospital-admin' || id === 'hospital' || id === 'hospital/dashboard') {
      try {
        window.dispatchEvent(new Event('clear_all_toasts'));
      } catch {}
      setCurrentPage('dashboard');
      window.history.pushState(null, '', '/hospital/dashboard');
      window.scrollTo({ top: 0, behavior: 'instant' });
      return;
    }
    if (id === 'admin') {
      try {
        window.dispatchEvent(new Event('clear_all_toasts'));
      } catch {}
      setCurrentPage('dashboard');
      window.history.pushState(null, '', '/admin/dashboard');
      window.scrollTo({ top: 0, behavior: 'instant' });
      return;
    }
    if (id === 'superadmin' || id === 'super-admin' || id === 'superadmin/dashboard' || id === 'super-admin/dashboard') {
      try {
        window.dispatchEvent(new Event('clear_all_toasts'));
      } catch {}
      setCurrentPage('dashboard');
      window.history.pushState(null, '', '/superadmin/dashboard');
      window.scrollTo({ top: 0, behavior: 'instant' });
      return;
    }
    if (id === 'superadmin-login' || id === 'superadmin/login' || id === 'super-admin/login') {
      try {
        window.dispatchEvent(new Event('clear_all_toasts'));
      } catch {}
      setCurrentPage('login');
      window.history.pushState(null, '', '/superadmin/login');
      window.scrollTo({ top: 0, behavior: 'instant' });
      return;
    }
    const roleAuthMatch = id.match(/^(doctor|nurse|pharmacist|caregiver|insurance|user)\/(login|register)$/);
    if (roleAuthMatch) {
      const portalSeg = roleAuthMatch[1];
      const modeSeg = roleAuthMatch[2] as 'login' | 'register';
      try {
        window.dispatchEvent(new Event('clear_all_toasts'));
      } catch {}
      setSelectedAuthRole(portalSeg === 'user' ? 'patient' : (portalSeg as any));
      setCurrentPage(modeSeg);
      window.history.pushState(null, '', `/${portalSeg}/${modeSeg}`);
      window.scrollTo({ top: 0, behavior: 'instant' });
      return;
    }
    if (id === 'admin/login' || id === 'admin-login') {
      try {
        window.dispatchEvent(new Event('clear_all_toasts'));
      } catch {}
      setCurrentPage('login');
      window.history.pushState(null, '', '/admin/login');
      window.scrollTo({ top: 0, behavior: 'instant' });
      return;
    }
    if (id === 'login' || id === 'register') {
      const targetMode = id as 'login' | 'register';
      try {
        window.dispatchEvent(new Event('clear_all_toasts'));
      } catch {}
      const pathLowerNow = typeof window !== 'undefined' ? window.location.pathname.toLowerCase() : '/';
      const fromLandingOrHospital =
        currentPage === 'home' ||
        currentPage === 'about' ||
        pathLowerNow.startsWith('/hospital');
      const activePortalFromPath: 'patient' | 'doctor' | 'caregiver' | 'pharmacist' | 'nurse' | 'insurance' | null =
        pathLowerNow.startsWith('/doctor')
          ? 'doctor'
          : pathLowerNow.startsWith('/nurse')
          ? 'nurse'
          : pathLowerNow.startsWith('/pharmacist')
          ? 'pharmacist'
          : pathLowerNow.startsWith('/caregiver')
          ? 'caregiver'
          : pathLowerNow.startsWith('/insurance')
          ? 'insurance'
          : null;

      if (!fromLandingOrHospital && (activePortalFromPath || ((currentPage === 'login' || currentPage === 'register') && selectedAuthRole !== 'patient'))) {
        const preservedRole = activePortalFromPath || selectedAuthRole;
        setSelectedAuthRole(preservedRole);
        setCurrentPage(targetMode);
        window.history.pushState(null, '', `/${preservedRole}/${targetMode}`);
        window.scrollTo({ top: 0, behavior: 'instant' });
        return;
      }

      if (!fromLandingOrHospital && pathLowerNow.startsWith('/user')) {
        setSelectedAuthRole('patient');
        setCurrentPage(targetMode);
        window.history.pushState(null, '', `/user/${targetMode}`);
        window.scrollTo({ top: 0, behavior: 'instant' });
        return;
      }

      setSelectedAuthRole('patient');
      setCurrentPage(targetMode);
      window.history.pushState(null, '', `/${targetMode}`);
      window.scrollTo({ top: 0, behavior: 'instant' });
      return;
    }
    if (id === 'about-page' || id === 'about-us-page') {
      try {
        window.dispatchEvent(new Event('clear_all_toasts'));
      } catch {}
      setCurrentPage('about');
      localStorage.setItem('app_current_page', 'about');
      window.history.pushState(null, '', '/about');
      window.scrollTo({ top: 0, behavior: 'instant' });
      return;
    }

    // 2. Landing page sections: Smoothly scroll to the corresponding section under the header
    const landingSectionIds = ['home', 'about', 'features', 'doctors', 'abha', 'partners', 'partnerLoop', 'cta'];
    if (landingSectionIds.includes(id) || (typeof document !== 'undefined' && (document.getElementById(id) || document.getElementById(`${id}-section`)))) {
      if (currentPage !== 'home') {
        setCurrentPage('home');
        window.history.pushState(null, '', '/');
        setTimeout(() => {
          scrollToSection(id);
        }, 60);
      } else {
        scrollToSection(id);
      }
      return;
    }

    // 3. Feature showcase shortcuts from the Services dropdown (scroll to interactive features)
    const featureShortcuts = [
      'medical-records', 
      'timeline', 
      'medication', 
      'doctor-sharing', 
      'emergency-sos', 
      'vitals', 
      'caregiver', 
      'ai-assistance', 
      'home-care', 
      'wearables', 
      'health-analytics', 
      'video-consultation', 
      'insurance',
      'services'
    ];
    if (featureShortcuts.includes(id)) {
      if (currentPage !== 'home') {
        setCurrentPage('home');
        window.history.pushState(null, '', '/');
        setTimeout(() => {
          scrollToSection('features');
        }, 60);
      } else {
        scrollToSection('features');
      }
      return;
    }

    const token = getAuthToken();
    const isActuallyLoggedIn = Boolean(isLoggedIn && token);

    // 4. Admin user priority! If user is admin/super-admin or on /admin, ALWAYS route within admin dashboard!
    const isCurrentAdmin = (user?.role === 'Admin' || user?.role === 'Super Admin') || window.location.pathname.toLowerCase().startsWith('/admin');
    if (isCurrentAdmin) {
      if (id === 'home') {
        setCurrentPage('home');
        window.history.pushState(null, '', '/');
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      setInitialNavId(id);
      setCurrentPage('dashboard');
      localStorage.setItem('admin_active_nav_id', id);
      const targetUrl = `/admin/${id}`;
      if (window.location.pathname !== targetUrl) {
        window.history.pushState(null, '', targetUrl);
      }
      return;
    }

    // 5. Authenticated user already on dashboard: route within their portal!
    if (currentPage === 'dashboard') {
      if (id === 'home') {
        setCurrentPage('home');
        window.history.pushState(null, '', '/');
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      const targetNav = NAV_MAP[id] || (id === 'doctors' ? 'appointments' : id);
      setInitialNavId(targetNav);
      return;
    }

    // 6. Unauthenticated protected action guard (only for dashboard actions, not public sections)
    if (!isActuallyLoggedIn) {
      const targetNav = NAV_MAP[id] || id;
      try {
        localStorage.setItem('pending_nav_target', targetNav);
      } catch {}
      setSelectedAuthRole('patient');
      try {
        window.dispatchEvent(new Event('clear_all_toasts'));
      } catch {}
      setCurrentPage('login');
      window.history.pushState(null, '', '/login');
      window.scrollTo({ top: 0, behavior: 'instant' });
      return;
    }

    // 7. Authenticated user navigation to dashboard portal tab
    const activeNav = sanitizeDashboardNav(NAV_MAP[id] || id);
    const nextDashUrl = getURLPathForRoute('dashboard', activeNav, user?.role || 'Patient', window.location.pathname);
    if (nextDashUrl && window.location.pathname !== nextDashUrl) {
      window.history.pushState(null, '', nextDashUrl);
    }
    setInitialNavId(activeNav);
    setCurrentPage('dashboard');
    window.scrollTo({ top: 0, behavior: 'instant' });
    return;

    if (currentPage !== 'home') {
      setCurrentPage('home');
      setTimeout(() => {
        scrollToSection(id);
      }, 50);
      return;
    }

    scrollToSection(id);
  };

  const handleOpenAuth = () => {
    handleNavigate('register');
  };

  const activeRole = normalizeRole(user?.role);
  const isPharmacist = activeRole === 'Pharmacist';
  const showHeaderAndFooter = 
    currentPage !== 'dashboard' && 
    currentPage !== 'login' && 
    currentPage !== 'register' && 
    currentPage !== 'hospital-login' && 
    currentPage !== 'hospital-register' &&
    !window.location.pathname.toLowerCase().startsWith('/hospital');

  return (
    <LanguageProvider>
      <ThemeProvider storageKey="medicare-theme">
        <GlobalToastManager currentPage={currentPage} />
        <GlobalNotificationListener activeRole={activeRole} isDashboard={currentPage === 'dashboard'} />
        <div className={`min-h-screen w-full overflow-x-hidden bg-white dark:bg-[#0b1120] text-slate-900 dark:text-white transition-colors duration-300 selection:bg-[#0f3980] selection:text-white ${showHeaderAndFooter ? 'pt-16' : ''}`}>
          
          {/* HEADER & TOP BAR (HIDE ON DASHBOARD, LOGIN & REGISTER) */}
          {showHeaderAndFooter && (
            <Header 
              onNavigate={handleNavigate} 
              isLoggedIn={isLoggedIn}
              userName={user?.name}
              onLogout={handleLogout}
              currentPage={currentPage}
              showProgressBar={currentPage === 'home'}
            />
          )}

          {/* DEDICATED PAGES OR LANDING PAGE */}
          {currentPage === 'about' ? (
            <AboutUsPage 
              onNavigateHome={() => handleNavigate('home')}
              onStartJourney={handleOpenAuth}
              onExploreFeatures={() => handleNavigate('features')}
            />
          ) : currentPage === 'hospital-login' || (currentPage === 'login' && window.location.pathname.toLowerCase().startsWith('/hospital')) ? (
            <HospitalAuthPage
              initialMode="login"
              onNavigateHome={() => handleNavigate('home')}
              onNavigate={handleNavigate}
              onSuccessLogin={handleHospitalLoginSuccess}
            />
          ) : currentPage === 'hospital-register' || (currentPage === 'register' && window.location.pathname.toLowerCase().startsWith('/hospital')) ? (
            <HospitalAuthPage
              initialMode="register"
              onNavigateHome={() => handleNavigate('home')}
              onNavigate={handleNavigate}
              onSuccessLogin={handleHospitalLoginSuccess}
            />
          ) : currentPage === 'login' ? (
            (window.location.pathname.toLowerCase().startsWith('/admin') || window.location.pathname.toLowerCase().startsWith('/superadmin') || window.location.pathname.toLowerCase().startsWith('/super-admin') || window.location.pathname.toLowerCase().startsWith('/super_admin')) ? (
              <AdminLoginPage
                initialRole={window.location.pathname.toLowerCase().includes('super') ? 'Super Admin' : 'Admin'}
                onNavigateHome={() => handleNavigate('home')}
                onNavigate={handleNavigate}
                onSuccessLogin={(userData) => handleSuccessLogin(userData as any)}
              />
            ) : (
              <LoginPage 
                initialRole={selectedAuthRole}
                onNavigateHome={() => handleNavigate('home')}
                onNavigate={handleNavigate}
                onSuccessLogin={handleSuccessLogin}
              />
            )
          ) : currentPage === 'register' ? (
            <RegisterPage 
              initialRole={selectedAuthRole}
              onNavigateHome={() => handleNavigate('home')}
              onNavigate={handleNavigate}
              onSuccessLogin={handleSuccessLogin}
            />
          ) : currentPage === 'dashboard' ? (
            (() => {
              const currentPortal = getPortalFromPathOrRole(window.location.pathname, user?.role || 'Patient', Boolean(isLoggedIn && user?.role));
              const token = getAuthToken();
              const isActuallyLoggedIn = Boolean(isLoggedIn && token);

              if (!isActuallyLoggedIn) {
                if (currentPortal === 'hospital' || window.location.pathname.toLowerCase().startsWith('/hospital')) {
                  return (
                    <HospitalAuthPage
                      initialMode="login"
                      onNavigateHome={() => handleNavigate('home')}
                      onNavigate={handleNavigate}
                      onSuccessLogin={handleHospitalLoginSuccess}
                    />
                  );
                }
                if (currentPortal === 'admin' || window.location.pathname.toLowerCase().startsWith('/admin') || window.location.pathname.toLowerCase().startsWith('/superadmin') || window.location.pathname.toLowerCase().startsWith('/super-admin') || window.location.pathname.toLowerCase().startsWith('/super_admin')) {
                  return (
                    <AdminLoginPage 
                      initialRole={window.location.pathname.toLowerCase().includes('super') ? 'Super Admin' : 'Admin'}
                      onNavigateHome={() => handleNavigate('home')}
                      onNavigate={handleNavigate}
                      onSuccessLogin={(userData) => handleSuccessLogin(userData as any)}
                    />
                  );
                }
                const fallbackRole =
                  currentPortal === 'doctor' ||
                  currentPortal === 'nurse' ||
                  currentPortal === 'caregiver' ||
                  currentPortal === 'pharmacist' ||
                  currentPortal === 'insurance'
                    ? currentPortal
                    : currentPortal === 'user'
                    ? 'patient'
                    : selectedAuthRole;
                return (
                  <LoginPage 
                    initialRole={fallbackRole}
                    onNavigateHome={() => handleNavigate('home')}
                    onNavigate={handleNavigate}
                    onSuccessLogin={handleSuccessLogin}
                  />
                );
              }

              if (currentPortal === 'hospital') {
                return (
                  <ErrorBoundary>
                    <HospitalDashboardPage
                      user={user as any || undefined}
                      initialHospitalId={initialNavId}
                      onLogout={handleLogout}
                      onNavigate={handleNavigate}
                    />
                  </ErrorBoundary>
                );
              }

              if (currentPortal === 'admin') {
                return (
                  <ErrorBoundary>
                    <AdminDashboardPage 
                      user={user as any || undefined} 
                      initialNavId={initialNavId}
                      onLogout={handleLogout} 
                      onNavigate={handleNavigate}
                    />
                  </ErrorBoundary>
                );
              }
              if (currentPortal === 'pharmacist') {
                return (
                  <PharmacistDashboardPage
                    user={user || undefined}
                    initialNavId={initialNavId}
                    onLogout={handleLogout}
                    onNavigate={handleNavigate}
                  />
                );
              }
              if (currentPortal === 'doctor') {
                return (
                  <DoctorDashboardPage 
                    user={user as any || undefined} 
                    initialNavId={initialNavId}
                    onLogout={handleLogout}
                    onNavigate={handleNavigate}
                  />
                );
              }
              if (currentPortal === 'nurse') {
                return (
                  <NurseDashboardPage 
                    user={user as any || undefined} 
                    initialNavId={initialNavId}
                    onLogout={handleLogout}
                    onNavigate={handleNavigate}
                  />
                );
              }
              if (currentPortal === 'insurance') {
                return (
                  <InsuranceDashboardPage 
                    user={user as any || undefined} 
                    initialNavId={initialNavId}
                    onLogout={handleLogout}
                    onNavigate={handleNavigate}
                  />
                );
              }
              if (currentPortal === 'caregiver') {
                return (
                  <CaregiverDashboardPage 
                    user={user as any || undefined} 
                    initialNavId={initialNavId}
                    onLogout={handleLogout} 
                    onNavigate={handleNavigate}
                  />
                );
              }
              return (
                <DashboardPage
                  user={user as any || undefined}
                  initialNavId={initialNavId}
                  onLogout={handleLogout}
                  onNavigate={handleNavigate}
                  onOpenEmergencyModal={() => setEmergencyModalOpen(true)}
                  onOpenAbhaModal={() => setAbhaModalOpen(true)}
                />
              );
            })()
          ) : (
            <main>
              {(() => {
                const visibility = landing.sectionsVisibility || {
                  hero: true,
                  about: true,
                  features: true,
                  doctors: true,
                  abha: true,
                  partnerLoop: true,
                  cta: true,
                };
                const order = (landing.sectionsOrder && landing.sectionsOrder.length > 0)
                  ? landing.sectionsOrder
                  : ['hero', 'about', 'features', 'doctors', 'abha', 'partners', 'cta'];

                return order.map((secId) => {
                  switch (secId) {
                    case 'hero':
                      return (visibility.hero !== false && landing.hero?.enabled !== false) ? (
                        <Hero 
                          key="hero"
                          onStartJourney={() => {
                            const token = getAuthToken();
                            const isActuallyLoggedIn = Boolean(isLoggedIn && token);
                            if (isActuallyLoggedIn) {
                              handleNavigate('dashboard');
                            } else {
                              handleNavigate('register');
                            }
                          }} 
                          onSeeHowItWorks={() => {
                            handleNavigate('abha');
                          }} 
                        />
                      ) : null;
                    case 'about':
                      return visibility.about !== false ? (
                        <AboutHospital 
                          key="about"
                          onLearnMore={() => handleNavigate('about-page')} 
                        />
                      ) : null;
                    case 'features':
                      return visibility.features !== false ? (
                        <FeaturesSection 
                          key="features"
                          onExploreFeature={(featId) => {
                            handleNavigate(featId);
                          }} 
                        />
                      ) : null;
                    case 'doctors':
                      return visibility.doctors !== false ? (
                        <DoctorSection 
                          key="doctors"
                          onOpenDoctorPortal={(doctor) => {
                            if (doctor) {
                              try {
                                localStorage.setItem('pending_booking_doctor', JSON.stringify({
                                  id: doctor.id,
                                  name: doctor.name,
                                  speciality: doctor.specialty || doctor.department || 'General Physician',
                                  photoUrl: doctor.image || '',
                                  hospital: doctor.location || 'Medicare Hospital',
                                  fee: parseInt(doctor.consultFee?.replace(/[^0-9]/g, '') || '800', 10),
                                }));
                              } catch {}
                            }
                            localStorage.setItem('pending_nav_target', 'appointments');
                            setSelectedAuthRole('patient');
                            handleNavigate('login');
                          }} 
                          onViewAllDoctors={() => {
                            localStorage.setItem('pending_nav_target', 'appointments');
                            setSelectedAuthRole('patient');
                            handleNavigate('login');
                          }}
                        />
                      ) : null;
                    case 'abha':
                      return visibility.abha !== false ? (
                        <ABHASection 
                          key="abha" 
                          onManageConnection={() => handleNavigate('abha')} 
                        />
                      ) : null;
                    case 'partners':
                    case 'partnerLoop':
                      return (visibility.partnerLoop !== false && (visibility as any).partners !== false) ? (
                        <PartnerLoopSection key="partners" />
                      ) : null;
                    case 'cta':
                      return visibility.cta !== false ? (
                        <FinalCTA 
                          key="cta"
                          onStartJourney={() => {
                            const token = getAuthToken();
                            const isActuallyLoggedIn = Boolean(isLoggedIn && token);
                            if (isActuallyLoggedIn) {
                              handleNavigate('dashboard');
                            } else {
                              handleNavigate('register');
                            }
                          }} 
                          onExploreFeatures={() => handleNavigate('features')} 
                        />
                      ) : null;
                    default:
                      return null;
                  }
                });
              })()}
            </main>
          )}

          {/* FOOTER (HIDE ON DASHBOARD, LOGIN & REGISTER) */}
          {showHeaderAndFooter && (
            <Footer 
              onNavigate={handleNavigate} 
              isLoggedIn={Boolean(isLoggedIn && getAuthToken())} 
            />
          )}

          {/* MODALS */}
          <ABHAModal 
            isOpen={abhaModalOpen} 
            onClose={() => setAbhaModalOpen(false)} 
          />
          <ConsentModal 
            isOpen={consentModalOpen} 
            onClose={() => setConsentModalOpen(false)} 
          />
          <EmergencyQRModal 
            isOpen={emergencyModalOpen} 
            onClose={() => setEmergencyModalOpen(false)} 
            user={user || undefined}
          />
          <AuthModal 
            isOpen={authModalOpen} 
            onClose={() => setAuthModalOpen(false)} 
            onProceedToRegister={() => handleNavigate('register')}
          />
        </div>
      </ThemeProvider>
    </LanguageProvider>
  );
};

export default App;
