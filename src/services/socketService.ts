import { io, Socket } from 'socket.io-client';
import { getStoredAuthToken } from './pharmacyOrderApi';

export interface OrderStatusUpdatePayload {
  orderId: string;
  patientId: string;
  pharmacyId?: string | null;
  status: string;
  previousStatus: string;
  updatedAt: string;
  message: string;
  statusTimeline?: Record<string, string | null>;
  totalAmount?: number | string;
  paymentStatus?: string;
  paymentMethod?: string | null;
}

export interface HealthShareEventPayload {
  patientId?: string;
  doctorId?: string;
  userId?: string;
  event: string;
  requestId?: string;
  status?: string;
  data?: any;
}

export interface VideoConsultationCallPayload {
  event:
    | 'call:incoming'
    | 'call:accepted'
    | 'call:declined'
    | 'call:cancelled'
    | 'call:ended'
    | 'call:status-changed';
  consultationId: string;
  patientId: string;
  doctorId: string;
  roomId?: string | null;
  status: string;
  consultation?: any;
  timestamp: string;
}

const SOCKET_SERVER_URL =
  (import.meta as any).env?.VITE_SOCKET_URL ||
  (import.meta as any).env?.VITE_API_URL?.replace(/\/api\/?$/, '') ||
  (typeof window !== 'undefined' && window.location.origin
    ? window.location.port === '3000' || window.location.port === '5173'
      ? 'http://localhost:5000'
      : window.location.origin
    : 'http://localhost:5000');

class SocketService {
  private socket: Socket | null = null;
  private isConnected = false;
  private currentToken: string | null = null;
  private listeners: Set<(payload: OrderStatusUpdatePayload) => void> = new Set();
  private healthShareListeners: Set<(payload: HealthShareEventPayload) => void> = new Set();
  private notificationListeners: Set<(payload: any) => void> = new Set();
  private insuranceClaimListeners: Set<(payload: any) => void> = new Set();
  private videoCallListeners: Set<(payload: VideoConsultationCallPayload) => void> = new Set();
  private consultationChatListeners: Set<(data: { consultationId: string; message: any }) => void> = new Set();
  private appointmentListeners: Set<(payload: any) => void> = new Set();
  private connectionListeners: Set<(connected: boolean) => void> = new Set();

  /**
   * Connect to Socket.IO server with JWT authentication
   */
  public connect(token?: string): Socket | null {
    const authToken = token || getStoredAuthToken();
    if (!authToken) {
      return null;
    }

    if (this.socket && this.socket.connected && this.currentToken === authToken) {
      return this.socket;
    }

    if (this.socket) {
      this.socket.disconnect();
      this.socket = null;
    }

    this.currentToken = authToken;
    this.socket = io(SOCKET_SERVER_URL, {
      auth: { token: authToken },
      transports: ['polling', 'websocket'],
      reconnection: true,
      reconnectionAttempts: 5,
      reconnectionDelay: 3000,
      timeout: 8000,
    });

    this.socket.on('connect', () => {
      this.isConnected = true;
      this.notifyConnectionState(true);
    });

    this.socket.on('disconnect', () => {
      this.isConnected = false;
      this.notifyConnectionState(false);
    });

    this.socket.on('connect_error', () => {
      this.isConnected = false;
      this.notifyConnectionState(false);
    });

    // Listen for order status update events
    this.socket.on('pharmacy:order-status-updated', (payload: OrderStatusUpdatePayload) => {
      this.listeners.forEach((callback) => {
        try {
          callback(payload);
        } catch (err) {
          console.error('Error handling socket order event:', err);
        }
      });
    });

    // Listen for health share events
    const healthShareEvents = [
      'health-share:request-created',
      'health_share:request_created',
      'health-share:request-approved',
      'health_share:request_approved',
      'health-share:request-rejected',
      'health_share:request_rejected',
      'health-share:session-revoked',
      'health_share:session_revoked',
    ];

    healthShareEvents.forEach((evtName) => {
      this.socket?.on(evtName, (payload: HealthShareEventPayload) => {
        this.healthShareListeners.forEach((callback) => {
          try {
            callback(payload);
          } catch (err) {
            console.error(`Error handling socket health share event (${evtName}):`, err);
          }
        });
      });
    });

    // Listen for real-time notifications
    this.socket.on('notification:new', (payload: any) => {
      this.notificationListeners.forEach((callback) => {
        try {
          callback(payload);
        } catch (err) {
          console.error('Error handling socket notification event:', err);
        }
      });
    });

    // Listen for real-time insurance claim events
    const insuranceEvents = ['insurance:claim-created', 'insurance:claim-updated'];
    insuranceEvents.forEach((evtName) => {
      this.socket?.on(evtName, (payload: any) => {
        this.insuranceClaimListeners.forEach((callback) => {
          try {
            callback(payload);
          } catch (err) {
            console.error(`Error handling socket insurance claim event (${evtName}):`, err);
          }
        });
      });
    });

    // Listen for real-time video consultation call events
    const videoCallEvents = [
      'call:incoming',
      'call:accepted',
      'call:declined',
      'call:cancelled',
      'call:ended',
      'call:status-changed',
    ];
    videoCallEvents.forEach((evtName) => {
      this.socket?.on(evtName, (payload: VideoConsultationCallPayload) => {
        this.videoCallListeners.forEach((callback) => {
          try {
            callback(payload);
          } catch (err) {
            console.error(`Error handling socket video call event (${evtName}):`, err);
          }
        });
      });
    });

    // Listen for real-time video consultation chat events across reconnects
    this.socket.on('call:chat-message', (payload: { consultationId: string; message: any }) => {
      this.consultationChatListeners.forEach((callback) => {
        try {
          callback(payload);
        } catch (err) {
          console.error('Error handling socket consultation chat message:', err);
        }
      });
    });

    // Listen for real-time appointment create/update/cancel events
    this.socket.on('appointment:updated', (payload: any) => {
      this.appointmentListeners.forEach((callback) => {
        try {
          callback(payload);
        } catch (err) {
          console.error('Error handling socket appointment event:', err);
        }
      });
    });

    return this.socket;
  }

  /**
   * Subscribe to real-time insurance claim updates
   */
  public subscribeToInsuranceClaimEvents(callback: (payload: any) => void): () => void {
    this.insuranceClaimListeners.add(callback);
    if (this.socket && this.socket.connected) {
      this.socket.emit('insurance:subscribe');
    }
    return () => {
      this.insuranceClaimListeners.delete(callback);
    };
  }

  /**
   * Subscribe to order updates
   */
  public subscribeToOrderUpdates(callback: (payload: OrderStatusUpdatePayload) => void): () => void {
    this.listeners.add(callback);
    return () => {
      this.listeners.delete(callback);
    };
  }

  /**
   * Tell server socket to subscribe to a specific order ID room
   */
  public subscribeToOrderRoom(orderId: string): void {
    if (orderId) {
      this.socket?.emit('order:subscribe', orderId);
    }
  }

  /**
   * Subscribe to health share and access consent events
   */
  public subscribeToHealthShareEvents(callback: (payload: HealthShareEventPayload) => void): () => void {
    this.healthShareListeners.add(callback);
    return () => {
      this.healthShareListeners.delete(callback);
    };
  }

  /**
   * Subscribe to new real-time notifications
   */
  public subscribeToNotifications(callback: (payload: any) => void): () => void {
    this.notificationListeners.add(callback);
    return () => {
      this.notificationListeners.delete(callback);
    };
  }

  /**
   * Subscribe to video consultation call events
   */
  public subscribeToVideoCallEvents(callback: (payload: VideoConsultationCallPayload) => void): () => void {
    this.videoCallListeners.add(callback);
    return () => {
      this.videoCallListeners.delete(callback);
    };
  }

  /**
   * Join an authorized consultation room via Socket.IO
   */
  public joinCallRoom(consultationId: string, roomId?: string): void {
    if (this.socket && consultationId) {
      this.socket.emit('call:join-room', { consultationId, roomId });
    }
  }

  /**
   * Send WebRTC offer to peer via server
   */
  public sendWebRtcOffer(consultationId: string, offer: RTCSessionDescriptionInit): void {
    if (this.socket && consultationId) {
      this.socket.emit('webrtc:offer', { consultationId, offer });
    }
  }

  /**
   * Send WebRTC answer to peer via server
   */
  public sendWebRtcAnswer(consultationId: string, answer: RTCSessionDescriptionInit): void {
    if (this.socket && consultationId) {
      this.socket.emit('webrtc:answer', { consultationId, answer });
    }
  }

  /**
   * Send WebRTC ICE candidate to peer via server
   */
  public sendWebRtcIceCandidate(consultationId: string, candidate: RTCIceCandidateInit): void {
    if (this.socket && consultationId) {
      this.socket.emit('webrtc:ice-candidate', { consultationId, candidate });
    }
  }

  /**
   * Listen for WebRTC signaling events
   */
  public onWebRtcOffer(callback: (data: { consultationId: string; offer: RTCSessionDescriptionInit; senderUserId: string }) => void): () => void {
    this.socket?.on('webrtc:offer', callback);
    return () => {
      this.socket?.off('webrtc:offer', callback);
    };
  }

  public onWebRtcAnswer(callback: (data: { consultationId: string; answer: RTCSessionDescriptionInit; senderUserId: string }) => void): () => void {
    this.socket?.on('webrtc:answer', callback);
    return () => {
      this.socket?.off('webrtc:answer', callback);
    };
  }

  public onWebRtcIceCandidate(callback: (data: { consultationId: string; candidate: RTCIceCandidateInit; senderUserId: string }) => void): () => void {
    this.socket?.on('webrtc:ice-candidate', callback);
    return () => {
      this.socket?.off('webrtc:ice-candidate', callback);
    };
  }

  public onParticipantJoined(callback: (data: { consultationId: string; userId: string; role: string }) => void): () => void {
    this.socket?.on('call:participant-joined', callback);
    return () => {
      this.socket?.off('call:participant-joined', callback);
    };
  }

  /**
   * Send real-time chat message to participants in a consultation
   */
  public sendConsultationChatMessage(consultationId: string, message: any): void {
    if (this.socket && consultationId) {
      this.socket.emit('call:chat-message', { consultationId, message });
    }
  }

  public subscribeToAppointmentEvents(callback: (payload: any) => void): () => void {
    this.appointmentListeners.add(callback);
    return () => {
      this.appointmentListeners.delete(callback);
    };
  }

  /**
   * Listen for real-time consultation chat messages (registered via persistent Set across reconnects)
   */
  public onConsultationChatMessage(callback: (data: { consultationId: string; message: any }) => void): () => void {
    this.consultationChatListeners.add(callback);
    return () => {
      this.consultationChatListeners.delete(callback);
    };
  }

  /**
   * Subscribe to connection state changes
   */
  public onConnectionChange(callback: (connected: boolean) => void): () => void {
    this.connectionListeners.add(callback);
    callback(this.isConnected);
    return () => {
      this.connectionListeners.delete(callback);
    };
  }

  private notifyConnectionState(connected: boolean) {
    this.connectionListeners.forEach((cb) => {
      try {
        cb(connected);
      } catch (err) {
        console.error('Error in connection listener:', err);
      }
    });
  }

  public getConnected(): boolean {
    return this.isConnected;
  }

  public disconnect() {
    if (this.socket) {
      this.socket.disconnect();
      this.socket = null;
      this.isConnected = false;
      this.currentToken = null;
      this.notifyConnectionState(false);
    }
  }
}

export const socketService = new SocketService();
export default socketService;
