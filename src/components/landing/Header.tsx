import React, { useState, useEffect } from 'react';
import { motion, useScroll } from 'framer-motion';
import { 
  Menu, 
  X, 
  Activity, 
  FileText,
  Clock,
  Pill,
  Share2,
  AlertTriangle,
  HeartPulse,
  Users,
  User,
  Bot,
  UserCheck,
  Watch,
  ArrowRight,
  Home,
  Building2,
  Sparkles,
  Stethoscope,
  ShieldCheck
} from 'lucide-react';
import { ThemeToggle } from '../ui/ThemeToggle';
import { Logo } from '../ui/Logo';
import { useSiteConfig } from '../../context/ConfigContext';

interface HeaderProps {
  onNavigate: (sectionId: string) => void;
  isLoggedIn?: boolean;
  userName?: string;
  onLogout?: () => void;
  showProgressBar?: boolean;
  currentPage?: string;
}

export const Header: React.FC<HeaderProps> = ({ 
  onNavigate,
  isLoggedIn = false,
  userName,
  onLogout,
  showProgressBar: showProgressBarProp = true,
  currentPage = 'home'
}) => {
  let headerConfig: any = null;
  try {
    const siteConfig = useSiteConfig();
    headerConfig = siteConfig.header;
  } catch {}

  const isLandingPage = currentPage === 'home';
  const showProgressBar = isLandingPage && (headerConfig?.showProgressBar !== undefined 
    ? headerConfig.showProgressBar 
    : showProgressBarProp);

  const [scrolled, setScrolled] = useState(false);
  const [activeTab, setActiveTab] = useState(currentPage || 'home');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [servicesMenuOpen, setServicesMenuOpen] = useState(false);

  // Sync activeTab when currentPage changes
  useEffect(() => {
    if (currentPage) {
      setActiveTab(currentPage);
    }
  }, [currentPage]);

  useEffect(() => {
    const handleScroll = () => {
      setScrolled(window.scrollY > 20);

      // Only perform scroll-spy navigation tracking on the home/landing page
      if (currentPage && currentPage !== 'home') {
        return;
      }

      // SCROLL-SPY ACTIVE NAV TAB DETECTION
      const sectionIds = ['home', 'features', 'doctors', 'abha'];
      const scrollPosition = window.scrollY + 100;

      for (let i = sectionIds.length - 1; i >= 0; i--) {
        const sectionId = sectionIds[i];
        const element = document.getElementById(sectionId);
        if (element) {
          const top = element.offsetTop;
          const height = element.offsetHeight;
          if (scrollPosition >= top && scrollPosition < top + height) {
            setActiveTab(sectionId);
            break;
          }
        }
      }
    };

    window.addEventListener('scroll', handleScroll);
    handleScroll();
    return () => window.removeEventListener('scroll', handleScroll);
  }, [currentPage]);

  const megaMenuServices = [
    {
      id: 'medical-records',
      title: 'Medical Records',
      desc: 'Securely store medical reports and documents.',
      icon: FileText,
      color: 'text-blue-600 bg-blue-50 dark:bg-blue-900/40 dark:text-blue-300',
    },
    {
      id: 'timeline',
      title: 'Health Timeline',
      desc: 'View medical history and health events chronologically.',
      icon: Clock,
      color: 'text-teal-600 bg-teal-50 dark:bg-teal-900/40 dark:text-teal-300',
    },
    {
      id: 'medication',
      title: 'Medicine Reminders',
      desc: 'Manage medicines and receive reminders.',
      icon: Pill,
      color: 'text-purple-600 bg-purple-50 dark:bg-purple-900/40 dark:text-purple-300',
    },
    {
      id: 'doctor-sharing',
      title: 'Doctor Sharing',
      desc: 'Securely share medical records using QR, Link or OTP.',
      icon: Share2,
      color: 'text-indigo-600 bg-indigo-50 dark:bg-indigo-900/40 dark:text-indigo-300',
    },
    {
      id: 'emergency-sos',
      title: 'Emergency SOS',
      desc: 'Quickly access emergency health information.',
      icon: AlertTriangle,
      color: 'text-red-600 bg-red-50 dark:bg-red-900/40 dark:text-red-300',
    },
    {
      id: 'vitals',
      title: 'Health Vitals',
      desc: 'Track and manage important health measurements.',
      icon: HeartPulse,
      color: 'text-cyan-600 bg-cyan-50 dark:bg-cyan-900/40 dark:text-cyan-300',
    },
    {
      id: 'caregiver',
      title: 'Caregiver Support',
      desc: 'Allow trusted family members to monitor health activities.',
      icon: Users,
      color: 'text-[#00a896] bg-teal-50 dark:bg-teal-900/40 dark:text-teal-300',
    },
    {
      id: 'ai-assistance',
      title: 'AI Health Assistance',
      desc: 'Future AI-powered assistance and prescription scanning.',
      icon: Bot,
      color: 'text-amber-600 bg-amber-50 dark:bg-amber-900/40 dark:text-amber-300',
    },
    {
      id: 'home-care',
      title: 'Nurse & Home Care',
      desc: 'Future nurse, caretaker and home doctor booking.',
      icon: UserCheck,
      color: 'text-emerald-600 bg-emerald-50 dark:bg-emerald-900/40 dark:text-emerald-300',
    },
    {
      id: 'wearables',
      title: 'Wearable Integration',
      desc: 'Future smartwatch and medical device integration.',
      icon: Watch,
      color: 'text-sky-600 bg-sky-50 dark:bg-sky-900/40 dark:text-sky-300',
    },
  ];

  const navItems = (headerConfig?.navItems && headerConfig.navItems.length > 0)
    ? headerConfig.navItems
        .filter((item: any) => item.visible !== false)
        .sort((a: any, b: any) => (a.order || 0) - (b.order || 0))
        .map((item: any) => ({
          ...item,
          isMega: item.id === 'services' || Boolean(item.isMega),
        }))
    : [
        { id: 'home', label: 'Home' },
        { id: 'about', label: 'About Us' },
        { id: 'services', label: 'Services', isMega: true },
        { id: 'features', label: 'Features' },
        { id: 'doctors', label: 'Doctors' },
        { id: 'hospital-admin', label: 'Hospitals' },
        { id: 'abha', label: 'ABHA' },
      ];

  const { scrollYProgress } = useScroll();

  const handleNavClick = (id: string) => {
    setActiveTab(id);
    setMobileMenuOpen(false);
    setServicesMenuOpen(false);
    onNavigate(id);
  };

  return (
    <header className="fixed top-0 left-0 right-0 z-50 transition-all duration-300">
      {/* NORMAL SCROLL PROGRESS BAR (FLAT, NO GLOW, NO ANIMATION) */}
      {showProgressBar && (
        <motion.div
          className="absolute bottom-0 left-0 right-0 h-[2px] bg-[#00a896] origin-left z-50 pointer-events-none"
          style={{ scaleX: scrollYProgress }}
        />
      )}

      {/* MAIN NAVBAR */}
      <div
        className={`transition-all duration-300 ${
          scrolled
            ? 'bg-white/95 dark:bg-[#0b1120]/95 backdrop-blur-xl shadow-md border-b border-slate-200/80 dark:border-slate-800'
            : 'bg-white/90 dark:bg-[#0b1120]/90 backdrop-blur-md border-b border-slate-100 dark:border-slate-800 shadow-xs'
        }`}
      >
        <div className="w-full px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          
          {/* BRAND LOGO */}
          <button
            onClick={() => handleNavClick('home')}
            className="flex items-center text-left focus:outline-none group cursor-pointer shrink-0"
            aria-label="MediCare Home"
          >
            <Logo variant="auto" compact />
          </button>

          {/* DESKTOP NAV LINKS */}
          <nav className="hidden lg:flex items-center gap-5 xl:gap-6 relative">
            {navItems.map((item: any) => {
              const isActive = activeTab === item.id;
              if (item.isMega) {
                return (
                  <div 
                    key={item.id}
                    className="relative group py-1.5"
                    onMouseEnter={() => setServicesMenuOpen(true)}
                    onMouseLeave={() => setServicesMenuOpen(false)}
                  >
                    <button
                      onClick={() => handleNavClick('services')}
                      className={`text-[13px] transition-colors duration-200 flex items-center gap-1 cursor-pointer py-1 whitespace-nowrap ${
                        isActive || servicesMenuOpen
                          ? 'text-[#00a896] font-bold'
                          : 'text-slate-600 dark:text-slate-300 font-semibold hover:text-[#00a896] dark:hover:text-white'
                      }`}
                    >
                      <span>{item.label}</span>
                    </button>

                    {/* SERVICES MEGA MENU */}
                    {servicesMenuOpen && (
                      <div className="absolute left-1/2 -translate-x-1/2 top-full w-[840px] p-6 bg-white dark:bg-[#0f172a] rounded-3xl shadow-2xl border border-slate-200/80 dark:border-slate-800 animate-in fade-in slide-in-from-top-2 duration-200 grid grid-cols-3 gap-3.5 z-50">
                        <div className="col-span-3 border-b border-slate-100 dark:border-slate-800 pb-3 mb-1 flex items-center justify-between">
                          <div>
                            <h4 className="text-xs font-bold uppercase tracking-wider text-[#00a896]">Personal Health Platform Services</h4>
                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Comprehensive tools for patient record management & caregiver monitoring</p>
                          </div>
                          <span className="px-2.5 py-1 text-[11px] font-bold rounded-full bg-teal-50 dark:bg-teal-950/60 text-[#00a896]">PHR Ecosystem</span>
                        </div>

                        {megaMenuServices.map((service) => {
                          const IconComp = service.icon;
                          return (
                            <button
                              key={service.id}
                              onClick={() => handleNavClick(service.id)}
                              className="group/item flex items-start gap-3 p-3 rounded-2xl text-left hover:bg-slate-50 dark:hover:bg-slate-800/80 transition-all cursor-pointer border border-transparent hover:border-slate-200/60 dark:hover:border-slate-200 dark:border-slate-700/60"
                            >
                              <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${service.color} transition-transform group-hover/item:scale-110`}>
                                <IconComp className="w-5 h-5" />
                              </div>
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center justify-between">
                                  <h5 className="text-xs font-bold text-slate-900 dark:text-white group-hover/item:text-[#00a896] transition-colors">
                                    {service.title}
                                  </h5>
                                  <ArrowRight className="w-3 h-3 text-slate-500 dark:text-slate-400 opacity-0 -translate-x-1 group-hover/item:opacity-100 group-hover/item:translate-x-0 transition-all" />
                                </div>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug mt-0.5 line-clamp-2">
                                  {service.desc}
                                </p>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              }

              return (
                <button
                  key={item.id}
                  onClick={() => handleNavClick(item.id)}
                  className={`text-[13px] transition-colors duration-200 relative py-1 flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                    isActive
                      ? 'text-[#00a896] font-bold'
                      : 'text-slate-600 dark:text-slate-300 font-semibold hover:text-[#00a896] dark:hover:text-white'
                  }`}
                >
                  {item.label}
                  {isActive && (
                    <span className="absolute -bottom-0.5 left-0 right-0 h-[2px] bg-[#00a896] rounded-full" />
                  )}
                </button>
              );
            })}
          </nav>

          {/* RIGHT ACTIONS */}
          <div className="hidden lg:flex items-center gap-2 shrink-0">

            {/* THEME TOGGLE */}
            <div className="flex items-center">
              <ThemeToggle className="!w-8 !h-8 rounded-lg" />
            </div>

            {/* AUTH BUTTONS */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onNavigate('login')}
                className="h-8 px-3.5 text-xs font-bold text-[#00a896] hover:text-teal-700 dark:hover:text-cyan-300 hover:bg-teal-50/80 dark:hover:bg-teal-950/40 rounded-lg transition-all cursor-pointer inline-flex items-center justify-center border border-teal-500/25 hover:border-teal-500/50 whitespace-nowrap"
              >
                Sign In
              </button>

              <button
                type="button"
                onClick={() => onNavigate('register')}
                className="h-8 px-4 text-xs font-bold text-white bg-gradient-to-r from-[#00a896] to-teal-600 hover:from-teal-600 hover:to-cyan-600 rounded-lg transition-all shadow-sm hover:shadow inline-flex items-center justify-center cursor-pointer active:scale-95 whitespace-nowrap"
              >
                Register
              </button>
            </div>
          </div>

          {/* MOBILE TOGGLE */}
          <div className="flex lg:hidden items-center gap-1.5">
            <ThemeToggle className="!w-8 !h-8 rounded-lg" />

            <button
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              aria-label="Toggle Menu"
              className="p-1.5 rounded-lg text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>
      </div>



      {/* MOBILE MENU DRAWER */}
      {mobileMenuOpen && (
        <div className="lg:hidden bg-white dark:bg-[#0b1120] border-b border-slate-200 dark:border-slate-800 p-6 shadow-xl animate-in slide-in-from-top duration-200 max-h-[85vh] overflow-y-auto">
          <nav className="flex flex-col space-y-3">
            {navItems.map((item: any) => (
              <button
                key={item.id}
                onClick={() => handleNavClick(item.id)}
                className={`text-left px-4 py-2.5 rounded-lg text-base font-semibold transition-colors ${
                  activeTab === item.id
                    ? 'bg-teal-50 dark:bg-teal-950/60 text-[#00a896]'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {item.label}
              </button>
            ))}
            <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-col space-y-3">
              <button
                onClick={() => { setMobileMenuOpen(false); onNavigate('login'); }}
                className="w-full py-2.5 text-center text-sm font-bold text-[#00a896] bg-teal-50 dark:bg-teal-950/50 rounded-lg"
              >
                Sign In
              </button>
              <button
                onClick={() => { setMobileMenuOpen(false); onNavigate('register'); }}
                className="w-full py-2.5 text-center text-sm font-bold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 rounded-lg"
              >
                Register
              </button>
            </div>
          </nav>
        </div>
      )}
    </header>
  );
};


