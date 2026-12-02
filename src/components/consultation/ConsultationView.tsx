import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { RefreshCw, Users, Calendar } from 'lucide-react';
import type { ConsultationAppointment, ConsultationDoctor } from './consultationData';
import { PreCallScreen } from './PreCallScreen';
import { WaitingRoom } from './WaitingRoom';
import { ActiveConsultationRoom } from './ActiveConsultationRoom';
import { ConsultationEndedScreen } from './ConsultationEndedScreen';
import { DeviceSettingsDrawer } from './DeviceSettingsDrawer';
import { TechnicalIssueModal } from './TechnicalIssueModal';
import { ConfirmLeaveModal } from './ConfirmLeaveModal';
import { teleConsultationService } from '../../services/teleConsultationService';
import { globalNotificationService } from '../../services/globalNotificationService';
import { videoConsultationApi, type VideoConsultationResponse } from '../../services/videoConsultationApi';

interface UserProfile {
  name: string;
  email: string;
  role: string;
  abhaId: string;
  bloodGroup: string;
  age: number;
}

interface ConsultationViewProps {
  user?: UserProfile;
  onNavigate: (page: string) => void;
}

const ACTIVE_ROOM_STATUSES = ['ACCEPTED', 'WAITING_FOR_PATIENT', 'WAITING_FOR_DOCTOR', 'IN_PROGRESS'];

function mapBackendDoctorToUi(doc: any, fallbackDoctors: ConsultationDoctor[] = []): ConsultationDoctor {
  const matched = fallbackDoctors.find((d) => d.id === doc?.id);
  if (matched) return matched;
  return {
    id: doc?.id || '',
    name: doc?.fullName || doc?.name || 'Doctor',
    speciality: doc?.speciality || 'General Medicine',
    rating: doc?.rating ?? 0,
    experienceYears: doc?.experienceYears || 0,
    languages: Array.isArray(doc?.languages) ? doc.languages : [],
    hospital: doc?.hospital || 'Clinic',
    avatarUrl: doc?.avatarUrl || doc?.photoUrl || '',
    bio: doc?.bio || doc?.about || '',
  };
}

export const ConsultationView: React.FC<ConsultationViewProps> = ({
  user,
  onNavigate,
}) => {
  // WORKFLOW STAGES: 'preCall' | 'waiting' | 'active' | 'ended'
  const [stage, setStage] = useState<'preCall' | 'waiting' | 'active' | 'ended'>('preCall');

  const patientName = user?.name || 'Patient';

  // REAL REGISTERED DOCTORS & RECOVERED CONSULTATION STATE
  const [availableDoctors, setAvailableDoctors] = useState<ConsultationDoctor[]>([]);
  const [doctorsLoading, setDoctorsLoading] = useState(true);
  const [doctorsError, setDoctorsError] = useState<string | null>(null);
  const [selectedDoctor, setSelectedDoctor] = useState<ConsultationDoctor | null>(null);
  const [currentConsultationId, setCurrentConsultationId] = useState<string | null>(null);

  const loadDoctorsAndRecoverSession = useCallback(async () => {
    setDoctorsLoading(true);
    setDoctorsError(null);
    try {
      const [docs, patientReqs] = await Promise.all([
        videoConsultationApi.getAvailableDoctors(),
        videoConsultationApi.getPatientRequests().catch(() => [] as VideoConsultationResponse[]),
      ]);

      const realDocs = Array.isArray(docs) ? docs : [];
      setAvailableDoctors(realDocs);

      // Recover active DB consultation on mount / page refresh
      const activeRoomReq = patientReqs.find((r) => ACTIVE_ROOM_STATUSES.includes(r.status));
      const pendingReq = patientReqs.find((r) => r.status === 'PENDING');
      const recovered = activeRoomReq || pendingReq;

      if (recovered && recovered.doctor?.id) {
        const recoveredDoc = mapBackendDoctorToUi(recovered.doctor, realDocs);
        setSelectedDoctor(recoveredDoc);
        setCurrentConsultationId(recovered.id);

        const isRoomActive = ACTIVE_ROOM_STATUSES.includes(recovered.status);
        teleConsultationService.initiateCall({
          consultationId: recovered.id,
          roomId: recovered.roomId || undefined,
          patientId: recovered.patientId,
          patientName,
          doctorId: recovered.doctorId,
          doctorName: recoveredDoc.name,
          doctorSpeciality: recoveredDoc.speciality,
          doctorAvatar: recoveredDoc.avatarUrl,
          status: isRoomActive ? 'connected' : 'calling',
          backendStatus: recovered.status,
        });

        setStage(isRoomActive ? 'active' : 'waiting');
        return;
      }

      const targetFromNavigation = teleConsultationService.consumePendingDoctorTarget();

      if (realDocs.length > 0) {
        setSelectedDoctor((prev) => {
          if (targetFromNavigation?.doctorId) {
            const targeted = realDocs.find((d) => d.id === targetFromNavigation.doctorId);
            if (targeted) return targeted;
          }
          if (prev && realDocs.some((d) => d.id === prev.id)) {
            return realDocs.find((d) => d.id === prev.id) || realDocs[0];
          }
          return realDocs[0];
        });
      } else {
        setSelectedDoctor(null);
      }
    } catch (err: any) {
      setDoctorsError(err?.message || 'Unable to load available doctors from server.');
    } finally {
      setDoctorsLoading(false);
    }
  }, [patientName]);

  useEffect(() => {
    loadDoctorsAndRecoverSession();
  }, [loadDoctorsAndRecoverSession]);

  const appointment: ConsultationAppointment | null = useMemo(() => {
    if (!selectedDoctor) return null;
    return {
      id: currentConsultationId || '',
      doctor: selectedDoctor,
      date: 'Today · Live Session',
      time: currentConsultationId ? 'Active Session' : 'Instant Consultation',
      type: 'Video Consultation',
      status: stage === 'ended' ? 'Completed' : stage === 'active' ? 'In Progress' : 'Confirmed',
      reason: 'Video Consultation',
    };
  }, [selectedDoctor, currentConsultationId, stage]);

  const handleSelectDoctor = (doctor: ConsultationDoctor) => {
    setRequestError(null);
    setSelectedDoctor(doctor);
  };

  // DEVICE STATES
  const [cameraEnabled, setCameraEnabled] = useState(true);
  const [micEnabled, setMicEnabled] = useState(true);
  const [speakerEnabled, setSpeakerEnabled] = useState(true);

  // ENDED CALL METRICS
  const [endedDurationSeconds, setEndedDurationSeconds] = useState(0);
  const [finalNotesText, setFinalNotesText] = useState('');

  // MODAL & ERROR STATES
  const [deviceSettingsOpen, setDeviceSettingsOpen] = useState(false);
  const [technicalIssueOpen, setTechnicalIssueOpen] = useState(false);
  const [confirmLeaveOpen, setConfirmLeaveOpen] = useState(false);
  const [leaveModalType, setLeaveModalType] = useState<'waiting' | 'active'>('waiting');
  const [requestError, setRequestError] = useState<string | null>(null);
  const [isRequesting, setIsRequesting] = useState(false);
  const endingCallRef = useRef(false);

  // Listen for doctor answer via real-time teleConsultationService
  useEffect(() => {
    const unsubscribe = teleConsultationService.subscribe((session) => {
      if (!session) return;
      if (currentConsultationId && session.consultationId && session.consultationId !== currentConsultationId) {
        return;
      }

      if (session.status === 'connected' && session.consultationId) {
        setRequestError(null);
        setCurrentConsultationId(session.consultationId);
        setStage('active');
      } else if (session.status === 'rejected') {
        setRequestError(
          session.backendStatus === 'DECLINED'
            ? 'The doctor declined the video consultation request.'
            : session.backendStatus === 'EXPIRED'
            ? 'The video consultation request expired.'
            : 'The consultation request was cancelled.'
        );
        setCurrentConsultationId(null);
        setStage('preCall');
      } else if (session.status === 'ended' && stage === 'active') {
        if (typeof session.durationSeconds === 'number') {
          setEndedDurationSeconds(session.durationSeconds);
        }
        if (typeof session.notes === 'string') {
          setFinalNotesText(session.notes);
        }
        setStage('ended');
      }
    });

    return () => unsubscribe();
  }, [currentConsultationId, stage]);

  // Fallback polling while waiting in PENDING state so missed socket events still advance or reset cleanly
  useEffect(() => {
    if (stage !== 'waiting' || !currentConsultationId) return;

    let cancelled = false;
    const pollStatus = async () => {
      try {
        const consultation = await videoConsultationApi.getById(currentConsultationId);
        if (cancelled || !consultation) return;

        if (
          consultation.status === 'ACCEPTED' ||
          consultation.status === 'WAITING_FOR_PATIENT' ||
          consultation.status === 'WAITING_FOR_DOCTOR' ||
          consultation.status === 'IN_PROGRESS'
        ) {
          teleConsultationService.acceptCall(consultation.roomId || undefined, consultation.status);
          setStage('active');
        } else if (
          consultation.status === 'DECLINED' ||
          consultation.status === 'CANCELLED' ||
          consultation.status === 'EXPIRED'
        ) {
          teleConsultationService.rejectCall();
          setCurrentConsultationId(null);
          setRequestError(
            consultation.status === 'DECLINED'
              ? 'The doctor declined the video consultation request.'
              : consultation.status === 'EXPIRED'
              ? 'The consultation request expired before being accepted.'
              : 'The consultation request was cancelled.'
          );
          setStage('preCall');
        } else if (consultation.status === 'COMPLETED') {
          teleConsultationService.endCall();
          setStage('ended');
        }
      } catch {
        // Silent retry on next interval
      }
    };

    const interval = setInterval(pollStatus, 3000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [stage, currentConsultationId]);

  const handleJoinWaitingRoom = async () => {
    if (isRequesting) return;
    if (!selectedDoctor?.id) {
      setRequestError('Please select an active doctor before starting a video consultation.');
      return;
    }

    setRequestError(null);
    setIsRequesting(true);

    try {
      const created = await videoConsultationApi.createRequest(selectedDoctor.id, 'Video Consultation');
      if (!created?.id) {
        throw new Error('Failed to create video consultation request.');
      }

      setCurrentConsultationId(created.id);

      teleConsultationService.initiateCall({
        consultationId: created.id,
        roomId: created.roomId || undefined,
        patientId: created.patientId || '',
        patientName: patientName,
        doctorId: created.doctorId || selectedDoctor.id,
        doctorName: selectedDoctor.name,
        doctorSpeciality: selectedDoctor.speciality,
        doctorAvatar: selectedDoctor.avatarUrl,
        status: 'calling',
        backendStatus: created.status,
      });

      globalNotificationService.dispatchNotification({
        id: `call-${created.id}`,
        title: 'Incoming Video Consultation Call',
        message: `${patientName} is calling for an instant video consultation with ${selectedDoctor.name}.`,
        recipientRole: 'DOCTOR',
        type: 'VIDEO_CALL',
        priority: 'EMERGENCY',
        timestamp: new Date().toISOString(),
        read: false,
        relatedRoute: '/doctor/dashboard',
      });

      setStage('waiting');
    } catch (err: any) {
      if (err?.status === 409 && err?.data?.consultation?.id) {
        const existing = err.data.consultation;
        const resolvedDoc = existing.doctor?.id
          ? mapBackendDoctorToUi(existing.doctor, availableDoctors)
          : selectedDoctor;
        setSelectedDoctor(resolvedDoc);
        setCurrentConsultationId(existing.id);

        if (existing.status === 'PENDING') {
          teleConsultationService.initiateCall({
            consultationId: existing.id,
            roomId: existing.roomId || undefined,
            patientId: existing.patientId || '',
            patientName: patientName,
            doctorId: existing.doctorId || resolvedDoc.id,
            doctorName: resolvedDoc.name,
            doctorSpeciality: resolvedDoc.speciality,
            status: 'calling',
            backendStatus: existing.status,
          });
          setStage('waiting');
          return;
        }

        if (ACTIVE_ROOM_STATUSES.includes(existing.status)) {
          teleConsultationService.initiateCall({
            consultationId: existing.id,
            roomId: existing.roomId || undefined,
            patientId: existing.patientId || '',
            patientName: patientName,
            doctorId: existing.doctorId || resolvedDoc.id,
            doctorName: resolvedDoc.name,
            doctorSpeciality: resolvedDoc.speciality,
            status: 'connected',
            backendStatus: existing.status,
          });
          setStage('active');
          return;
        }
      }

      setRequestError(err?.message || 'Unable to start video consultation request. Please try again.');
    } finally {
      setIsRequesting(false);
    }
  };

  const handleEndCallConfirmed = async (durationSeconds: number, notesText: string) => {
    if (endingCallRef.current) return;
    endingCallRef.current = true;

    try {
      setEndedDurationSeconds(durationSeconds);
      setFinalNotesText('');

      if (currentConsultationId) {
        const ended = await videoConsultationApi.endConsultation(currentConsultationId).catch((err) => {
          console.error(err);
          return null;
        });
        if (ended) {
          setEndedDurationSeconds(
            typeof ended.durationSeconds === 'number' ? ended.durationSeconds : durationSeconds
          );
          setFinalNotesText(ended.notes || '');
        }
      }
      teleConsultationService.endCall();
      setStage('ended');
    } finally {
      endingCallRef.current = false;
    }
  };

  return (
    <div className="min-h-screen bg-transparent text-slate-900 dark:text-white select-none transition-colors duration-300 font-sans pb-16">
      {/* 1. PRE-CALL STAGE */}
      {stage === 'preCall' && (
        <div className="p-2 sm:p-4">
          {(requestError || doctorsError) && (
            <div className="max-w-6xl mx-auto mb-4 p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 text-rose-700 dark:text-rose-300 text-xs font-bold flex items-center justify-between gap-3">
              <span>{requestError || doctorsError}</span>
              <button
                onClick={() => {
                  setRequestError(null);
                  setDoctorsError(null);
                }}
                className="px-2.5 py-1 rounded-lg bg-rose-100 dark:bg-rose-900/50 hover:bg-rose-200 cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          {doctorsLoading && !appointment ? (
            <div className="max-w-2xl mx-auto mt-10 p-8 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center space-y-3 shadow-sm">
              <RefreshCw className="w-8 h-8 text-teal-500 animate-spin mx-auto" />
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white">Loading Available Doctors...</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Checking active physicians and any in-progress consultations.
              </p>
            </div>
          ) : !appointment ? (
            <div className="max-w-2xl mx-auto mt-10 p-8 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center space-y-4 shadow-sm">
              <div className="w-14 h-14 rounded-2xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center mx-auto text-slate-400">
                <Users className="w-7 h-7" />
              </div>
              <div className="space-y-1">
                <h3 className="text-lg font-extrabold text-slate-900 dark:text-white">No Active Doctors Available</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                  {doctorsError || 'There are currently no registered active doctors available for video consultation.'}
                </p>
              </div>
              <div className="flex items-center justify-center gap-3 pt-2">
                <button
                  onClick={loadDoctorsAndRecoverSession}
                  className="px-4 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Retry</span>
                </button>
                <button
                  onClick={() => onNavigate('appointments')}
                  className="px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Calendar className="w-3.5 h-3.5" />
                  <span>View Appointments</span>
                </button>
              </div>
            </div>
          ) : (
            <PreCallScreen
              appointment={appointment}
              availableDoctors={availableDoctors}
              doctorsLoading={doctorsLoading}
              isSubmittingRequest={isRequesting}
              cameraEnabled={cameraEnabled}
              micEnabled={micEnabled}
              speakerEnabled={speakerEnabled}
              onToggleCamera={() => setCameraEnabled(!cameraEnabled)}
              onToggleMic={() => setMicEnabled(!micEnabled)}
              onToggleSpeaker={() => setSpeakerEnabled(!speakerEnabled)}
              onOpenDeviceSettings={() => setDeviceSettingsOpen(true)}
              onJoinWaitingRoom={handleJoinWaitingRoom}
              onNavigateAppointments={() => onNavigate('appointments')}
              onSelectDoctor={handleSelectDoctor}
            />
          )}
        </div>
      )}

      {/* 2. WAITING ROOM STAGE */}
      {stage === 'waiting' && appointment && (
        <div className="p-2 sm:p-4">
          <WaitingRoom
            appointment={appointment}
            cameraEnabled={cameraEnabled}
            micEnabled={micEnabled}
            onToggleCamera={() => setCameraEnabled(!cameraEnabled)}
            onToggleMic={() => setMicEnabled(!micEnabled)}
            consultationId={currentConsultationId}
            onLeaveWaitingRoom={() => {
              setLeaveModalType('waiting');
              setConfirmLeaveOpen(true);
            }}
          />
        </div>
      )}

      {/* 3. ACTIVE CONSULTATION ROOM STAGE (Patient view: Doctor in center, Patient in self video) */}
      {stage === 'active' && appointment && currentConsultationId && (
        <ActiveConsultationRoom
          appointment={appointment}
          consultationId={currentConsultationId}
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
          onNavigateRecords={() => onNavigate('records')}
          currentRole="Patient"
          currentUserName={patientName}
          remoteUserName={appointment.doctor.name}
          remoteUserAvatar={appointment.doctor.avatarUrl}
          remoteUserRoleTitle={`${appointment.doctor.speciality} · ${appointment.doctor.hospital}`}
        />
      )}

      {/* 4. CONSULTATION ENDED STAGE */}
      {stage === 'ended' && appointment && (
        <div className="p-2 sm:p-4">
          <ConsultationEndedScreen
            appointment={appointment}
            durationSeconds={endedDurationSeconds}
            notesText={finalNotesText}
            onNavigateRecords={() => onNavigate('records')}
            onNavigateAppointments={() => onNavigate('appointments')}
            onNavigateDashboard={() => onNavigate('dashboard')}
            onStartNewConsultation={() => {
              setCurrentConsultationId(null);
              setRequestError(null);
              setStage('preCall');
            }}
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
        onSubmitted={() => {}}
      />

      <ConfirmLeaveModal
        isOpen={confirmLeaveOpen}
        title={leaveModalType === 'waiting' ? 'Leave Waiting Room?' : 'End Consultation?'}
        message={
          leaveModalType === 'waiting'
            ? 'Leaving the waiting room will cancel your current slot in line.'
            : 'Are you sure you want to exit? Your consultation summary and notes will be safely saved.'
        }
        confirmLabel={leaveModalType === 'waiting' ? 'Leave Queue' : 'End Call'}
        onClose={() => setConfirmLeaveOpen(false)}
        onConfirm={() => {
          if (leaveModalType === 'waiting') {
            const idToCancel = currentConsultationId;
            setCurrentConsultationId(null);
            if (idToCancel) {
              videoConsultationApi.cancelRequest(idToCancel).catch(console.error);
            }
            teleConsultationService.rejectCall();
            setStage('preCall');
          } else {
            handleEndCallConfirmed(endedDurationSeconds, finalNotesText);
          }
        }}
      />
    </div>
  );
};
