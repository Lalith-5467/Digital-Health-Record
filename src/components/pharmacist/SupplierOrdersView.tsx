import React, { useState, useMemo } from 'react';
import {
  Truck,
  Package,
  Clock,
  CheckCircle2,
  Plus,
  Search,
  IndianRupee,
  Building2,
  X,
  Trash2,
  ChevronDown,
  ChevronUp,
  Loader2,
} from 'lucide-react';
import { showGlobalToast } from '../common/GlobalToastManager';

interface POItemDraft {
  medicineName: string;
  batchNumber: string;
  quantity: number;
  unitCost: number;
}

const STATUS_BADGE_MAP: Record<string, string> = {
  Pending: 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/25',
  Approved: 'bg-blue-500/10 text-blue-700 dark:text-blue-400 border-blue-500/25',
  'In Transit': 'bg-indigo-500/10 text-indigo-700 dark:text-indigo-400 border-indigo-500/25',
  Received: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/25',
  Cancelled: 'bg-rose-500/10 text-rose-700 dark:text-rose-400 border-rose-500/25',
};

const STATUS_FILTERS = ['All', 'Pending', 'Approved', 'In Transit', 'Received', 'Cancelled'] as const;

export const SupplierOrdersView: React.FC = () => {
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('All');
  const [supplierOrders, setSupplierOrders] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  // Create PO Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [supplierName, setSupplierName] = useState('');
  const [supplierLicense, setSupplierLicense] = useState('');
  const [expectedDate, setExpectedDate] = useState('');
  const [notes, setNotes] = useState('');
  const [items, setItems] = useState<POItemDraft[]>([
    { medicineName: '', batchNumber: '', quantity: 50, unitCost: 25 },
  ]);

  const loadOrders = async () => {
    setLoading(true);
    try {
      const { pharmacyOpsApi } = await import('../../services/dhrApis');
      const res = await pharmacyOpsApi.getSupplierOrders();
      if (res?.data && Array.isArray(res.data)) {
        setSupplierOrders(
          res.data.map((po: any) => ({
            id: po.id,
            poNumber: po.poNumber,
            supplier: po.supplierName,
            supplierLicense: po.supplierLicense || null,
            items: Array.isArray(po.items) ? po.items : [],
            itemCount: Array.isArray(po.items)
              ? po.items.reduce((s: number, it: any) => s + Number(it.quantity || 0), 0)
              : 0,
            orderDate: new Date(po.createdAt).toLocaleDateString('en-GB', {
              day: '2-digit',
              month: 'short',
              year: 'numeric',
            }),
            expectedDate: po.expectedDate
              ? new Date(po.expectedDate).toLocaleDateString('en-GB', {
                  day: '2-digit',
                  month: 'short',
                  year: 'numeric',
                })
              : '—',
            totalAmount: Number(po.totalAmount || 0),
            status: po.status || 'Pending',
            category: po.notes || 'Pharmaceutical Supply',
          }))
        );
      } else {
        setSupplierOrders([]);
      }
    } catch {
      setSupplierOrders([]);
    } finally {
      setLoading(false);
    }
  };

  React.useEffect(() => {
    loadOrders();
  }, []);

  const resetModal = () => {
    setSupplierName('');
    setSupplierLicense('');
    setExpectedDate('');
    setNotes('');
    setItems([{ medicineName: '', batchNumber: '', quantity: 50, unitCost: 25 }]);
  };

  const handleAddItemRow = () => {
    setItems((prev) => [...prev, { medicineName: '', batchNumber: '', quantity: 25, unitCost: 20 }]);
  };

  const handleRemoveItemRow = (index: number) => {
    setItems((prev) => (prev.length > 1 ? prev.filter((_, i) => i !== index) : prev));
  };

  const handleItemChange = (index: number, field: keyof POItemDraft, value: string | number) => {
    setItems((prev) =>
      prev.map((item, i) => (i === index ? { ...item, [field]: value } : item))
    );
  };

  const draftTotal = useMemo(
    () => items.reduce((sum, it) => sum + Number(it.quantity || 0) * Number(it.unitCost || 0), 0),
    [items]
  );

  const handleCreatePO = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supplierName.trim()) {
      showGlobalToast('Please enter the authorized supplier or distributor name.', 'error', 'Missing Supplier');
      return;
    }
    const validItems = items.filter((it) => it.medicineName.trim() && Number(it.quantity) > 0);
    if (validItems.length === 0) {
      showGlobalToast('Add at least one medicine with a valid quantity.', 'error', 'Missing Items');
      return;
    }

    setSubmitting(true);
    try {
      const { pharmacyOpsApi } = await import('../../services/dhrApis');
      await pharmacyOpsApi.createSupplierOrder({
        supplierName: supplierName.trim(),
        supplierLicense: supplierLicense.trim() || undefined,
        expectedDate: expectedDate || undefined,
        notes: notes.trim() || undefined,
        items: validItems.map((it) => ({
          medicineName: it.medicineName.trim(),
          batchNumber: it.batchNumber.trim() || undefined,
          quantity: Number(it.quantity),
          unitCost: Number(it.unitCost || 0),
        })),
      });
      showGlobalToast('Purchase order generated and recorded.', 'success', 'PO Created');
      setIsModalOpen(false);
      resetModal();
      await loadOrders();
    } catch (err: any) {
      showGlobalToast(err?.message || 'Failed to create purchase order.', 'error', 'Error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdateStatus = async (poId: string, nextStatus: string) => {
    setUpdatingId(poId);
    try {
      const { pharmacyOpsApi } = await import('../../services/dhrApis');
      await pharmacyOpsApi.updateSupplierOrderStatus(poId, nextStatus);
      showGlobalToast(
        nextStatus === 'Received'
          ? 'PO marked as Received and stock automatically added to inventory.'
          : `PO status updated to ${nextStatus}.`,
        'success',
        'Status Updated'
      );
      await loadOrders();
    } catch (err: any) {
      showGlobalToast(err?.message || 'Failed to update PO status.', 'error', 'Error');
    } finally {
      setUpdatingId(null);
    }
  };

  const filteredOrders = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return supplierOrders.filter((po) => {
      const matchesStatus = statusFilter === 'All' || po.status === statusFilter;
      const matchesQuery =
        !q ||
        po.poNumber.toLowerCase().includes(q) ||
        po.supplier.toLowerCase().includes(q) ||
        po.items.some((it: any) => String(it.medicineName || '').toLowerCase().includes(q));
      return matchesStatus && matchesQuery;
    });
  }, [supplierOrders, searchTerm, statusFilter]);

  const pendingCount = supplierOrders.filter((p) => p.status !== 'Received' && p.status !== 'Cancelled').length;
  const receivedCount = supplierOrders.filter((p) => p.status === 'Received').length;
  const totalInward = supplierOrders.reduce((s, p) => s + Number(p.totalAmount || 0), 0);

  return (
    <div className="space-y-6 pb-16 font-sans select-none max-w-7xl mx-auto">
      {/* LIGHT HEADER BANNER */}
      <div className="p-6 sm:p-8 rounded-3xl bg-gradient-to-br from-white via-teal-50/50 to-emerald-50/40 dark:from-slate-900 dark:via-teal-950/60 dark:to-slate-900 border border-teal-200/70 dark:border-slate-800 shadow-xs relative overflow-hidden flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="space-y-2 relative z-10">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-teal-500/10 text-[#00a896] dark:text-cyan-300 text-[11px] font-black uppercase tracking-wider border border-teal-500/20 font-mono">
            <Truck className="w-3.5 h-3.5" /> Wholesaler Supply Chain & Batch Inward
          </div>
          <h2 className="text-2xl sm:text-3xl font-black tracking-tight text-slate-900 dark:text-white">
            Purchase Orders & Inventory Restock
          </h2>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 font-medium max-w-2xl">
            Track authorized pharmaceutical distributors, generate purchase indents, and auto-restock inventory upon receipt.
          </p>
        </div>

        <div className="flex items-center gap-3 relative z-10 shrink-0">
          <button
            type="button"
            onClick={() => setIsModalOpen(true)}
            className="px-5 py-3 rounded-2xl bg-gradient-to-r from-[#00a896] to-teal-600 hover:from-teal-600 hover:to-teal-700 text-white font-black text-xs shadow-md shadow-teal-500/20 flex items-center gap-2 cursor-pointer transition-all hover:scale-[1.02]"
          >
            <Plus className="w-4 h-4" />
            <span>Generate New Purchase Order</span>
          </button>
        </div>
      </div>

      {/* STATS OVERVIEW */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
        {[
          { label: 'Active POs', value: `${pendingCount} Pending`, icon: Clock, color: 'text-amber-500', bg: 'bg-amber-500/10' },
          { label: 'Total Orders', value: `${supplierOrders.length} Recorded`, icon: Building2, color: 'text-blue-500', bg: 'bg-blue-500/10' },
          { label: 'Inward Total', value: `₹${totalInward.toLocaleString('en-IN')}`, icon: IndianRupee, color: 'text-emerald-500', bg: 'bg-emerald-500/10' },
          { label: 'Restocked', value: `${receivedCount} Received`, icon: CheckCircle2, color: 'text-teal-500', bg: 'bg-teal-500/10' },
        ].map((s, i) => (
          <div key={i} className="p-5 rounded-2xl bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 shadow-xs flex items-center justify-between">
            <div>
              <p className="text-[10px] font-black uppercase text-slate-400">{s.label}</p>
              <p className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white mt-0.5">{s.value}</p>
            </div>
            <div className={`w-10 h-10 rounded-xl ${s.bg} ${s.color} flex items-center justify-center`}>
              <s.icon className="w-5 h-5" />
            </div>
          </div>
        ))}
      </div>

      {/* SEARCH & STATUS FILTERS */}
      <div className="p-4 rounded-2xl bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="relative w-full lg:w-80">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search PO number, supplier, or medicine..."
            className="w-full h-10 pl-10 pr-4 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-[#00a896]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {STATUS_FILTERS.map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => setStatusFilter(status)}
              className={`px-3 py-1.5 rounded-full text-[11px] font-extrabold transition-all cursor-pointer border ${
                statusFilter === status
                  ? 'bg-[#00a896] text-white border-[#00a896] shadow-2xs'
                  : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-teal-400/50'
              }`}
            >
              {status}
            </button>
          ))}
        </div>
      </div>

      {/* PO LIST TABLE */}
      <div className="bg-white dark:bg-slate-900/90 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
        <div className="p-5 sm:p-6 border-b border-slate-100 dark:border-slate-800 flex justify-between items-center bg-slate-50/70 dark:bg-slate-800/50">
          <h3 className="text-sm font-black uppercase tracking-wider text-slate-900 dark:text-white flex items-center gap-2">
            <Package className="w-4 h-4 text-teal-600 dark:text-cyan-400" />
            Wholesale Inward Orders Stream
          </h3>
          <span className="text-xs text-slate-400 font-mono">
            {filteredOrders.length} {filteredOrders.length === 1 ? 'Record' : 'Records'} Active
          </span>
        </div>

        {loading ? (
          <div className="p-12 flex flex-col items-center justify-center gap-2 text-slate-400">
            <Loader2 className="w-6 h-6 animate-spin text-[#00a896]" />
            <p className="text-xs font-bold">Loading purchase orders...</p>
          </div>
        ) : filteredOrders.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-teal-500/10 text-[#00a896] flex items-center justify-center mx-auto">
              <Package className="w-6 h-6" />
            </div>
            <p className="text-sm font-black text-slate-800 dark:text-white">
              {supplierOrders.length === 0 ? 'No Purchase Orders Yet' : 'No Matching Purchase Orders'}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
              {supplierOrders.length === 0
                ? 'Generate your first purchase order to track distributor deliveries and auto-restock your dispensary inventory.'
                : 'Try adjusting your search term or status filter.'}
            </p>
            {supplierOrders.length === 0 && (
              <button
                type="button"
                onClick={() => setIsModalOpen(true)}
                className="mt-2 inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#00a896] text-white text-xs font-black hover:bg-teal-600 transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Create First Purchase Order
              </button>
            )}
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800/60">
            {filteredOrders.map((po) => {
              const isExpanded = expandedId === po.id;
              const isUpdating = updatingId === po.id;
              const badgeCls = STATUS_BADGE_MAP[po.status] || STATUS_BADGE_MAP.Pending;

              return (
                <div key={po.id} className="p-5 hover:bg-slate-50/60 dark:hover:bg-slate-800/30 transition-colors">
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <span className="font-mono font-black text-xs text-teal-600 dark:text-cyan-400 bg-teal-500/10 px-2.5 py-0.5 rounded-md border border-teal-500/20">
                          {po.poNumber}
                        </span>
                        <h4 className="text-sm font-black text-slate-900 dark:text-white">{po.supplier}</h4>
                        {po.supplierLicense && (
                          <span className="text-[10px] font-mono text-slate-400">Lic: {po.supplierLicense}</span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">
                        {po.itemCount} Units ({po.items.length} {po.items.length === 1 ? 'SKU' : 'SKUs'}) • {po.category} • Placed on {po.orderDate} (ETA: {po.expectedDate})
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center justify-between lg:justify-end gap-3">
                      <div className="text-right mr-2">
                        <p className="text-sm font-black text-slate-900 dark:text-white">
                          ₹{po.totalAmount.toLocaleString('en-IN')}
                        </p>
                        <p className="text-[10px] text-slate-400 font-bold uppercase">Invoice Total</p>
                      </div>

                      <span className={`text-[10px] font-mono font-bold px-3 py-1 rounded-full border ${badgeCls}`}>
                        {po.status}
                      </span>

                      <div className="flex items-center gap-1.5">
                        {po.status === 'Pending' && (
                          <>
                            <button
                              type="button"
                              disabled={isUpdating}
                              onClick={() => handleUpdateStatus(po.id, 'Approved')}
                              className="px-3 py-1.5 rounded-lg bg-blue-500/10 hover:bg-blue-500/20 text-blue-700 dark:text-blue-300 text-[11px] font-black cursor-pointer transition-colors disabled:opacity-50"
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              disabled={isUpdating}
                              onClick={() => handleUpdateStatus(po.id, 'Cancelled')}
                              className="px-3 py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 text-[11px] font-bold cursor-pointer transition-colors disabled:opacity-50"
                            >
                              Cancel
                            </button>
                          </>
                        )}
                        {po.status === 'Approved' && (
                          <button
                            type="button"
                            disabled={isUpdating}
                            onClick={() => handleUpdateStatus(po.id, 'In Transit')}
                            className="px-3 py-1.5 rounded-lg bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 text-[11px] font-black cursor-pointer transition-colors disabled:opacity-50"
                          >
                            Mark In Transit
                          </button>
                        )}
                        {(po.status === 'Approved' || po.status === 'In Transit') && (
                          <button
                            type="button"
                            disabled={isUpdating}
                            onClick={() => handleUpdateStatus(po.id, 'Received')}
                            className="px-3 py-1.5 rounded-lg bg-[#00a896] hover:bg-teal-600 text-white text-[11px] font-black cursor-pointer transition-colors disabled:opacity-50"
                          >
                            {isUpdating ? 'Updating...' : 'Mark Received'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setExpandedId(isExpanded ? null : po.id)}
                          className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-500 hover:text-slate-800 dark:hover:text-white cursor-pointer transition-colors"
                          title="View line items"
                        >
                          {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>
                  </div>

                  {isExpanded && po.items.length > 0 && (
                    <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                      {po.items.map((it: any, idx: number) => (
                        <div
                          key={it.id || idx}
                          className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700 flex items-center justify-between gap-2"
                        >
                          <div>
                            <p className="text-xs font-black text-slate-900 dark:text-white">{it.medicineName}</p>
                            <p className="text-[10px] font-mono text-slate-400">
                              Batch: {it.batchNumber || '—'} • Qty: {it.quantity} × ₹{Number(it.unitCost || 0)}
                            </p>
                          </div>
                          <span className="text-xs font-black text-teal-600 dark:text-cyan-400">
                            ₹{Number(it.subtotal || Number(it.quantity || 0) * Number(it.unitCost || 0)).toLocaleString('en-IN')}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* CREATE PURCHASE ORDER MODAL */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-xs p-4">
          <div className="w-full max-w-2xl rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-slate-50/70 dark:bg-slate-800/50">
              <div>
                <h3 className="text-base font-black text-slate-900 dark:text-white">Generate New Purchase Order</h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Create a distributor indent and track inward batch delivery.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-2 rounded-xl hover:bg-slate-200/60 dark:hover:bg-slate-800 text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreatePO} className="p-6 space-y-5 max-h-[75vh] overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1.5">
                    Supplier / Distributor Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={supplierName}
                    onChange={(e) => setSupplierName(e.target.value)}
                    placeholder="e.g., Apollo Wholesale Distributors"
                    className="w-full h-10 px-3.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white focus:outline-none focus:border-[#00a896]"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1.5">
                    Supplier Drug License (Optional)
                  </label>
                  <input
                    type="text"
                    value={supplierLicense}
                    onChange={(e) => setSupplierLicense(e.target.value)}
                    placeholder="e.g., DL-WH-2026-881"
                    className="w-full h-10 px-3.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white focus:outline-none focus:border-[#00a896]"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1.5">
                    Expected Delivery Date
                  </label>
                  <input
                    type="date"
                    value={expectedDate}
                    onChange={(e) => setExpectedDate(e.target.value)}
                    className="w-full h-10 px-3.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white focus:outline-none focus:border-[#00a896]"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1.5">
                    Indent Notes
                  </label>
                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="e.g., Monthly antibiotic & analgesic restock"
                    className="w-full h-10 px-3.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white focus:outline-none focus:border-[#00a896]"
                  />
                </div>
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-black uppercase tracking-wider text-slate-600 dark:text-slate-300">
                    Order Line Items
                  </span>
                  <button
                    type="button"
                    onClick={handleAddItemRow}
                    className="inline-flex items-center gap-1 text-xs font-black text-[#00a896] hover:underline cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add Medicine
                  </button>
                </div>

                <div className="space-y-2.5">
                  {items.map((item, idx) => (
                    <div
                      key={idx}
                      className="grid grid-cols-12 gap-2 items-center p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700"
                    >
                      <input
                        type="text"
                        required
                        placeholder="Medicine Name"
                        value={item.medicineName}
                        onChange={(e) => handleItemChange(idx, 'medicineName', e.target.value)}
                        className="col-span-5 h-9 px-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white focus:outline-none focus:border-[#00a896]"
                      />
                      <input
                        type="text"
                        placeholder="Batch #"
                        value={item.batchNumber}
                        onChange={(e) => handleItemChange(idx, 'batchNumber', e.target.value)}
                        className="col-span-2 h-9 px-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:border-[#00a896]"
                      />
                      <input
                        type="number"
                        min={1}
                        required
                        placeholder="Qty"
                        value={item.quantity}
                        onChange={(e) => handleItemChange(idx, 'quantity', Number(e.target.value))}
                        className="col-span-2 h-9 px-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white focus:outline-none focus:border-[#00a896]"
                      />
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        required
                        placeholder="₹ Cost"
                        value={item.unitCost}
                        onChange={(e) => handleItemChange(idx, 'unitCost', Number(e.target.value))}
                        className="col-span-2 h-9 px-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white focus:outline-none focus:border-[#00a896]"
                      />
                      <button
                        type="button"
                        onClick={() => handleRemoveItemRow(idx)}
                        disabled={items.length === 1}
                        className="col-span-1 h-9 flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-500 disabled:opacity-30 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
                <div>
                  <p className="text-[10px] font-black uppercase text-slate-400">Estimated Total</p>
                  <p className="text-lg font-black text-slate-900 dark:text-white">
                    ₹{draftTotal.toLocaleString('en-IN')}
                  </p>
                </div>
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => setIsModalOpen(false)}
                    disabled={submitting}
                    className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#00a896] to-teal-600 hover:from-teal-600 hover:to-teal-700 text-white text-xs font-black shadow-md shadow-teal-500/20 cursor-pointer disabled:opacity-60"
                  >
                    {submitting ? 'Creating PO...' : 'Submit Purchase Order'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
