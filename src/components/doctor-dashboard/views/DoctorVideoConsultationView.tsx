import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { Video, RefreshCw, PhoneOff, ArrowLeft, Clock } from 'lucide-react';
import type { ConsultationAppointment } from '../../consultation/consultationData';
import { WaitingRoom } from '../../consultation/WaitingRoom';
import { ActiveConsultationRoom } from '../../consultation/ActiveConsultationRoom';
import { ConsultationEndedScreen } from '../../consultation/ConsultationEndedScreen';
import { DeviceSettingsDrawer } from '../../consultation/DeviceSettingsDrawer';
import { TechnicalIssueModal } from '../../consultation/TechnicalIssueModal';
import { ConfirmLeaveModal } from '../../consultation/ConfirmLeaveModal';
import { teleConsultationService } from '../../../services/teleConsultationService';
import { socketService } from '../../../services/socketService';
import { videoConsultationApi, type VideoConsultationResponse } from '../../../services/videoConsultationApi';
import { profileApi, recordApi, appointmentApi } from '../../../services/dhrApis';

interface DoctorVideoConsultationViewProps {
  user?: { name: string; email: string };
  patientId?: string | null;
  onNavigate: (page: string) => void;
}

const ACTIVE_DOCTOR_ROOM_STATUSES = ['ACCEPTED', 'IN_PROGRESS', 'WAITING_FOR_DOCTOR', 'WAITING_FOR_PATIENT'];

export const DoctorVideoConsultationView: React.FC<DoctorVideoConsultationViewProps> = ({
  user,
  patientId: _patientId,
  onNavigate,
}) => {
  // WORKFLOW STAGES: 'loading' | 'lobby' | 'waiting' | 'active' | 'ended'
  const [stage, setStage] = useState<'loading' | 'lobby' | 'waiting' | 'active' | 'ended'>('loading');

  const [activeCall, setActiveCall] = useState(teleConsultationService.getActiveSession());
  const [activeConsultation, setActiveConsultation] = useState<VideoConsultationResponse | null>(null);
  const [pendingRequests, setPendingRequests] = useState<VideoConsultationResponse[]>([]);
  const [scheduledVideoAppointments, setScheduledVideoAppointments] = useState<any[]>([]);
  const [queueError, setQueueError] = useState<string | null>(null);
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [doctorProfile, setDoctorProfile] = useState<any>(null);

  const syncActiveConsultation = useCallback(async () => {
    try {
      const [res, apptsRes] = await Promise.all([
        videoConsultationApi.getDoctorRequests(),
        appointmentApi.getAppointments().catch(() => null),
      ]);
      const allReqs = Array.isArray(res) ? res : [];
      setPendingRequests(allReqs.filter((r) => r.status === 'PENDING'));

      const bookedVideo = Array.isArray(apptsRes?.data)
        ? apptsRes.data.filter(
            (a: any) => a.type === 'VIDEO' && !['CANCELLED', 'COMPLETED', 'NO_SHOW'].includes(String(a.status || '').toUpperCase())
          )
        : [];
      setScheduledVideoAppointments(bookedVideo);

      const activeItem = allReqs.find((r) => ACTIVE_DOCTOR_ROOM_STATUSES.includes(r.status));

      if (activeItem) {
        setActiveConsultation(activeItem);
        const session = {
          sessionId: activeItem.id,
          consultationId: activeItem.id,
          roomId: activeItem.roomId || undefined,
          appointmentId: activeItem.id,
          patientId: activeItem.patientId,
          patientName: activeItem.patient?.fullName || 'Patient',
          patientAvatar: activeItem.patient?.avatar || undefined,
          doctorId: activeItem.doctorId,
          doctorName: activeItem.doctor?.fullName || user?.name || 'Doctor',
          doctorSpeciality: activeItem.doctor?.speciality || undefined,
          status: 'connected' as const,
          backendStatus: activeItem.status,
          startedAt: Date.now(),
        };
        teleConsultationService.initiateCall(session);
        setActiveCall(session);
        setStage('active');
        return;
      }

      setActiveConsultation(null);
      setActiveCall(null);
      setStage((prev) => (prev === 'ended' ? 'ended' : 'lobby'));
    } catch (err: any) {
      setQueueError(err?.message || 'Failed to load video consultation queue.');
      setStage((prev) => (prev === 'ended' ? 'ended' : 'lobby'));
    }
  }, [user?.name]);

  // Synchronize active consultation session and doctor profile from backend
  useEffect(() => {
    let isMounted = true;

    profileApi
      .getDoctorProfile()
      .then((res) => {
        if (isMounted && res?.data) {
          setDoctorProfile(res.data);
        }
      })
      .catch(() => {});

    syncActiveConsultation();

    const unsubConn = socketService.onConnectionChange((connected) => {
      if (connected && isMounted) {
        syncActiveConsultation();
      }
    });

    const unsubSocket = socketService.subscribeToVideoCallEvents((payload) => {
      if (!isMounted) return;
      if (payload.event === 'call:ended' && activeConsultation?.id === payload.consultationId) {
        if (typeof payload.consultation?.durationSeconds === 'number') {
          setEndedDurationSeconds(payload.consultation.durationSeconds);
        }
        if (typeof payload.consultation?.notes === 'string') {
          setFinalNotesText(payload.consultation.notes);
        }
        setStage('ended');
      } else {
        syncActiveConsultation();
      }
    });

    const unsubAppts = socketService.subscribeToAppointmentEvents(() => {
      if (isMounted) syncActiveConsultation();
    });

    const unsubscribe = teleConsultationService.subscribe((session) => {
      if (!isMounted) return;
      if (session) {
        setActiveCall(session);
        if (session.status === 'ended') {
          if (typeof session.durationSeconds === 'number') {
            setEndedDurationSeconds(session.durationSeconds);
          }
          if (typeof session.notes === 'string') {
            setFinalNotesText(session.notes);
          }
          setStage('ended');
        } else if (session.status === 'rejected') {
          setActiveConsultation(null);
          setStage('lobby');
        }
      }
    });

    return () => {
      isMounted = false;
      unsubConn();
      unsubSocket();
      unsubAppts();
      unsubscribe();
    };
  }, [syncActiveConsultation, activeConsultation?.id]);

  const verifiedConsultationId = activeConsultation?.id || activeCall?.consultationId || null;

  const resolvedDoctorName = useMemo(() => {
    const raw = doctorProfile?.fullName || activeCall?.doctorName || user?.name || 'Attending Physician';
    return raw.startsWith('Dr') || raw === 'Attending Physician' ? raw : `Dr. ${raw}`;
  }, [doctorProfile?.fullName, activeCall?.doctorName, user?.name]);

  const appointment: ConsultationAppointment = useMemo(
    () => ({
      id: verifiedConsultationId || '',
      doctor: {
        id: doctorProfile?.id || activeCall?.doctorId || '',
        name: resolvedDoctorName,
        speciality: doctorProfile?.speciality || activeCall?.doctorSpeciality || 'General Medicine',
        rating: 0,
        experienceYears: Number(doctorProfile?.experienceYears || 0),
        languages: ['English'],
        hospital: doctorProfile?.hospital || 'Clinical Practice',
        avatarUrl: doctorProfile?.photoUrl || activeCall?.doctorAvatar || '',
        bio: doctorProfile?.about || 'Digital Health Tele-Consultation Session',
      },
      date: 'Today · Live Session',
      time: 'In Progress',
      type: 'Video Consultation',
      status: 'In Progress',
      reason: activeConsultation?.reason || 'Tele-consultation, vitals review & digital prescription',
    }),
    [verifiedConsultationId, activeCall, activeConsultation, doctorProfile, resolvedDoctorName]
  );

  const handleLobbyAccept = async (req: VideoConsultationResponse) => {
    if (processingId) return;
    setProcessingId(req.id);
    setQueueError(null);
    try {
      const accepted = await videoConsultationApi.acceptRequest(req.id);
      setActiveConsultation(accepted);
      const session = {
        sessionId: accepted.id,
        consultationId: accepted.id,
        roomId: accepted.roomId || undefined,
        appointmentId: accepted.id,
        patientId: accepted.patientId,
        patientName: accepted.patient?.fullName || req.patient?.fullName || 'Patient',
        patientAvatar: accepted.patient?.avatar || req.patient?.avatar || undefined,
        doctorId: accepted.doctorId,
        doctorName: resolvedDoctorName,
        status: 'connected' as const,
        backendStatus: accepted.status,
        startedAt: Date.now(),
      };
      teleConsultationService.initiateCall(session);
      setActiveCall(session);
      setStage('active');
    } catch (err: any) {
      setQueueError(err?.message || 'Unable to accept video consultation request.');
      await syncActiveConsultation();
    } finally {
      setProcessingId(null);
    }
  };

  const handleLobbyDecline = async (req: VideoConsultationResponse) => {
    if (processingId) return;
    setProcessingId(req.id);
    setQueueError(null);
    try {
      await videoConsultationApi.declineRequest(req.id);
      await syncActiveConsultation();
    } catch (err: any) {
      setQueueError(err?.message || 'Unable to decline video consultation request.');
    } finally {
      setProcessingId(null);
    }
  };

  // DEVICE STATES
  const [cameraEnabled, setCameraEnabled] = useState(true);
  const [micEnabled, setMicEnabled] = useState(true);
  const [speakerEnabled, setSpeakerEnabled] = useState(true);

  // ENDED CALL METRICS
  const [endedDurationSeconds, setEndedDurationSeconds] = useState(0);
  const [finalNotesText, setFinalNotesText] = useState('');

  // MODAL STATES
  const [deviceSettingsOpen, setDeviceSettingsOpen] = useState(false);
  const [technicalIssueOpen, setTechnicalIssueOpen] = useState(false);
  const [confirmLeaveOpen, setConfirmLeaveOpen] = useState(false);
  const [_leaveModalType, setLeaveModalType] = useState<'waiting' | 'active'>('waiting');
  const endingCallRef = useRef(false);

  const patientName = activeConsultation?.patient?.fullName || activeCall?.patientName || 'Patient';
  const patientAvatar = activeConsultation?.patient?.avatar || activeCall?.patientAvatar || '';

  const handleEndCallConfirmed = async (durationSeconds: number, notesText: string) => {
    if (endingCallRef.current) return;
    endingCallRef.current = true;

    try {
      const trimmedNotes = notesText.trim();
      setEndedDurationSeconds(durationSeconds);
      setFinalNotesText(trimmedNotes);

      const consultationId = activeCall?.consultationId || activeConsultation?.id;
      if (consultationId) {
        const ended = await videoConsultationApi
          .endConsultation(consultationId, trimmedNotes || undefined)
          .catch((err) => {
            console.error(err);
            return null;
          });
        if (ended) {
          setEndedDurationSeconds(
            typeof ended.durationSeconds === 'number' ? ended.durationSeconds : durationSeconds
          );
          setFinalNotesText(ended.notes || trimmedNotes);
        }
      }
      teleConsultationService.endCall();

      if (trimmedNotes.length > 0) {
        try {
          const targetPatientId = activeConsultation?.patientId || activeCall?.patientId;
          if (targetPatientId) {
            await recordApi.createMedicalRecord({
              patientId: targetPatientId,
              title: `Doctor Tele-Consultation Summary - ${patientName}`,
              type: 'CONSULTATION',
              hospital: appointment.doctor.hospital,
              status: 'Reviewed',
              notes: trimmedNotes,
            });
          }
        } catch (e) {
          console.error('Failed to persist consultation record to database:', e);
        }
      }

      setStage('ended');
    } finally {
      endingCallRef.current = false;
    }
  };

  return (
    <div className="h-[calc(100vh-4rem)] overflow-y-auto bg-slate-50 dark:bg-[#070c18] text-slate-900 dark:text-white select-none transition-colors duration-300 font-sans pb-16">
      {/* 1. LOADING / QUEUE LOBBY WHEN NO CONFIRMED ACTIVE CONSULTATION */}
      {stage === 'loading' && (
        <div className="max-w-2xl mx-auto mt-12 p-8 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center space-y-3 shadow-sm">
          <RefreshCw className="w-8 h-8 text-teal-500 animate-spin mx-auto" />
          <h3 className="text-base font-extrabold">Checking Active Video Consultations...</h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">Verifying consultation room state from backend.</p>
        </div>
      )}

      {stage === 'lobby' && (
        <div className="max-w-3xl mx-auto p-4 sm:p-8 space-y-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 sm:p-8 shadow-sm space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-teal-500/15 border border-teal-500/30 flex items-center justify-center text-teal-600 dark:text-cyan-400">
                  <Video className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">Video Consultation Queue</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Accept an incoming patient consultation request to open the secure LiveKit video room.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={syncActiveConsultation}
                  className="px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Refresh</span>
                </button>
                <button
                  onClick={() => onNavigate('overview')}
                  className="px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Overview</span>
                </button>
              </div>
            </div>

            {queueError && (
              <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-600 dark:text-rose-300 text-xs font-bold">
                {queueError}
              </div>
            )}

            {pendingRequests.length === 0 ? (
              <div className="py-8 text-center space-y-2">
                <Clock className="w-10 h-10 text-slate-400 mx-auto" />
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">No Incoming Call Ringing Right Now</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                  When a patient joins the video waiting room, the incoming call popup and Accept & Join button will appear here in real time.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {pendingRequests.map((req) => (
                  <div
                    key={req.id}
                    className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="font-extrabold text-sm text-slate-900 dark:text-white">
                          {req.patient?.fullName || 'Patient'}
                        </span>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30">
                          {req.status}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {req.reason || 'Instant Video Consultation'} • ID: {req.id}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => handleLobbyDecline(req)}
                        disabled={processingId === req.id}
                        className="px-3.5 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-900 text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <PhoneOff className="w-3.5 h-3.5" />
                        <span>Decline</span>
                      </button>
                      <button
                        onClick={() => handleLobbyAccept(req)}
                        disabled={processingId === req.id}
                        className="px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <Video className="w-3.5 h-3.5" />
                        <span>{processingId === req.id ? 'Joining...' : 'Accept & Join'}</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {scheduledVideoAppointments.length > 0 && (
              <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Scheduled Video Appointments ({scheduledVideoAppointments.length})
                  </h3>
                  <span className="text-[11px] font-bold text-teal-600 dark:text-cyan-400">
                    Synced from Patient Bookings
                  </span>
                </div>
                <div className="space-y-2.5">
                  {scheduledVideoAppointments.map((apt: any) => (
                    <div
                      key={apt.id}
                      className="p-4 rounded-2xl border border-teal-200/70 dark:border-teal-800/40 bg-teal-50/40 dark:bg-teal-950/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-extrabold text-sm text-slate-900 dark:text-white">
                            {apt.patient?.fullName || 'Patient'}
                          </span>
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-teal-500/15 text-teal-700 dark:text-teal-300 border border-teal-500/30">
                            {apt.status}
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-300">
                          {new Date(apt.appointmentDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })} • {apt.slotTime} • {apt.reason || 'Video Consultation'}
                        </p>
                      </div>
                      <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                        Awaiting patient to start call
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 2. WAITING ROOM STAGE */}
      {stage === 'waiting' && (
        <div className="p-3 sm:p-6 max-w-2xl mx-auto">
          <WaitingRoom
            appointment={appointment}
            cameraEnabled={cameraEnabled}
            micEnabled={micEnabled}
            onToggleCamera={() => setCameraEnabled(!cameraEnabled)}
            onToggleMic={() => setMicEnabled(!micEnabled)}
            consultationId={verifiedConsultationId}
            onLeaveWaitingRoom={() => {
              teleConsultationService.rejectCall();
              setLeaveModalType('waiting');
              setConfirmLeaveOpen(true);
            }}
          />
        </div>
      )}

      {/* 3. ACTIVE CONSULTATION ROOM STAGE */}
      {stage === 'active' && verifiedConsultationId && activeConsultation && ACTIVE_DOCTOR_ROOM_STATUSES.includes(activeConsultation.status) && (
        <ActiveConsultationRoom
          appointment={appointment}
          consultationId={verifiedConsultationId}
          roomId={activeConsultation.roomId || activeCall?.roomId || null}
          cameraEnabled={cameraEnabled}
          micEnabled={micEnabled}
          speakerEnabled={speakerEnabled}
          onToggleCamera={() => setCameraEnabled(!cameraEnabled)}
          onToggleMic={() => setMicEnabled(!micEnabled)}
          onToggleSpeaker={() => setSpeakerEnabled(!speakerEnabled)}
          onOpenReportIssue={() => setTechnicalIssueOpen(true)}
          onOpenDeviceSettings={() => setDeviceSettingsOpen(true)}
          onEndCall={(dur, notes) => {
            setEndedDurationSeconds(dur);
            setFinalNotesText(notes);
            setLeaveModalType('active');
            setConfirmLeaveOpen(true);
          }}
          onNavigateRecords={() => onNavigate('prescriptions')}
          currentRole="Doctor"
          currentUserName={appointment.doctor.name}
          remoteUserName={patientName}
          remoteUserAvatar={patientAvatar}
          remoteUserRoleTitle={`Patient · ${patientName}`}
        />
      )}

      {/* 4. CONSULTATION ENDED STAGE */}
      {stage === 'ended' && (
        <div className="p-3 sm:p-6 max-w-2xl mx-auto">
          <ConsultationEndedScreen
            appointment={appointment}
            durationSeconds={endedDurationSeconds}
            notesText={finalNotesText}
            onNavigateRecords={() => onNavigate('prescriptions')}
            onNavigateAppointments={() => onNavigate('appointments')}
            onNavigateDashboard={() => onNavigate('overview')}
          />
        </div>
      )}

      {/* MODALS */}
      <DeviceSettingsDrawer
        isOpen={deviceSettingsOpen}
        onClose={() => setDeviceSettingsOpen(false)}
      />

      <TechnicalIssueModal
        isOpen={technicalIssueOpen}
        onClose={() => setTechnicalIssueOpen(false)}
        onSubmitted={() => { }}
      />

      <ConfirmLeaveModal
        isOpen={confirmLeaveOpen}
        title="End Video Consultation Session?"
        message="Are you sure you want to exit? Your clinical consultation notes and conversation log will be safely recorded."
        confirmLabel="Exit & Save Session"
        onClose={() => setConfirmLeaveOpen(false)}
        onConfirm={() => handleEndCallConfirmed(endedDurationSeconds, finalNotesText)}
      />
    </div>
  );
};
