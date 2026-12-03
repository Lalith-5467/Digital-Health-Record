import React, { useState, useEffect, useCallback } from 'react';
import { motion } from 'framer-motion';
import { showGlobalToast } from '../common/GlobalToastManager';
import {
  Building2,
  ShieldCheck,
  Save,
  MapPin,
  Phone,
  Mail,
  Clock,
  CheckCircle2,
  Lock,
  Edit3,
  X,
  User,
  Award,
  AlertCircle,
  Loader2,
  Truck,
  Store,
  GraduationCap
} from 'lucide-react';

interface PharmacySettingsViewProps {
  user?: {
    name?: string;
    email?: string;
    role?: string;
    hospitalAffiliation?: string;
    qualification?: string;
  };
  autoEditSignal?: number;
}

interface PharmacistFormSnapshot {
  fullName: string;
  qualification: string;
  accountEmail: string;
  phoneNumber: string;
  personalLicenseNumber: string;
  pciNumber: string;
  approvalStatus: string;
  pharmacyCode: string;
  storeName: string;
  dlNumber: string;
  storePciNumber: string;
  gstin: string;
  storePhone: string;
  storeEmail: string;
  address: string;
  city: string;
  state: string;
  pincode: string;
  operatingHours: string;
  deliveryAvailable: boolean;
  pickupAvailable: boolean;
  deliveryFee: string;
  pharmacyVerified: boolean;
}

const emptySnapshot = (user?: PharmacySettingsViewProps['user']): PharmacistFormSnapshot => ({
  fullName: user?.name || '',
  qualification: user?.qualification || '',
  accountEmail: user?.email || '',
  phoneNumber: '',
  personalLicenseNumber: '',
  pciNumber: '',
  approvalStatus: '',
  pharmacyCode: '',
  storeName: user?.hospitalAffiliation || '',
  dlNumber: '',
  storePciNumber: '',
  gstin: '',
  storePhone: '',
  storeEmail: user?.email || '',
  address: '',
  city: '',
  state: '',
  pincode: '',
  operatingHours: '24 Hours / 7 Days',
  deliveryAvailable: true,
  pickupAvailable: true,
  deliveryFee: '0',
  pharmacyVerified: false,
});

export const PharmacySettingsView: React.FC<PharmacySettingsViewProps> = ({ user, autoEditSignal }) => {
  const [form, setForm] = useState<PharmacistFormSnapshot>(() => emptySnapshot(user));
  const [savedSnapshot, setSavedSnapshot] = useState<PharmacistFormSnapshot>(() => emptySnapshot(user));
  const [isEditing, setIsEditing] = useState(false);
  const [loadingProfile, setLoadingProfile] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const applyBackendData = useCallback(
    (data: any) => {
      if (!data) return;
      const ph = data.pharmacy || {};
      const next: PharmacistFormSnapshot = {
        fullName: data.fullName || data.userFullName || user?.name || '',
        qualification: data.qualification || data.user?.designation || user?.qualification || '',
        accountEmail: data.email || data.user?.email || user?.email || '',
        phoneNumber: data.phoneNumber || data.user?.phoneNumber || ph.phone || '',
        personalLicenseNumber: data.licenseNumber || '',
        pciNumber: data.pciRegistrationNo || ph.pciNumber || '',
        approvalStatus: data.approvalStatus || '',
        pharmacyCode: ph.pharmacyId || '',
        storeName: ph.name || data.pharmacyName || user?.hospitalAffiliation || '',
        dlNumber: ph.licenseNumber || '',
        storePciNumber: ph.pciNumber || data.pciRegistrationNo || '',
        gstin: ph.gstin || '',
        storePhone: ph.phone || data.phoneNumber || '',
        storeEmail: ph.email || data.email || '',
        address: ph.address || '',
        city: ph.city || '',
        state: ph.state || '',
        pincode: ph.pincode || '',
        operatingHours: ph.operatingHours || '24 Hours / 7 Days',
        deliveryAvailable: ph.deliveryAvailable !== undefined ? Boolean(ph.deliveryAvailable) : true,
        pickupAvailable: ph.pickupAvailable !== undefined ? Boolean(ph.pickupAvailable) : true,
        deliveryFee: ph.deliveryFee !== undefined && ph.deliveryFee !== null ? String(ph.deliveryFee) : '0',
        pharmacyVerified: Boolean(ph.isVerified),
      };
      setForm(next);
      setSavedSnapshot(next);
    },
    [user?.email, user?.hospitalAffiliation, user?.name]
  );

  const loadPharmacistProfile = useCallback(async () => {
    setLoadingProfile(true);
    try {
      const { profileApi } = await import('../../services/dhrApis');
      const res = await profileApi.getPharmacistProfile();
      if (res?.data) {
        applyBackendData(res.data);
      }
    } catch (err) {
      console.error('Failed to load pharmacist profile:', err);
    } finally {
      setLoadingProfile(false);
    }
  }, [applyBackendData]);

  useEffect(() => {
    loadPharmacistProfile();
  }, [loadPharmacistProfile]);

  useEffect(() => {
    if (autoEditSignal && autoEditSignal > 0) {
      setIsEditing(true);
      setErrorMessage(null);
    }
  }, [autoEditSignal]);

  const handleStartEdit = () => {
    setErrorMessage(null);
    setIsEditing(true);
  };

  const handleCancelEdit = () => {
    setForm(savedSnapshot);
    setErrorMessage(null);
    setIsEditing(false);
  };

  const syncLocalAuthUser = (updatedData: any, snapshot: PharmacistFormSnapshot) => {
    try {
      const resolvedName = updatedData?.fullName || snapshot.fullName;
      const resolvedQualification = updatedData?.qualification || snapshot.qualification;
      const resolvedPharmacy = updatedData?.pharmacy?.name || updatedData?.pharmacyName || snapshot.storeName;
      if (resolvedName) {
        localStorage.setItem('pharmacist_user_name', resolvedName);
      }
      if (resolvedQualification !== undefined) {
        localStorage.setItem('pharmacist_qualification', resolvedQualification || '');
      }
      if (resolvedPharmacy) {
        localStorage.setItem('pharmacist_pharmacy_name', resolvedPharmacy);
      }
      const parsePharmacistCandidate = (raw: string | null) => {
        if (!raw) return null;
        try {
          const parsed = JSON.parse(raw);
          const r = String(parsed?.role || '').toLowerCase();
          if (!r || r.includes('pharmacist')) {
            return parsed;
          }
        } catch {}
        return null;
      };

      let baseUser: any = null;
      try {
        baseUser = parsePharmacistCandidate(sessionStorage.getItem('tab_app_user'));
      } catch {}
      if (!baseUser) {
        baseUser = parsePharmacistCandidate(localStorage.getItem('pharmacist_user'));
      }
      if (!baseUser) {
        baseUser = parsePharmacistCandidate(localStorage.getItem('app_user'));
      }

      const merged = {
        ...(baseUser || {}),
        name: resolvedName || baseUser?.name,
        fullName: resolvedName || baseUser?.fullName,
        email: updatedData?.email || snapshot.accountEmail || baseUser?.email,
        role: 'Pharmacist',
        designation: resolvedQualification || baseUser?.designation,
        qualification: resolvedQualification || baseUser?.qualification,
        phoneNumber: snapshot.phoneNumber || baseUser?.phoneNumber,
        hospitalAffiliation: resolvedPharmacy || baseUser?.hospitalAffiliation,
        pharmacyName: resolvedPharmacy || baseUser?.pharmacyName,
        pharmacyId: updatedData?.pharmacyId || updatedData?.pharmacy?.id || baseUser?.pharmacyId,
        profile: {
          ...(baseUser?.profile || {}),
          ...(updatedData || {}),
          fullName: resolvedName,
          qualification: resolvedQualification,
          pharmacyName: resolvedPharmacy,
        },
      };

      localStorage.setItem('pharmacist_user', JSON.stringify(merged));
      try {
        sessionStorage.setItem('tab_app_user', JSON.stringify(merged));
      } catch {}

      // Only mirror into shared app_user if it already holds a Pharmacist session (avoid overwriting/mixing Patient sessions)
      const currentAppUser = parsePharmacistCandidate(localStorage.getItem('app_user'));
      if (currentAppUser || !localStorage.getItem('app_user')) {
        localStorage.setItem('app_user', JSON.stringify(merged));
      }

      window.dispatchEvent(new Event('pharmacist_profile_updated'));
      window.dispatchEvent(
        new CustomEvent('app_user_updated', {
          detail: { expectedRole: 'Pharmacist', user: merged },
        })
      );
    } catch {
      // ignore storage errors
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isEditing) return;

    const cleanName = form.fullName.trim();
    const cleanStore = form.storeName.trim();
    if (!cleanName) {
      setErrorMessage('Pharmacist Full Name cannot be empty.');
      return;
    }
    if (!cleanStore) {
      setErrorMessage('Pharmacy Hub / Store Name cannot be empty.');
      return;
    }

    setSaving(true);
    setErrorMessage(null);

    try {
      const { profileApi } = await import('../../services/dhrApis');
      const numericFee = Number(form.deliveryFee);

      const res = await profileApi.updatePharmacistProfile({
        fullName: cleanName,
        qualification: form.qualification.trim() || null,
        phoneNumber: form.phoneNumber.trim() || null,
        licenseNumber: form.personalLicenseNumber.trim() || null,
        pciRegistrationNo: form.pciNumber.trim() || null,
        pharmacyName: cleanStore,
        pharmacyDetails: {
          name: cleanStore,
          licenseNumber: form.dlNumber.trim() || null,
          pciNumber: (form.storePciNumber || form.pciNumber).trim() || null,
          gstin: form.gstin.trim() || null,
          phone: form.storePhone.trim() || null,
          email: form.storeEmail.trim() || null,
          address: form.address.trim() || null,
          city: form.city.trim() || null,
          state: form.state.trim() || null,
          pincode: form.pincode.trim() || null,
          operatingHours: form.operatingHours.trim() || '24 Hours / 7 Days',
          deliveryAvailable: form.deliveryAvailable,
          pickupAvailable: form.pickupAvailable,
          deliveryFee: !Number.isNaN(numericFee) && numericFee >= 0 ? numericFee : 0,
        },
      });

      if (res?.data) {
        applyBackendData(res.data);
      } else {
        setSavedSnapshot(form);
      }
      syncLocalAuthUser(res?.data, form);

      setIsEditing(false);
      showGlobalToast('Pharmacist profile and dispensary details updated successfully.', 'success', 'Profile Updated');
    } catch (err: any) {
      console.error('Failed to save pharmacist profile & settings:', err);
      setErrorMessage(err?.message || 'Unable to save profile updates. Please verify your entries and try again.');
    } finally {
      setSaving(false);
    }
  };

  const initials = (form.fullName || 'Pharmacist')
    .split(/[\s,]+/)
    .filter(Boolean)
    .map((n) => n[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const inputBaseClass = isEditing
    ? 'w-full h-11 px-3.5 rounded-xl bg-white dark:bg-slate-900 border-2 border-teal-500/40 dark:border-teal-500/40 text-xs font-bold text-slate-900 dark:text-white focus:outline-none focus:border-[#00a896] transition-all shadow-2xs'
    : 'w-full h-11 px-3.5 rounded-xl bg-slate-50/90 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-default focus:outline-none';

  return (
    <div className="space-y-6 pb-16 font-sans select-none max-w-5xl mx-auto">

      {/* EXECUTIVE PROFILE & ACTION BANNER (LIGHT THEME FIRST) */}
      <div className="p-6 sm:p-8 rounded-3xl bg-gradient-to-br from-white via-teal-50/50 to-emerald-50/40 dark:from-slate-900 dark:via-slate-800 dark:to-slate-900 text-slate-900 dark:text-white border border-slate-200 dark:border-slate-800 shadow-xs relative overflow-hidden">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6 relative z-10">
          <div className="flex items-start sm:items-center gap-4 min-w-0">
            <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-[#00a896] to-teal-700 text-white flex items-center justify-center font-black text-xl shadow-md shadow-teal-500/20 shrink-0">
              {initials || 'PH'}
            </div>

            <div className="space-y-1.5 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-teal-50 dark:bg-teal-500/20 text-[#00796b] dark:text-teal-300 text-[10px] font-black uppercase tracking-wider border border-teal-200 dark:border-teal-400/30 font-mono">
                  <ShieldCheck className="w-3 h-3" /> Registered Pharmacist Profile
                </span>
                {form.pharmacyCode && (
                  <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-white/10 text-slate-700 dark:text-slate-200 text-[10px] font-mono font-bold border border-slate-200 dark:border-white/15">
                    Hub ID: {form.pharmacyCode}
                  </span>
                )}
                {form.approvalStatus && (
                  <span className="px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-[10px] font-mono font-bold border border-emerald-200 dark:border-emerald-400/30">
                    {form.approvalStatus.replace(/_/g, ' ')}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-xl sm:text-2xl font-black tracking-tight text-slate-900 dark:text-white truncate">
                  {form.fullName || 'Pharmacist Profile'}
                </h2>
                {form.qualification && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-teal-500/10 text-[#00796b] dark:text-cyan-300 border border-teal-500/25 text-xs font-extrabold">
                    <GraduationCap className="w-3.5 h-3.5" />
                    <span>{form.qualification}</span>
                  </span>
                )}
              </div>

              <div className="flex items-center gap-3 flex-wrap text-xs text-slate-600 dark:text-slate-300 font-medium">
                {form.storeName && (
                  <span className="flex items-center gap-1">
                    <Building2 className="w-3.5 h-3.5 text-[#00a896] shrink-0" />
                    <span>{form.storeName}</span>
                  </span>
                )}
                {form.accountEmail && (
                  <span className="flex items-center gap-1 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                    <Mail className="w-3.5 h-3.5 text-[#00a896] shrink-0" />
                    <span>{form.accountEmail}</span>
                  </span>
                )}
                {form.phoneNumber && (
                  <span className="flex items-center gap-1 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                    <Phone className="w-3.5 h-3.5 text-[#00a896] shrink-0" />
                    <span>{form.phoneNumber}</span>
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* EDIT / CANCEL ACTION BUTTONS */}
          <div className="flex items-center gap-2.5 shrink-0">
            {!isEditing ? (
              <button
                type="button"
                onClick={handleStartEdit}
                className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#00a896] to-teal-600 hover:from-teal-600 hover:to-teal-700 text-white font-black text-xs shadow-md shadow-teal-500/20 flex items-center gap-2 cursor-pointer transition-all hover:scale-[1.02] active:scale-[0.98]"
              >
                <Edit3 className="w-4 h-4" />
                <span>Edit Profile</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={handleCancelEdit}
                  disabled={saving}
                  className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-white/10 dark:hover:bg-white/20 text-slate-700 dark:text-white font-bold text-xs border border-slate-200 dark:border-white/20 flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-50"
                >
                  <X className="w-4 h-4" />
                  <span>Cancel</span>
                </button>
                <button
                  type="submit"
                  form="pharmacist-profile-form"
                  disabled={saving}
                  className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#00a896] to-teal-600 hover:from-teal-600 hover:to-teal-700 text-white font-black text-xs shadow-md shadow-teal-500/20 flex items-center gap-2 cursor-pointer transition-all disabled:opacity-50"
                >
                  {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                  <span>{saving ? 'Updating...' : 'Save Changes'}</span>
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* EDIT MODE NOTICE OR ERROR ALERT */}
      {isEditing && (
        <div className="px-4 py-3 rounded-2xl bg-teal-500/10 border border-teal-500/30 flex items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 text-[#00796b] dark:text-cyan-300 font-bold">
            <Edit3 className="w-4 h-4 shrink-0" />
            <span>Profile editing unlocked. Modify your personal, facility, or license details below and click <strong>Update Profile</strong> to save.</span>
          </div>
        </div>
      )}

      {errorMessage && (
        <div className="p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 flex items-center gap-2.5 text-xs font-bold text-rose-700 dark:text-rose-300">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* MAIN PROFILE & LICENSE FORM */}
      <form
        id="pharmacist-profile-form"
        onSubmit={handleSave}
        className="bg-white dark:bg-slate-900/90 p-6 sm:p-8 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-xs space-y-8 relative"
      >
        {loadingProfile && (
          <div className="flex items-center gap-2 text-xs text-slate-500 font-mono pb-2">
            <Loader2 className="w-4 h-4 animate-spin text-[#00a896]" />
            <span>Syncing latest profile records from database...</span>
          </div>
        )}

        {/* 1. PERSONAL PHARMACIST PROFILE */}
        <div className="space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2.5">
            <h3 className="text-xs font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-2 font-mono">
              <User className="w-4 h-4 text-[#00a896]" />
              <span>1. Personal Pharmacist Profile</span>
            </h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                Pharmacist Full Name
              </label>
              <input
                type="text"
                readOnly={!isEditing}
                required
                value={form.fullName}
                onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                placeholder="Enter full name (e.g., Persia)"
                className={inputBaseClass}
              />
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                Academic Qualification
              </label>
              <div className="relative">
                <input
                  type="text"
                  list="pharmacist-qualifications"
                  readOnly={!isEditing}
                  value={form.qualification}
                  onChange={(e) => setForm({ ...form, qualification: e.target.value })}
                  placeholder="e.g., B.Pharm, M.Pharm, D.Pharm, Pharm.D"
                  className={`${inputBaseClass} pr-9`}
                />
                <GraduationCap className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <datalist id="pharmacist-qualifications">
                  <option value="B.Pharm" />
                  <option value="M.Pharm" />
                  <option value="D.Pharm" />
                  <option value="Pharm.D" />
                  <option value="Ph.D (Pharmacy)" />
                </datalist>
              </div>
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                Personal Contact Number
              </label>
              <input
                type="tel"
                readOnly={!isEditing}
                value={form.phoneNumber}
                onChange={(e) => setForm({ ...form, phoneNumber: e.target.value })}
                placeholder="Enter mobile contact number"
                className={inputBaseClass}
              />
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                Pharmacist Personal License ID
              </label>
              <input
                type="text"
                readOnly={!isEditing}
                value={form.personalLicenseNumber}
                onChange={(e) => setForm({ ...form, personalLicenseNumber: e.target.value })}
                placeholder="e.g., RPH-TN-2026-0041"
                className={`${inputBaseClass} font-mono`}
              />
            </div>

            <div className="sm:col-span-2">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                Account Login Email
              </label>
              <div className="relative">
                <input
                  type="email"
                  readOnly
                  value={form.accountEmail}
                  className="w-full h-11 pl-3.5 pr-9 rounded-xl bg-slate-100/80 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 text-xs font-mono font-bold text-slate-500 dark:text-slate-400 cursor-not-allowed"
                />
                <span
                  title="Verified login email"
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400"
                >
                  <Lock className="w-3.5 h-3.5" />
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* 2. PHARMACY FACILITY INFORMATION */}
        <div className="space-y-4">
          <h3 className="text-xs font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 border-b border-slate-100 dark:border-slate-800 pb-2.5 flex items-center gap-2 font-mono">
            <Store className="w-4 h-4 text-[#00a896]" />
            <span>2. Pharmacy Facility & Fulfillment Details</span>
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                Pharmacy Hub / Store Name
              </label>
              <input
                type="text"
                readOnly={!isEditing}
                required
                value={form.storeName}
                onChange={(e) => setForm({ ...form, storeName: e.target.value })}
                className={inputBaseClass}
              />
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                Operating Schedule
              </label>
              <div className="relative">
                <input
                  type="text"
                  readOnly={!isEditing}
                  value={form.operatingHours}
                  onChange={(e) => setForm({ ...form, operatingHours: e.target.value })}
                  placeholder="e.g., 24 Hours / 7 Days"
                  className={inputBaseClass}
                />
                <Clock className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                Dispensary Phone
              </label>
              <input
                type="tel"
                readOnly={!isEditing}
                value={form.storePhone}
                onChange={(e) => setForm({ ...form, storePhone: e.target.value })}
                placeholder="Store telephone number"
                className={inputBaseClass}
              />
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                Dispensary Email
              </label>
              <input
                type="email"
                readOnly={!isEditing}
                value={form.storeEmail}
                onChange={(e) => setForm({ ...form, storeEmail: e.target.value })}
                placeholder="Store official contact email"
                className={inputBaseClass}
              />
            </div>
          </div>

          <div>
            <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
              Store Address
            </label>
            <div className="relative">
              <input
                type="text"
                readOnly={!isEditing}
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
                placeholder="Street, locality, and landmark"
                className={`${inputBaseClass} pr-9`}
              />
              <MapPin className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">City</label>
              <input
                type="text"
                readOnly={!isEditing}
                value={form.city}
                onChange={(e) => setForm({ ...form, city: e.target.value })}
                placeholder="City"
                className={inputBaseClass}
              />
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">State</label>
              <input
                type="text"
                readOnly={!isEditing}
                value={form.state}
                onChange={(e) => setForm({ ...form, state: e.target.value })}
                placeholder="State"
                className={inputBaseClass}
              />
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">PIN Code</label>
              <input
                type="text"
                readOnly={!isEditing}
                value={form.pincode}
                onChange={(e) => setForm({ ...form, pincode: e.target.value })}
                placeholder="Postal PIN code"
                className={`${inputBaseClass} font-mono`}
              />
            </div>
          </div>

          {/* FULFILLMENT OPTIONS */}
          <div className="pt-2 grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className={`p-3.5 rounded-2xl border flex items-center justify-between gap-2 text-xs font-bold ${
              isEditing ? 'cursor-pointer hover:border-teal-500/40' : 'cursor-default opacity-90'
            } bg-slate-50/70 dark:bg-slate-800/40 border-slate-200 dark:border-slate-800`}>
              <span className="flex items-center gap-2 text-slate-700 dark:text-slate-200">
                <Truck className="w-4 h-4 text-[#00a896]" />
                <span>Home Delivery</span>
              </span>
              <input
                type="checkbox"
                disabled={!isEditing}
                checked={form.deliveryAvailable}
                onChange={(e) => setForm({ ...form, deliveryAvailable: e.target.checked })}
                className="w-4 h-4 accent-[#00a896] cursor-pointer disabled:cursor-default"
              />
            </label>

            <label className={`p-3.5 rounded-2xl border flex items-center justify-between gap-2 text-xs font-bold ${
              isEditing ? 'cursor-pointer hover:border-teal-500/40' : 'cursor-default opacity-90'
            } bg-slate-50/70 dark:bg-slate-800/40 border-slate-200 dark:border-slate-800`}>
              <span className="flex items-center gap-2 text-slate-700 dark:text-slate-200">
                <Store className="w-4 h-4 text-[#00a896]" />
                <span>Counter Pickup</span>
              </span>
              <input
                type="checkbox"
                disabled={!isEditing}
                checked={form.pickupAvailable}
                onChange={(e) => setForm({ ...form, pickupAvailable: e.target.checked })}
                className="w-4 h-4 accent-[#00a896] cursor-pointer disabled:cursor-default"
              />
            </label>

            <div className="p-2.5 rounded-2xl border bg-slate-50/70 dark:bg-slate-800/40 border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-600 dark:text-slate-300 pl-1">Delivery Fee (₹)</span>
              <input
                type="number"
                min="0"
                step="0.01"
                readOnly={!isEditing}
                value={form.deliveryFee}
                onChange={(e) => setForm({ ...form, deliveryFee: e.target.value })}
                className={`w-24 h-8 px-2.5 rounded-lg text-xs font-mono font-bold text-right ${
                  isEditing
                    ? 'bg-white dark:bg-slate-900 border border-teal-500/40 text-slate-900 dark:text-white'
                    : 'bg-transparent text-slate-700 dark:text-slate-200'
                }`}
              />
            </div>
          </div>
        </div>

        {/* 3. STATUTORY REGULATORY LICENSES */}
        <div className="space-y-4">
          <h3 className="text-xs font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 border-b border-slate-100 dark:border-slate-800 pb-2.5 flex items-center gap-2 font-mono">
            <Award className="w-4 h-4 text-[#00a896]" />
            <span>3. Statutory Regulatory Licenses (Government of India)</span>
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                Drug License (DL Form 20/21)
              </label>
              <input
                type="text"
                readOnly={!isEditing}
                value={form.dlNumber}
                onChange={(e) => setForm({ ...form, dlNumber: e.target.value })}
                placeholder="e.g., PP-PHP-2026-2002"
                className={`${inputBaseClass} font-mono`}
              />
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                PCI Pharmacist Registration
              </label>
              <input
                type="text"
                readOnly={!isEditing}
                value={form.pciNumber}
                onChange={(e) => setForm({ ...form, pciNumber: e.target.value, storePciNumber: e.target.value })}
                placeholder="e.g., PHP-REG-2026"
                className={`${inputBaseClass} font-mono`}
              />
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                GSTIN Number
              </label>
              <input
                type="text"
                readOnly={!isEditing}
                value={form.gstin}
                onChange={(e) => setForm({ ...form, gstin: e.target.value })}
                placeholder="Optional 15-digit GSTIN"
                className={`${inputBaseClass} font-mono`}
              />
            </div>
          </div>
        </div>

        {/* ACTION BAR */}
        <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            {isEditing
              ? 'Changes are saved directly to your verified MediCare MySQL profile.'
              : 'Click "Edit Profile" to update personal details, dispensary info, or regulatory licenses.'}
          </span>

          <div className="flex items-center gap-2.5 ml-auto">
            {isEditing && (
              <>
                <button
                  type="button"
                  onClick={handleCancelEdit}
                  disabled={saving}
                  className="px-5 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs border border-slate-200 dark:border-slate-700 cursor-pointer transition-colors disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 font-black text-xs shadow-md shadow-teal-500/20 flex items-center gap-2 cursor-pointer transition-all hover:scale-[1.02] disabled:opacity-50"
                >
                  {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                  <span>{saving ? 'Updating Profile...' : 'Update Profile'}</span>
                </button>
              </>
            )}
          </div>
        </div>
      </form>

      {/* FLOATING SUCCESS TOAST */}
      <div className="fixed top-5 left-1/2 -translate-x-1/2 z-50 flex flex-col items-center pointer-events-none select-none max-w-md w-full px-4">
      </div>
    </div>
  );
};
