import React from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, ArrowRight, ShieldCheck } from 'lucide-react';
import { Logo } from '../ui/Logo';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  onProceedToRegister?: () => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({ isOpen, onClose, onProceedToRegister }) => {
  if (!isOpen) return null;

  const handleContinueToVerifiedRegistration = () => {
    onClose();
    if (onProceedToRegister) {
      onProceedToRegister();
    } else if (typeof window !== 'undefined') {
      window.history.pushState(null, '', '/register');
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
  };

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-md">
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 10 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 10 }}
          className="w-full max-w-md p-6 sm:p-8 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl text-slate-900 dark:text-white space-y-6 relative overflow-hidden"
        >
          {/* CLOSE */}
          <button
            onClick={onClose}
            className="absolute top-6 right-6 p-2 rounded-full text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white bg-slate-100 dark:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>

          {/* BRAND LOGO */}
          <div className="text-center flex flex-col items-center">
            <Logo />
            <h3 className="text-2xl font-extrabold mt-4">
              Start Your Health Journey
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Create your OTP-verified digital health account in 3 steps
            </p>
          </div>

          <div className="p-4 rounded-2xl bg-teal-500/10 border border-teal-500/20 text-xs text-slate-600 dark:text-slate-300 flex items-start gap-3">
            <ShieldCheck className="w-5 h-5 text-[#00a896] shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              Account creation requires 6-digit email OTP verification, strong password validation, and ABDM privacy consent in the registration wizard.
            </p>
          </div>

          <button
            type="button"
            onClick={handleContinueToVerifiedRegistration}
            className="w-full py-3.5 rounded-full text-xs font-bold text-white bg-[#00a896] hover:bg-[#008f80] shadow-lg shadow-teal-500/20 transition-all flex items-center justify-center gap-2 cursor-pointer"
          >
            <span>Continue to Verified Registration</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};
