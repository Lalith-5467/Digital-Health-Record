import React, { useState, useEffect } from 'react';
import {
  X,
  FileText,
  User,
  Building2,
  Pill,
  CheckCircle2,
  Clock,
  ShieldCheck,
  Check,
  Ban,
  Wallet
} from 'lucide-react';
import { prescriptionApi, type PrescriptionEntity } from '../../services/dhrApis';
import { formatOrderDisplayId, formatPatientDisplayId, formatRxDisplayId } from '../../utils/orderFormat';

interface PharmacistPrescriptionModalProps {
  isOpen: boolean;
  order: any | null;
  onClose: () => void;
  onAccept: (orderId: string) => void;
  onOpenDecline: (order: any) => void;
  onConfirmCashPayment?: (orderId: string) => void;
}

export const PharmacistPrescriptionModal: React.FC<PharmacistPrescriptionModalProps> = ({
  isOpen,
  order,
  onClose,
  onAccept,
  onOpenDecline,
  onConfirmCashPayment,
}) => {
  const [matchedPrescription, setMatchedPrescription] = useState<PrescriptionEntity | null>(null);

  useEffect(() => {
    if (!isOpen || !order) {
      setMatchedPrescription(null);
      return;
    }

    let isMounted = true;
    const rxId = order.prescriptionId || order.sourcePrescriptionId || order.prescription?.id;

    const loadPrescription = async () => {
      try {
        if (rxId) {
          const res = await prescriptionApi.getPrescriptionById(rxId);
          if (isMounted && res?.data) {
            setMatchedPrescription(res.data);
            return;
          }
        }
        if (order.patientId) {
          const listRes = await prescriptionApi.getPrescriptions(order.patientId);
          if (isMounted && Array.isArray(listRes?.data)) {
            const found =
              listRes.data.find((p) => p.id === rxId) ||
              listRes.data[0] ||
              null;
            setMatchedPrescription(found);
          }
        }
      } catch (err) {
        console.warn('Failed to fetch prescription details from MySQL:', err);
        if (isMounted) setMatchedPrescription(null);
      }
    };

    loadPrescription();
    return () => {
      isMounted = false;
    };
  }, [isOpen, order]);

  if (!isOpen || !order) return null;

  const rawRxId = order.prescriptionId || order.prescription?.id || order.sourcePrescriptionId || '';
  const patientName =
    (order as any).patient?.fullName ||
    order.patientName ||
    'Patient information unavailable';
  const doctorName =
    order.doctorName ||
    order.prescription?.doctor?.fullName ||
    matchedPrescription?.doctor?.fullName ||
    (rawRxId ? 'Verified Clinical Prescription' : 'Direct Pharmacy Order');
  const clinicName =
    order.clinicName ||
    order.prescription?.clinicName ||
    order.prescription?.doctor?.hospital ||
    matchedPrescription?.doctor?.hospital ||
    '';
  const rxDate =
    order.date ||
    (matchedPrescription?.issuedAt
      ? new Date(matchedPrescription.issuedAt).toLocaleDateString('en-GB', {
          day: '2-digit',
          month: 'short',
          year: 'numeric',
        })
      : order.orderedAt
      ? new Date(order.orderedAt).toLocaleDateString('en-GB', {
          day: '2-digit',
          month: 'short',
          year: 'numeric',
        })
      : '—');

  const isPending =
    (order.status as string) === 'Pending Pharmacist Verification' ||
    (order.status as string) === 'PENDING';

  const orderItems = Array.isArray(order.items) ? order.items : [];

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-200 font-sans">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl max-w-2xl w-full max-h-[90vh] flex flex-col justify-between shadow-2xl relative text-slate-900 dark:text-white overflow-hidden">
        {/* MODAL HEADER */}
        <div className="p-6 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between shrink-0 bg-slate-50/50 dark:bg-slate-900/50">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-teal-500/10 border border-teal-500/20 text-[#00a896] dark:text-cyan-400 flex items-center justify-center">
              <FileText className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                  Prescription Verification
                </h3>
                <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold font-mono border ${
                  order.status === 'Pending Pharmacist Verification' || order.status === 'PENDING'
                    ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30'
                    : order.status === 'Processing' || order.status === 'PREPARING'
                    ? 'bg-blue-500/15 text-blue-700 dark:text-cyan-300 border-blue-500/30'
                    : order.status === 'Declined by Pharmacist' || order.status === 'DECLINED'
                    ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30'
                    : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                }`}>
                  {order.status}
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 font-mono" title={order.id}>
                Order ID: {formatOrderDisplayId(order)} {rawRxId ? `• Rx: ${formatRxDisplayId(rawRxId)}` : ''}
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-2 rounded-xl text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* MODAL BODY (SCROLLABLE) */}
        <div className="p-6 space-y-6 overflow-y-auto flex-1 text-xs">
          {/* CLINICAL SUMMARY CARDS */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {/* PATIENT CARD */}
            <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-1.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 font-mono flex items-center gap-1.5">
                <User className="w-3.5 h-3.5 text-[#00a896]" />
                <span>Patient Information</span>
              </span>
              <div className="text-xs font-extrabold text-slate-900 dark:text-white">{patientName}</div>
              {(order.patientId || (order as any).patient?.id) && (
                <div
                  title={order.patientId || (order as any).patient?.id}
                  className="text-[10px] font-mono font-bold text-slate-500 dark:text-slate-400"
                >
                  Patient ID: {formatPatientDisplayId(order)}
                </div>
              )}
              {((order as any).patient?.gender || (order as any).patient?.bloodGroup) && (
                <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                  {[(order as any).patient?.gender, (order as any).patient?.bloodGroup ? `Blood Group: ${(order as any).patient.bloodGroup}` : null].filter(Boolean).join(' • ')}
                </div>
              )}
            </div>

            {/* DOCTOR CARD */}
            <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-1.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 font-mono flex items-center gap-1.5">
                <Building2 className="w-3.5 h-3.5 text-blue-500" />
                <span>Prescribing Physician</span>
              </span>
              <div className="text-xs font-extrabold text-slate-900 dark:text-white">{doctorName}</div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                {clinicName ? `${clinicName} • ` : ''}Date: <span className="font-mono font-semibold">{rxDate}</span>
              </div>
            </div>
          </div>

          {/* ITEMISED PRESCRIBED MEDICINES TABLE */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-extrabold text-slate-900 dark:text-white uppercase tracking-wider font-mono flex items-center gap-1.5">
                <Pill className="w-4 h-4 text-[#00a896]" />
                <span>Prescribed Medications ({orderItems.length})</span>
              </h4>
              <span className="text-[11px] font-mono font-bold text-slate-500 dark:text-slate-400">
                Total Units: {orderItems.reduce((acc: number, i: any) => acc + (Number(i.quantity) || 0), 0)}
              </span>
            </div>

            <div className="border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-xs">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 font-extrabold border-b border-slate-200 dark:border-slate-700">
                    <th className="p-3 font-mono text-[11px]">#</th>
                    <th className="p-3">Medicine & Strength</th>
                    <th className="p-3">Quantity</th>
                    <th className="p-3">Frequency / Instructions</th>
                    <th className="p-3 text-right">Unit Price</th>
                    <th className="p-3 text-right">Subtotal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {orderItems.map((item: any, idx: number) => {
                    const itemName = String(item.medicineName || item.name || '');
                    const matchedMed = matchedPrescription?.items?.find(
                      (m) =>
                        m.medicineName.toLowerCase().includes(itemName.toLowerCase()) ||
                        itemName.toLowerCase().includes(m.medicineName.toLowerCase())
                    );
                    const qty = Number(item.quantity) || 1;
                    const price = Number(item.unitPrice) || 0;
                    const subtotal = Number(item.subtotal) || qty * price;
                    const durationText = matchedMed?.durationDays ? `${matchedMed.durationDays} days` : item.duration || 'As prescribed';

                    return (
                      <tr key={idx} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40 transition-colors">
                        <td className="p-3 font-mono font-bold text-slate-500 dark:text-slate-400">{idx + 1}</td>
                        <td className="p-3">
                          <div className="font-extrabold text-slate-900 dark:text-white">{itemName}</div>
                          <div className="text-[11px] font-mono text-teal-600 dark:text-cyan-400 font-bold">
                            {item.dosage || matchedMed?.dosage || '—'}
                          </div>
                        </td>
                        <td className="p-3 font-mono font-extrabold text-slate-900 dark:text-white">
                          {qty} units
                        </td>
                        <td className="p-3 text-slate-600 dark:text-slate-300 text-[11px]">
                          <div>{matchedMed?.frequency || item.frequency || 'As directed'} ({durationText})</div>
                          <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400">
                            {matchedMed?.foodInstruction || item.foodInstruction || 'After Food'} • {matchedMed?.instructions || item.instructions || 'Take as directed'}
                          </span>
                        </td>
                        <td className="p-3 text-right font-mono font-bold text-slate-700 dark:text-slate-300">
                          ₹{price.toFixed(2)}
                        </td>
                        <td className="p-3 text-right font-mono font-black text-slate-900 dark:text-white">
                          ₹{subtotal.toFixed(2)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>

              {/* TABLE BILL SUMMARY FOOTER */}
              <div className="p-4 bg-slate-50 dark:bg-slate-800/80 border-t border-slate-200 dark:border-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-2">
                  <span className="text-slate-500 font-medium">Payment Status:</span>
                  {order.paymentStatus === 'PAID' ? (
                    <span className="px-2.5 py-0.5 rounded-full font-mono font-black bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                      <span>PAID ({order.paymentMethod || 'Online'})</span>
                    </span>
                  ) : (
                    <span className="px-2.5 py-0.5 rounded-full font-mono font-black bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5 text-amber-500" />
                      <span>PENDING PAYMENT</span>
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-4 text-right">
                  <div>
                    <span className="text-[10px] text-slate-400 block font-mono">Calculated Total</span>
                    <span className="text-base font-black text-emerald-600 dark:text-emerald-400 font-mono">
                      ₹{Number(order.totalAmount || 0).toFixed(2)}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* DOCTOR NOTES */}
          {(matchedPrescription?.notes || matchedPrescription?.diagnosis || order.prescription?.diagnosis) && (
            <div className="p-4 rounded-2xl bg-teal-500/10 border border-teal-500/20 space-y-1.5 text-xs">
              <div className="font-extrabold text-teal-800 dark:text-teal-300 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-[#00a896]" />
                <span>Physician Consultation Notes</span>
              </div>
              {(matchedPrescription?.diagnosis || order.prescription?.diagnosis) && (
                <p className="text-slate-800 dark:text-slate-200 font-semibold">
                  Diagnosis: {matchedPrescription?.diagnosis || order.prescription?.diagnosis}
                </p>
              )}
              {matchedPrescription?.notes && (
                <p className="text-slate-700 dark:text-slate-300 italic">
                  "{matchedPrescription.notes}"
                </p>
              )}
            </div>
          )}

          {/* IF DECLINED, DISPLAY STORED DECLINE REASON & NOTES */}
          {(order.status === 'Declined by Pharmacist' || order.status === 'DECLINED') && (
            <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 space-y-1.5 text-xs">
              <div className="font-extrabold text-rose-700 dark:text-rose-300 flex items-center gap-1.5">
                <Ban className="w-4 h-4 text-rose-500" />
                <span>Order Declined by Pharmacist</span>
              </div>
              <p className="text-slate-800 dark:text-slate-200">
                <strong>Reason:</strong> {order.declineReason || 'Medicine unavailable'}
              </p>
              {order.pharmacistNotes && (
                <p className="text-slate-600 dark:text-slate-400">
                  <strong>Notes:</strong> {order.pharmacistNotes}
                </p>
              )}
            </div>
          )}
        </div>

        {/* MODAL FOOTER ACTIONS */}
        <div className="p-4 sm:p-6 border-t border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/50 flex flex-col sm:flex-row items-center justify-between gap-3 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-bold text-xs cursor-pointer border border-slate-200 dark:border-slate-700 transition-colors"
          >
            Close
          </button>

          <div className="flex items-center gap-2.5 w-full sm:w-auto flex-wrap justify-end">
            {order.paymentStatus !== 'PAID' && order.status !== 'Declined by Pharmacist' && order.status !== 'DECLINED' && onConfirmCashPayment && (
              <button
                type="button"
                onClick={() => {
                  onConfirmCashPayment(order.id);
                  onClose();
                }}
                className="px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-black text-xs shadow-md cursor-pointer transition-all flex items-center justify-center gap-1.5"
              >
                <Wallet className="w-4 h-4" />
                <span>Confirm Cash Payment (₹{Number(order.totalAmount || 0).toFixed(2)})</span>
              </button>
            )}

            {isPending && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenDecline(order);
                  }}
                  className="flex-1 sm:flex-none px-5 py-2.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-700 dark:text-rose-300 border border-rose-500/30 font-extrabold text-xs cursor-pointer transition-all flex items-center justify-center gap-1.5"
                >
                  <Ban className="w-3.5 h-3.5" />
                  <span>Decline Order</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onAccept(order.id);
                    onClose();
                  }}
                  className="flex-1 sm:flex-none px-6 py-2.5 rounded-xl bg-[#00a896] hover:bg-[#00897b] text-white font-extrabold text-xs shadow-md cursor-pointer transition-all flex items-center justify-center gap-1.5"
                >
                  <Check className="w-4 h-4" />
                  <span>Accept & Verify Order</span>
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
