import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { PageHeader } from '../ui/PageHeader';
import {
  Truck,
  Pill,
  AlertCircle,
  CheckCircle2,
  Clock,
  Search,
  Building2,
  FileText,
  RotateCcw,
  Compass,
  Check,
  Package,
  CreditCard,
  Wallet,
  Eye,
} from 'lucide-react';
import type { Pharmacy, StockItem, PharmacyOrder, LinkedPrescription } from './pharmacyData';
import {
  getLatestWorkflow,
  clearLatestWorkflowResult
} from '../../utils/healthWorkflowStorage';
import type { ExtendedPharmacyOrder } from '../../utils/healthWorkflowStorage';
import { RefillModal } from './RefillModal';
import { PharmacyDetailsDrawer } from './PharmacyDetailsDrawer';
import { OrderTrackingModal } from './OrderTrackingModal';
import { PharmacyFilterDrawer } from './PharmacyFilterDrawer';
import { CancelOrderModal } from './CancelOrderModal';
import { fetchPatientPharmacyOrders, DHR_STATUS_PERCENT, DHR_STATUS_DISPLAY } from '../../services/pharmacyOrderApi';
import { socketService } from '../../services/socketService';
import { pharmacyApi, medicineApi, prescriptionApi, profileApi } from '../../services/dhrApis';
import { useLanguage } from '../../context/LanguageContext';
import { formatOrderDisplayId, formatRxDisplayId } from '../../utils/orderFormat';

interface UserProfile {
  name: string;
  email: string;
  role: string;
  abhaId: string;
  bloodGroup: string;
  age: number;
}

interface PharmacyViewProps {
  user?: UserProfile;
  onNavigate: (page: string) => void;
}

export const PharmacyView: React.FC<PharmacyViewProps> = ({
  user: _user,
  onNavigate,
}) => {
  const { t } = useLanguage();
  const [_loading, setLoading] = useState(true);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // STATE (Live from MySQL)
  const [pharmacies, setPharmacies] = useState<Pharmacy[]>([]);
  const [stockItems, setStockItems] = useState<StockItem[]>([]);
  const [orders, setOrders] = useState<ExtendedPharmacyOrder[]>([]);
  const [prescriptions, setPrescriptions] = useState<LinkedPrescription[]>([]);

  // SEARCH & FILTERS
  const [searchQuery, setSearchQuery] = useState('');
  const [stockFilter, setStockFilter] = useState<'All' | 'Low Stock' | 'Good Stock'>('All');

  // PREFERENCES
  const [preferredPharmacy, setPreferredPharmacy] = useState<string>('');
  const [preferredDelivery, setPreferredDelivery] = useState<'Home Delivery' | 'Pickup'>('Home Delivery');

  // MODALS & DRAWERS
  const [refillModalOpen, setRefillModalOpen] = useState(false);
  const [preSelectedMedId, setPreSelectedMedId] = useState<string | null>(null);
  const [detailPharmacy, setDetailPharmacy] = useState<Pharmacy | null>(null);
  const [trackingOrder, setTrackingOrder] = useState<PharmacyOrder | null>(null);
  const [cancelOrderTarget, setCancelOrderTarget] = useState<PharmacyOrder | null>(null);
  const [initialPayModal, setInitialPayModal] = useState<boolean>(false);
  const [initialPayMethod, setInitialPayMethod] = useState<'ONLINE_UPI' | 'CARD' | 'NET_BANKING' | 'CASH_AT_PHARMACY'>('ONLINE_UPI');

  const loadAllData = async () => {
    try {
      const [liveOrders, livePharmaciesRes, liveMedsRes, liveRxRes, patProfRes] = await Promise.all([
        fetchPatientPharmacyOrders().catch(() => []),
        pharmacyApi.getAvailablePharmacies().catch(() => pharmacyApi.getPharmacies().catch(() => null)),
        medicineApi.getActiveMedications().catch(() => null),
        prescriptionApi.getPrescriptions().catch(() => null),
        profileApi.getPatientProfile().catch(() => null),
      ]);

      const patProf: any = patProfRes?.data;
      if (patProf?.preferredDeliveryMethod === 'Home Delivery' || patProf?.preferredDeliveryMethod === 'Pickup') {
        setPreferredDelivery(patProf.preferredDeliveryMethod);
      }

      if (livePharmaciesRes && livePharmaciesRes.data && Array.isArray(livePharmaciesRes.data)) {
        const mappedPharms: Pharmacy[] = livePharmaciesRes.data.map((p: any) => ({
          id: p.pharmacyId || p.id,
          name: p.name,
          rating: 4.8,
          reviewCount: 0,
          distanceKm: 1.2,
          deliveryTime: '30–45 mins',
          deliveryAvailable: true,
          pickupAvailable: true,
          address: p.address || 'Registered Pharmacy',
          phone: p.phone || '—',
          hours: p.operatingHours || '24/7 Delivery Available',
          isPreferred: p.tieUpStatus === 'ACTIVE',
        }));
        setPharmacies(mappedPharms);

        const savedPharmId = patProf?.preferredPharmacyId;
        const matchedPharm = savedPharmId
          ? mappedPharms.find((mp) => mp.id === savedPharmId || mp.name === savedPharmId)
          : null;
        if (matchedPharm) {
          setPreferredPharmacy(matchedPharm.name);
        } else if (!preferredPharmacy && mappedPharms[0]?.name) {
          setPreferredPharmacy(mappedPharms[0].name);
        }
      }

      const rawMeds: any = liveMedsRes?.data;
      const medsList: any[] = Array.isArray(rawMeds?.medications)
        ? rawMeds.medications
        : Array.isArray(rawMeds)
        ? rawMeds
        : [];
      if (medsList.length > 0) {
        const mappedStock: StockItem[] = medsList.map((m: any) => {
          const remaining = Number(m.totalQuantity ?? 30);
          const stockLevel: StockItem['stockLevel'] =
            remaining <= 0 ? 'Out of Stock' : remaining <= 5 ? 'Low Stock' : remaining <= 15 ? 'Medium Stock' : 'Good Stock';
          return {
            id: m.id,
            medicineName: m.name || m.medicineName || 'Medicine',
            dosage: m.dosage || 'Standard',
            currentQuantity: remaining,
            totalQuantity: Math.max(remaining, 30),
            unit: 'Units',
            stockLevel,
            supplyDays: Math.max(1, remaining),
            lastRefilled: m.updatedAt ? new Date(m.updatedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '—',
            nextExpectedRefill: m.endDate ? new Date(m.endDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : 'Active Rx',
          };
        });
        setStockItems(mappedStock);
      } else {
        setStockItems([]);
      }

      if (liveRxRes?.data && Array.isArray(liveRxRes.data)) {
        const mappedRx: LinkedPrescription[] = liveRxRes.data.map((rx: any) => {
          const medNames = Array.isArray(rx.items) ? rx.items.map((it: any) => `${it.medicineName} ${it.dosage || ''}`.trim()) : [];
          return {
            id: rx.id,
            doctorName: rx.doctor?.fullName || rx.clinicName || '—',
            date: rx.createdAt ? new Date(rx.createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '—',
            medicinesCount: medNames.length,
            status: rx.status === 'COMPLETED' || rx.status === 'DISPENSED' ? 'Completed' : 'Active',
            associatedMedicines: medNames,
          };
        });
        setPrescriptions(mappedRx);
      } else {
        setPrescriptions([]);
      }

      if (Array.isArray(liveOrders)) {
        const mappedLive: ExtendedPharmacyOrder[] = liveOrders.map((bo) => ({
          id: bo.id,
          orderNumber: bo.orderNumber,
          createdAt: bo.orderedAt || bo.createdAt || undefined,
          date: bo.orderedAt ? new Date(bo.orderedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '—',
          pharmacyName: bo.pharmacy?.name || 'Registered Pharmacy',
          pharmacyId: bo.pharmacyId || bo.pharmacy?.pharmacyId || '—',
          sourcePrescriptionId: bo.prescriptionId || '',
          doctorName: bo.prescription?.doctor?.fullName || '',
          patientName: bo.patient?.fullName || '—',
          clinicName: bo.prescription?.clinicName || bo.prescription?.doctor?.hospital || '',
          items: (bo.items || []).map((it) => ({
            name: it.medicineName,
            dosage: it.dosage,
            quantity: it.quantity,
            unitPrice: Number(it.unitPrice) || 0,
            subtotal: Number(it.subtotal) || (Number(it.quantity) * (Number(it.unitPrice) || 0)),
          })),
          deliveryMethod: (bo.deliveryType as any) || 'Home Delivery',
          deliveryAddress: bo.deliveryAddress || '—',
          totalAmount: Number(bo.totalAmount) || 0,
          status: bo.status as any,
          paymentStatus: bo.paymentStatus || 'PENDING',
          paymentMethod: bo.paymentMethod || null,
          paidAt: bo.paidAt || null,
          payments: bo.payments || [],
          estimatedDelivery: 'Standard Delivery',
          progressPercent:
            DHR_STATUS_PERCENT[bo.status] ?? (bo.status === 'PENDING' ? 20 : 0),
        }));
        setOrders(mappedLive);
      }
    } catch {
      setOrders([]);
    }
  };

  // Load from localStorage on mount & listen to workflow updates
  useEffect(() => {
    loadAllData();
    socketService.connect();
    const unsubSocket = socketService.subscribeToOrderUpdates((payload: any) => {
      setOrders((prev) => {
        const index = prev.findIndex((o) => o.id === payload.orderId);
        if (index >= 0) {
          const updatedList = [...prev];
          updatedList[index] = {
            ...updatedList[index],
            status: payload.status,
            paymentStatus: payload.paymentStatus || updatedList[index].paymentStatus,
            paymentMethod: payload.paymentMethod !== undefined ? payload.paymentMethod : updatedList[index].paymentMethod,
            totalAmount: payload.totalAmount || updatedList[index].totalAmount,
            progressPercent: DHR_STATUS_PERCENT[payload.status] ?? updatedList[index].progressPercent,
          };
          return updatedList;
        }
        return prev;
      });
      loadAllData();
    });

    const handleUpdate = () => loadAllData();
    window.addEventListener('health_workflow_updated', handleUpdate);
    const timer = setTimeout(() => {
      setLoading(false);
      // Auto-open tracking ONLY if there is a recently initiated active workflow order
      const latestWf = getLatestWorkflow();
      if (latestWf && latestWf.pharmacyOrder?.id) {
        fetchPatientPharmacyOrders()
          .then((live) => {
            if (live && live.length > 0) {
              const targetId = latestWf.pharmacyOrder?.id;
              const targetRxId = latestWf.prescription?.id;
              const matching = live.find(
                (o) => (o.id === targetId || o.prescriptionId === targetRxId) &&
                       !isTerminalStatus(o.status)
              );
              if (matching) {
                setTrackingOrder(matching as any);
              } else {
                // If the latest workflow order has reached terminal status, clear it so it doesn't auto-reopen
                clearLatestWorkflowResult();
              }
            } else {
              clearLatestWorkflowResult();
            }
          })
          .catch(() => {});
      }
    }, 300);
    return () => {
      unsubSocket();
      window.removeEventListener('health_workflow_updated', handleUpdate);
      clearTimeout(timer);
    };
  }, []);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3000);
  };

  const saveOrdersState = (newOrders: ExtendedPharmacyOrder[]) => {
    setOrders(newOrders);
    window.dispatchEvent(new Event('health_workflow_updated'));
  };

  // ORDER ACTIONS
  const handleCreateOrder = async (newOrder: PharmacyOrder) => {
    try {
      const targetPharmacy = pharmacies.find((p) => p.name === newOrder.pharmacyName) || pharmacies[0];
      await pharmacyApi.createPharmacyOrder({
        pharmacyId: targetPharmacy?.id,
        deliveryType: newOrder.deliveryMethod,
        deliveryAddress: newOrder.deliveryAddress,
        items: (newOrder.items || []).map((it) => ({
          medicineName: it.name,
          dosage: it.dosage,
          quantity: it.quantity,
        })),
      });
      await loadAllData();
      window.dispatchEvent(new Event('health_workflow_updated'));
      showToast('✓ Refill request saved to database!');
    } catch (err: any) {
      showToast(err?.message || 'Failed to create pharmacy order');
    }
  };

  const handleCancelOrder = async (orderId: string) => {
    try {
      const { pharmacyOpsApi } = await import('../../services/dhrApis');
      await pharmacyOpsApi.cancelPharmacyOrder(orderId, 'Cancelled by patient');
      const updated = orders.map((o) => (o.id === orderId ? { ...o, status: 'Cancelled' as const } : o));
      saveOrdersState(updated);
      showToast('✓ Refill request cancelled in database');
    } catch (err: any) {
      showToast(err?.message || 'Failed to cancel pharmacy order');
    }
  };

  // REORDER PREVIOUS ORDER
  const handleReorder = (order: PharmacyOrder) => {
    setPreSelectedMedId(stockItems[0]?.id || null);
    setRefillModalOpen(true);
    showToast(`Reordering items from ${order.id}`);
  };

  // Helper status inspector
  const isTerminalStatus = (status?: string) => {
    const s = (status || '').toUpperCase();
    return s === 'COMPLETED' || s === 'DELIVERED' || s === 'DISPENSED' || s === 'CANCELLED' || s === 'DECLINED' || s === 'DECLINED BY PHARMACIST';
  };

  // METRICS (Strict database-backed)
  const activeStockCount = stockItems.length;
  const lowStockCount = stockItems.filter((s) => s.stockLevel === 'Low Stock' || s.currentQuantity < 10).length;
  const pendingOrdersCount = orders.filter((o) => !isTerminalStatus(o.status)).length;
  const completedOrdersCount = orders.filter((o) => {
    const s = (o.status || '').toUpperCase();
    return s === 'COMPLETED' || s === 'DELIVERED' || s === 'DISPENSED';
  }).length;

  const lowStockItem = stockItems.find((s) => s.stockLevel === 'Low Stock') || stockItems[0];
  const activePendingOrder = orders.find((o) => !isTerminalStatus(o.status));

  // FILTERED STOCK ITEMS
  const filteredStock = stockItems.filter((s) => {
    if (stockFilter === 'Low Stock' && s.stockLevel !== 'Low Stock') return false;
    if (stockFilter === 'Good Stock' && s.stockLevel !== 'Good Stock') return false;
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      if (!s.medicineName.toLowerCase().includes(q) && !s.dosage.toLowerCase().includes(q)) return false;
    }
    return true;
  });

  return (
    <div className="max-w-7xl mx-auto space-y-8 animate-in fade-in duration-300 pb-16 font-sans">
      {/* TOAST FEEDBACK */}
      <div className="fixed top-5 left-1/2 -translate-x-1/2 z-50 flex flex-col items-center pointer-events-none select-none max-w-md w-full px-4">
        <AnimatePresence>
          {toastMessage && (
            <motion.div
              initial={{ opacity: 0, y: -16, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -16, scale: 0.96 }}
              className="pointer-events-auto select-auto bg-[#00a896] text-white px-5 py-3 rounded-2xl shadow-2xl font-bold text-xs flex items-center gap-2 border border-teal-300/30"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{toastMessage}</span>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* 1. PAGE HEADER */}
      <PageHeader
        title={t('pharmacy.title', 'Pharmacy Orders & Refill Hub')}
        subtitle={t('pharmacy.subtitle', 'Manage your medicine refills and keep track of your pharmacy orders.')}
        badgeText={t('pharmacy.badge', 'Digital Refill Hub')}
        badgeIcon={<Truck className="w-3.5 h-3.5" />}
        rightElement={
          <div className="flex items-center gap-3 self-stretch sm:self-auto">
            <button
              onClick={() => {
                const historyEl = document.getElementById('history-section');
                historyEl?.scrollIntoView({ behavior: 'smooth' });
              }}
              className="flex-1 sm:flex-none px-4 py-2 rounded-xl text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors font-extrabold text-xs border border-slate-300 dark:border-slate-700 flex items-center justify-center gap-2 cursor-pointer shadow-xs"
            >
              <Clock className="w-4 h-4 text-[#00a896] dark:text-cyan-400" />
              <span>{t('pharmacy.order_history', 'Order History')}</span>
            </button>
            <button
              onClick={() => {
                setPreSelectedMedId(null);
                setRefillModalOpen(true);
              }}
              className="flex-1 sm:flex-none px-4 py-2 rounded-xl font-extrabold text-xs text-white bg-[#00a896] hover:bg-[#00897b] transition-all shadow-md flex items-center justify-center gap-2 cursor-pointer"
            >
              <Pill className="w-4 h-4" />
              <span>{t('pharmacy.new_refill', 'New Refill')}</span>
            </button>
          </div>
        }
      />

      {/* 2. OVERVIEW SUMMARY CARDS */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white dark:bg-slate-900/80 border border-slate-200/90 dark:border-slate-800 p-4 sm:p-5 rounded-3xl space-y-2 shadow-md">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-600 dark:text-slate-400">{t('pharmacy.active_medicines', 'Active Medicines')}</span>
            <div className="p-2 rounded-xl bg-teal-500/10 text-[#00a896] dark:text-cyan-400 border border-teal-500/20">
              <Pill className="w-4 h-4" />
            </div>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white font-mono">{activeStockCount}</span>
            <span className="text-[10px] text-slate-600 dark:text-slate-400 font-bold">{t('pharmacy.tracked', 'Tracked')}</span>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900/80 border border-amber-500/30 p-4 sm:p-5 rounded-3xl space-y-2 shadow-md">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-amber-700 dark:text-amber-400">{t('pharmacy.low_stock_alert', 'Low Stock Alert')}</span>
            <div className="p-2 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
              <AlertCircle className="w-4 h-4" />
            </div>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl sm:text-3xl font-extrabold text-amber-700 dark:text-amber-400 font-mono">{lowStockCount}</span>
            <span className="text-[10px] text-amber-700 dark:text-amber-300 font-bold">&lt; 10 doses left</span>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900/80 border border-slate-200/90 dark:border-slate-800 p-4 sm:p-5 rounded-3xl space-y-2 shadow-md">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-600 dark:text-slate-400">{t('pharmacy.pending_orders', 'Pending Orders')}</span>
            <div className="p-2 rounded-xl bg-teal-500/10 text-teal-600 dark:teal-400 border border-teal-500/20">
              <Truck className="w-4 h-4" />
            </div>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white font-mono">{pendingOrdersCount}</span>
            <span className="text-[10px] text-teal-700 dark:text-teal-300 font-bold">{t('pharmacy.in_transit', 'In transit')}</span>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900/80 border border-slate-200/90 dark:border-slate-800 p-4 sm:p-5 rounded-3xl space-y-2 shadow-md">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-600 dark:text-slate-400">{t('pharmacy.completed_orders', 'Completed Orders')}</span>
            <div className="p-2 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
              <CheckCircle2 className="w-4 h-4" />
            </div>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl sm:text-3xl font-extrabold text-emerald-700 dark:text-emerald-400 font-mono">{completedOrdersCount}</span>
            <span className="text-[10px] text-slate-600 dark:text-slate-400 font-bold">{t('status.delivered', 'Delivered')}</span>
          </div>
        </div>
      </div>

      {/* 3. LOW STOCK ALERT CARD & LIVE ORDER TRACKING BANNER */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* LOW STOCK ALERT CARD (LEFT 6 COLS) */}
        {lowStockItem ? (
        <div className="lg:col-span-6 bg-gradient-to-br from-amber-50 via-orange-50/60 to-white dark:from-slate-900 dark:via-slate-900 dark:to-amber-950/30 border border-amber-200 dark:border-amber-500/30 rounded-3xl p-6 sm:p-8 space-y-5 shadow-xl flex flex-col justify-between">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-amber-700 dark:text-amber-400 font-extrabold text-xs uppercase tracking-wider">
                <AlertCircle className="w-4 h-4" />
                <span>{t('pharmacy.running_low', 'Medicine Running Low')}</span>
              </div>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 font-mono">
                {lowStockItem.stockLevel}
              </span>
            </div>

            <div>
              <h3 className="text-xl font-extrabold text-slate-900 dark:text-white">{lowStockItem.medicineName} ({lowStockItem.dosage})</h3>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5 font-medium">
                <strong className="text-amber-700 dark:text-amber-400 font-mono font-extrabold">{lowStockItem.currentQuantity} {t('pharmacy.tablets_remaining', 'tablets remaining')}</strong> • {t('pharmacy.estimated_supply', 'Estimated supply')}: <strong className="text-slate-900 dark:text-white font-extrabold">{lowStockItem.supplyDays} {t('common.days', 'days')}</strong>
              </p>
            </div>

            {/* SUPPLY PROGRESS BAR */}
            <div className="space-y-1.5 pt-1">
              <div className="flex justify-between text-[11px] font-bold">
                <span className="text-slate-600 dark:text-slate-400">{t('pharmacy.med_supply', 'Medicine Supply')}</span>
                <span className="text-amber-700 dark:text-amber-400 font-mono font-extrabold">
                  {Math.min(100, Math.round((lowStockItem.currentQuantity / Math.max(1, lowStockItem.totalQuantity)) * 100))}%
                </span>
              </div>
              <div className="w-full h-2.5 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
                <motion.div
                  initial={{ width: 0 }}
                  animate={{ width: `${Math.min(100, Math.round((lowStockItem.currentQuantity / Math.max(1, lowStockItem.totalQuantity)) * 100))}%` }}
                  transition={{ duration: 0.8 }}
                  className="h-full bg-gradient-to-r from-amber-500 to-orange-500 rounded-full"
                />
              </div>
            </div>
          </div>

          <button
            onClick={() => {
              setPreSelectedMedId(lowStockItem.id);
              setRefillModalOpen(true);
            }}
            className="w-full py-3 px-4 rounded-xl font-extrabold text-xs text-slate-950 bg-amber-500 hover:bg-amber-400 transition-all shadow-md flex items-center justify-center gap-2 cursor-pointer"
          >
            <Truck className="w-4 h-4" />
            <span>{t('pharmacy.request_refill', 'Request Refill')}</span>
          </button>
        </div>
        ) : (
        <div className="lg:col-span-6 bg-white dark:bg-slate-900/80 border border-slate-200/90 dark:border-slate-800 rounded-3xl p-6 sm:p-8 space-y-4 shadow-xl flex flex-col items-center justify-center text-center">
          <Pill className="w-10 h-10 text-[#00a896] mx-auto" />
          <div>
            <h3 className="text-base font-extrabold text-slate-900 dark:text-white">No Low Stock Alerts</h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 max-w-sm font-medium">
              No active medications tracked yet. Add medications or submit a prescription to monitor stock levels.
            </p>
          </div>
        </div>
        )}

        {/* ACTIVE ORDER LIVE TRACKING CARD (RIGHT 6 COLS) */}
        {activePendingOrder ? (
          <div className="lg:col-span-6 bg-white dark:bg-slate-900/80 border border-cyan-200 dark:border-cyan-500/30 rounded-3xl p-6 sm:p-8 space-y-5 shadow-xl flex flex-col justify-between">
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-[#00a896] dark:text-cyan-400 font-extrabold text-xs uppercase tracking-wider">
                  <Truck className="w-4 h-4" />
                  <span>{t('pharmacy.live_refill', 'Live Refill Order')}</span>
                </div>
                <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold border ${
                  activePendingOrder.status === 'PENDING'
                    ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30'
                    : activePendingOrder.status === 'ACCEPTED'
                    ? 'bg-teal-500/15 text-teal-700 dark:text-cyan-300 border-teal-500/30'
                    : activePendingOrder.status === 'PREPARING'
                    ? 'bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-500/30'
                    : activePendingOrder.status === 'READY' || activePendingOrder.status === 'READY_FOR_PICKUP'
                    ? 'bg-purple-500/15 text-purple-700 dark:text-purple-300 border-purple-500/30'
                    : activePendingOrder.status === 'OUT_FOR_DELIVERY'
                    ? 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/30'
                    : activePendingOrder.status === 'DECLINED' || activePendingOrder.status === 'CANCELLED'
                    ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30'
                    : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                }`}>
                  {DHR_STATUS_DISPLAY[activePendingOrder.status] || activePendingOrder.status}
                </span>
              </div>

              <div>
                <h3 className="text-lg font-extrabold text-slate-900 dark:text-white" title={activePendingOrder.id}>
                  Order ID: {formatOrderDisplayId(activePendingOrder)} • {activePendingOrder.pharmacyName}
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5 font-medium">
                  {activePendingOrder.status === 'PENDING' ? (
                    <span className="text-amber-700 dark:text-amber-400 font-bold flex items-center gap-1 mt-1">
                      <span className="w-2 h-2 rounded-full bg-amber-500 animate-ping inline-block shrink-0" />
                      <span>Prescription received • Awaiting Pharmacist review & dispensing approval</span>
                    </span>
                  ) : activePendingOrder.status === 'ACCEPTED' ? (
                    <span className="text-teal-700 dark:text-teal-300 font-bold flex items-center gap-1 mt-1">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Order accepted by {activePendingOrder.pharmacyName || 'Pharmacist'} • Placed in queue</span>
                    </span>
                  ) : activePendingOrder.status === 'PREPARING' ? (
                    <span className="text-blue-700 dark:text-blue-300 font-bold flex items-center gap-1 mt-1">
                      <Package className="w-3.5 h-3.5" />
                      <span>Pharmacist is preparing & packaging medicines</span>
                    </span>
                  ) : activePendingOrder.status === 'READY' || activePendingOrder.status === 'READY_FOR_PICKUP' ? (
                    <span className="text-purple-700 dark:text-purple-300 font-bold flex items-center gap-1 mt-1">
                      <Check className="w-3.5 h-3.5" />
                      <span>Medicines packaged & ready for pickup/dispatch</span>
                    </span>
                  ) : activePendingOrder.status === 'OUT_FOR_DELIVERY' ? (
                    <span className="text-indigo-700 dark:text-indigo-300 font-bold flex items-center gap-1 mt-1">
                      <Truck className="w-3.5 h-3.5" />
                      <span>Delivery rider is en route to your address</span>
                    </span>
                  ) : activePendingOrder.status === 'DECLINED' ? (
                    <span className="text-rose-700 dark:text-rose-400 font-bold block mt-1">
                      ✕ Declined by Pharmacist: {activePendingOrder.declineReason || 'Item unavailable'}
                    </span>
                  ) : (
                    <span>Est. Delivery: <strong className="text-emerald-700 dark:text-emerald-400 font-extrabold">{activePendingOrder.estimatedDelivery}</strong></span>
                  )}
                </p>
              </div>

              {/* MINI ROUTE SIMULATOR */}
              <div className="bg-slate-50 dark:bg-slate-950 p-3 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-2 font-mono">
                <div className="flex justify-between items-center text-[10px] font-bold text-slate-600 dark:text-slate-400">
                  <span>Prescription Placed</span>
                  <span className="text-[#00a896] dark:text-cyan-400 font-extrabold">{DHR_STATUS_DISPLAY[activePendingOrder.status] || activePendingOrder.status}</span>
                  <span>Delivered</span>
                </div>
                <div className="relative w-full h-2 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
                  <motion.div
                    initial={{ width: '0%' }}
                    animate={{ width: `${DHR_STATUS_PERCENT[activePendingOrder.status] ?? 20}%` }}
                    transition={{ duration: 1 }}
                    className={`h-full rounded-full ${
                      activePendingOrder.status === 'DECLINED' || activePendingOrder.status === 'CANCELLED'
                        ? 'bg-rose-500'
                        : 'bg-gradient-to-r from-[#00a896] to-cyan-500'
                    }`}
                  />
                </div>
              </div>
            </div>

            <button
              onClick={() => setTrackingOrder(activePendingOrder)}
              className="w-full py-3 px-4 rounded-xl font-extrabold text-xs text-white bg-[#00a896] hover:bg-[#00897b] transition-all shadow-md flex items-center justify-center gap-2 cursor-pointer"
            >
              <Compass className="w-4 h-4" />
              <span>Track Live Delivery Progress</span>
            </button>
          </div>
        ) : (
          <div className="lg:col-span-6 bg-white dark:bg-slate-900/80 border border-slate-200/90 dark:border-slate-800 rounded-3xl p-6 sm:p-8 space-y-4 shadow-xl flex flex-col items-center justify-center text-center">
            <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto" />
            <div>
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white">No Pending Orders</h3>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 max-w-sm font-medium">
                All medicine refills have been delivered. You can request a new refill anytime.
              </p>
            </div>
            <button
              onClick={() => {
                setPreSelectedMedId(null);
                setRefillModalOpen(true);
              }}
              className="px-5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-[#00a896] dark:text-cyan-300 font-extrabold text-xs cursor-pointer border border-slate-300 dark:border-slate-700 shadow-sm"
            >
              Start New Refill Request
            </button>
          </div>
        )}
      </div>

      {/* 4. MEDICINE STOCK GRID & HORIZONTAL PROGRESS BARS */}
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 bg-white dark:bg-slate-900/80 border border-slate-200/90 dark:border-slate-800 p-4 rounded-3xl shadow-xl">
          <div className="flex items-center gap-2">
            <Pill className="w-5 h-5 text-amber-600 dark:text-amber-400" />
            <h3 className="text-base font-extrabold text-slate-900 dark:text-white">Medicine Stock Levels</h3>
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto">
            <div className="relative flex-1 sm:w-48">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 dark:text-slate-400" />
              <input
                type="text"
                placeholder="Search stock..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white text-xs focus:outline-none focus:border-[#00a896]"
              />
            </div>

            <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-950 p-1 rounded-xl border border-slate-200 dark:border-slate-800 text-xs font-mono">
              {(['All', 'Low Stock', 'Good Stock'] as const).map((st) => (
                <button
                  key={st}
                  onClick={() => setStockFilter(st)}
                  className={`px-3 py-1 rounded-lg font-bold transition-colors cursor-pointer font-sans ${
                    stockFilter === st ? 'bg-[#00a896] text-white shadow-sm' : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* STOCK CARDS GRID */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredStock.map((item) => {
            const percent = Math.round((item.currentQuantity / item.totalQuantity) * 100);
            return (
              <div
                key={item.id}
                className="bg-white dark:bg-slate-900/80 border border-slate-200/90 dark:border-slate-800 hover:border-[#00a896]/40 p-5 rounded-3xl space-y-4 shadow-md hover:shadow-xl transition-all group"
              >
                <div className="flex items-start justify-between">
                  <div>
                    <h4 className="text-sm font-extrabold text-slate-900 dark:text-white group-hover:text-[#00a896] dark:group-hover:text-cyan-300 transition-colors">
                      {item.medicineName}
                    </h4>
                    <span className="text-xs font-bold text-[#00a896] dark:text-teal-400">{item.dosage}</span>
                  </div>

                  <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold ${
                    item.stockLevel === 'Low Stock'
                      ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30'
                      : item.stockLevel === 'Good Stock'
                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
                      : 'bg-teal-500/15 text-teal-700 dark:text-cyan-300 border border-teal-500/30'
                  }`}>
                    {item.stockLevel}
                  </span>
                </div>

                {/* HORIZONTAL SUPPLY INDICATOR */}
                <div className="space-y-1.5 font-mono">
                  <div className="flex justify-between text-[11px] font-bold">
                    <span className="text-slate-600 dark:text-slate-400">Stock Level</span>
                    <span className="text-slate-900 dark:text-white font-extrabold">{item.currentQuantity} / {item.totalQuantity} {item.unit}</span>
                  </div>
                  <div className="w-full h-2 bg-slate-100 dark:bg-slate-950 rounded-full overflow-hidden border border-slate-200 dark:border-slate-800">
                    <motion.div
                      initial={{ width: 0 }}
                      animate={{ width: `${percent}%` }}
                      transition={{ duration: 0.8 }}
                      className={`h-full rounded-full ${
                        item.stockLevel === 'Low Stock'
                          ? 'bg-gradient-to-r from-amber-500 to-orange-500'
                          : 'bg-gradient-to-r from-[#00a896] to-cyan-500'
                      }`}
                    />
                  </div>
                </div>

                <div className="text-[11px] text-slate-600 dark:text-slate-400 border-t border-slate-100 dark:border-slate-800 pt-3 space-y-1">
                  <div className="flex justify-between">
                    <span>Last Refilled:</span>
                    <span className="font-semibold text-slate-800 dark:text-slate-300">{item.lastRefilled}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Next Expected Refill:</span>
                    <span className="font-mono font-bold text-[#00a896] dark:text-cyan-300">{item.nextExpectedRefill}</span>
                  </div>
                </div>

                <button
                  onClick={() => {
                    setPreSelectedMedId(item.id);
                    setRefillModalOpen(true);
                  }}
                  className="w-full py-2 px-3 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-[#00a896] dark:text-cyan-300 font-extrabold text-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer border border-slate-300 dark:border-slate-700 shadow-sm"
                >
                  <Truck className="w-3.5 h-3.5" />
                  <span>Request Refill</span>
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* 5. ORDER HISTORY TABLE WITH REORDER & CANCEL */}
      <div id="history-section" className="bg-white dark:bg-slate-900/80 border border-slate-200/90 dark:border-slate-800 rounded-3xl p-6 space-y-6 shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-4">
          <div className="flex items-center gap-2">
            <Clock className="w-5 h-5 text-[#00a896] dark:text-cyan-400" />
            <h3 className="text-base font-extrabold text-slate-900 dark:text-white">Order History</h3>
          </div>
          <span className="text-xs font-mono text-slate-600 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 px-3 py-1 rounded-full border border-slate-200 dark:border-slate-700 font-bold">
            {orders.length} Orders
          </span>
        </div>

        {/* ORDER LOGS LIST */}
        <div className="space-y-3 font-mono">
          {orders.map((order) => {
            const rawStatus = (order.status || 'PENDING').toString().toUpperCase();
            const isPaid = order.paymentStatus === 'PAID';
            const isPendingPayment = !isPaid;
            const isDispensed = rawStatus === 'DISPENSED';
            const isDelivered = rawStatus === 'DELIVERED';
            const isCompleted = rawStatus === 'COMPLETED';
            const isDeclined = rawStatus === 'DECLINED' || rawStatus === 'CANCELLED' || rawStatus.includes('DECLIN');
            const isProcessing = rawStatus === 'PREPARING' || rawStatus === 'PROCESSING';
            const isWaiting = rawStatus === 'PENDING' || rawStatus.includes('VERIFICATION');
            const isReady = rawStatus === 'READY' || rawStatus === 'READY_FOR_PICKUP';

            return (
              <div
                key={order.id}
                className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/60 p-4 sm:p-5 rounded-2xl flex flex-col lg:flex-row lg:items-center justify-between gap-4 text-xs font-sans hover:border-[#00a896]/40 transition-colors"
              >
                <div className="space-y-2 flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span title={order.id} className="font-mono font-black text-slate-900 dark:text-white text-sm">
                      Order ID: {formatOrderDisplayId(order)}
                    </span>

                    {/* STATUS BADGE */}
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold border ${
                        isDispensed || isDelivered || isCompleted
                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                          : isDeclined
                          ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30'
                          : isReady
                          ? 'bg-purple-500/15 text-purple-700 dark:text-purple-300 border-purple-500/30'
                          : isProcessing
                          ? 'bg-blue-500/15 text-blue-700 dark:text-cyan-300 border-blue-500/30'
                          : isWaiting
                          ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30'
                          : 'bg-teal-500/15 text-teal-700 dark:text-cyan-300 border-teal-500/30'
                      }`}
                    >
                      ● {DHR_STATUS_DISPLAY[rawStatus] || order.status}
                    </span>

                    {/* PAYMENT STATUS BADGE */}
                    {isPaid ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-mono font-extrabold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 shadow-2xs">
                        <CheckCircle2 className="w-3 h-3 text-emerald-500" />
                        <span>PAID {order.paymentMethod ? `(${order.paymentMethod.replace(/_/g, ' ')})` : ''}</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-mono font-extrabold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 shadow-2xs">
                        <Clock className="w-3 h-3 text-amber-500" />
                        <span>PAYMENT PENDING</span>
                      </span>
                    )}

                    {order.sourcePrescriptionId && (
                      <span
                        title={order.sourcePrescriptionId}
                        className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-teal-500/10 text-[#00a896] dark:text-cyan-300 border border-teal-500/20 font-mono"
                      >
                        Rx: {formatRxDisplayId(order.sourcePrescriptionId)}
                      </span>
                    )}
                  </div>

                  <p className="text-slate-600 dark:text-slate-400 font-medium">
                    {order.date} • <strong className="text-slate-900 dark:text-slate-200 font-extrabold">{order.pharmacyName}</strong> ({order.deliveryMethod})
                    {order.doctorName
                      ? ` • Prescribed by ${order.doctorName}`
                      : order.clinicName
                      ? ` • Clinic: ${order.clinicName}`
                      : ''}
                  </p>

                  {order.status === 'Declined by Pharmacist' && order.declineReason && (
                    <p className="text-[11px] text-rose-600 dark:text-rose-400 font-bold">
                      Reason: {order.declineReason} {order.pharmacistNotes ? `(${order.pharmacistNotes})` : ''}
                    </p>
                  )}

                  {/* PRESCRIBED MEDICINES WITH REAL QUANTITIES */}
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    <span className="text-[10px] font-bold text-slate-400 uppercase font-mono mr-1">
                      Medicines ({order.items.length}):
                    </span>
                    {order.items.map((it, idx) => (
                      <span
                        key={idx}
                        className="px-2 py-0.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1 shadow-2xs"
                      >
                        <span className="w-1.5 h-1.5 rounded-full bg-[#00a896]" />
                        <span>{it.name}</span>
                        <span className="font-mono text-slate-400 font-black text-[10px]">× {it.quantity}</span>
                      </span>
                    ))}
                  </div>
                </div>

                {/* AMOUNT & ACTIONS */}
                <div className="flex flex-col sm:flex-row lg:flex-col xl:flex-row items-start sm:items-center lg:items-end xl:items-center justify-between gap-3 border-t lg:border-t-0 border-slate-200 dark:border-slate-700/60 pt-3 lg:pt-0 shrink-0">
                  <div className="text-left sm:text-right lg:text-right">
                    <span className="text-[10px] text-slate-400 font-mono block">Total Amount</span>
                    <span className="font-mono font-black text-amber-700 dark:text-amber-400 text-base">
                      ₹{Number(order.totalAmount || 0).toFixed(2)}
                    </span>
                  </div>

                  <div className="flex items-center gap-2 flex-wrap">
                    {isPendingPayment && !isDeclined ? (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setTrackingOrder(order);
                            setInitialPayModal(true);
                            setInitialPayMethod('ONLINE_UPI');
                          }}
                          className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 font-black text-xs shadow-md transition-all flex items-center gap-1.5 cursor-pointer hover:scale-102"
                        >
                          <CreditCard className="w-3.5 h-3.5" />
                          <span>Pay Now</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setTrackingOrder(order);
                            setInitialPayModal(true);
                            setInitialPayMethod('CASH_AT_PHARMACY');
                          }}
                          className="px-3 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-amber-800 dark:text-amber-300 font-extrabold text-xs border border-amber-500/30 transition-colors flex items-center gap-1.5 cursor-pointer"
                          title="Pay cash to pharmacist when collecting medicines at the counter"
                        >
                          <Wallet className="w-3.5 h-3.5" />
                          <span>Pay at Pharmacy</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setTrackingOrder(order);
                            setInitialPayModal(false);
                          }}
                          className="px-3 py-2 rounded-xl bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600 text-slate-800 dark:text-white font-extrabold text-xs transition-colors cursor-pointer flex items-center gap-1"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>View Order</span>
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setTrackingOrder(order);
                            setInitialPayModal(false);
                          }}
                          className="px-3.5 py-2 rounded-xl bg-teal-500/10 hover:bg-teal-500/20 text-[#00a896] dark:text-cyan-300 font-extrabold text-xs border border-teal-500/30 transition-colors flex items-center gap-1.5 cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>View Order</span>
                        </button>

                        {(isCompleted || isDelivered || isDispensed) && (
                          <button
                            type="button"
                            onClick={() => handleReorder(order)}
                            className="px-3.5 py-2 rounded-xl bg-[#00a896] hover:bg-[#00897b] text-white font-extrabold text-xs transition-colors flex items-center gap-1.5 cursor-pointer shadow-sm"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>Reorder</span>
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 6. LINKED PRESCRIPTIONS & PHARMACY PREFERENCES GRID */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* LINKED PRESCRIPTIONS (LEFT 6 COLS) */}
        <div className="lg:col-span-6 bg-white dark:bg-slate-900/80 border border-slate-200/90 dark:border-slate-800 rounded-3xl p-6 space-y-4 shadow-xl">
          <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
            <div className="flex items-center gap-2">
              <FileText className="w-5 h-5 text-[#00a896] dark:text-teal-400" />
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white">Linked Prescriptions</h3>
            </div>
            <span className="text-xs font-mono text-slate-600 dark:text-slate-400 font-bold">Medical Records Connection</span>
          </div>

          <div className="space-y-2.5 text-xs">
            {prescriptions.map((p) => (
              <div key={p.id} className="bg-slate-50 dark:bg-slate-800/60 p-3.5 rounded-2xl border border-slate-200 dark:border-slate-700/60 flex justify-between items-center">
                <div>
                  <h4 className="font-extrabold text-slate-900 dark:text-white font-mono">{p.id}</h4>
                  <p className="text-slate-600 dark:text-slate-400 mt-0.5 font-medium">{p.doctorName} • {p.date}</p>
                </div>
                <button
                  onClick={() => onNavigate('records')}
                  className="px-3 py-1.5 rounded-xl bg-teal-500/10 text-[#00a896] dark:text-cyan-300 border border-teal-500/30 font-extrabold hover:bg-teal-500/20 transition-colors cursor-pointer"
                >
                  View Prescription
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* PREFERRED PHARMACY & PREFERENCES (RIGHT 6 COLS) */}
        <div className="lg:col-span-6 bg-white dark:bg-slate-900/80 border border-slate-200/90 dark:border-slate-800 rounded-3xl p-6 space-y-4 shadow-xl">
          <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
            <div className="flex items-center gap-2">
              <Building2 className="w-5 h-5 text-amber-600 dark:text-amber-400" />
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white">Pharmacy Preferences</h3>
            </div>
            <span className="text-xs font-mono text-slate-600 dark:text-slate-400 font-bold">Settings</span>
          </div>

          <div className="space-y-4 text-xs">
            <div>
              <label className="block text-slate-700 dark:text-slate-300 font-extrabold mb-1.5">Preferred Partner Pharmacy</label>
              <select
                value={preferredPharmacy}
                onChange={async (e) => {
                  const chosenName = e.target.value;
                  setPreferredPharmacy(chosenName);
                  const chosenObj = pharmacies.find((p) => p.name === chosenName);
                  try {
                    await profileApi.updatePatientProfile({
                      preferredPharmacyId: chosenObj?.id || chosenName,
                    });
                    showToast(`✓ Preferred pharmacy saved: ${chosenName}`);
                  } catch {
                    showToast('Failed to save preferred pharmacy');
                  }
                }}
                className="w-full px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white font-extrabold focus:outline-none focus:border-[#00a896]"
              >
                {pharmacies.length === 0 ? (
                  <option value="">No registered pharmacies available</option>
                ) : (
                  pharmacies.map((pharm) => (
                    <option key={pharm.id} value={pharm.name}>{pharm.name} ({pharm.distanceKm} km)</option>
                  ))
                )}
              </select>
            </div>

            <div>
              <label className="block text-slate-700 dark:text-slate-300 font-extrabold mb-1.5">Default Delivery Method</label>
              <div className="grid grid-cols-2 gap-2">
                {(['Home Delivery', 'Pickup'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={async () => {
                      setPreferredDelivery(m);
                      try {
                        await profileApi.updatePatientProfile({ preferredDeliveryMethod: m });
                        showToast(`✓ Delivery preference saved: ${m}`);
                      } catch {
                        showToast('Failed to save delivery preference');
                      }
                    }}
                    className={`py-2 px-3 rounded-xl font-extrabold border transition-colors cursor-pointer ${
                      preferredDelivery === m
                        ? 'bg-[#00a896] text-white border-teal-500 shadow-sm'
                        : 'bg-slate-100 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:bg-slate-200 dark:hover:bg-slate-800'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* MODALS & DRAWERS */}
      <RefillModal
        isOpen={refillModalOpen}
        onClose={() => setRefillModalOpen(false)}
        stockItems={stockItems}
        pharmacies={pharmacies}
        initialSelectedMedId={preSelectedMedId}
        onOrderCreated={handleCreateOrder}
      />

      <PharmacyDetailsDrawer
        pharmacy={detailPharmacy}
        isOpen={!!detailPharmacy}
        onClose={() => setDetailPharmacy(null)}
        onSelectPharmacy={(_p) => {
          setRefillModalOpen(true);
        }}
      />

      <OrderTrackingModal
        order={trackingOrder}
        isOpen={!!trackingOrder}
        onClose={() => {
          setTrackingOrder(null);
          setInitialPayModal(false);
        }}
        onOpenCancelModal={(order) => setCancelOrderTarget(order)}
        initialOpenPaymentModal={initialPayModal}
        initialPaymentMethodChoice={initialPayMethod}
      />

      <CancelOrderModal
        isOpen={!!cancelOrderTarget}
        order={cancelOrderTarget}
        onClose={() => setCancelOrderTarget(null)}
        onConfirmCancel={handleCancelOrder}
      />
    </div>
  );
};
