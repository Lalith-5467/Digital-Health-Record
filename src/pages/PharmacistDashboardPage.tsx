import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { CheckCircle2, Menu, Bell, ShieldCheck, LogOut, Pill, Building2, Search, X, ChevronRight, ChevronDown, FileText, User, Sparkles, Edit3 } from 'lucide-react';
import { Logo } from '../components/ui/Logo';
import { ThemeToggle } from '../components/ui/ThemeToggle';
import { PharmacistSidebar } from '../components/pharmacist/PharmacistSidebar';
import { PharmacistOverviewTab } from '../components/pharmacist/PharmacistOverviewTab';
import { PharmacistOrdersView } from '../components/pharmacist/PharmacistOrdersView';
import { PharmacistMedicinesTab } from '../components/pharmacist/PharmacistMedicinesTab';
import { PharmacistPatientsTab } from '../components/pharmacist/PharmacistPatientsTab';
import { DrugInteractionView } from '../components/pharmacist/DrugInteractionView';
import { SupplierOrdersView } from '../components/pharmacist/SupplierOrdersView';
import { ScheduleAuditView } from '../components/pharmacist/ScheduleAuditView';
import { PharmacyBillingView } from '../components/pharmacist/PharmacyBillingView';
import { PharmacySettingsView } from '../components/pharmacist/PharmacySettingsView';
import { PharmacistNotificationPopover } from '../components/pharmacist/PharmacistNotificationPopover';
import { DashboardAnnouncementBanner } from '../components/common/DashboardAnnouncementBanner';
import { notificationApi, pharmacyOpsApi, profileApi } from '../services/dhrApis';
import { fetchPharmacistOrders, type BackendPharmacyOrder } from '../services/pharmacyOrderApi';
import { showGlobalToast } from '../components/common/GlobalToastManager';

interface PharmacistDashboardPageProps {
  user?: {
    name: string;
    email: string;
    role: string;
    abhaId?: string;
    hospitalAffiliation?: string;
    pharmacyId?: string;
    pharmacyName?: string;
    qualification?: string;
  };
  initialNavId?: string;
  onLogout: () => void;
  onNavigate: (page: string) => void;
}

export const PharmacistDashboardPage: React.FC<PharmacistDashboardPageProps> = ({
  user,
  initialNavId = 'dashboard',
  onLogout,
  onNavigate: _onNavigate,
}) => {
  const [activeNavId, setActiveNavId] = useState<string>(initialNavId);
  const [orderFilterSubtab, setOrderFilterSubtab] = useState<string>('All');
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [notificationPopoverOpen, setNotificationPopoverOpen] = useState(false);
  const [unreadNotificationsCount, setUnreadNotificationsCount] = useState(0);
  const [isProfileMenuOpen, setIsProfileMenuOpen] = useState(false);
  const [pharmacistProfile, setPharmacistProfile] = useState<any>(null);
  const [profileEditSignal, setProfileEditSignal] = useState(0);

  const loadPharmacistProfile = React.useCallback(async () => {
    try {
      const res = await profileApi.getPharmacistProfile();
      if (res?.data) {
        setPharmacistProfile(res.data);
      }
    } catch {}
  }, []);

  React.useEffect(() => {
    loadPharmacistProfile();
    const handleProfileUpdated = () => loadPharmacistProfile();
    window.addEventListener('pharmacist_profile_updated', handleProfileUpdated);
    window.addEventListener('app_user_updated', handleProfileUpdated);
    return () => {
      window.removeEventListener('pharmacist_profile_updated', handleProfileUpdated);
      window.removeEventListener('app_user_updated', handleProfileUpdated);
    };
  }, [loadPharmacistProfile]);

  const loadUnreadCount = async () => {
    try {
      const res = await notificationApi.getNotifications();
      if (res && res.data) {
        setUnreadNotificationsCount(res.data.filter((n: any) => !n.isRead).length);
      }
    } catch {}
  };

  React.useEffect(() => {
    loadUnreadCount();
    const handleUpdate = () => loadUnreadCount();
    window.addEventListener('notifications_updated', handleUpdate);
    return () => window.removeEventListener('notifications_updated', handleUpdate);
  }, []);

  const isDoctorOrPatient = (name?: string): boolean => {
    if (!name) return false;
    const lower = name.toLowerCase().trim();
    return (
      lower.startsWith('dr.') ||
      lower.startsWith('dr ') ||
      lower.includes('doctor') ||
      lower.includes('arjun') ||
      lower.includes('ananya')
    );
  };

  // Resolve logged-in username & pharmacy dynamically from live DB profile, user prop, or localStorage
  const effectiveUser = React.useMemo(() => {
    const prof = pharmacistProfile || (user as any)?.profile || {};
    let candidateName =
      pharmacistProfile?.fullName ||
      pharmacistProfile?.userFullName ||
      ((user?.role?.toLowerCase?.().includes('pharmacist') && !isDoctorOrPatient(user?.name)) ? (user?.name || prof.fullName) : undefined);
    let candidateHospital =
      pharmacistProfile?.pharmacy?.name ||
      pharmacistProfile?.pharmacyName ||
      user?.hospitalAffiliation ||
      (user as any)?.pharmacyName ||
      prof.pharmacyName ||
      prof.pharmacy?.name ||
      prof.hospitalRef?.name;
    let candidatePharmacyId =
      pharmacistProfile?.pharmacyId ||
      pharmacistProfile?.pharmacy?.id ||
      (user as any)?.pharmacyId ||
      prof.pharmacyId ||
      prof.pharmacy?.id;

    try {
      if (!candidateName) {
        const storedName = localStorage.getItem('pharmacist_user_name');
        if (storedName && !isDoctorOrPatient(storedName)) {
          candidateName = storedName;
        }
      }
      if (!candidateHospital) {
        candidateHospital = localStorage.getItem('pharmacist_pharmacy_name') || undefined;
      }
      if (!candidatePharmacyId) {
        candidatePharmacyId = localStorage.getItem('pharmacist_pharmacy_id') || undefined;
      }

      const savedUser =
        (() => {
          try {
            return sessionStorage.getItem('tab_app_user');
          } catch {
            return null;
          }
        })() ||
        localStorage.getItem('pharmacist_user') ||
        localStorage.getItem('app_user');
      if (savedUser) {
        const parsed = JSON.parse(savedUser);
        const parsedProf = parsed?.profile || {};
        const isPharmacistRecord =
          !parsed?.role || parsed.role.toLowerCase().includes('pharmacist');
        if (isPharmacistRecord) {
          if (!candidateName && (parsed?.name || parsedProf?.fullName) && !isDoctorOrPatient(parsed.name)) {
            candidateName = parsed.name || parsedProf.fullName;
          }
          if (!candidateHospital && (parsed?.hospitalAffiliation || parsed?.pharmacyName || parsedProf?.pharmacyName || parsedProf?.pharmacy?.name)) {
            candidateHospital = parsed.hospitalAffiliation || parsed.pharmacyName || parsedProf?.pharmacyName || parsedProf?.pharmacy?.name;
          }
          if (!candidatePharmacyId && (parsed?.pharmacyId || parsedProf?.pharmacyId || parsedProf?.pharmacy?.id)) {
            candidatePharmacyId = parsed.pharmacyId || parsedProf.pharmacyId || parsedProf.pharmacy?.id;
          }
        }
      }
    } catch {}

    return {
      name: candidateName || 'Registered Pharmacist',
      email: pharmacistProfile?.email || (user?.role?.toLowerCase?.().includes('pharmacist') && user?.email) || 'pharmacist@health.com',
      role: 'Pharmacist',
      qualification:
        pharmacistProfile?.qualification ||
        pharmacistProfile?.user?.designation ||
        user?.qualification ||
        prof?.qualification ||
        prof?.designation ||
        (() => {
          try {
            return localStorage.getItem('pharmacist_qualification') || '';
          } catch {
            return '';
          }
        })(),
      abhaId: pharmacistProfile?.licenseNumber || pharmacistProfile?.pciRegistrationNo || user?.abhaId || prof.licenseNumber || prof.pciRegistrationNo || '',
      hospitalAffiliation: candidateHospital || 'Dispensary Hub',
      pharmacyId: candidatePharmacyId
    };
  }, [user, pharmacistProfile]);

  useEffect(() => {
    if (initialNavId) {
      setActiveNavId(initialNavId);
    }
  }, [initialNavId]);

  const [targetOrderId, setTargetOrderId] = useState<string | null>(null);

  const showToast = (
    msg: string,
    type: 'success' | 'info' | 'warning' | 'error' = 'success',
    title?: string,
    eventKey?: string
  ) => {
    showGlobalToast(msg, type, title, eventKey);
  };

  const handleSelectNav = (id: string, filterSubtab?: string, targetOrder?: string) => {
    setActiveNavId(id);
    if (filterSubtab) {
      setOrderFilterSubtab(filterSubtab);
    }
    if (targetOrder) {
      setTargetOrderId(targetOrder);
    }
    localStorage.setItem('pharmacist_active_nav_id', id);

    const targetUrl = `/pharmacist/${id}`;
    if (window.location.pathname !== targetUrl) {
      window.history.pushState(null, '', targetUrl);
    }
  };

  const handleOpenProfileEdit = () => {
    handleSelectNav('settings');
    setProfileEditSignal((prev) => prev + 1);
  };

  const [searchQuery, setSearchQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [liveOrders, setLiveOrders] = useState<BackendPharmacyOrder[]>([]);
  const [liveInventory, setLiveInventory] = useState<any[]>([]);
  const [liveInteractions, setLiveInteractions] = useState<any[]>([]);

  const loadSearchCatalog = React.useCallback(async () => {
    try {
      const [ordersList, invRes, interRes] = await Promise.all([
        fetchPharmacistOrders().catch(() => []),
        pharmacyOpsApi.getInventory(effectiveUser.pharmacyId).catch(() => null),
        pharmacyOpsApi.getDrugInteractions().catch(() => null),
      ]);
      setLiveOrders(Array.isArray(ordersList) ? ordersList : []);
      setLiveInventory(Array.isArray(invRes?.data) ? invRes.data : []);
      setLiveInteractions(Array.isArray(interRes?.data) ? interRes.data : []);
    } catch (err) {
      console.warn('Failed to load live pharmacist search catalog:', err);
    }
  }, [effectiveUser.pharmacyId]);

  useEffect(() => {
    loadSearchCatalog();
    const handleSync = () => loadSearchCatalog();
    window.addEventListener('notifications_updated', handleSync);
    window.addEventListener('medicare_pharmacy_sync', handleSync);
    return () => {
      window.removeEventListener('notifications_updated', handleSync);
      window.removeEventListener('medicare_pharmacy_sync', handleSync);
    };
  }, [loadSearchCatalog]);

  // Real-time live query results from MySQL APIs
  const searchResults = React.useMemo(() => {
    if (!searchQuery.trim()) return { orders: [], medicines: [], interactions: [], patients: [], totalCount: 0 };
    const q = searchQuery.toLowerCase().trim();

    // 1. Matched Orders from MySQL
    const matchedOrders = liveOrders.filter((o) => {
      const pName = (o.patientName || o.patient?.fullName || '').toLowerCase();
      const id = (o.id || '').toLowerCase();
      const items = (o.items || []).map((i: any) => (i.name || i.medicineName || '').toLowerCase()).join(' ');
      return pName.includes(q) || id.includes(q) || items.includes(q);
    }).slice(0, 3);

    // 2. Matched Medicines from MySQL inventory
    const matchedMedicines = liveInventory
      .map((m: any) => ({
        id: m.id,
        medicineName: m.medicineName || m.name || '',
        dosage: m.dosage || m.strength || '',
        stockLevel: m.status || (Number(m.quantity ?? m.currentQuantity ?? 0) <= Number(m.reorderLevel ?? 10) ? 'Low Stock' : 'In Stock'),
        currentQuantity: Number(m.quantity ?? m.currentQuantity ?? 0),
        unit: m.unit || 'units',
      }))
      .filter((m) => m.medicineName.toLowerCase().includes(q) || m.dosage.toLowerCase().includes(q))
      .slice(0, 3);

    // 3. Matched Interactions from MySQL
    const matchedInteractions = liveInteractions
      .map((i: any) => ({
        name: i.drugPair || `${i.drugA || ''} + ${i.drugB || ''}`.trim() || i.name || '',
        hazard: i.clinicalEffect || i.description || i.severity || 'Clinical Interaction',
      }))
      .filter((i) => i.name.toLowerCase().includes(q) || i.hazard.toLowerCase().includes(q))
      .slice(0, 2);

    // 4. Matched Patients (extracted from live MySQL orders)
    const patientMap = new Map<string, { name: string; abha: string; blood: string }>();
    liveOrders.forEach((o: any) => {
      const pName = o.patient?.fullName || o.patientName;
      if (pName && !patientMap.has(pName)) {
        patientMap.set(pName, {
          name: pName,
          abha: o.patient?.abhaId || o.prescriptionId || 'Verified',
          blood: o.patient?.bloodGroup || 'ABDM Verified',
        });
      }
    });
    const matchedPatients = Array.from(patientMap.values())
      .filter((p) => p.name.toLowerCase().includes(q) || p.abha.toLowerCase().includes(q))
      .slice(0, 2);

    const total = matchedOrders.length + matchedMedicines.length + matchedInteractions.length + matchedPatients.length;

    return {
      orders: matchedOrders,
      medicines: matchedMedicines,
      interactions: matchedInteractions,
      patients: matchedPatients,
      totalCount: total,
    };
  }, [searchQuery, liveOrders, liveInventory, liveInteractions]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    setSearchFocused(false);
    
    if (searchResults.orders.length > 0) {
      handleSelectNav('orders');
      showToast(`Showing Prescriptions matching "${searchQuery}"`);
    } else if (searchResults.medicines.length > 0) {
      handleSelectNav('medicines');
      showToast(`Showing Dispensary Stock matching "${searchQuery}"`);
    } else if (searchResults.interactions.length > 0) {
      handleSelectNav('drug-interaction');
      showToast(`Opened Drug Safety Radar for "${searchQuery}"`);
    } else if (searchResults.patients.length > 0) {
      handleSelectNav('patients');
      showToast(`Opened Patient records for "${searchQuery}"`);
    } else {
      handleSelectNav('orders');
      showToast(`Searched dispensary records for "${searchQuery}"`);
    }
  };

  return (
    <div className="h-screen overflow-hidden bg-slate-50 dark:bg-[#070c18] text-slate-900 dark:text-white font-sans flex flex-col select-none">
      
      {/* 1. FIXED APP-SHELL HEADER */}
      <header className="sticky top-0 z-50 bg-white dark:bg-[#0b1120] border-b border-slate-200 dark:border-slate-800 h-16 flex items-center justify-between px-4 sm:px-6 shrink-0 gap-4">
        {/* LEFT BRANDING */}
        <div className="flex items-center gap-3 shrink-0">
          <button 
            className="lg:hidden p-2 -ml-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
            onClick={() => setMobileSidebarOpen(true)}
          >
            <Menu className="w-5 h-5" />
          </button>
          
          <div className="flex items-center gap-3">
            <Logo />
            
            <div className="hidden 2xl:flex items-center gap-1.5 pl-4 ml-4 border-l border-slate-200 dark:border-slate-700 text-[10px] uppercase font-bold text-slate-400">
              <Building2 className="w-3.5 h-3.5 text-[#00a896]" /> {effectiveUser.hospitalAffiliation || 'Dispensary Hub'}
            </div>
          </div>
        </div>

        {/* CENTER INTERACTIVE SEARCH BAR */}
        <div className="flex-1 max-w-xl mx-2 relative">
          <form onSubmit={handleSearchSubmit} className="relative">
            <div className="relative flex items-center">
              <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onFocus={() => setSearchFocused(true)}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search Prescriptions, Medicines, Drug Interactions, Patients..."
                className="w-full pl-10 pr-9 py-2 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700/80 rounded-2xl text-xs font-medium text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-[#00a896] focus:ring-2 focus:ring-[#00a896]/20 transition-all shadow-2xs"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                  }}
                  className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </form>

          {/* AUTOCOMPLETE POPUP DROPDOWN */}
          <AnimatePresence>
            {searchFocused && searchQuery.trim().length > 0 && (
              <>
                <div 
                  className="fixed inset-0 z-40" 
                  onClick={() => setSearchFocused(false)} 
                />
                <motion.div
                  initial={{ opacity: 0, y: 5 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 5 }}
                  className="absolute left-0 right-0 top-full mt-2 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-2xl z-50 overflow-hidden max-h-[420px] overflow-y-auto"
                >
                  <div className="p-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                    <span>Search Suggestions</span>
                    <span className="text-[#00a896] font-mono">{searchResults.totalCount} results</span>
                  </div>

                  {searchResults.totalCount === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-400">
                      No matching records found for "{searchQuery}". Press Enter to view all orders.
                    </div>
                  ) : (
                    <div className="p-2 space-y-3">
                      {/* Prescriptions */}
                      {searchResults.orders.length > 0 && (
                        <div>
                          <div className="px-2 pb-1 text-[10px] font-extrabold uppercase text-[#00a896] flex items-center gap-1">
                            <FileText className="w-3 h-3" /> Prescriptions ({searchResults.orders.length})
                          </div>
                          {searchResults.orders.map((o) => (
                            <div
                              key={o.id}
                              onClick={() => {
                                handleSelectNav('orders');
                                setSearchFocused(false);
                              }}
                              className="p-2 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer flex items-center justify-between text-xs"
                            >
                              <div>
                                <p className="font-bold text-slate-800 dark:text-slate-200">
                                  {o.patientName || (o as any).patient?.fullName || 'Patient'}
                                </p>
                                <p className="text-[10px] text-slate-400 font-mono">
                                  ID: {o.id} • {o.items?.length || 1} Meds
                                </p>
                              </div>
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-teal-50 dark:bg-teal-950/40 text-[#00a896] border border-teal-500/20">
                                {o.status}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Stock Medicines */}
                      {searchResults.medicines.length > 0 && (
                        <div>
                          <div className="px-2 pb-1 text-[10px] font-extrabold uppercase text-purple-600 dark:text-purple-400 flex items-center gap-1">
                            <Pill className="w-3 h-3" /> Medicines in Stock ({searchResults.medicines.length})
                          </div>
                          {searchResults.medicines.map((m) => (
                            <div
                              key={m.id}
                              onClick={() => {
                                handleSelectNav('medicines');
                                setSearchFocused(false);
                              }}
                              className="p-2 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer flex items-center justify-between text-xs"
                            >
                              <div>
                                <p className="font-bold text-slate-800 dark:text-slate-200">{m.medicineName}</p>
                                <p className="text-[10px] text-slate-400">{m.dosage} • {m.stockLevel}</p>
                              </div>
                              <span className="text-[10px] font-bold font-mono text-slate-500">
                                {m.currentQuantity} {m.unit}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Interactions */}
                      {searchResults.interactions.length > 0 && (
                        <div>
                          <div className="px-2 pb-1 text-[10px] font-extrabold uppercase text-rose-600 dark:text-rose-400 flex items-center gap-1">
                            <Sparkles className="w-3 h-3" /> Drug Interactions ({searchResults.interactions.length})
                          </div>
                          {searchResults.interactions.map((i, idx) => (
                            <div
                              key={idx}
                              onClick={() => {
                                handleSelectNav('drug-interaction');
                                setSearchFocused(false);
                              }}
                              className="p-2 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer flex items-center justify-between text-xs"
                            >
                              <div>
                                <p className="font-bold text-slate-800 dark:text-slate-200">{i.name}</p>
                                <p className="text-[10px] text-rose-500">{i.hazard}</p>
                              </div>
                              <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Patients */}
                      {searchResults.patients.length > 0 && (
                        <div>
                          <div className="px-2 pb-1 text-[10px] font-extrabold uppercase text-blue-600 dark:text-cyan-400 flex items-center gap-1">
                            <User className="w-3 h-3" /> Patients ({searchResults.patients.length})
                          </div>
                          {searchResults.patients.map((p, idx) => (
                            <div
                              key={idx}
                              onClick={() => {
                                handleSelectNav('patients');
                                setSearchFocused(false);
                              }}
                              className="p-2 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer flex items-center justify-between text-xs"
                            >
                              <div>
                                <p className="font-bold text-slate-800 dark:text-slate-200">{p.name}</p>
                                <p className="text-[10px] text-slate-400 font-mono">ABHA: {p.abha}</p>
                              </div>
                              <span className="text-[10px] font-bold text-slate-500">{p.blood}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </motion.div>
              </>
            )}
          </AnimatePresence>
        </div>

        {/* RIGHT CONTROLS: THEME TOGGLE, NOTIFICATIONS, USER PILL, LOGOUT */}
        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          
          {/* THEME TOGGLE */}
          <div className="flex items-center">
            <ThemeToggle />
          </div>

          {/* NOTIFICATION BELL */}
          <div className="relative flex items-center">
            <button
              onClick={() => setNotificationPopoverOpen(!notificationPopoverOpen)}
              className="relative p-2 rounded-xl text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer flex items-center justify-center"
              title="Notifications"
            >
              <Bell className="w-5 h-5 text-[#00a896] dark:text-cyan-400" />
              {unreadNotificationsCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 bg-rose-500 text-white text-[10px] font-bold rounded-full flex items-center justify-center animate-pulse shadow-sm">
                  {unreadNotificationsCount > 9 ? '9+' : unreadNotificationsCount}
                </span>
              )}
            </button>

            <PharmacistNotificationPopover
              isOpen={notificationPopoverOpen}
              onClose={() => setNotificationPopoverOpen(false)}
              onNavigate={(navId, orderId) => {
                handleSelectNav(navId, undefined, orderId);
              }}
            />
          </div>
          
          <div className="w-px h-6 bg-slate-200 dark:bg-slate-700"></div>

          {/* Executive Profile Dropdown Pill */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setIsProfileMenuOpen((prev) => !prev)}
              className="hidden md:flex items-center gap-2.5 py-1 pl-1.5 pr-3 rounded-2xl bg-slate-100 hover:bg-slate-200/80 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-200/80 dark:border-slate-700/60 transition-colors cursor-pointer"
            >
              <div className="w-7 h-7 rounded-xl bg-[#00a896] text-white font-black text-xs flex items-center justify-center font-mono shadow-xs">
                {(effectiveUser.name || 'Pharmacist').split(/[\s,]+/).filter(Boolean).map((n: string) => n[0]).join('').slice(0, 2).toUpperCase()}
              </div>
              <div className="text-left leading-tight">
                <span className="text-xs font-black text-slate-900 dark:text-white block max-w-[140px] truncate">
                  {effectiveUser.name}
                </span>
                <span className="text-[10px] font-bold text-[#00a896] dark:text-cyan-400 block max-w-[140px] truncate">
                  {effectiveUser.qualification || 'Pharmacist'}
                </span>
              </div>
              <ChevronDown className={`w-3.5 h-3.5 text-slate-400 transition-transform ${isProfileMenuOpen ? 'rotate-180' : ''}`} />
            </button>

            {isProfileMenuOpen && (
              <>
                <div
                  className="fixed inset-0 z-40"
                  onClick={() => setIsProfileMenuOpen(false)}
                />
                <div className="absolute right-0 mt-2 w-60 bg-white dark:bg-slate-900 rounded-2xl shadow-xl border border-slate-200 dark:border-slate-800 p-2 z-50 space-y-1 text-xs font-bold">
                  <div className="p-2.5 border-b border-slate-100 dark:border-slate-800 mb-1">
                    <div className="flex items-center gap-2">
                      <p className="font-black text-slate-900 dark:text-white truncate">{effectiveUser.name}</p>
                      {effectiveUser.qualification && (
                        <span className="px-1.5 py-0.5 rounded bg-teal-50 dark:bg-teal-950/50 text-[#00a896] dark:text-cyan-300 text-[10px] font-bold border border-teal-200/70 dark:border-teal-800/50 shrink-0">
                          {effectiveUser.qualification}
                        </span>
                      )}
                    </div>
                    <p className="text-[10px] text-slate-400 font-mono truncate mt-0.5">{effectiveUser.email}</p>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      handleSelectNav('settings');
                      setIsProfileMenuOpen(false);
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                  >
                    <User className="w-3.5 h-3.5 text-[#00a896]" />
                    <span>My Profile &amp; Store</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      handleOpenProfileEdit();
                      setIsProfileMenuOpen(false);
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[#00796b] dark:text-cyan-300 hover:bg-teal-50 dark:hover:bg-teal-950/40 transition-colors cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5 text-[#00a896]" />
                    <span>Edit Profile</span>
                  </button>

                  <div className="my-1 border-t border-slate-100 dark:border-slate-800" />

                  <button
                    type="button"
                    onClick={() => {
                      setIsProfileMenuOpen(false);
                      onLogout();
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Sign Out</span>
                  </button>
                </div>
              </>
            )}
          </div>

          <button 
            onClick={onLogout}
            className="px-3 py-1.5 text-slate-500 hover:text-rose-500 bg-slate-100 hover:bg-rose-50 dark:bg-slate-800 dark:hover:bg-rose-900/30 rounded-xl transition-colors flex items-center gap-1.5 cursor-pointer font-bold text-xs"
            title="Logout"
          >
            <LogOut className="w-4 h-4" />
            <span className="hidden sm:inline">Logout</span>
          </button>
        </div>
      </header>

      {/* 2. BODY LAYOUT WITH FIXED SIDEBAR AND SCROLLABLE CONTENT */}
      <div className="flex flex-1 overflow-hidden">
        
        {/* DESKTOP SIDEBAR */}
        <div className="hidden lg:block shrink-0">
          <PharmacistSidebar
            activeId={activeNavId}
            onSelectNav={handleSelectNav}
            onEditProfile={handleOpenProfileEdit}
            user={effectiveUser}
            onLogout={onLogout}
          />
        </div>

        {/* MOBILE SIDEBAR */}
        <AnimatePresence>
          {mobileSidebarOpen && (
            <div className="fixed inset-0 z-50 lg:hidden">
              <div 
                className="absolute inset-0 bg-slate-900/50 backdrop-blur-sm" 
                onClick={() => setMobileSidebarOpen(false)}
              />
              <motion.div 
                initial={{ x: '-100%' }}
                animate={{ x: 0 }}
                exit={{ x: '-100%' }}
                transition={{ type: 'spring', damping: 25, stiffness: 300 }}
                className="absolute inset-y-0 left-0 w-64 bg-white dark:bg-[#0b1120] shadow-2xl"
              >
                <PharmacistSidebar
                  activeId={activeNavId}
                  onSelectNav={(id, filter) => {
                    handleSelectNav(id, filter);
                    setMobileSidebarOpen(false);
                  }}
                  onEditProfile={() => {
                    handleOpenProfileEdit();
                    setMobileSidebarOpen(false);
                  }}
                  user={effectiveUser}
                  onLogout={onLogout}
                />
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        {/* MAIN PHARMACIST WORKSPACE SCROLL CONTAINER */}
        <main className="flex-1 overflow-y-auto bg-slate-50 dark:bg-[#070c18] p-4 sm:p-6 lg:p-8">
          <DashboardAnnouncementBanner role="pharmacist" />

          {/* TOP PHARMACIST WORKSPACE HEADER */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
            <div>
              <h1 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white tracking-tight">
                {activeNavId === 'dashboard'
                  ? 'Pharmacist Command Center'
                  : activeNavId === 'orders' || activeNavId === 'prescriptions'
                  ? 'Prescription Orders Queue'
                  : activeNavId === 'medicines'
                  ? 'Dispensary Stock & Inventory'
                  : activeNavId === 'patients'
                  ? 'Patient Prescription Directory'
                  : activeNavId === 'drug-interaction'
                  ? 'Drug Safety & Interaction Radar'
                  : activeNavId === 'supplier-orders'
                  ? 'Wholesaler POs & Restock'
                  : activeNavId === 'schedule-audit'
                  ? 'Schedule Drug Compliance Register'
                  : activeNavId === 'billing'
                  ? 'Pharmacy Billing & GST Invoices'
                  : activeNavId === 'settings'
                  ? 'Pharmacist Profile & Dispensary Settings'
                  : 'Pharmacist Workspace'}
              </h1>
            </div>
          </div>

          {/* ACTIVE SUB-VIEW */}
          <AnimatePresence mode="wait">
            <motion.div
              key={activeNavId}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.2 }}
              className="max-w-7xl mx-auto h-full"
            >
              {activeNavId === 'dashboard' ? (
                <PharmacistOverviewTab
                  user={effectiveUser}
                  onNavigateOrders={(tab) => handleSelectNav('orders', tab)}
                  onNavigateMedicines={() => handleSelectNav('medicines')}
                  onToast={showToast}
                />
              ) : activeNavId === 'orders' || activeNavId === 'prescriptions' ? (
                <PharmacistOrdersView
                  user={effectiveUser}
                  initialFilter={orderFilterSubtab}
                  targetOrderId={targetOrderId}
                  onClearTargetOrder={() => setTargetOrderId(null)}
                  onToast={showToast}
                />
              ) : activeNavId === 'medicines' ? (
                <PharmacistMedicinesTab user={effectiveUser} />
              ) : activeNavId === 'patients' ? (
                <PharmacistPatientsTab user={effectiveUser} />
              ) : activeNavId === 'drug-interaction' ? (
                <DrugInteractionView />
              ) : activeNavId === 'supplier-orders' ? (
                <SupplierOrdersView />
              ) : activeNavId === 'schedule-audit' ? (
                <ScheduleAuditView />
              ) : activeNavId === 'billing' ? (
                <PharmacyBillingView />
              ) : activeNavId === 'settings' ? (
                <PharmacySettingsView user={effectiveUser} autoEditSignal={profileEditSignal} />
              ) : (
                <PharmacistOverviewTab
                  user={effectiveUser}
                  onNavigateOrders={(tab) => handleSelectNav('orders', tab)}
                  onNavigateMedicines={() => handleSelectNav('medicines')}
                  onToast={showToast}
                />
              )}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>

    </div>
  );
};
