import React from 'react';
import { 
  LayoutDashboard, 
  ShoppingBag, 
  FileText, 
  Pill, 
  Users, 
  Sparkles,
  ShieldCheck,
  AlertTriangle,
  Truck,
  FileCheck2,
  Receipt,
  Settings,
  ShieldAlert,
  Building2,
  CheckCircle2,
  ChevronRight
} from 'lucide-react';
import { getPharmacyOrders } from '../../utils/healthWorkflowStorage';

interface PharmacistSidebarProps {
  activeId: string;
  onSelectNav: (id: string, filterTab?: string) => void;
  onEditProfile?: () => void;
  user?: {
    name?: string;
    email?: string;
    role?: string;
    qualification?: string;
    hospitalAffiliation?: string;
    pharmacyId?: string;
  };
  onLogout?: () => void;
}

export const PharmacistSidebar: React.FC<PharmacistSidebarProps> = ({
  activeId,
  onSelectNav,
  user
}) => {
  const [realOrders, setRealOrders] = React.useState<any[]>([]);

  const loadSidebarData = async () => {
    try {
      const { fetchPharmacistOrders } = await import('../../services/pharmacyOrderApi');
      const data = await fetchPharmacistOrders();
      if (Array.isArray(data)) {
        setRealOrders(data);
      }
    } catch {
      setRealOrders([]);
    }
  };

  React.useEffect(() => {
    loadSidebarData();

    const pollInterval = setInterval(() => {
      loadSidebarData();
    }, 4000);

    const handleUpdate = () => loadSidebarData();
    window.addEventListener('health_workflow_updated', handleUpdate);

    const handleStorageUpdate = (e: StorageEvent) => {
      if (e.key === 'health_workflow_last_updated' || e.key === 'pharmacy_order_updated') {
        loadSidebarData();
      }
    };
    window.addEventListener('storage', handleStorageUpdate);

    let unsub: any;
    import('../../services/socketService').then(({ socketService }) => {
      socketService.connect();
      unsub = socketService.subscribeToOrderUpdates(() => {
        loadSidebarData();
      });
    });

    return () => {
      clearInterval(pollInterval);
      window.removeEventListener('health_workflow_updated', handleUpdate);
      window.removeEventListener('storage', handleStorageUpdate);
      if (unsub) unsub();
    };
  }, []);

  const pendingCount = realOrders.filter(
    (o) => (o.status || '').toUpperCase() === 'PENDING'
  ).length;

  const urgentRxCount = realOrders.filter(
    (o) => (o.status || '').toUpperCase() === 'PENDING' || (o.status || '').toUpperCase() === 'ACCEPTED'
  ).length;

  const pharmacistName = React.useMemo(() => {
    if (user?.name && user.name !== 'Suresh Nair' && user.name !== 'Registered Pharmacist') {
      return user.name;
    }
    try {
      const stored = localStorage.getItem('pharmacist_user_name');
      if (stored) return stored;
      const appUser = localStorage.getItem('app_user');
      if (appUser) {
        const parsed = JSON.parse(appUser);
        if (parsed?.name) return parsed.name;
      }
    } catch {}
    return user?.name || 'Registered Pharmacist';
  }, [user?.name]);

  const dispensaryName = React.useMemo(() => {
    if (user?.hospitalAffiliation && user.hospitalAffiliation !== 'Apollo Central Pharmacy Hub') {
      return user.hospitalAffiliation;
    }
    try {
      const stored = localStorage.getItem('pharmacist_pharmacy_name');
      if (stored) return stored;
      const appUser = localStorage.getItem('app_user');
      if (appUser) {
        const parsed = JSON.parse(appUser);
        if (parsed?.hospitalAffiliation || parsed?.pharmacyName) {
          return parsed.hospitalAffiliation || parsed.pharmacyName;
        }
      }
    } catch {}
    return user?.hospitalAffiliation || 'Dispensary Hub';
  }, [user?.hospitalAffiliation]);

  const pharmacyCode = React.useMemo(() => {
    const rawId = user?.pharmacyId || localStorage.getItem('pharmacist_pharmacy_id');
    if (rawId) {
      if (rawId.startsWith('PHARM-')) return rawId;
      return rawId.length > 8 ? rawId.slice(-7).toUpperCase() : rawId.toUpperCase();
    }
    try {
      const appUser = localStorage.getItem('app_user');
      if (appUser) {
        const parsed = JSON.parse(appUser);
        if (parsed?.pharmacyId) {
          const pid = parsed.pharmacyId;
          return pid.startsWith('PHARM-') ? pid : pid.slice(-7).toUpperCase();
        }
      }
    } catch {}
    return 'RX-HUB';
  }, [user?.pharmacyId]);

  // PROFESSIONAL PHARMACY WORKSTATION NAV GROUPS
  const SECTIONS = [
    {
      title: 'Pharmacy Operations',
      items: [
        { id: 'dashboard', label: 'Command Center', icon: LayoutDashboard },
        { 
          id: 'orders', 
          label: 'Dispensary Orders', 
          icon: ShoppingBag, 
          badge: pendingCount > 0 ? `${pendingCount} New` : undefined, 
          badgeStyle: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30' 
        },
        { 
          id: 'prescriptions', 
          label: 'Prescriptions Queue', 
          icon: FileText, 
          badge: urgentRxCount > 0 ? `${urgentRxCount} Active` : undefined, 
          badgeStyle: 'bg-teal-500/15 text-teal-700 dark:text-teal-300 border-teal-500/30' 
        },
        { 
          id: 'medicines', 
          label: 'Stock & Inventory', 
          icon: Pill, 
          badge: 'Verified', 
          badgeStyle: 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700' 
        },
        { id: 'patients', label: 'Patient Directory', icon: Users }
      ]
    },
    {
      title: 'Clinical & Compliance',
      items: [
        { 
          id: 'drug-interaction', 
          label: 'Drug Safety Radar', 
          icon: ShieldAlert, 
          badge: 'AI Active', 
          badgeStyle: 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/30' 
        },
        { id: 'supplier-orders', label: 'Wholesale Restock POs', icon: Truck },
        { id: 'schedule-audit', label: 'Schedule Drug Logs (H/X)', icon: FileCheck2 }
      ]
    },
    {
      title: 'Store & Financials',
      items: [
        { id: 'billing', label: 'GST Invoices & Billing', icon: Receipt },
        { id: 'settings', label: 'My Profile & Store', icon: Settings }
      ]
    }
  ];

  return (
    <aside className="w-72 h-[calc(100vh-4rem)] bg-white dark:bg-[#0b1120] border-r border-slate-200/90 dark:border-slate-800/80 flex flex-col justify-between p-4 select-none font-sans overflow-y-auto shrink-0 shadow-xs">
      
      {/* TOP DISPENSARY PROFILE CARD */}
      <div className="space-y-4">
        <div
          onClick={() => onSelectNav('settings')}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') onSelectNav('settings');
          }}
          className="p-3.5 rounded-2xl bg-gradient-to-br from-teal-500/10 via-cyan-500/5 to-transparent dark:from-teal-950/40 dark:via-slate-900 dark:to-slate-900 border border-teal-500/20 dark:border-teal-500/30 hover:border-[#00a896]/50 space-y-2 shadow-sm cursor-pointer transition-all"
        >
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-black uppercase tracking-wider text-[#00a896] dark:text-cyan-300 flex items-center gap-1.5 font-mono">
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
              </span>
              Online Dispensary
            </span>
            <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-700">
              {pharmacyCode}
            </span>
          </div>

          <div className="flex items-center gap-2.5 pt-0.5">
            <div className="w-8 h-8 rounded-xl bg-[#00a896] text-white flex items-center justify-center font-black text-xs shadow-xs shrink-0">
              {pharmacistName.slice(0, 2).toUpperCase()}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <p className="text-xs font-black text-slate-900 dark:text-white truncate">
                  {pharmacistName}
                </p>
                {user?.qualification && (
                  <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-teal-500/15 text-[#00796b] dark:text-cyan-300 shrink-0">
                    {user.qualification}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium truncate flex items-center gap-1">
                <Building2 className="w-3 h-3 text-[#00a896] shrink-0" />
                <span>{dispensaryName}</span>
              </p>
            </div>
          </div>
        </div>

        {/* STRUCTURED NAVIGATION LIST */}
        <nav className="space-y-4">
          {SECTIONS.map((section, sIdx) => (
            <div key={sIdx} className="space-y-1">
              <div className="px-3 pb-1">
                <span className="text-[10px] font-black uppercase tracking-widest text-slate-400 dark:text-slate-500 font-mono">
                  {section.title}
                </span>
              </div>

              {section.items.map((item) => {
                const Icon = item.icon;
                const isActive = activeId === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => onSelectNav(item.id)}
                    className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-2xl text-xs transition-all group cursor-pointer outline-none relative ${
                      isActive
                        ? 'bg-gradient-to-r from-teal-500/15 to-teal-500/5 text-[#00a896] dark:text-cyan-300 font-black border border-teal-500/30 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100/70 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-white font-bold'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Icon className={`w-4 h-4 shrink-0 transition-colors ${
                        isActive 
                          ? 'text-[#00a896] dark:text-cyan-400' 
                          : 'text-slate-400 group-hover:text-slate-700 dark:group-hover:text-slate-200'
                      }`} />
                      <span className="truncate whitespace-nowrap">{item.label}</span>
                    </div>

                    {item.badge && (
                      <span className={`text-[10px] font-mono font-black px-2 py-0.5 rounded-full shrink-0 border ${item.badgeStyle}`}>
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>
      </div>

      {/* FOOTER BADGE */}
      <div className="pt-3 border-t border-slate-200/80 dark:border-slate-800/80 mt-4">
        <div className="flex items-center justify-between text-[11px] font-bold text-slate-500 dark:text-slate-400">
          <div className="flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-[#00a896] dark:text-cyan-400 shrink-0" />
            <span className="truncate">ABDM Verified Hub</span>
          </div>
          <span className="text-[10px] font-mono font-black px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
            PCI Licensed
          </span>
        </div>
      </div>
    </aside>
  );
};


