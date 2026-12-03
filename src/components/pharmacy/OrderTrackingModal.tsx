import React, { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  X, Truck, Building2, MapPin, Package, AlertCircle, Bell, RefreshCw,
  CheckCircle2, Clock, Check, ShieldCheck, CreditCard, Wallet, QrCode,
  FileCheck2, Pill, Phone, Calendar, Shield
} from 'lucide-react';
import type { PharmacyOrder } from './pharmacyData';
import {
  fetchPatientPharmacyOrderById,
  payPharmacyOrder,
  DHR_STATUS_DISPLAY,
  type BackendPharmacyOrder,
} from '../../services/pharmacyOrderApi';
import { socketService, type OrderStatusUpdatePayload } from '../../services/socketService';
import { formatOrderDisplayId, formatPatientDisplayId, formatRxDisplayId } from '../../utils/orderFormat';

interface OrderTrackingModalProps {
  order: PharmacyOrder | BackendPharmacyOrder | null;
  isOpen: boolean;
  onClose: () => void;
  onOpenCancelModal?: (order: any) => void;
  initialOpenPaymentModal?: boolean;
  initialPaymentMethodChoice?: 'ONLINE_UPI' | 'CARD' | 'NET_BANKING' | 'CASH_AT_PHARMACY';
}

export const OrderTrackingModal: React.FC<OrderTrackingModalProps> = ({
  order: initialOrder,
  isOpen,
  onClose,
  onOpenCancelModal,
  initialOpenPaymentModal,
  initialPaymentMethodChoice,
}) => {
  const [currentOrder, setCurrentOrder] = useState<any>(initialOrder);
  const [isRealtimeActive, setIsRealtimeActive] = useState<boolean>(true);
  const [liveNotification, setLiveNotification] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [fetchError, setFetchError] = useState<string | null>(null);

  // BILLING & PAYMENT WORKFLOW STATE
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
  const [paymentMethodChoice, setPaymentMethodChoice] = useState<'ONLINE_UPI' | 'CARD' | 'NET_BANKING' | 'CASH_AT_PHARMACY'>(
    initialPaymentMethodChoice || 'ONLINE_UPI'
  );
  const [isProcessingPayment, setIsProcessingPayment] = useState(false);
  const [paymentMessage, setPaymentMessage] = useState<{ type: 'success' | 'error'; text: string; txnRef?: string } | null>(null);

  const pollingRef = useRef<any>(null);
  const lastProcessedUpdateRef = useRef<string>('');
  const trackedOrderIdRef = useRef<string>(initialOrder?.id || '');

  // Keep trackedOrderIdRef in sync
  useEffect(() => {
    if (initialOrder?.id) {
      trackedOrderIdRef.current = initialOrder.id;
      setCurrentOrder(initialOrder);
    }
  }, [initialOrder]);

  // Synchronize initial payment modal trigger
  useEffect(() => {
    if (isOpen && initialOpenPaymentModal) {
      setIsPaymentModalOpen(true);
      if (initialPaymentMethodChoice) {
        setPaymentMethodChoice(initialPaymentMethodChoice);
      }
    } else if (!isOpen) {
      setIsPaymentModalOpen(false);
      setPaymentMessage(null);
    }
  }, [isOpen, initialOpenPaymentModal, initialPaymentMethodChoice]);

  const fetchAuthoritativeOrder = useCallback(async (isManual = false) => {
    const orderId = trackedOrderIdRef.current || initialOrder?.id;
    if (!orderId) return;
    if (isManual) setIsRefreshing(true);
    try {
      let liveOrder = await fetchPatientPharmacyOrderById(orderId);

      // If not found by direct ID (e.g. prescription scan order), find matching patient order from MySQL
      if (!liveOrder) {
        const { fetchPatientPharmacyOrders } = await import('../../services/pharmacyOrderApi');
        const allOrders = await fetchPatientPharmacyOrders();
        if (allOrders && allOrders.length > 0) {
          const found = allOrders.find(
            (o) =>
              o.id === orderId ||
              (o.prescriptionId && (
                o.prescriptionId === (initialOrder as any)?.sourcePrescriptionId ||
                (initialOrder as any)?.prescriptionId === o.prescriptionId
              ))
          );
          if (found) {
            liveOrder = found;
          }
        }
      }

      if (liveOrder) {
        setCurrentOrder((prev: any) => {
          const currentTerminal = prev?.status && (
            prev.status.toUpperCase() === 'COMPLETED' ||
            prev.status.toUpperCase() === 'DELIVERED' ||
            prev.status.toUpperCase() === 'DISPENSED'
          );
          const incomingTerminal = liveOrder?.status && (
            liveOrder.status.toUpperCase() === 'COMPLETED' ||
            liveOrder.status.toUpperCase() === 'DELIVERED' ||
            liveOrder.status.toUpperCase() === 'DISPENSED'
          );
          if (currentTerminal && !incomingTerminal) {
            return prev;
          }
          return liveOrder;
        });
        trackedOrderIdRef.current = liveOrder.id;
        setFetchError(null);

        const status = (liveOrder.status || '').toUpperCase();
        if (status === 'COMPLETED' || status === 'DELIVERED' || status === 'DISPENSED' || status === 'DECLINED' || status === 'CANCELLED') {
          if (pollingRef.current) {
            clearInterval(pollingRef.current);
            pollingRef.current = null;
          }
        }
      }
    } catch (err: any) {
      console.warn('Sync warning:', err);
    } finally {
      setLoading(false);
      if (isManual) setIsRefreshing(false);
    }
  }, [initialOrder]);

  // Realtime Socket.IO Connection + High-frequency resilient polling
  useEffect(() => {
    if (!isOpen || !initialOrder?.id) {
      if (pollingRef.current) {
        clearInterval(pollingRef.current);
        pollingRef.current = null;
      }
      return;
    }

    const orderId = initialOrder.id;
    trackedOrderIdRef.current = orderId;

    // 1. Initial authoritative fetch
    fetchAuthoritativeOrder();

    // 2. Poll every 2.5 seconds ONLY if order is still active (not yet completed/terminal)
    const initialRaw = (initialOrder?.status || '').toUpperCase();
    const isAlreadyTerminal = initialRaw === 'COMPLETED' || initialRaw === 'DELIVERED' || initialRaw === 'DISPENSED' || initialRaw === 'DECLINED' || initialRaw === 'CANCELLED';
    if (!isAlreadyTerminal && !pollingRef.current) {
      pollingRef.current = setInterval(() => {
        fetchAuthoritativeOrder();
      }, 2500);
    }

    // 3. Connect Socket.IO
    socketService.connect();
    socketService.subscribeToOrderRoom(orderId);

    const unsubConn = socketService.onConnectionChange((connected) => {
      setIsRealtimeActive(connected);
      if (connected) {
        socketService.subscribeToOrderRoom(orderId);
        fetchAuthoritativeOrder();
      }
    });

    // 4. Realtime Order Update Listener
    const unsubOrder = socketService.subscribeToOrderUpdates((payload: OrderStatusUpdatePayload) => {
      if (payload.orderId !== trackedOrderIdRef.current) {
        return;
      }

      const updateKey = `${payload.status}-${payload.updatedAt}`;
      if (lastProcessedUpdateRef.current === updateKey) return;
      lastProcessedUpdateRef.current = updateKey;

      setCurrentOrder((prev: any) => ({
        ...prev,
        status: payload.status,
        updatedAt: payload.updatedAt,
        paymentStatus: payload.paymentStatus || prev?.paymentStatus,
        paymentMethod: payload.paymentMethod !== undefined ? payload.paymentMethod : prev?.paymentMethod,
        statusTimeline: payload.statusTimeline || prev?.statusTimeline,
        totalAmount: payload.totalAmount || prev?.totalAmount,
      }));

      const label = DHR_STATUS_DISPLAY[payload.status] || payload.status;
      setLiveNotification(payload.message || `Status updated: ${label}`);
      setTimeout(() => setLiveNotification(null), 4500);

      if (
        payload.status === 'COMPLETED' ||
        payload.status === 'DELIVERED' ||
        payload.status === 'DISPENSED' ||
        payload.status === 'DECLINED' ||
        payload.status === 'CANCELLED'
      ) {
        if (pollingRef.current) {
          clearInterval(pollingRef.current);
          pollingRef.current = null;
        }
      }
    });

    return () => {
      unsubConn();
      unsubOrder();
      if (pollingRef.current) {
        clearInterval(pollingRef.current);
        pollingRef.current = null;
      }
    };
  }, [isOpen, initialOrder?.id, fetchAuthoritativeOrder]);

  if (!isOpen) return null;

  if (!currentOrder && !loading) {
    const emptyContent = (
      <div className="fixed inset-0 z-[9998] bg-slate-950/60 backdrop-blur-md flex items-center justify-center p-4">
        <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 max-w-sm w-full text-center space-y-3 border border-slate-200 dark:border-slate-800 shadow-2xl">
          <AlertCircle className="w-8 h-8 text-amber-500 mx-auto" />
          <h4 className="text-base font-extrabold text-slate-800 dark:text-white">No active pharmacy order</h4>
          <p className="text-xs text-slate-500">No active pharmacy order found for this record.</p>
          <button
            onClick={onClose}
            className="w-full py-2 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold transition-colors cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    );
    return typeof document !== 'undefined' ? createPortal(emptyContent, document.body) : emptyContent;
  }

  // Format authentic ISO date/time into "11:32 AM · 08 Sep 2026"
  const formatTimelineTimestamp = (isoString?: string | null): string => {
    if (!isoString) return '';
    try {
      const date = new Date(isoString);
      if (isNaN(date.getTime())) return '';
      const timeStr = date.toLocaleTimeString('en-US', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      });
      const dateStr = date.toLocaleDateString('en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      });
      return `${timeStr} · ${dateStr}`;
    } catch {
      return '';
    }
  };

  // Normalize raw status
  const rawStatus = (currentOrder?.status || 'PENDING').toString().toUpperCase();
  const isDeclined = rawStatus === 'DECLINED' || rawStatus === 'DECLINED BY PHARMACIST';
  const isCancelled = rawStatus === 'CANCELLED';
  const isPending = rawStatus === 'PENDING' || rawStatus === 'PENDING PHARMACIST VERIFICATION' || rawStatus === 'WAITING FOR PHARMACY';
  const isAccepted = rawStatus === 'ACCEPTED' || rawStatus === 'ACCEPTED BY PHARMACIST';
  const isPreparing = rawStatus === 'PREPARING' || rawStatus === 'PROCESSING';
  const isReadyPickup = rawStatus === 'READY_FOR_PICKUP' || rawStatus === 'READY FOR PICKUP' || rawStatus === 'READY';
  const isOutForDelivery = rawStatus === 'OUT_FOR_DELIVERY' || rawStatus === 'OUT FOR DELIVERY';
  const isDelivered = rawStatus === 'DELIVERED';
  const isCompleted = rawStatus === 'COMPLETED' || rawStatus === 'DISPENSED';

  // Real progression percentages
  let progressPercent = 20;
  if (isAccepted) progressPercent = 40;
  else if (isPreparing) progressPercent = 60;
  else if (isReadyPickup) progressPercent = 80;
  else if (isOutForDelivery) progressPercent = 90;
  else if (isDelivered) progressPercent = 98;
  else if (isCompleted) progressPercent = 100;
  else if (isDeclined || isCancelled) progressPercent = 0;

  const timelineData = currentOrder?.statusTimeline || currentOrder?.timeline || {};
  const orderItems = currentOrder?.items || currentOrder?.prescription?.items || [];

  const isPersistedInBackend = Boolean(
    currentOrder?.id &&
    !String(currentOrder.id).startsWith('mock-') &&
    !String(currentOrder.id).startsWith('RX-ORD-')
  );

  const isTransmittedCompleted = isPersistedInBackend && (
    Boolean(currentOrder?.orderedAt || currentOrder?.createdAt) ||
    isPending ||
    isAccepted ||
    isPreparing ||
    isReadyPickup ||
    isOutForDelivery ||
    isDelivered ||
    isCompleted
  );

  const trackingSteps = isDeclined || isCancelled
    ? [
        {
          label: 'Prescription Order Transmitted',
          statusBadge: isTransmittedCompleted ? 'Completed' : 'Failed',
          timestamp: formatTimelineTimestamp(timelineData.TRANSMITTED || currentOrder?.orderedAt || currentOrder?.createdAt),
          done: isTransmittedCompleted,
          active: false,
          icon: FileCheck2,
          desc: isTransmittedCompleted ? 'Prescription sent securely to pharmacy network.' : 'Transmission incomplete.',
        },
        {
          label: 'Pharmacist Clinical Review',
          statusBadge: 'Completed',
          timestamp: formatTimelineTimestamp(timelineData.ACCEPTED || timelineData.DECLINED || currentOrder?.updatedAt),
          done: true,
          active: false,
          icon: ShieldCheck,
          desc: 'Prescription reviewed by licensed pharmacist.',
        },
        {
          label: isCancelled ? 'Order Cancelled' : 'Order Declined by Pharmacy',
          statusBadge: isCancelled ? 'Cancelled' : 'Declined',
          timestamp: formatTimelineTimestamp(timelineData.DECLINED || timelineData.CANCELLED || currentOrder?.updatedAt),
          done: false,
          active: true,
          isError: true,
          icon: AlertCircle,
          desc: currentOrder?.declineReason || currentOrder?.cancellationReason || 'Order could not be fulfilled.',
        },
      ]
    : [
        {
          label: 'Prescription Order Transmitted',
          statusBadge: isTransmittedCompleted ? 'Completed' : (fetchError ? 'Failed' : 'In Progress'),
          timestamp: formatTimelineTimestamp(timelineData.TRANSMITTED || currentOrder?.orderedAt || currentOrder?.createdAt),
          done: isTransmittedCompleted,
          active: !isTransmittedCompleted && !fetchError,
          isError: Boolean(fetchError),
          icon: FileCheck2,
          desc: fetchError
            ? (fetchError || 'Order transmission could not be verified by the pharmacy server.')
            : isTransmittedCompleted
            ? 'Prescription sent securely to pharmacy network.'
            : 'Transmitting prescription securely to registered pharmacy...',
        },
        {
          label: 'Pharmacist Review & Stock Verification',
          statusBadge: !isTransmittedCompleted ? 'Pending' : (isPending ? 'In Progress' : 'Completed'),
          timestamp: formatTimelineTimestamp(timelineData.PENDING || currentOrder?.orderedAt || currentOrder?.createdAt),
          done: isTransmittedCompleted && (isAccepted || isPreparing || isReadyPickup || isOutForDelivery || isDelivered || isCompleted),
          active: isTransmittedCompleted && isPending,
          icon: Clock,
          desc: !isTransmittedCompleted
            ? 'Waiting for order transmission confirmation.'
            : isPending
            ? 'Licensed pharmacist is verifying formulations and batch inventory.'
            : 'Pharmacist verified prescription details and availability.',
        },
        {
          label: 'Order Accepted by Pharmacist',
          statusBadge: isAccepted ? 'In Progress' : (isPreparing || isReadyPickup || isOutForDelivery || isDelivered || isCompleted) ? 'Completed' : 'Pending',
          timestamp: formatTimelineTimestamp(timelineData.ACCEPTED),
          done: isPreparing || isReadyPickup || isOutForDelivery || isDelivered || isCompleted,
          active: isAccepted,
          icon: ShieldCheck,
          desc: isAccepted
            ? 'Clinical verification approved. Queued for dispensing.'
            : (isPreparing || isReadyPickup || isOutForDelivery || isDelivered || isCompleted)
            ? 'Order approved and accepted for fulfillment.'
            : 'Awaiting pharmacist acceptance.',
        },
        {
          label: 'Preparing & Packaging Medicines',
          statusBadge: isPreparing ? 'In Progress' : (isReadyPickup || isOutForDelivery || isDelivered || isCompleted) ? 'Completed' : 'Pending',
          timestamp: formatTimelineTimestamp(timelineData.PREPARING),
          done: isReadyPickup || isOutForDelivery || isDelivered || isCompleted,
          active: isPreparing,
          icon: Pill,
          desc: isPreparing
            ? 'Pharmacist is compounding, labeling, and packing medications.'
            : 'Medications packed according to prescription directives.',
        },
        {
          label: 'Quality Checked & Ready',
          statusBadge: isReadyPickup ? 'In Progress' : (isOutForDelivery || isDelivered || isCompleted) ? 'Completed' : 'Pending',
          timestamp: formatTimelineTimestamp(timelineData.READY || timelineData.READY_FOR_PICKUP),
          done: isOutForDelivery || isDelivered || isCompleted,
          active: isReadyPickup,
          icon: Package,
          desc: isReadyPickup
            ? 'Sealed with tamper-evident clinical label and ready.'
            : 'Quality verification and security seal completed.',
        },
        {
          label: 'Out for Delivery / Dispatch',
          statusBadge: isOutForDelivery ? 'In Progress' : (isDelivered || isCompleted) ? 'Completed' : 'Pending',
          timestamp: formatTimelineTimestamp(timelineData.OUT_FOR_DELIVERY),
          done: isDelivered || isCompleted,
          active: isOutForDelivery,
          icon: Truck,
          desc: isOutForDelivery
            ? 'Courier has picked up your sealed package and is en route.'
            : 'Handed over for dispatch and delivery.',
        },
        {
          label: isCompleted ? 'Order Completed' : 'Order Delivered',
          statusBadge: (isCompleted || isDelivered) ? 'Completed' : 'Pending',
          timestamp: formatTimelineTimestamp(timelineData.COMPLETED || timelineData.DELIVERED),
          done: isCompleted || isDelivered,
          active: false,
          icon: CheckCircle2,
          desc: isCompleted ? 'Order fulfilled and closed.' : 'Delivered safely to patient.',
        },
      ];

  const pharmacyName = currentOrder?.pharmacy?.name || currentOrder?.pharmacyName || (initialOrder as any)?.pharmacyName || 'Registered Partner Pharmacy';
  const pharmacyCityLine = [currentOrder?.pharmacy?.address, currentOrder?.pharmacy?.city].filter(Boolean).join(', ');
  const pharmacyPhone = currentOrder?.pharmacy?.phone || null;
  const deliveryTypeLabel = currentOrder?.deliveryType || currentOrder?.deliveryMethod || 'Home Delivery';
  const isPickupOrder = deliveryTypeLabel.toLowerCase().includes('pickup') || deliveryTypeLabel.toLowerCase().includes('counter');
  const deliveryAddress =
    currentOrder?.deliveryAddress && currentOrder.deliveryAddress !== '—'
      ? currentOrder.deliveryAddress
      : isPickupOrder && pharmacyCityLine
      ? pharmacyCityLine
      : 'Not specified';

  const rawRxId = currentOrder?.prescriptionId || currentOrder?.sourcePrescriptionId || currentOrder?.prescription?.id || '';
  const hasPatientRef = Boolean(currentOrder?.patientId || currentOrder?.patient?.id);
  const currentStageLabel = DHR_STATUS_DISPLAY[rawStatus] || (isPending ? 'Awaiting Pharmacist Review' : rawStatus.replace(/_/g, ' '));
  const orderedTimeText = formatTimelineTimestamp(currentOrder?.orderedAt || currentOrder?.createdAt);
  const completedStepsCount = trackingSteps.filter((s) => s.done).length;
  const activeStepIdx = trackingSteps.findIndex((s) => s.active);
  const currentStepNumber = activeStepIdx >= 0 ? activeStepIdx + 1 : completedStepsCount;

  // Authoritative total amount calculation (strict 2-decimal INR currency format)
  const formatInr = (val: number) =>
    `₹${val.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  const rawAmt = currentOrder?.totalAmount;
  const parsedAmt = Number(rawAmt);
  let numericTotalAmount = 0;
  let formattedTotalAmount = '—';

  if (!isNaN(parsedAmt) && parsedAmt > 0) {
    numericTotalAmount = parsedAmt;
    formattedTotalAmount = formatInr(parsedAmt);
  } else if (orderItems && orderItems.length > 0) {
    const calculatedSum = orderItems.reduce((acc: number, it: any) => {
      const sub = Number(it.subtotal);
      if (!isNaN(sub) && sub > 0) return acc + sub;
      const qty = Number(it.quantity) || 1;
      const price = Number(it.unitPrice) || 0;
      return acc + qty * price;
    }, 0);
    if (calculatedSum > 0) {
      numericTotalAmount = calculatedSum;
      formattedTotalAmount = formatInr(calculatedSum);
    }
  }

  const taxAmount = Number(currentOrder?.taxAmount || 0);
  const deliveryFee = Number(currentOrder?.deliveryFee || 0);
  const isOrderPaid = currentOrder?.paymentStatus === 'PAID';
  const latestPayment = Array.isArray(currentOrder?.payments) && currentOrder.payments.length > 0 ? currentOrder.payments[0] : null;
  const canCancelOrder = Boolean(onOpenCancelModal && (isPending || isAccepted || isPreparing));

  const handleExecutePayment = async () => {
    if (!currentOrder?.id) return;
    setIsProcessingPayment(true);
    setPaymentMessage(null);
    try {
      const res = await payPharmacyOrder(currentOrder.id, {
        paymentMethod: paymentMethodChoice,
      });
      if (res && res.order) {
        setCurrentOrder(res.order);
        const isPaid = res.order.paymentStatus === 'PAID';
        setPaymentMessage({
          type: 'success',
          text: isPaid
            ? `Payment of ${formatInr(Number(res.order.totalAmount || numericTotalAmount))} successfully verified and confirmed.`
            : 'Cash at pharmacy recorded. Please settle payment at the counter upon collection.',
          txnRef: res.payment?.transactionRef || res.order.id,
        });
        window.dispatchEvent(new Event('health_workflow_updated'));
      }
    } catch (err: any) {
      setPaymentMessage({
        type: 'error',
        text: err?.message || 'Payment processing failed. Please try again.',
      });
    } finally {
      setIsProcessingPayment(false);
    }
  };

  const modalContent = (
    <AnimatePresence>
      <div className="fixed inset-0 z-[9998] bg-slate-950/75 backdrop-blur-md overflow-y-auto p-3 sm:p-6 flex items-center justify-center font-sans">
        <motion.div
          initial={{ opacity: 0, scale: 0.96, y: 15 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: 15 }}
          transition={{ type: 'spring', stiffness: 350, damping: 30 }}
          className="w-full max-w-2xl my-auto font-sans relative bg-white dark:bg-[#0b1120] border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
        >
          {/* ── EXECUTIVE HEADER ── */}
          <div className="p-5 sm:px-6 sm:py-5 border-b border-slate-200/80 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0 bg-gradient-to-r from-slate-50 via-teal-50/40 to-white dark:from-slate-900 dark:via-teal-950/20 dark:to-[#0b1120]">
            <div className="flex items-start sm:items-center gap-3.5 min-w-0">
              <div className="w-11 h-11 rounded-2xl flex items-center justify-center text-white shadow-md shadow-teal-500/20 shrink-0 bg-gradient-to-br from-[#00a896] to-teal-700">
                <Truck className="w-5 h-5" />
              </div>
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span
                    title={currentOrder?.id || undefined}
                    className="px-2 py-0.5 rounded-md text-[10px] font-black font-mono uppercase tracking-wider bg-teal-500/15 text-[#00796b] dark:text-cyan-300 border border-teal-500/25"
                  >
                    {currentOrder ? `Order ID: ${formatOrderDisplayId(currentOrder)}` : 'Order Tracking'}
                  </span>
                  {rawRxId && (
                    <span
                      title={rawRxId}
                      className="px-2 py-0.5 rounded-md text-[10px] font-bold font-mono bg-blue-500/10 text-blue-700 dark:text-blue-300 border border-blue-500/20"
                    >
                      Rx: {formatRxDisplayId(rawRxId)}
                    </span>
                  )}
                  {hasPatientRef && (
                    <span
                      title={currentOrder?.patientId || currentOrder?.patient?.id}
                      className="px-2 py-0.5 rounded-md text-[10px] font-bold font-mono bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700"
                    >
                      {formatPatientDisplayId(currentOrder)}
                    </span>
                  )}
                </div>
                <h3 className="text-base sm:text-lg font-black text-slate-900 dark:text-white leading-tight truncate">
                  Pharmacy Order Fulfillment & Tracking
                </h3>
              </div>
            </div>

            <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
              <span className={`inline-flex items-center gap-1.5 text-[10px] font-bold font-mono px-2.5 py-1 rounded-full border ${
                isRealtimeActive
                  ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25'
                  : 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/25'
              }`}>
                <span className={`w-1.5 h-1.5 rounded-full ${isRealtimeActive ? 'bg-emerald-500 animate-pulse' : 'bg-amber-500'}`} />
                <span>{isRealtimeActive ? 'Realtime Live' : 'Syncing'}</span>
              </span>

              <button
                type="button"
                onClick={() => fetchAuthoritativeOrder(true)}
                disabled={isRefreshing}
                className="p-2 rounded-xl text-slate-500 hover:text-[#00a896] hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-50"
                title="Refresh live order status"
              >
                <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin text-[#00a896]' : ''}`} />
              </button>

              <button
                type="button"
                onClick={onClose}
                className="p-2 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                title="Close tracking window"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* ── LIVE NOTIFICATION BANNER ── */}
          <AnimatePresence>
            {liveNotification && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                className="bg-emerald-600 text-white px-5 py-2.5 text-xs font-bold flex items-center gap-2 shrink-0"
              >
                <Bell className="w-4 h-4 animate-bounce shrink-0" />
                <span>{liveNotification}</span>
              </motion.div>
            )}
          </AnimatePresence>

          {/* ── SCROLLABLE BODY ── */}
          <div className="p-5 sm:p-6 overflow-y-auto space-y-5 custom-scrollbar">

            {/* EXECUTIVE FULFILLMENT & BILLING SUMMARY CARD */}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/80 shadow-xs overflow-hidden">
              {/* TOP STAGE BAR */}
              <div className={`px-4 py-2.5 border-b flex items-center justify-between gap-2 text-xs ${
                isDeclined || isCancelled
                  ? 'bg-rose-500/10 border-rose-500/20 text-rose-800 dark:text-rose-300'
                  : isCompleted || isDelivered
                  ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-800 dark:text-emerald-300'
                  : 'bg-teal-500/10 border-teal-500/20 text-teal-900 dark:text-cyan-200'
              }`}>
                <div className="flex items-center gap-2 font-black">
                  <span className={`w-2 h-2 rounded-full ${
                    isDeclined || isCancelled
                      ? 'bg-rose-500'
                      : isCompleted || isDelivered
                      ? 'bg-emerald-500'
                      : 'bg-[#00a896] animate-pulse'
                  }`} />
                  <span>{currentStageLabel}</span>
                </div>
                {orderedTimeText && (
                  <span className="text-[10px] font-mono font-semibold opacity-80 flex items-center gap-1 shrink-0">
                    <Calendar className="w-3 h-3" />
                    <span>{orderedTimeText}</span>
                  </span>
                )}
              </div>

              {/* TWO-COLUMN DETAILS & TOTAL GRID */}
              <div className="p-4 grid grid-cols-1 sm:grid-cols-12 gap-4 items-center">
                <div className="sm:col-span-7 space-y-1.5 min-w-0">
                  <span className="text-[10px] uppercase tracking-wider font-extrabold text-slate-400 font-mono block">
                    Fulfilling Partner & Mode
                  </span>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h4 className="text-base font-black text-slate-900 dark:text-white truncate">
                      {pharmacyName}
                    </h4>
                    <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                      {deliveryTypeLabel}
                    </span>
                  </div>
                  {(pharmacyCityLine || pharmacyPhone) && (
                    <div className="flex items-center gap-3 flex-wrap text-[11px] text-slate-500 dark:text-slate-400">
                      {pharmacyCityLine && (
                        <span className="flex items-center gap-1 truncate">
                          <MapPin className="w-3 h-3 text-[#00a896] shrink-0" />
                          <span className="truncate">{pharmacyCityLine}</span>
                        </span>
                      )}
                      {pharmacyPhone && (
                        <span className="flex items-center gap-1 font-mono shrink-0">
                          <Phone className="w-3 h-3 text-[#00a896]" />
                          <span>{pharmacyPhone}</span>
                        </span>
                      )}
                    </div>
                  )}
                </div>

                <div className="sm:col-span-5 sm:text-right border-t sm:border-t-0 sm:border-l border-slate-100 dark:border-slate-800 pt-3 sm:pt-0 sm:pl-4 space-y-1">
                  <span className="text-[10px] uppercase tracking-wider font-extrabold text-slate-400 font-mono block">
                    Total Order Value ({orderItems.length} {orderItems.length === 1 ? 'Item' : 'Items'})
                  </span>
                  <span className="text-2xl font-black font-mono text-slate-900 dark:text-white tracking-tight block">
                    {formattedTotalAmount}
                  </span>
                  {isOrderPaid && currentOrder?.paidAt && (
                    <span className="text-[10px] font-mono text-emerald-600 dark:text-emerald-400 block">
                      Settled {formatTimelineTimestamp(currentOrder.paidAt)}
                    </span>
                  )}
                </div>
              </div>

              {/* PAYMENT STATUS & ACTION BAR */}
              <div className="px-4 py-3 bg-slate-50/90 dark:bg-slate-800/60 border-t border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-2 flex-wrap min-w-0">
                  {isOrderPaid ? (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-extrabold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                      <span>PAID • {currentOrder?.paymentMethod ? String(currentOrder.paymentMethod).replace(/_/g, ' ') : 'Verified'}</span>
                    </span>
                  ) : isDeclined || isCancelled ? (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-extrabold bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30">
                      <AlertCircle className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                      <span>{isCancelled ? 'Order Cancelled' : 'Declined by Pharmacy'}</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-extrabold bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30">
                      <Clock className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                      <span>
                        {currentOrder?.paymentMethod === 'CASH_AT_PHARMACY'
                          ? 'Cash at Pharmacy Counter'
                          : 'Payment Pending'}
                      </span>
                    </span>
                  )}

                  {latestPayment?.transactionRef && (
                    <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                      Ref: <strong className="text-slate-700 dark:text-slate-200">{latestPayment.transactionRef}</strong>
                    </span>
                  )}
                </div>

                {!isOrderPaid && !isDeclined && !isCancelled && (
                  <button
                    type="button"
                    onClick={() => { setPaymentMessage(null); setIsPaymentModalOpen(true); }}
                    className="px-4 py-1.5 rounded-xl bg-gradient-to-r from-[#00a896] to-teal-600 hover:from-teal-600 hover:to-teal-700 text-white font-black text-xs shadow-md shadow-teal-500/20 transition-all hover:scale-[1.02] active:scale-[0.98] cursor-pointer flex items-center gap-1.5 shrink-0"
                  >
                    <CreditCard className="w-3.5 h-3.5 shrink-0" />
                    <span>Pay {formattedTotalAmount !== '—' ? formattedTotalAmount : 'Now'}</span>
                  </button>
                )}
              </div>
            </div>

            {/* MILESTONE PROGRESS BAR */}
            <div className="p-4 rounded-2xl bg-slate-50/70 dark:bg-slate-900/50 border border-slate-200/80 dark:border-slate-800 space-y-2">
              <div className="flex items-center justify-between text-xs font-mono">
                <span className="text-[10px] uppercase tracking-wider font-black text-slate-500 dark:text-slate-400">
                  Fulfillment Progress • Stage {currentStepNumber} of {trackingSteps.length}
                </span>
                <span className="text-xs text-[#00a896] dark:text-cyan-400 font-black">{progressPercent}%</span>
              </div>
              <div className="w-full h-2.5 bg-slate-200/70 dark:bg-slate-800 rounded-full overflow-hidden">
                <motion.div
                  initial={{ width: 0 }}
                  animate={{ width: `${progressPercent}%` }}
                  transition={{ duration: 0.5, ease: 'easeInOut' }}
                  className={`h-full rounded-full ${
                    isDeclined || isCancelled
                      ? 'bg-rose-500'
                      : isCompleted
                      ? 'bg-emerald-500'
                      : 'bg-gradient-to-r from-[#00a896] via-teal-400 to-emerald-400'
                  }`}
                />
              </div>
            </div>

            {/* CONNECTED CLINICAL TIMELINE STEPPER */}
            <div className="p-4 sm:p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
                <h4 className="text-[11px] font-black uppercase tracking-wider text-slate-600 dark:text-slate-300 font-mono flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-[#00a896]" />
                  <span>Realtime Fulfillment Journey</span>
                </h4>
                <span className="text-[10px] font-mono text-slate-400">
                  {completedStepsCount}/{trackingSteps.length} Completed
                </span>
              </div>

              <div className="relative pl-1">
                {trackingSteps.map((step, idx) => {
                  const Icon = step.icon;
                  const isLast = idx === trackingSteps.length - 1;
                  const isError = Boolean((step as any).isError);

                  return (
                    <div key={idx} className={`relative flex items-start gap-3.5 ${isLast ? '' : 'pb-5'}`}>
                      {/* CONTINUOUS CONNECTOR LINE */}
                      {!isLast && (
                        <span
                          aria-hidden="true"
                          className={`absolute left-4 top-8 -bottom-0 w-0.5 -translate-x-1/2 ${
                            step.done
                              ? 'bg-emerald-400/70 dark:bg-emerald-500/60'
                              : step.active
                              ? 'bg-gradient-to-b from-[#00a896] to-slate-200 dark:to-slate-800'
                              : 'bg-slate-200 dark:bg-slate-800'
                          }`}
                        />
                      )}

                      {/* STEP ICON NODE */}
                      <div
                        className={`relative z-10 w-8 h-8 rounded-full flex items-center justify-center shrink-0 border-2 transition-all ${
                          isError
                            ? 'bg-rose-600 border-rose-300 text-white shadow-sm shadow-rose-500/30'
                            : step.done
                            ? 'bg-emerald-500 border-emerald-200 dark:border-emerald-800 text-white shadow-xs'
                            : step.active
                            ? 'bg-[#00a896] border-teal-200 dark:border-teal-800 text-white shadow-md shadow-teal-500/30 ring-4 ring-teal-500/15'
                            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-400'
                        }`}
                      >
                        {step.done ? (
                          <Check className="w-4 h-4 stroke-[2.75]" />
                        ) : (
                          <Icon className="w-4 h-4" />
                        )}
                      </div>

                      {/* STEP CONTENT */}
                      <div className={`flex-1 min-w-0 rounded-xl px-3.5 py-2.5 border transition-all ${
                        isError
                          ? 'bg-rose-50/80 dark:bg-rose-950/20 border-rose-200 dark:border-rose-900/50'
                          : step.active
                          ? 'bg-teal-500/[0.08] border-teal-500/30 shadow-2xs'
                          : step.done
                          ? 'bg-slate-50/70 dark:bg-slate-800/30 border-slate-200/70 dark:border-slate-800'
                          : 'bg-transparent border-transparent opacity-65'
                      }`}>
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <h5 className={`text-xs font-black ${
                                isError
                                  ? 'text-rose-700 dark:text-rose-300'
                                  : step.active
                                  ? 'text-[#00796b] dark:text-cyan-300'
                                  : step.done
                                  ? 'text-slate-900 dark:text-white'
                                  : 'text-slate-500 dark:text-slate-400'
                              }`}>
                                {step.label}
                              </h5>
                              {step.active && !isError && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-black bg-[#00a896] text-white uppercase tracking-wider">
                                  <span className="w-1.5 h-1.5 rounded-full bg-white animate-ping" />
                                  Active
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                              {step.desc}
                            </p>
                          </div>

                          <span className={`text-[10px] font-mono font-bold shrink-0 px-2 py-0.5 rounded-md border ${
                            isError
                              ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/25'
                              : step.done
                              ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/20'
                              : step.active
                              ? 'bg-teal-500/15 text-[#00796b] dark:text-cyan-300 border-teal-500/25'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-400 border-slate-200 dark:border-slate-700'
                          }`}>
                            {step.statusBadge}
                          </span>
                        </div>

                        {step.timestamp && (step.done || step.active) && (
                          <div className="flex items-center gap-1.5 mt-1.5 text-[10px] font-mono text-slate-500 dark:text-slate-400">
                            <Clock className="w-3 h-3 text-[#00a896] shrink-0" />
                            <span>{step.timestamp}</span>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* LOGISTICS & DELIVERY DESTINATION GRID */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-1">
                <div className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider text-slate-400 font-mono">
                  <Building2 className="w-3.5 h-3.5 text-[#00a896]" />
                  <span>Dispensary Hub</span>
                </div>
                <p className="font-bold text-slate-900 dark:text-white truncate">{pharmacyName}</p>
                {pharmacyCityLine && (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{pharmacyCityLine}</p>
                )}
              </div>

              <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-1">
                <div className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider text-slate-400 font-mono">
                  <MapPin className="w-3.5 h-3.5 text-[#00a896]" />
                  <span>{isPickupOrder ? 'Collection Location' : 'Delivery Destination'}</span>
                </div>
                <p className="font-bold text-slate-900 dark:text-white line-clamp-2">{deliveryAddress}</p>
              </div>
            </div>

            {/* PRESCRIBED MEDICINES & ITEMISED BILL BREAKDOWN */}
            {orderItems && orderItems.length > 0 && (
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 overflow-hidden text-xs">
                <div className="px-4 py-3 bg-slate-50/80 dark:bg-slate-800/50 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between">
                  <span className="text-[10px] font-black font-mono uppercase tracking-wider text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                    <Pill className="w-3.5 h-3.5 text-[#00a896]" />
                    <span>Itemized Medicines & Billing ({orderItems.length})</span>
                  </span>
                  <span className="text-[10px] font-mono text-slate-400">INR (₹)</span>
                </div>

                <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {orderItems.map((item: any, i: number) => {
                    const qty = Number(item.quantity) || 1;
                    const price = Number(item.unitPrice) || 0;
                    const sub = Number(item.subtotal) || qty * price;

                    return (
                      <div key={i} className="px-4 py-3 flex justify-between items-center gap-3">
                        <div className="min-w-0 space-y-0.5">
                          <strong className="text-slate-900 dark:text-white font-bold block truncate">
                            {item.medicineName || item.name}
                          </strong>
                          <p className="text-[11px] text-slate-500 font-mono">
                            Qty: <strong className="text-slate-700 dark:text-slate-300">{qty}</strong>
                            {item.dosage ? ` • ${item.dosage}` : ''}
                            {price > 0 ? ` • ${formatInr(price)} / unit` : ''}
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <span className="font-mono font-black text-slate-900 dark:text-white text-xs">
                            {sub > 0 ? formatInr(sub) : '—'}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* BILL SUMMARY */}
                <div className="px-4 py-3 bg-slate-50/70 dark:bg-slate-800/40 border-t border-slate-200/80 dark:border-slate-800 space-y-1.5 text-[11px]">
                  <div className="flex justify-between text-slate-600 dark:text-slate-400">
                    <span>Medicines Subtotal</span>
                    <span className="font-mono font-bold text-slate-900 dark:text-white">{formattedTotalAmount}</span>
                  </div>
                  {(taxAmount > 0 || deliveryFee > 0) ? (
                    <div className="flex justify-between text-slate-600 dark:text-slate-400">
                      <span>Tax & Delivery Charges</span>
                      <span className="font-mono font-bold text-slate-900 dark:text-white">
                        {formatInr(taxAmount + deliveryFee)}
                      </span>
                    </div>
                  ) : (
                    <div className="flex justify-between text-slate-600 dark:text-slate-400">
                      <span>Tax & Handling</span>
                      <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">₹0.00</span>
                    </div>
                  )}
                  <div className="flex justify-between pt-2 border-t border-dashed border-slate-200 dark:border-slate-700 font-black text-xs text-slate-900 dark:text-white">
                    <span>Total Payable</span>
                    <span className="font-mono text-[#00796b] dark:text-cyan-300 text-sm">{formattedTotalAmount}</span>
                  </div>
                </div>
              </div>
            )}

          </div>

          {/* ── FOOTER ── */}
          <div className="px-5 py-3.5 sm:px-6 border-t border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0 bg-white dark:bg-[#0b1120]">
            <span className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5 truncate">
              <Shield className="w-3.5 h-3.5 text-[#00a896] shrink-0" />
              <span className="truncate">Encrypted Real-Time Order Sync Active</span>
            </span>

            <div className="flex items-center gap-2 shrink-0">
              {canCancelOrder && (
                <button
                  type="button"
                  onClick={() => onOpenCancelModal?.(currentOrder)}
                  className="px-3.5 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/30 dark:hover:bg-rose-950/50 text-rose-700 dark:text-rose-300 font-bold text-xs border border-rose-200 dark:border-rose-800/60 transition-colors cursor-pointer"
                >
                  Cancel Order
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="px-5 py-2 rounded-xl bg-[#00a896] hover:bg-[#00897b] text-white font-extrabold text-xs transition-all shadow-sm cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </motion.div>
      </div>

      {/* ── REALTIME BILLING & PAYMENT MODAL ── */}
      {isPaymentModalOpen && (
        <div className="fixed inset-0 z-[9999] bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-4">
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 10 }}
            className="w-full max-w-md bg-white dark:bg-[#0b1120] border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl overflow-hidden p-6 space-y-5"
          >
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center font-bold">
                  <CreditCard className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="text-sm font-black text-slate-900 dark:text-white">Pharmacy Bill Payment</h4>
                  <span className="text-[10px] font-mono text-slate-500" title={currentOrder?.id || undefined}>
                    Order ID: {formatOrderDisplayId(currentOrder)}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsPaymentModalOpen(false)}
                className="p-1.5 rounded-full text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* PAYMENT SUCCESS / ERROR STATE */}
            {paymentMessage && (
              <div
                className={`p-4 rounded-2xl border text-xs space-y-2 ${
                  paymentMessage.type === 'success'
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-800 dark:text-emerald-200'
                    : 'bg-rose-500/10 border-rose-500/30 text-rose-800 dark:text-rose-200'
                }`}
              >
                <div className="flex items-center gap-2 font-black text-sm">
                  {paymentMessage.type === 'success' ? (
                    <CheckCircle2 className="w-5 h-5 text-emerald-500 shrink-0" />
                  ) : (
                    <AlertCircle className="w-5 h-5 text-rose-500 shrink-0" />
                  )}
                  <span>{paymentMessage.type === 'success' ? 'Payment Confirmed' : 'Payment Failed'}</span>
                </div>
                <p className="font-medium text-[11px] leading-relaxed">{paymentMessage.text}</p>
                {paymentMessage.txnRef && (
                  <div className="pt-1 font-mono text-[10px] text-slate-500 dark:text-slate-400">
                    Ref ID: <strong className="text-slate-800 dark:text-slate-200">{paymentMessage.txnRef}</strong>
                  </div>
                )}
                {paymentMessage.type === 'success' && (
                  <button
                    type="button"
                    onClick={() => setIsPaymentModalOpen(false)}
                    className="w-full mt-2 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs transition-colors cursor-pointer shadow-sm"
                  >
                    Done & View Updated Order
                  </button>
                )}
              </div>
            )}

            {!paymentMessage?.type && (
              <>
                {/* BILL AMOUNT SUMMARY CARD */}
                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-800 flex items-center justify-between">
                  <div className="space-y-0.5">
                    <span className="text-[10px] uppercase font-bold text-slate-400 font-mono">Payable Bill Amount</span>
                    <p className="text-xs text-slate-500 font-medium">{pharmacyName}</p>
                  </div>
                  <span className="text-xl font-black text-emerald-600 dark:text-emerald-400 font-mono">
                    {formattedTotalAmount}
                  </span>
                </div>

                {/* PAYMENT METHOD SELECTION */}
                <div className="space-y-2.5">
                  <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 font-mono block">
                    Select Payment Method
                  </span>

                  {[
                    {
                      id: 'ONLINE_UPI',
                      label: 'Instant UPI / QR Code',
                      desc: 'Google Pay, PhonePe, Paytm, BHIM UPI',
                      icon: QrCode,
                    },
                    {
                      id: 'CARD',
                      label: 'Debit / Credit Card',
                      desc: 'Visa, Mastercard, RuPay Cards',
                      icon: CreditCard,
                    },
                    {
                      id: 'NET_BANKING',
                      label: 'Net Banking',
                      desc: 'Major Supported Banks',
                      icon: Building2,
                    },
                    {
                      id: 'CASH_AT_PHARMACY',
                      label: 'Pay Cash at Pharmacy Counter',
                      desc: 'Pay cash to pharmacist when collecting medicines',
                      icon: Wallet,
                    },
                  ].map((m) => {
                    const isSelected = paymentMethodChoice === m.id;
                    const Icon = m.icon;
                    return (
                      <div
                        key={m.id}
                        onClick={() => setPaymentMethodChoice(m.id as any)}
                        className={`p-3 rounded-2xl border transition-all cursor-pointer flex items-center justify-between ${
                          isSelected
                            ? 'bg-teal-500/10 border-teal-500 ring-1 ring-teal-500/30'
                            : 'bg-white dark:bg-slate-800/40 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <div className={`p-2 rounded-xl ${isSelected ? 'bg-[#00a896] text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-500'}`}>
                            <Icon className="w-4 h-4" />
                          </div>
                          <div>
                            <h5 className="text-xs font-black text-slate-900 dark:text-white">{m.label}</h5>
                            <p className="text-[10px] text-slate-500">{m.desc}</p>
                          </div>
                        </div>
                        <div className={`w-4 h-4 rounded-full border flex items-center justify-center ${isSelected ? 'border-teal-500 bg-teal-500' : 'border-slate-300 dark:border-slate-600'}`}>
                          {isSelected && <span className="w-1.5 h-1.5 rounded-full bg-white" />}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* SECURITY NOTICE */}
                <div className="flex items-center gap-2 text-[10px] text-slate-500 dark:text-slate-400 font-mono pt-1">
                  <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
                  <span>Encrypted Order Payment • Direct Pharmacy Reconciliation</span>
                </div>

                {/* PAY BUTTON */}
                <button
                  type="button"
                  disabled={isProcessingPayment}
                  onClick={handleExecutePayment}
                  className="w-full py-3 rounded-2xl bg-gradient-to-r from-[#00a896] to-teal-600 hover:from-teal-600 hover:to-teal-700 text-white font-black text-xs shadow-lg shadow-teal-500/20 transition-all cursor-pointer flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {isProcessingPayment ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      <span>Verifying & Processing Payment...</span>
                    </>
                  ) : paymentMethodChoice === 'CASH_AT_PHARMACY' ? (
                    <>
                      <Wallet className="w-4 h-4" />
                      <span>Confirm Cash at Counter Option</span>
                    </>
                  ) : (
                    <>
                      <CreditCard className="w-4 h-4" />
                      <span>Pay {formattedTotalAmount !== '—' ? formattedTotalAmount : ''} Now</span>
                    </>
                  )}
                </button>
              </>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
};
