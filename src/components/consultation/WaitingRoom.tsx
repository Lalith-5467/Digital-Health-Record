import React, { useState, useEffect } from 'react';
import { Clock, Camera, CameraOff, Mic, MicOff, LogOut, RefreshCw } from 'lucide-react';
import type { ConsultationAppointment } from './consultationData';

interface WaitingRoomProps {
  appointment: ConsultationAppointment;
  cameraEnabled: boolean;
  micEnabled: boolean;
  onToggleCamera: () => void;
  onToggleMic: () => void;
  onLeaveWaitingRoom: () => void;
  onDoctorJoined?: () => void;
  consultationId?: string | null;
}

export const WaitingRoom: React.FC<WaitingRoomProps> = ({
  appointment,
  cameraEnabled,
  micEnabled,
  onToggleCamera,
  onToggleMic,
  onLeaveWaitingRoom,
  consultationId,
}) => {
  const [secondsRemaining, setSecondsRemaining] = useState(120); // 02:00 queue countdown

  useEffect(() => {
    if (secondsRemaining <= 0) {
      return;
    }

    const interval = setInterval(() => {
      setSecondsRemaining((prev) => Math.max(0, prev - 1));
    }, 1000);

    return () => clearInterval(interval);
  }, [secondsRemaining]);

  const formatCountdown = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  return (
    <div className="max-w-2xl mx-auto space-y-8 animate-in fade-in duration-300 py-6 text-center font-sans">
      <div className="bg-white dark:bg-slate-900/90 border border-slate-200/90 dark:border-slate-800 rounded-3xl p-8 space-y-6 shadow-2xl relative overflow-hidden text-slate-900 dark:text-white">
        <div className="relative mx-auto w-24 h-24 flex items-center justify-center">
          <div className="absolute inset-0 rounded-full bg-teal-500/20 animate-ping" />
          {appointment.doctor.avatarUrl ? (
            <img
              src={appointment.doctor.avatarUrl}
              alt={appointment.doctor.name}
              className="w-20 h-20 rounded-full object-cover border-2 border-teal-500 shadow-md relative z-10"
            />
          ) : (
            <div className="w-20 h-20 rounded-full bg-gradient-to-br from-teal-500 to-cyan-600 text-white font-black text-2xl flex items-center justify-center border-2 border-teal-500 shadow-md relative z-10 uppercase">
              {appointment.doctor.name.replace(/^Dr\.?\s*/i, '').charAt(0) || 'D'}
            </div>
          )}
        </div>

        <div className="space-y-1">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-black uppercase tracking-wider bg-teal-500/10 text-teal-700 dark:text-teal-300 border border-teal-500/20 font-mono">
            <span className="w-2 h-2 rounded-full bg-teal-500 animate-pulse" />
            {secondsRemaining > 0 ? "Calling Doctor's Console" : 'Awaiting Doctor Acceptance'}
          </span>
          <h2 className="text-2xl font-extrabold text-slate-900 dark:text-white pt-1">
            {secondsRemaining > 0
              ? `Ringing ${appointment.doctor.name}...`
              : `Waiting for ${appointment.doctor.name} to accept`}
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-300 max-w-sm mx-auto font-medium">
            {secondsRemaining > 0
              ? `Call request has been sent to ${appointment.doctor.name}. The video room opens automatically as soon as the doctor accepts.`
              : `Your request is still active in the doctor's queue. You can keep waiting or cancel this call.`}
          </p>
          {consultationId && (
            <p className="text-[10px] font-mono text-slate-400 pt-1">
              Request ID: {consultationId}
            </p>
          )}
        </div>

        {/* TIMER BANNER */}
        <div className="bg-slate-50 dark:bg-slate-950 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 inline-block font-mono text-center">
          <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400 block uppercase font-sans flex items-center justify-center gap-1">
            <Clock className="w-3 h-3" />
            <span>Queue Wait Time</span>
          </span>
          <span className="text-3xl font-extrabold text-[#00a896] dark:text-cyan-400">{formatCountdown(secondsRemaining)}</span>
        </div>

        {/* CONTROLS BAR */}
        <div className="flex items-center justify-center gap-3 pt-2 border-t border-slate-200 dark:border-slate-800 flex-wrap">
          <button
            onClick={onToggleCamera}
            className={`p-3 rounded-xl transition-colors cursor-pointer ${cameraEnabled ? 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-white hover:bg-slate-200' : 'bg-rose-600 text-white'}`}
            title={cameraEnabled ? 'Turn Off Camera' : 'Turn On Camera'}
          >
            {cameraEnabled ? <Camera className="w-5 h-5" /> : <CameraOff className="w-5 h-5" />}
          </button>

          <button
            onClick={onToggleMic}
            className={`p-3 rounded-xl transition-colors cursor-pointer ${micEnabled ? 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-white hover:bg-slate-200' : 'bg-rose-600 text-white'}`}
            title={micEnabled ? 'Mute Mic' : 'Unmute Mic'}
          >
            {micEnabled ? <Mic className="w-5 h-5" /> : <MicOff className="w-5 h-5" />}
          </button>

          {secondsRemaining <= 0 && (
            <button
              onClick={() => setSecondsRemaining(120)}
              className="px-4 py-3 rounded-xl bg-teal-600 hover:bg-teal-500 text-white font-extrabold text-xs shadow-md transition-all flex items-center gap-1.5 cursor-pointer font-sans"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Keep Waiting</span>
            </button>
          )}

          <button
            onClick={onLeaveWaitingRoom}
            className="px-4 py-3 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-700 dark:text-rose-400 font-extrabold text-xs border border-rose-500/30 flex items-center gap-1.5 cursor-pointer font-sans"
          >
            <LogOut className="w-4 h-4" />
            <span>Cancel Call</span>
          </button>
        </div>
      </div>
    </div>
  );
};
