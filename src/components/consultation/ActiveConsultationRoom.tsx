import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Mic,
  MicOff,
  Camera,
  CameraOff,
  Volume2,
  VolumeX,
  Monitor,
  MessageSquare,
  FileText,
  Paperclip,
  MoreVertical,
  PhoneOff,
  Send,
  X,
  User,
  Wifi,
  Sparkles,
  HelpCircle,
  AlertTriangle,
  Info,
  CheckCircle2
} from 'lucide-react';
import { Room, RoomEvent, VideoPresets, Track, RemoteParticipant, RemoteTrackPublication, RemoteTrack, createLocalVideoTrack, ConnectionState } from 'livekit-client';
import type { ConsultationAppointment, ChatMessage, SharedDocument } from './consultationData';
import { MOCK_SHARED_DOCUMENTS } from './consultationData';
import { teleConsultationService, type CallChatMessage } from '../../services/teleConsultationService';
import { socketService } from '../../services/socketService';
import { videoConsultationApi } from '../../services/videoConsultationApi';

interface ActiveConsultationRoomProps {
  appointment: ConsultationAppointment;
  consultationId?: string | null;
  roomId?: string | null;
  cameraEnabled: boolean;
  micEnabled: boolean;
  speakerEnabled: boolean;
  onToggleCamera: () => void;
  onToggleMic: () => void;
  onToggleSpeaker: () => void;
  onOpenReportIssue: () => void;
  onOpenDeviceSettings: () => void;
  onEndCall: (durationSeconds: number, notes: string) => void;
  onNavigateRecords: () => void;
  currentRole?: 'Doctor' | 'Patient';
  currentUserName?: string;
  remoteUserName?: string;
  remoteUserAvatar?: string;
  remoteUserRoleTitle?: string;
}

export const ActiveConsultationRoom: React.FC<ActiveConsultationRoomProps> = ({
  appointment,
  consultationId: propConsultationId,
  roomId: propRoomId,
  cameraEnabled,
  micEnabled,
  speakerEnabled,
  onToggleCamera,
  onToggleMic,
  onToggleSpeaker,
  onOpenReportIssue,
  onOpenDeviceSettings,
  onEndCall,
  onNavigateRecords: _onNavigateRecords,
  currentRole = 'Patient',
  currentUserName,
  remoteUserName,
  remoteUserAvatar,
  remoteUserRoleTitle,
}) => {
  // LIVE TIMER TICKER
  const [callSeconds, setCallSeconds] = useState(1);

  // CONTROL STATES
  const [screenSharing, setScreenSharing] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState<'Excellent' | 'Good' | 'Poor' | 'Connecting' | 'Failed'>('Connecting');
  const [hasRemoteVideo, setHasRemoteVideo] = useState(false);
  const [hasLocalVideo, setHasLocalVideo] = useState(false);
  const [remoteParticipantConnected, setRemoteParticipantConnected] = useState(false);
  const [audioPlaybackBlocked, setAudioPlaybackBlocked] = useState(false);
  const [mediaPermissionError, setMediaPermissionError] = useState<string | null>(null);

  // RIGHT PANEL STATES ('chat' | 'notes' | 'documents' | 'details' | null)
  const [activePanel, setActivePanel] = useState<'chat' | 'notes' | 'documents' | 'details' | null>('chat');

  // SHARED REAL-TIME CHAT STATE
  const [messages, setMessages] = useState<CallChatMessage[]>([]);
  const [inputMessage, setInputMessage] = useState('');
  const [unreadCount, setUnreadCount] = useState(0);

  // NOTES STATE
  const [notesText, setNotesText] = useState('');
  const [hasEditedNotes, setHasEditedNotes] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // MORE MENU DROPDOWN
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [shortcutsModalOpen, setShortcutsModalOpen] = useState(false);

  // WEBRTC REFS
  const selfVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const remoteAudioContainerRef = useRef<HTMLDivElement>(null);
  const remoteAudioElementsRef = useRef<Map<string, HTMLAudioElement>>(new Map());
  const chatBottomRef = useRef<HTMLDivElement>(null);

  // LIVEKIT & PROP REFS
  const roomRef = useRef<Room | null>(null);
  const joinedConsultationRef = useRef<string | null>(null);
  const cameraOpLockRef = useRef<boolean>(false);
  const speakerEnabledRef = useRef<boolean>(speakerEnabled);
  const cameraEnabledRef = useRef<boolean>(cameraEnabled);
  const micEnabledRef = useRef<boolean>(micEnabled);
  const onToggleCameraRef = useRef(onToggleCamera);
  speakerEnabledRef.current = speakerEnabled;
  cameraEnabledRef.current = cameraEnabled;
  micEnabledRef.current = micEnabled;
  onToggleCameraRef.current = onToggleCamera;

  // Determine identities
  const isDoctor = currentRole === 'Doctor';
  const myName = currentUserName || (isDoctor ? appointment.doctor.name : 'Helen Persia');
  const otherPartyName = remoteUserName || (isDoctor ? 'Helen Persia' : appointment.doctor.name);
  const otherPartyAvatar = remoteUserAvatar || (isDoctor
    ? 'https://images.unsplash.com/photo-1544005313-94ddf0286df2?auto=format&fit=crop&w=600&q=80'
    : appointment.doctor.avatarUrl);
  const otherPartyTitle = remoteUserRoleTitle || (isDoctor ? 'Patient · Helen Persia (ABHA Verified)' : appointment.doctor.speciality);

  // Subscribe to real-time sync chat & recover MySQL chat history on mount / reconnect
  useEffect(() => {
    const targetId = propConsultationId || teleConsultationService.getActiveSession()?.consultationId;
    const unsub = teleConsultationService.subscribeChat((chatList) => {
      setMessages(chatList);
      setTimeout(() => {
        chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
      }, 100);
    }, targetId || undefined);

    const unsubConn = socketService.onConnectionChange((connected) => {
      if (connected && targetId) {
        teleConsultationService.loadChatMessages(targetId).catch(() => {});
      }
    });

    return () => {
      unsub();
      unsubConn();
    };
  }, [propConsultationId]);

  // Call timer effect
  useEffect(() => {
    const timer = setInterval(() => {
      setCallSeconds((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // LiveKit Room Connection & Real-Time Audio/Video Initialization
  useEffect(() => {
    let isMounted = true;
    let activeRoom: Room | null = null;

    const cleanupRemoteAudio = (trackKey?: string) => {
      if (trackKey) {
        const el = remoteAudioElementsRef.current.get(trackKey);
        if (el) {
          el.srcObject = null;
          el.remove();
          remoteAudioElementsRef.current.delete(trackKey);
        }
        return;
      }
      remoteAudioElementsRef.current.forEach((el) => {
        el.srcObject = null;
        el.remove();
      });
      remoteAudioElementsRef.current.clear();
    };

    const syncRemoteVideoFallback = (targetRoom: Room) => {
      let hasSubscribedRemoteVideo = false;
      targetRoom.remoteParticipants.forEach((p) => {
        p.videoTrackPublications.forEach((pub) => {
          if (pub.track && pub.isSubscribed && !pub.isMuted && !pub.track.isMuted && remoteVideoRef.current) {
            pub.track.attach(remoteVideoRef.current);
            remoteVideoRef.current.play().catch(() => {});
            hasSubscribedRemoteVideo = true;
          }
        });
      });
      setHasRemoteVideo(hasSubscribedRemoteVideo);
      if (!hasSubscribedRemoteVideo && remoteVideoRef.current) {
        remoteVideoRef.current.srcObject = null;
      }
    };

    const attachRemoteAudioTrack = (track: RemoteTrack, key: string) => {
      if (!remoteAudioContainerRef.current) return;
      cleanupRemoteAudio(key);
      const audioEl = document.createElement('audio');
      audioEl.autoplay = true;
      (audioEl as any).playsInline = true;
      audioEl.muted = !speakerEnabledRef.current;
      audioEl.dataset.trackSid = key;
      track.attach(audioEl);
      remoteAudioContainerRef.current.appendChild(audioEl);
      remoteAudioElementsRef.current.set(key, audioEl);
      audioEl.play().catch((err) => {
        console.warn('[LiveKit] Audio autoplay prevented by browser policy:', err);
        if (isMounted) setAudioPlaybackBlocked(true);
      });
    };

    const attachLocalCameraTrack = (targetRoom: Room) => {
      const pub = targetRoom.localParticipant.getTrackPublication(Track.Source.Camera);
      const videoTrack = pub?.videoTrack;
      if (videoTrack && !pub?.isMuted && selfVideoRef.current) {
        videoTrack.detach(selfVideoRef.current);
        videoTrack.attach(selfVideoRef.current);
        selfVideoRef.current.play().catch(() => {});
        setHasLocalVideo(true);
        return true;
      }
      return false;
    };

    const formatCameraErrorMessage = (err: any): string => {
      const name = err?.name || '';
      const msg = String(err?.message || '').toLowerCase();
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || msg.includes('permission')) {
        return 'Camera permission denied. Allow camera access in browser site settings, then click the Camera button to retry.';
      }
      if (name === 'NotReadableError' || name === 'TrackStartError' || msg.includes('in use') || msg.includes('could not start video')) {
        return 'Camera is currently in use by another app or browser window. Turn off the other camera, then click the Camera button to retry.';
      }
      if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || msg.includes('not found')) {
        return 'No camera device detected. Audio consultation remains active.';
      }
      return 'Camera unavailable or permission denied. Audio consultation remains active.';
    };

    const enableCameraWithFallback = async (targetRoom: Room): Promise<boolean> => {
      if (cameraOpLockRef.current) return false;
      cameraOpLockRef.current = true;
      try {
        // Attempt 1: Default room preset (720p)
        try {
          await targetRoom.localParticipant.setCameraEnabled(true);
          if (!isMounted || targetRoom.state !== ConnectionState.Connected) return false;
          if (attachLocalCameraTrack(targetRoom)) {
            setMediaPermissionError(null);
            return true;
          }
        } catch (firstErr: any) {
          if (!isMounted || targetRoom.state !== ConnectionState.Connected) return false;
          const errName = firstErr?.name || '';
          if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
            throw firstErr;
          }
          // Wait briefly for PreCallScreen/Windows DirectShow release before fallback capture
          await new Promise((r) => setTimeout(r, 450));
          if (!isMounted || targetRoom.state !== ConnectionState.Connected) return false;

          // Attempt 2: Lower preset (360p)
          try {
            await targetRoom.localParticipant.setCameraEnabled(true, {
              resolution: VideoPresets.h360.resolution,
            });
            if (!isMounted) return false;
            if (attachLocalCameraTrack(targetRoom)) {
              setMediaPermissionError(null);
              return true;
            }
          } catch {
            // Attempt 3: Plain getUserMedia fallback without rigid constraints
            const rawTrack = await createLocalVideoTrack({ resolution: undefined });
            if (!isMounted || targetRoom.state !== ConnectionState.Connected) {
              rawTrack.stop();
              return false;
            }
            rawTrack.source = Track.Source.Camera;
            await targetRoom.localParticipant.publishTrack(rawTrack);
            if (attachLocalCameraTrack(targetRoom)) {
              setMediaPermissionError(null);
              return true;
            }
          }
        }
        return attachLocalCameraTrack(targetRoom);
      } catch (camErr: any) {
        console.warn('[LiveKit] Camera enable error:', camErr);
        if (isMounted) {
          setHasLocalVideo(false);
          setMediaPermissionError(formatCameraErrorMessage(camErr));
          if (cameraEnabledRef.current) {
            onToggleCameraRef.current();
          }
        }
        return false;
      } finally {
        cameraOpLockRef.current = false;
      }
    };

    const connectLiveKit = async () => {
      try {
        setConnectionStatus('Connecting');
        setMediaPermissionError(null);
        setAudioPlaybackBlocked(false);

        // 1. Resolve verified VideoConsultation DB ID from props, active session, or backend lookup
        let consultationId = propConsultationId || teleConsultationService.getActiveSession()?.consultationId || null;

        if (!consultationId) {
          try {
            if (isDoctor) {
              const reqs = await videoConsultationApi.getDoctorRequests();
              const activeReq = reqs.find(
                (r: any) =>
                  r.status === 'ACCEPTED' ||
                  r.status === 'IN_PROGRESS' ||
                  r.status === 'WAITING_FOR_DOCTOR' ||
                  r.status === 'WAITING_FOR_PATIENT'
              );
              if (activeReq) consultationId = activeReq.id;
            } else {
              const reqs = await videoConsultationApi.getPatientRequests();
              const activeReq = reqs.find(
                (r: any) =>
                  r.status === 'ACCEPTED' ||
                  r.status === 'IN_PROGRESS' ||
                  r.status === 'WAITING_FOR_PATIENT' ||
                  r.status === 'WAITING_FOR_DOCTOR'
              );
              if (activeReq) consultationId = activeReq.id;
            }
          } catch (e) {
            console.warn('[LiveKit] Fallback request query failed:', e);
          }
        }

        if (!consultationId) {
          if (!isMounted) return;
          setConnectionStatus('Failed');
          setMediaPermissionError('No confirmed video consultation ID found. Waiting for doctor acceptance.');
          return;
        }

        // 2. Verify backend status and fetch authenticated LiveKit token before connecting
        const tokenData = await videoConsultationApi.getLiveKitToken(consultationId);
        if (!isMounted) return;

        // Join room on Socket.IO using confirmed consultation/room identity
        socketService.joinCallRoom(consultationId, tokenData.roomName || propRoomId || teleConsultationService.getActiveSession()?.roomId);

        // 3. Initialize LiveKit Client Room
        activeRoom = new Room({
          adaptiveStream: true,
          dynacast: true,
          stopLocalTrackOnUnpublish: true,
          videoCaptureDefaults: {
            resolution: VideoPresets.h720.resolution,
          },
        });

        // 4. Register LiveKit Lifecycle, Participant & Track Listeners
        activeRoom.on(RoomEvent.Connected, () => {
          if (!isMounted || !activeRoom) return;
          setConnectionStatus('Excellent');
          setRemoteParticipantConnected(activeRoom.remoteParticipants.size > 0);
          setAudioPlaybackBlocked(!activeRoom.canPlaybackAudio);
        });

        activeRoom.on(RoomEvent.Reconnecting, () => {
          if (!isMounted) return;
          setConnectionStatus('Connecting');
        });

        activeRoom.on(RoomEvent.Reconnected, () => {
          if (!isMounted || !activeRoom) return;
          setConnectionStatus('Excellent');
          setRemoteParticipantConnected(activeRoom.remoteParticipants.size > 0);
          syncRemoteVideoFallback(activeRoom);
        });

        activeRoom.on(RoomEvent.Disconnected, () => {
          if (!isMounted) return;
          setConnectionStatus('Poor');
          setRemoteParticipantConnected(false);
          setHasRemoteVideo(false);
          cleanupRemoteAudio();
        });

        activeRoom.on(RoomEvent.ParticipantConnected, () => {
          if (!isMounted || !activeRoom) return;
          setRemoteParticipantConnected(activeRoom.remoteParticipants.size > 0);
        });

        activeRoom.on(RoomEvent.ParticipantDisconnected, (participant: RemoteParticipant) => {
          if (!isMounted || !activeRoom) return;
          participant.audioTrackPublications.forEach((pub) => {
            if (pub.trackSid) cleanupRemoteAudio(pub.trackSid);
          });
          setRemoteParticipantConnected(activeRoom.remoteParticipants.size > 0);
          syncRemoteVideoFallback(activeRoom);
        });

        activeRoom.on(RoomEvent.AudioPlaybackStatusChanged, () => {
          if (!isMounted || !activeRoom) return;
          setAudioPlaybackBlocked(!activeRoom.canPlaybackAudio);
        });

        activeRoom.on(RoomEvent.LocalTrackPublished, (publication) => {
          if (!isMounted || !activeRoom) return;
          if (publication.source === Track.Source.Camera && cameraEnabledRef.current) {
            attachLocalCameraTrack(activeRoom);
          }
        });

        activeRoom.on(RoomEvent.LocalTrackUnpublished, (publication) => {
          if (!isMounted) return;
          if (publication.source === Track.Source.Camera) {
            if (selfVideoRef.current) selfVideoRef.current.srcObject = null;
            setHasLocalVideo(false);
          }
        });

        activeRoom.on(RoomEvent.TrackPublished, () => {
          if (!isMounted || !activeRoom) return;
          setRemoteParticipantConnected(activeRoom.remoteParticipants.size > 0);
        });

        activeRoom.on(
          RoomEvent.TrackSubscribed,
          (track: RemoteTrack, publication: RemoteTrackPublication) => {
            if (!isMounted || !activeRoom) return;
            setRemoteParticipantConnected(true);
            if (track.kind === Track.Kind.Video) {
              if (remoteVideoRef.current) {
                track.attach(remoteVideoRef.current);
                remoteVideoRef.current.play().catch(() => {});
                setHasRemoteVideo(!track.isMuted);
              }
            } else if (track.kind === Track.Kind.Audio) {
              const key = publication.trackSid || track.sid || `${Date.now()}`;
              attachRemoteAudioTrack(track, key);
            }
          }
        );

        activeRoom.on(RoomEvent.TrackUnpublished, () => {
          if (!isMounted || !activeRoom) return;
          syncRemoteVideoFallback(activeRoom);
        });

        activeRoom.on(RoomEvent.TrackUnsubscribed, (track: RemoteTrack, publication: RemoteTrackPublication) => {
          track.detach();
          if (!isMounted || !activeRoom) return;
          if (track.kind === Track.Kind.Video) {
            syncRemoteVideoFallback(activeRoom);
          } else if (track.kind === Track.Kind.Audio) {
            const key = publication.trackSid || track.sid;
            if (key) cleanupRemoteAudio(key);
          }
        });

        activeRoom.on(RoomEvent.TrackMuted, (publication) => {
          if (!isMounted || !activeRoom) return;
          if (publication.kind === Track.Kind.Video && publication.source !== Track.Source.Camera) {
            return;
          }
          if (!activeRoom.localParticipant.trackPublications.has(publication.trackSid)) {
            syncRemoteVideoFallback(activeRoom);
          }
        });

        activeRoom.on(RoomEvent.TrackUnmuted, (publication) => {
          if (!isMounted || !activeRoom) return;
          if (publication.kind === Track.Kind.Video && !activeRoom.localParticipant.trackPublications.has(publication.trackSid)) {
            syncRemoteVideoFallback(activeRoom);
          }
        });

        // 5. Connect to LiveKit Room
        await activeRoom.connect(tokenData.url, tokenData.token);
        if (!isMounted) {
          await activeRoom.disconnect(true);
          return;
        }
        roomRef.current = activeRoom;

        // Handle any remote tracks already present on connection
        setRemoteParticipantConnected(activeRoom.remoteParticipants.size > 0);
        activeRoom.remoteParticipants.forEach((p) => {
          p.trackPublications.forEach((pub) => {
            if (pub.track && pub.isSubscribed) {
              if (pub.track.kind === Track.Kind.Video && remoteVideoRef.current) {
                pub.track.attach(remoteVideoRef.current);
                remoteVideoRef.current.play().catch(() => {});
                setHasRemoteVideo(!pub.track.isMuted);
              } else if (pub.track.kind === Track.Kind.Audio) {
                const key = pub.trackSid || pub.track.sid;
                if (key && !remoteAudioElementsRef.current.has(key)) {
                  attachRemoteAudioTrack(pub.track as RemoteTrack, key);
                }
              }
            }
          });
        });

        // 6. Call PATCH /api/video-consultations/:id/join once per connected session
        if (joinedConsultationRef.current !== consultationId) {
          joinedConsultationRef.current = consultationId;
          try {
            const joined = await videoConsultationApi.joinConsultation(consultationId);
            if (joined?.status && teleConsultationService.getActiveSession()?.consultationId === consultationId) {
              teleConsultationService.acceptCall(joined.roomId || tokenData.roomName, joined.status);
            }
          } catch (joinErr: any) {
            console.warn('[VideoConsultation] joinConsultation API error:', joinErr);
            if (isMounted) {
              setMediaPermissionError(joinErr?.message || 'Unable to confirm room join state on server.');
            }
          }
        }

        if (!isMounted) {
          await activeRoom.disconnect(true);
          return;
        }

        // 7. Publish Local Microphone and Camera Tracks (preserving audio-only support)
        if (micEnabledRef.current) {
          try {
            await activeRoom.localParticipant.setMicrophoneEnabled(true);
          } catch (micErr: any) {
            console.warn('[LiveKit] Microphone enable error:', micErr);
            if (isMounted) {
              setMediaPermissionError(micErr?.message || 'Microphone permission denied or hardware unavailable.');
            }
          }
        }
        if (!isMounted) {
          await activeRoom.disconnect(true);
          return;
        }
        if (cameraEnabledRef.current) {
          await enableCameraWithFallback(activeRoom);
        }
      } catch (err: any) {
        if (!isMounted) return;
        console.error('[LiveKit] Connection error:', err);
        setConnectionStatus('Failed');
        setMediaPermissionError(err.message || 'Failed to establish secure consultation connection');
      }
    };

    connectLiveKit();

    return () => {
      isMounted = false;
      joinedConsultationRef.current = null;
      cameraOpLockRef.current = false;
      setHasLocalVideo(false);
      cleanupRemoteAudio();
      if (selfVideoRef.current) selfVideoRef.current.srcObject = null;
      if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
      if (roomRef.current) {
        roomRef.current.localParticipant.videoTrackPublications.forEach((pub) => pub.track?.detach());
        roomRef.current.localParticipant.audioTrackPublications.forEach((pub) => pub.track?.detach());
        roomRef.current.removeAllListeners();
        roomRef.current.disconnect(true);
        roomRef.current = null;
      } else if (activeRoom) {
        activeRoom.removeAllListeners();
        activeRoom.disconnect(true);
      }
    };
  }, [propConsultationId, isDoctor]);

  // Sync mic track toggle with LiveKit room
  useEffect(() => {
    const room = roomRef.current;
    if (!room || !room.localParticipant) return;
    room.localParticipant.setMicrophoneEnabled(micEnabled).catch((e) => {
      console.warn('[LiveKit] Toggle mic error:', e);
      setMediaPermissionError(e?.message || 'Failed to toggle microphone.');
    });
  }, [micEnabled]);

  // Sync camera track toggle & cleanly release/reattach hardware track
  useEffect(() => {
    let cancelled = false;
    const room = roomRef.current;
    if (!room || !room.localParticipant || room.state !== ConnectionState.Connected) return;

    const attachLocalTrack = () => {
      const pub = room.localParticipant.getTrackPublication(Track.Source.Camera);
      const videoTrack = pub?.videoTrack;
      if (videoTrack && !pub?.isMuted && selfVideoRef.current) {
        videoTrack.detach(selfVideoRef.current);
        videoTrack.attach(selfVideoRef.current);
        selfVideoRef.current.play().catch(() => {});
        setHasLocalVideo(true);
        return true;
      }
      return false;
    };

    const syncCamera = async () => {
      if (!cameraEnabled) {
        const pub = room.localParticipant.getTrackPublication(Track.Source.Camera);
        if (pub?.track) {
          pub.track.detach();
        }
        if (selfVideoRef.current) {
          selfVideoRef.current.srcObject = null;
        }
        setHasLocalVideo(false);
        await room.localParticipant.setCameraEnabled(false).catch(() => {});
        if (pub?.track) {
          await room.localParticipant.unpublishTrack(pub.track, true).catch(() => {});
        }
        return;
      }

      if (cameraOpLockRef.current) return;
      cameraOpLockRef.current = true;
      setMediaPermissionError(null);
      try {
        try {
          await room.localParticipant.setCameraEnabled(true);
        } catch (firstErr: any) {
          if (cancelled || room.state !== ConnectionState.Connected) return;
          const errName = firstErr?.name || '';
          if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
            throw firstErr;
          }
          await new Promise((r) => setTimeout(r, 350));
          if (cancelled || room.state !== ConnectionState.Connected) return;
          try {
            await room.localParticipant.setCameraEnabled(true, {
              resolution: VideoPresets.h360.resolution,
            });
          } catch {
            const rawTrack = await createLocalVideoTrack({ resolution: undefined });
            if (cancelled || room.state !== ConnectionState.Connected) {
              rawTrack.stop();
              return;
            }
            rawTrack.source = Track.Source.Camera;
            await room.localParticipant.publishTrack(rawTrack);
          }
        }
        if (!cancelled) {
          attachLocalTrack();
        }
      } catch (e: any) {
        if (!cancelled) {
          console.warn('[LiveKit] Toggle camera error:', e);
          setHasLocalVideo(false);
          const name = e?.name || '';
          const msg = String(e?.message || '').toLowerCase();
          if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || msg.includes('permission')) {
            setMediaPermissionError('Camera permission denied. Allow camera access in browser site settings, then click the Camera button to retry.');
          } else if (name === 'NotReadableError' || name === 'TrackStartError' || msg.includes('in use') || msg.includes('could not start video')) {
            setMediaPermissionError('Camera is currently in use by another app or browser window. Turn off the other camera, then click the Camera button to retry.');
          } else {
            setMediaPermissionError(e?.message || 'Camera unavailable or permission denied.');
          }
          if (cameraEnabledRef.current) {
            onToggleCameraRef.current();
          }
        }
      } finally {
        cameraOpLockRef.current = false;
      }
    };

    syncCamera();
    return () => {
      cancelled = true;
    };
  }, [cameraEnabled]);

  // Sync speaker mute/unmute across mounted remote audio elements
  useEffect(() => {
    remoteAudioElementsRef.current.forEach((audioEl) => {
      audioEl.muted = !speakerEnabled;
      if (speakerEnabled && audioEl.paused) {
        audioEl.play().catch(() => setAudioPlaybackBlocked(true));
      }
    });
  }, [speakerEnabled]);

  const handleEnableBlockedAudio = async () => {
    const room = roomRef.current;
    try {
      if (room) {
        await room.startAudio();
      }
      await Promise.all(
        Array.from(remoteAudioElementsRef.current.values()).map((el) => {
          el.muted = !speakerEnabled;
          return el.play();
        })
      );
      setAudioPlaybackBlocked(false);
    } catch (e) {
      console.warn('[LiveKit] Failed to start audio playback:', e);
    }
  };

  // KEYBOARD SHORTCUTS LISTENER
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'm' || e.key === 'M') {
        onToggleMic();
        showToast(micEnabled ? 'Microphone Muted' : 'Microphone Unmuted');
      } else if (e.key === 'v' || e.key === 'V') {
        onToggleCamera();
        showToast(cameraEnabled ? 'Camera Turned Off' : 'Camera Turned On');
      } else if (e.key === 'c' || e.key === 'C') {
        setActivePanel((prev) => (prev === 'chat' ? null : 'chat'));
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [cameraEnabled, micEnabled]);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3000);
  };

  const formatTimer = (sec: number) => {
    const hrs = Math.floor(sec / 3600);
    const mins = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    return `${hrs.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  // SEND CHAT MESSAGE
  const handleSendMessage = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!inputMessage.trim()) return;

    const session = teleConsultationService.getActiveSession();
    const effectiveConsultationId = propConsultationId || session?.consultationId;
    if (!effectiveConsultationId) return;

    teleConsultationService.sendChatMessage(
      isDoctor ? 'Doctor' : 'Patient',
      myName,
      inputMessage.trim(),
      effectiveConsultationId
    );

    setInputMessage('');
    if (activePanel !== 'chat') {
      setUnreadCount((c) => c + 1);
    }
  };

  return (
    <div className="fixed inset-0 z-40 bg-slate-950 text-slate-900 dark:text-white flex flex-col justify-between overflow-hidden animate-in fade-in duration-300">
      {/* TOAST NOTIFICATION */}
      <div className="fixed top-5 left-1/2 -translate-x-1/2 z-50 flex flex-col items-center pointer-events-none select-none max-w-md w-full px-4">
        <AnimatePresence>
          {toastMessage && (
            <motion.div
              initial={{ opacity: 0, y: -16, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -16, scale: 0.96 }}
              className="pointer-events-auto select-auto bg-[#00a896] text-white px-4 py-2.5 rounded-2xl shadow-2xl font-bold text-xs flex items-center gap-2 border border-teal-300/30"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{toastMessage}</span>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* 1. TOP HEADER BAR */}
      <div className="bg-slate-900/95 backdrop-blur-md border-b border-slate-800 px-4 sm:px-6 py-3.5 flex items-center justify-between z-30 shadow-md">
        <div className="flex items-center gap-3 min-w-0">
          <div className="relative flex items-center justify-center shrink-0 w-3.5 h-3.5">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
            <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-sm sm:text-base font-bold text-white tracking-tight truncate">
                {otherPartyName}
              </h2>
              <span className="text-[10px] font-semibold px-2.5 py-0.5 rounded-full bg-teal-500/15 text-teal-300 border border-teal-500/30 font-mono tracking-wide uppercase">
                {isDoctor ? 'Patient' : 'Attending Physician'}
              </span>
            </div>
            <p className="text-[11px] text-teal-400/90 font-medium truncate mt-0.5">
              {otherPartyTitle}
            </p>
          </div>
        </div>

        {/* TIMER & CONNECTION STATUS */}
        <div className="flex items-center gap-3 shrink-0">
          <div className="bg-slate-950/80 px-3 py-1.5 rounded-xl border border-slate-800/90 flex items-center gap-2 shadow-inner">
            <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse" />
            <span className="font-mono text-xs sm:text-sm font-bold text-cyan-300 tracking-wider">
              {formatTimer(callSeconds)}
            </span>
          </div>

          <div className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800/80 text-xs font-semibold text-emerald-400 border border-slate-700/80 shadow-xs">
            <Wifi className="w-3.5 h-3.5 shrink-0" />
            <span>{connectionStatus} Connection</span>
          </div>
        </div>
      </div>

      {/* 2. MAIN CONSULTATION WORKSPACE */}
      <div className="flex-1 relative flex overflow-hidden">
        {/* Mounted container for remote audio playback elements */}
        <div ref={remoteAudioContainerRef} className="hidden" aria-hidden="true" />
        {/* REMOTE PARTY VIDEO AREA (FULL CONTAINER) */}
        <div className="flex-1 relative bg-slate-950 flex items-center justify-center overflow-hidden">
          {audioPlaybackBlocked && (
            <button
              onClick={handleEnableBlockedAudio}
              className="absolute top-4 left-4 z-30 px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-extrabold flex items-center gap-2 shadow-lg cursor-pointer"
            >
              <Volume2 className="w-4 h-4" />
              <span>Browser blocked audio autoplay — Click to Enable Audio</span>
            </button>
          )}
          {/* Real WebRTC Remote Video Stream (muted because remote audio plays via remoteAudioContainerRef) */}
          <video
            ref={remoteVideoRef}
            autoPlay
            playsInline
            muted
            className={`w-full h-full object-cover absolute inset-0 ${hasRemoteVideo ? 'opacity-100 z-10' : 'opacity-0 pointer-events-none'}`}
          />

          {/* Placeholder / Connecting fallback view */}
          <div className={`w-full h-full relative flex items-center justify-center bg-gradient-to-b from-slate-950 via-slate-900 to-teal-950/40 ${hasRemoteVideo ? 'hidden' : 'flex'}`}>
            <div className="relative text-center space-y-4">
              <motion.div
                animate={{ scale: [1, 1.05, 1] }}
                transition={{ repeat: Infinity, duration: 4, ease: 'easeInOut' }}
                className="relative w-40 h-40 sm:w-56 sm:h-56 mx-auto rounded-full overflow-hidden border-4 border-cyan-500/40 shadow-2xl bg-slate-900 flex items-center justify-center"
              >
                {otherPartyAvatar ? (
                  <img
                    src={otherPartyAvatar}
                    alt={otherPartyName}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <span className="text-5xl font-black text-cyan-300 uppercase">
                    {otherPartyName.replace(/^Dr\.?\s*/i, '').charAt(0) || 'U'}
                  </span>
                )}
              </motion.div>

              <div>
                <span className="px-3 py-1 rounded-full text-xs font-bold bg-rose-500/20 text-rose-300 border border-rose-500/30 font-mono inline-flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-rose-500 animate-ping" />
                  {connectionStatus === 'Connecting'
                    ? 'CONNECTING HD STREAM...'
                    : connectionStatus === 'Failed'
                    ? 'CONNECTION FAILED'
                    : connectionStatus === 'Poor'
                    ? 'DISCONNECTED'
                    : remoteParticipantConnected
                    ? 'LIVE AUDIO SESSION (CAMERA OFF)'
                    : 'WAITING FOR PARTICIPANT...'}
                </span>
                <h3 className="text-xl sm:text-2xl font-extrabold text-white mt-2">{otherPartyName}</h3>
                <p className="text-xs text-slate-400">{isDoctor ? 'Medicare Patient 360 Session' : appointment.doctor.hospital}</p>
                {mediaPermissionError && (
                  <p className="text-xs text-rose-400 mt-2 font-medium">Notice: {mediaPermissionError}</p>
                )}
              </div>
            </div>

            {/* SCREEN SHARE OVERLAY SIMULATION */}
            {screenSharing && (
              <div className="absolute inset-4 bg-slate-900/90 backdrop-blur-md border border-cyan-500/40 rounded-3xl p-6 flex items-center justify-center text-center space-y-3 z-20">
                <Monitor className="w-12 h-12 text-cyan-400 mx-auto animate-pulse" />
                <h4 className="text-lg font-bold text-white">Live Screen Share Active</h4>
                <p className="text-xs text-slate-300">Sharing medical reports with {otherPartyName}</p>
              </div>
            )}
          </div>

          {/* SELF-VIEW FLOATING WEBRTC OVERLAY (TOP RIGHT) */}
          <motion.div
            drag
            dragConstraints={{ left: -300, right: 0, top: 0, bottom: 200 }}
            className="absolute top-4 right-4 z-20 w-36 sm:w-48 aspect-video rounded-2xl bg-slate-900 border-2 border-slate-700 shadow-2xl overflow-hidden cursor-move"
          >
            <video
              ref={selfVideoRef}
              autoPlay
              playsInline
              muted
              className={`w-full h-full object-cover transform -scale-x-100 ${cameraEnabled && hasLocalVideo ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}
            />
            {!(cameraEnabled && hasLocalVideo) && (
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950 text-slate-400 p-2 text-center">
                <User className="w-6 h-6 mb-1" />
                <span className="text-[9px] font-bold">You (Cam Off)</span>
              </div>
            )}

            <div className="absolute bottom-1 left-2 px-1.5 py-0.5 rounded bg-slate-950/80 text-[9px] font-bold text-white font-mono">
              {myName} {!micEnabled && '(Muted)'}
            </div>
          </motion.div>
        </div>

        {/* RIGHT SIDE PANELS (CHAT / NOTES / DOCUMENTS / DETAILS) */}
        <AnimatePresence>
          {activePanel && (
            <motion.div
              initial={{ x: 300, opacity: 0 }}
              animate={{ x: 0, opacity: 1 }}
              exit={{ x: 300, opacity: 0 }}
              className="w-full sm:w-80 lg:w-96 bg-slate-900 border-l border-slate-800 flex flex-col justify-between z-20 shadow-2xl"
            >
              {/* PANEL HEADER */}
              <div className="p-4 border-b border-slate-800 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  {activePanel === 'chat' && <MessageSquare className="w-4 h-4 text-cyan-400" />}
                  {activePanel === 'notes' && <FileText className="w-4 h-4 text-teal-400" />}
                  {activePanel === 'documents' && <Paperclip className="w-4 h-4 text-amber-400" />}
                  {activePanel === 'details' && <Info className="w-4 h-4 text-cyan-400" />}
                  <h3 className="text-sm font-extrabold text-white capitalize">
                    {activePanel === 'chat' && 'Live Consultation Chat'}
                    {activePanel === 'notes' && 'Clinical Consultation Notes'}
                    {activePanel === 'documents' && 'Shared Records'}
                    {activePanel === 'details' && 'Encounter Info'}
                  </h3>
                </div>
                <button
                  onClick={() => setActivePanel(null)}
                  className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* PANEL CONTENT */}
              <div className="flex-1 overflow-y-auto p-4 space-y-4 font-sans text-xs">
                {activePanel === 'chat' && (
                  <div className="space-y-3">
                    {messages.map((m) => {
                      const isMe = m.senderName === myName || (isDoctor && m.sender === 'Doctor') || (!isDoctor && m.sender === 'Patient');
                      return (
                        <div key={m.id} className={`flex flex-col ${isMe ? 'items-end' : 'items-start'}`}>
                          <span className="text-[10px] text-slate-400 font-bold mb-0.5">{m.senderName} • {m.timestamp}</span>
                          <div
                            className={`p-3 rounded-2xl max-w-[85%] font-medium text-xs leading-relaxed ${
                              isMe
                                ? 'bg-gradient-to-r from-teal-500 to-cyan-600 text-white rounded-tr-xs'
                                : 'bg-slate-800 text-slate-200 border border-slate-700 rounded-tl-xs'
                            }`}
                          >
                            {m.text}
                          </div>
                        </div>
                      );
                    })}
                    <div ref={chatBottomRef} />
                  </div>
                )}

                {activePanel === 'notes' && (
                  <div className="space-y-3">
                    <p className="text-slate-400 text-xs">
                      {isDoctor
                        ? 'Clinical consultation notes entered here are saved when the consultation ends.'
                        : 'Clinical consultation notes recorded by your doctor will appear in your medical summary.'}
                    </p>
                    <textarea
                      value={notesText}
                      onChange={(e) => {
                        if (!isDoctor) return;
                        setHasEditedNotes(true);
                        setNotesText(e.target.value);
                      }}
                      readOnly={!isDoctor}
                      placeholder={isDoctor ? 'Enter clinical consultation notes (optional)...' : 'Only the attending doctor can save clinical notes.'}
                      rows={8}
                      className="w-full p-3 rounded-xl bg-slate-950 border border-slate-700 text-white text-xs focus:outline-none focus:border-cyan-400 font-mono"
                    />
                  </div>
                )}

                {activePanel === 'documents' && (
                  <div className="space-y-2">
                    {MOCK_SHARED_DOCUMENTS.map((doc) => (
                      <div key={doc.id} className="p-3 bg-slate-950 border border-slate-800 rounded-xl flex items-center justify-between">
                        <div>
                          <p className="font-bold text-white text-xs">{doc.title}</p>
                          <p className="text-[10px] text-slate-400">{doc.date} • {doc.type}</p>
                        </div>
                        <span className="text-[10px] text-teal-400 font-mono font-bold">Encrypted PDF</span>
                      </div>
                    ))}
                  </div>
                )}

                {activePanel === 'details' && (
                  <div className="space-y-3 bg-slate-950 p-4 rounded-xl border border-slate-800">
                    <div>
                      <p className="text-[10px] text-slate-400 uppercase font-bold">Appointment ID</p>
                      <p className="font-mono text-xs font-bold text-teal-400">{appointment.id}</p>
                    </div>
                    <div>
                      <p className="text-[10px] text-slate-400 uppercase font-bold">Doctor</p>
                      <p className="text-xs font-bold text-white">{appointment.doctor.name}</p>
                    </div>
                    <div>
                      <p className="text-[10px] text-slate-400 uppercase font-bold">Patient</p>
                      <p className="text-xs font-bold text-white">{isDoctor ? otherPartyName : myName}</p>
                    </div>
                  </div>
                )}
              </div>

              {/* CHAT INPUT AREA */}
              {activePanel === 'chat' && (
                <form onSubmit={handleSendMessage} className="p-3 border-t border-slate-800 flex items-center gap-2">
                  <input
                    type="text"
                    value={inputMessage}
                    onChange={(e) => setInputMessage(e.target.value)}
                    placeholder={`Message ${otherPartyName}...`}
                    className="flex-1 bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400"
                  />
                  <button
                    type="submit"
                    className="p-2 rounded-xl bg-teal-500 hover:bg-teal-400 text-white cursor-pointer"
                  >
                    <Send className="w-4 h-4" />
                  </button>
                </form>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* 3. BOTTOM CONTROL BAR */}
      <div className="bg-slate-900/95 backdrop-blur-md border-t border-slate-800 px-4 py-3 flex items-center justify-center gap-3 z-30">
        {/* MIC TOGGLE */}
        <button
          onClick={onToggleMic}
          className={`p-3.5 rounded-2xl transition-all cursor-pointer ${
            micEnabled
              ? 'bg-slate-800 hover:bg-slate-700 text-white border border-slate-700'
              : 'bg-rose-600 text-white shadow-lg shadow-rose-600/30'
          }`}
          title={micEnabled ? 'Mute Microphone' : 'Unmute Microphone'}
        >
          {micEnabled ? <Mic className="w-5 h-5" /> : <MicOff className="w-5 h-5" />}
        </button>

        {/* CAMERA TOGGLE */}
        <button
          onClick={onToggleCamera}
          className={`p-3.5 rounded-2xl transition-all cursor-pointer ${
            cameraEnabled
              ? 'bg-slate-800 hover:bg-slate-700 text-white border border-slate-700'
              : 'bg-rose-600 text-white shadow-lg shadow-rose-600/30'
          }`}
          title={cameraEnabled ? 'Turn Off Camera' : 'Turn On Camera'}
        >
          {cameraEnabled ? <Camera className="w-5 h-5" /> : <CameraOff className="w-5 h-5" />}
        </button>

        {/* SPEAKER TOGGLE */}
        <button
          onClick={onToggleSpeaker}
          className={`p-3.5 rounded-2xl transition-all cursor-pointer ${
            speakerEnabled
              ? 'bg-slate-800 hover:bg-slate-700 text-white border border-slate-700'
              : 'bg-rose-600 text-white shadow-lg shadow-rose-600/30'
          }`}
          title={speakerEnabled ? 'Mute Speaker' : 'Unmute Speaker'}
        >
          {speakerEnabled ? <Volume2 className="w-5 h-5" /> : <VolumeX className="w-5 h-5" />}
        </button>

        {/* SCREEN SHARE */}
        <button
          onClick={() => setScreenSharing(!screenSharing)}
          className={`p-3.5 rounded-2xl transition-all cursor-pointer ${
            screenSharing
              ? 'bg-cyan-500 text-white shadow-lg shadow-cyan-500/30'
              : 'bg-slate-800 hover:bg-slate-700 text-white border border-slate-700'
          }`}
          title={screenSharing ? 'Stop Screen Share' : 'Share Screen'}
        >
          <Monitor className="w-5 h-5" />
        </button>

        {/* CHAT TOGGLE */}
        <button
          onClick={() => setActivePanel((prev) => (prev === 'chat' ? null : 'chat'))}
          className={`relative p-3.5 rounded-2xl transition-all cursor-pointer ${
            activePanel === 'chat'
              ? 'bg-teal-500 text-white shadow-lg shadow-teal-500/30'
              : 'bg-slate-800 hover:bg-slate-700 text-white border border-slate-700'
          }`}
          title="Toggle Consultation Chat"
        >
          <MessageSquare className="w-5 h-5" />
          {unreadCount > 0 && activePanel !== 'chat' && (
            <span className="absolute -top-1 -right-1 w-5 h-5 bg-rose-500 text-white rounded-full text-[10px] font-black flex items-center justify-center">
              {unreadCount}
            </span>
          )}
        </button>

        {/* CLINICAL NOTES */}
        <button
          onClick={() => setActivePanel((prev) => (prev === 'notes' ? null : 'notes'))}
          className={`p-3.5 rounded-2xl transition-all cursor-pointer ${
            activePanel === 'notes'
              ? 'bg-teal-500 text-white shadow-lg shadow-teal-500/30'
              : 'bg-slate-800 hover:bg-slate-700 text-white border border-slate-700'
          }`}
          title="Toggle Consultation Notes"
        >
          <FileText className="w-5 h-5" />
        </button>

        {/* MORE OPTIONS */}
        <div className="relative">
          <button
            onClick={() => setMoreMenuOpen(!moreMenuOpen)}
            className="p-3.5 rounded-2xl bg-slate-800 hover:bg-slate-700 text-white border border-slate-700 cursor-pointer"
          >
            <MoreVertical className="w-5 h-5" />
          </button>

          {moreMenuOpen && (
            <div className="absolute bottom-16 right-0 w-48 bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl p-1.5 space-y-1 text-xs font-bold z-50">
              <button
                onClick={() => {
                  setMoreMenuOpen(false);
                  onOpenDeviceSettings();
                }}
                className="w-full text-left px-3 py-2 rounded-xl text-slate-300 hover:bg-slate-800 hover:text-white transition-colors cursor-pointer"
              >
                Device Settings
              </button>
              <button
                onClick={() => {
                  setMoreMenuOpen(false);
                  onOpenReportIssue();
                }}
                className="w-full text-left px-3 py-2 rounded-xl text-amber-400 hover:bg-slate-800 transition-colors cursor-pointer"
              >
                Report Technical Issue
              </button>
              <button
                onClick={() => {
                  setMoreMenuOpen(false);
                  setShortcutsModalOpen(true);
                }}
                className="w-full text-left px-3 py-2 rounded-xl text-cyan-300 hover:bg-slate-800 transition-colors cursor-pointer"
              >
                Keyboard Shortcuts
              </button>
            </div>
          )}
        </div>

        {/* END CALL BUTTON */}
        <button
          onClick={() => onEndCall(callSeconds, isDoctor && hasEditedNotes ? notesText.trim() : '')}
          className="py-3.5 px-6 rounded-2xl font-extrabold text-xs text-white bg-rose-600 hover:bg-rose-700 transition-all shadow-xl hover:shadow-rose-600/30 flex items-center gap-2 cursor-pointer ml-2"
        >
          <PhoneOff className="w-5 h-5" />
          <span className="hidden sm:inline">End Consultation</span>
        </button>
      </div>

      {/* KEYBOARD SHORTCUTS MODAL */}
      {shortcutsModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-md flex items-center justify-center p-4 font-sans">
          <div className="bg-slate-900 border border-slate-800 rounded-3xl max-w-sm w-full p-6 space-y-4 shadow-2xl text-white">
            <div className="flex justify-between items-center border-b border-slate-800 pb-2">
              <h3 className="text-sm font-bold text-white">Keyboard Shortcuts</h3>
              <button onClick={() => setShortcutsModalOpen(false)} className="text-slate-400 hover:text-white cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-2 text-xs">
              <div className="flex justify-between text-slate-300">
                <span>Toggle Mute/Unmute:</span>
                <kbd className="px-2 py-0.5 bg-slate-800 rounded font-mono text-cyan-400 border border-slate-700">M</kbd>
              </div>
              <div className="flex justify-between text-slate-300">
                <span>Toggle Camera On/Off:</span>
                <kbd className="px-2 py-0.5 bg-slate-800 rounded font-mono text-cyan-400 border border-slate-700">V</kbd>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
