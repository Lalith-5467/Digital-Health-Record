import React, { useState, useRef, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  Scan, Camera, Upload, ShieldCheck, CheckCircle2, User, Building2, 
  Stethoscope, FileText, Clock, AlertCircle, ArrowLeft, Send, Sparkles, Check,
  XCircle, ArrowRight, Eye, RefreshCw
} from 'lucide-react';
import jsQR from 'jsqr';
import { healthShareApi, type ValidateQRResponse } from '../../../services/healthShareApi';
import { socketService } from '../../../services/socketService';
import { useLanguage } from '../../../context/LanguageContext';

interface QRScannerViewProps {
  onScanSuccess?: (patientId: string) => void;
  onNavigateToDashboard?: () => void;
}

type ScanStage = 'SCANNING' | 'ACCESS_REQUEST' | 'WAITING_APPROVAL';

export const QRScannerView: React.FC<QRScannerViewProps> = ({ 
  onScanSuccess, 
  onNavigateToDashboard 
}) => {
  const { t } = useLanguage();
  const [stage, setStage] = useState<ScanStage>('SCANNING');
  const [isScanning, setIsScanning] = useState(false);
  const [isCameraActive, setIsCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [manualToken, setManualToken] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  
  // Validation payload from backend
  const [validationData, setValidationData] = useState<ValidateQRResponse | null>(null);

  // Access Request Form State
  const [selectedPurpose, setSelectedPurpose] = useState('Patient Consultation');
  const [selectedScopes, setSelectedScopes] = useState<string[]>([
    'Basic Information',
    'Medical Records',
    'Prescriptions',
    'Vitals',
    'Medication History',
    'Reports',
  ]);
  const [isSubmittingRequest, setIsSubmittingRequest] = useState(false);
  const [submittedRequestId, setSubmittedRequestId] = useState<string | null>(null);
  const [requestStatus, setRequestStatus] = useState<'PENDING' | 'APPROVED' | 'REJECTED'>('PENDING');
  const [approvedPatientId, setApprovedPatientId] = useState<string | null>(null);
  const [approvedPatientName, setApprovedPatientName] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const isProcessingRef = useRef(false);
  const isMountedRef = useRef(true);
  const cameraSessionIdRef = useRef(0);
  const lastScannedTokenRef = useRef<string | null>(null);
  const lastScanTimestampRef = useRef<number>(0);
  const animFrameIdRef = useRef<number | null>(null);

  const barcodeDetectorRef = useRef<any>(null);

  // Keep a stable ref for translation helper
  const tRef = useRef(t);
  useEffect(() => {
    tRef.current = t;
  }, [t]);

  // Initialize BarcodeDetector once if available in the browser
  useEffect(() => {
    if (typeof window !== 'undefined' && 'BarcodeDetector' in window) {
      try {
        barcodeDetectorRef.current = new (window as any).BarcodeDetector({ formats: ['qr_code'] });
      } catch {
        barcodeDetectorRef.current = null;
      }
    }
  }, []);

  // Stop camera tracks cleanly and invalidate any pending initialization
  const stopCamera = useCallback(() => {
    cameraSessionIdRef.current++;

    if (animFrameIdRef.current) {
      cancelAnimationFrame(animFrameIdRef.current);
      animFrameIdRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          /* ignore */
        }
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
      videoRef.current.onloadedmetadata = null;
    }
    setIsCameraActive(false);
  }, []);

  // Request camera and initialize video stream with session-guarded concurrency and device-aware constraints
    const startCamera = useCallback(async () => {
    const sessionId = ++cameraSessionIdRef.current;
    setCameraError(null);
    setErrorMessage(null);

    // 1. Verify Secure Context (WebRTC mediaDevices requires HTTPS or localhost)
    if (
      typeof window !== 'undefined' &&
      !window.isSecureContext &&
      window.location.hostname !== 'localhost' &&
      window.location.hostname !== '127.0.0.1'
    ) {
      const msg = tRef.current(
        "doctor.scan.insecure_context",
        "Camera access requires a secure connection (HTTPS or localhost)."
      );
      setCameraError(msg);
      setIsCameraActive(false);
      return;
    }

    // 2. Verify mediaDevices support
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia
    ) {
      const msg = tRef.current(
        "doctor.scan.unsupported_browser",
        "Camera scanning is not supported by this browser. Please use Chrome, Edge, or Firefox."
      );
      setCameraError(msg);
      setIsCameraActive(false);
      return;
    }

    // Stop any existing stream before creating a new one to prevent resource leaks
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          /* ignore */
        }
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
      videoRef.current.onloadedmetadata = null;
    }

    try {
      // 3. Fast permission pre-check if Permissions API is supported
      if (navigator.permissions && navigator.permissions.query) {
        try {
          const perm = await navigator.permissions.query({ name: 'camera' as PermissionName });
          if (sessionId !== cameraSessionIdRef.current || !isMountedRef.current) return;
          if (perm.state === 'denied') {
            const msg = tRef.current(
              "doctor.scan.permission_denied",
              "Camera permission was denied. Please allow camera access in your browser site settings and try again."
            );
            setCameraError(msg);
            setIsCameraActive(false);
            return;
          }
        } catch {
          // Permissions API query for camera is not supported on all browsers; proceed to getUserMedia
        }
      }

      // 4. Device-aware constraint selection with multi-tiered fallbacks
      const isMobile =
        typeof navigator !== 'undefined' &&
        /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '');

      const constraintTiers: MediaStreamConstraints[] = isMobile
        ? [
            // Tier 1 (Mobile): Prefer rear environment camera with HD
            {
              video: {
                facingMode: { ideal: "environment" },
                width: { ideal: 1280 },
                height: { ideal: 720 },
              },
              audio: false,
            },
            // Tier 2 (Mobile): Environment camera without strict resolution
            {
              video: { facingMode: { ideal: "environment" } },
              audio: false,
            },
            // Tier 3 (Mobile Fallback): Front/user-facing camera if no rear camera exists
            {
              video: { facingMode: "user" },
              audio: false,
            },
            // Tier 4 (Mobile Final): Any available video track
            {
              video: true,
              audio: false,
            },
          ]
        : [
            // Tier 1 (Desktop): User-facing camera with ideal HD
            {
              video: {
                facingMode: { ideal: "user" },
                width: { ideal: 1280 },
                height: { ideal: 720 },
              },
              audio: false,
            },
            // Tier 2 (Desktop): User-facing without strict resolution
            {
              video: { facingMode: { ideal: "user" } },
              audio: false,
            },
            // Tier 3 (Desktop Final): Standard video input
            {
              video: true,
              audio: false,
            },
          ];

      let stream: MediaStream | null = null;
      let lastErr: any = null;

      for (const candidate of constraintTiers) {
        try {
          stream = await navigator.mediaDevices.getUserMedia(candidate);
          if (stream) {
            break;
          }
        } catch (candidateErr: any) {
          lastErr = candidateErr;
          // If the user actively denied permission, do not keep looping prompts
          if (
            candidateErr.name === 'NotAllowedError' ||
            candidateErr.name === 'PermissionDeniedError'
          ) {
            throw candidateErr;
          }
          // If camera is already in use by another app, trying other constraints won't help
          if (
            candidateErr.name === 'NotReadableError' ||
            candidateErr.name === 'TrackStartError'
          ) {
            throw candidateErr;
          }
        }
      }

      if (!stream) {
        throw lastErr || new Error('No camera stream available');
      }

      // Check if session was superseded or component unmounted during getUserMedia
      if (sessionId !== cameraSessionIdRef.current || !isMountedRef.current) {
        if (stream) {
          stream.getTracks().forEach((t) => {
            try {
              t.stop();
            } catch {
              /* ignore */
            }
          });
        }
        return;
      }

      streamRef.current = stream;

      // 5. Attach stream to video element and handle playback lifecycle
      if (videoRef.current) {
        const video = videoRef.current;
        video.srcObject = stream;
        video.playsInline = true;
        video.autoplay = true;
        video.muted = true;
        video.setAttribute('playsinline', 'true');
        video.setAttribute('muted', 'true');

        const startPlayback = async () => {
          if (sessionId !== cameraSessionIdRef.current || !isMountedRef.current) return;
          try {
            await video.play();
          } catch (playErr: any) {
            if (playErr.name !== 'AbortError') {
              console.warn('[QR] Video play warning:', playErr);
            }
          }
        };

        if (video.readyState >= HTMLMediaElement.HAVE_METADATA) {
          startPlayback();
        } else {
          video.onloadedmetadata = () => {
            startPlayback();
          };
        }
      }

      setIsCameraActive(true);
      setCameraError(null);
      setErrorMessage(null);
      console.log("[QR] scanner initialized successfully");
    } catch (err: any) {
      if (sessionId !== cameraSessionIdRef.current || !isMountedRef.current) return;

      console.error('[QR] Camera access error:', err);

      let friendlyMsg = tRef.current(
        "doctor.scan.camera_unknown",
        "Unable to start the camera. Please check your camera settings and try again."
      );

      if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
        friendlyMsg = tRef.current(
          "doctor.scan.permission_denied",
          "Camera permission was denied. Please allow camera access in your browser site settings and click Retry."
        );
      } else if (err.name === 'NotReadableError' || err.name === 'TrackStartError') {
        friendlyMsg = tRef.current(
          "doctor.scan.camera_in_use",
          "The camera is currently being used by another application (e.g. Teams, Zoom, WhatsApp, or Windows Camera). Please close it and click Retry."
        );
      } else if (err.name === 'OverconstrainedError') {
        friendlyMsg = tRef.current(
          "doctor.scan.camera_constrained",
          "The requested camera settings are not supported by your camera hardware. Please click Retry."
        );
      } else if (err.name === 'NotFoundError' || err.name === 'DevicesNotFoundError') {
        // Enumerate devices after permission request has already been attempted
        let hasCameraDevice = false;
        try {
          if (navigator.mediaDevices?.enumerateDevices) {
            const devices = await navigator.mediaDevices.enumerateDevices();
            hasCameraDevice = devices.some((d) => d.kind === 'videoinput');
          }
        } catch {
          // ignore
        }

        if (hasCameraDevice) {
          friendlyMsg = tRef.current(
            "doctor.scan.camera_shutter_closed",
            "Camera hardware was detected, but the video stream could not be started. Check if your laptop privacy shutter (slider) is closed or disabled in Windows settings."
          );
        } else {
          friendlyMsg = tRef.current(
            "doctor.scan.no_camera",
            "No camera was detected on this device. Please connect a webcam or check if your laptop camera privacy shutter is closed."
          );
        }
      } else if (err.name === 'SecurityError') {
        friendlyMsg = tRef.current(
          "doctor.scan.insecure_context",
          "Camera access requires a secure connection (HTTPS or localhost)."
        );
      } else if (err.name === 'AbortError') {
        friendlyMsg = tRef.current(
          "doctor.scan.camera_abort",
          "Camera initialization was aborted. Please click Retry."
        );
      }

      setCameraError(friendlyMsg);
      setIsCameraActive(false);
    }
  }, []);

  // Extract Zero-PHI temporary secure token or reference from decoded QR
  const cleanAndExtractToken = (raw: string): string => {
    const trimmed = raw.trim();
    if (!trimmed) return '';

    // 1. JSON payload e.g. {"token": "MED-QR-..."}
    if ((trimmed.startsWith('{') && trimmed.endsWith('}')) || (trimmed.startsWith('[') && trimmed.endsWith(']'))) {
      try {
        const parsed = JSON.parse(trimmed);
        if (parsed.token) return String(parsed.token).trim();
        if (parsed.qrToken) return String(parsed.qrToken).trim();
        if (parsed.id) return String(parsed.id).trim();
        if (parsed.abhaId) return String(parsed.abhaId).trim();
      } catch {
        // Not valid JSON, continue with string extraction
      }
    }

    // 2. URL with query parameter e.g. https://domain.com/share?token=MED-QR-...
    try {
      if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
        const url = new URL(trimmed);
        const urlToken = url.searchParams.get('token') || url.searchParams.get('qr') || url.searchParams.get('t');
        if (urlToken) return urlToken.trim();
      }
    } catch {
      // Not a valid URL
    }

    // 3. Regex for MED-QR pattern
    const medMatch = trimmed.match(/MED-QR-[A-Za-z0-9-]+/i);
    if (medMatch) {
      return medMatch[0].toUpperCase();
    }

    return trimmed;
  };

  // Lifecycle: start camera when entering SCANNING stage, stop when leaving
  useEffect(() => {
    isMountedRef.current = true;

    // Do not aggressively auto-request camera on initial mount to avoid NotReadableError / track collisions across tabs.
    // The user can click 'Start Camera' or use 'Test Sample QR' / 'Upload QR' / 'Manual Token'.

    return () => {
      isMountedRef.current = false;
      stopCamera();
    };
  }, [stopCamera]);

  // Continuous QR detection loop
  useEffect(() => {
    if (stage !== 'SCANNING' || !isCameraActive) {
      if (animFrameIdRef.current) {
        cancelAnimationFrame(animFrameIdRef.current);
        animFrameIdRef.current = null;
      }
      return;
    }

    let isScanningLoopActive = true;
    let lastScanTick = 0;
    let frameLogCounter = 0;

    const scanTick = async () => {
      if (!isScanningLoopActive || stage !== 'SCANNING') return;

      const now = performance.now();
      // Throttle detection to ~8 times per second (every 120ms) for high performance and low CPU
      if (now - lastScanTick > 120) {
        lastScanTick = now;

        const video = videoRef.current;
        if (
          video &&
          video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA &&
          video.videoWidth > 0 &&
          video.videoHeight > 0 &&
          !isProcessingRef.current &&
          !isScanning
        ) {
          if (frameLogCounter % 8 === 0) {
            console.log("[QR] scanning frame");
          }
          frameLogCounter++;

          let detectedRaw: string | null = null;

          // 1. Try native BarcodeDetector first if supported
          if (barcodeDetectorRef.current) {
            try {
              const barcodes = await barcodeDetectorRef.current.detect(video);
              if (barcodes?.length > 0 && barcodes[0].rawValue) {
                detectedRaw = barcodes[0].rawValue;
              }
            } catch {
              // BarcodeDetector error, fall through to jsQR
            }
          }

          // 2. Pure JS QR decoding using jsQR on the full frame
          if (!detectedRaw) {
            try {
              if (!canvasRef.current) {
                canvasRef.current = document.createElement('canvas');
              }
              const canvas = canvasRef.current;
              const vWidth = video.videoWidth;
              const vHeight = video.videoHeight;

              canvas.width = vWidth;
              canvas.height = vHeight;

              const ctx = canvas.getContext('2d', { willReadFrequently: true });
              if (ctx) {
                ctx.drawImage(video, 0, 0, vWidth, vHeight);
                const imageData = ctx.getImageData(0, 0, vWidth, vHeight);
                const qr = jsQR(imageData.data, imageData.width, imageData.height, {
                  inversionAttempts: 'attemptBoth',
                });
                if (qr && qr.data && qr.data.trim()) {
                  detectedRaw = qr.data;
                } else if (vWidth > 400 && vHeight > 400) {
                  // Focused center area fallback (where user holds QR in the viewport)
                  const cropSize = Math.floor(Math.min(vWidth, vHeight) * 0.65);
                  const cropX = Math.floor((vWidth - cropSize) / 2);
                  const cropY = Math.floor((vHeight - cropSize) / 2);
                  const cropData = ctx.getImageData(cropX, cropY, cropSize, cropSize);
                  const cropQr = jsQR(cropData.data, cropSize, cropSize, {
                    inversionAttempts: 'attemptBoth',
                  });
                  if (cropQr && cropQr.data && cropQr.data.trim()) {
                    detectedRaw = cropQr.data;
                  }
                }
              }
            } catch {
              // Frame decoding error - ignore and continue scanning
            }
          }

          if (detectedRaw && !isProcessingRef.current) {
            console.log("[QR] decoded value:", detectedRaw);
            const token = cleanAndExtractToken(detectedRaw);
            const timeSinceLast = now - lastScanTimestampRef.current;
            // Prevent duplicate triggers of the exact same token within 5 seconds if an error happened
            if (token && (token !== lastScannedTokenRef.current || timeSinceLast > 5000)) {
              lastScannedTokenRef.current = token;
              lastScanTimestampRef.current = now;
              isProcessingRef.current = true;
              stopCamera();
              handleValidateToken(token);
              return;
            }
          }
        }
      }

      if (isScanningLoopActive) {
        animFrameIdRef.current = requestAnimationFrame(scanTick);
      }
    };

    animFrameIdRef.current = requestAnimationFrame(scanTick);

    return () => {
      isScanningLoopActive = false;
      if (animFrameIdRef.current) {
        cancelAnimationFrame(animFrameIdRef.current);
        animFrameIdRef.current = null;
      }
    };
  }, [stage, isCameraActive, isScanning, stopCamera]);

  // Real-time Socket.IO approval listener + Fallback Polling
  useEffect(() => {
    if (stage !== 'WAITING_APPROVAL' || !validationData) return;

    let isSubscribed = true;

    // Direct fetch function for fallback / immediate verification
    const verifyApprovalStatus = async () => {
      try {
        const doctorRequests = await healthShareApi.getDoctorRequests();
        if (!isSubscribed) return;

        const match = doctorRequests.find((r) =>
          (submittedRequestId && r.id === submittedRequestId) ||
          (validationData.patient.id && r.patientId === validationData.patient.id && (r.status === 'APPROVED' || r.status === 'REJECTED'))
        );

        if (match) {
          if (match.status === 'APPROVED') {
            if (match.patientId) setApprovedPatientId(match.patientId);
            if (match.patientName) setApprovedPatientName(match.patientName);
            setRequestStatus('APPROVED');
          } else if (match.status === 'REJECTED') {
            setRequestStatus('REJECTED');
          }
        }
      } catch {
        // Silently handle transient errors
      }
    };

    // Initial check
    verifyApprovalStatus();

    // 1. Subscribe to Socket.IO real-time events
    const unsubscribeSocket = socketService.subscribeToHealthShareEvents((event) => {
      if (!isSubscribed) return;
      const eventType = (event as any).type || (event as any).event;
      
      if (
        eventType === 'ACCESS_APPROVED' ||
        eventType === 'health-share:request-approved'
      ) {
        if (
          !submittedRequestId ||
          event.requestId === submittedRequestId ||
          (validationData.patient.id && event.patientId === validationData.patient.id)
        ) {
          if (event.patientId) setApprovedPatientId(event.patientId);
          if ((event as any).data?.patientName) setApprovedPatientName((event as any).data.patientName);
          setRequestStatus('APPROVED');
        }
      } else if (
        eventType === 'ACCESS_REJECTED' ||
        eventType === 'health-share:request-rejected'
      ) {
        if (
          !submittedRequestId ||
          event.requestId === submittedRequestId ||
          (validationData.patient.id && event.patientId === validationData.patient.id)
        ) {
          setRequestStatus('REJECTED');
        }
      }
    });

    // 2. Subscribe to BroadcastChannel for immediate cross-tab approvals
    let bc: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        bc = new BroadcastChannel('health_share_channel');
        bc.onmessage = (evt) => {
          if (!isSubscribed) return;
          const msg = evt.data;
          if (msg?.status === 'APPROVED' || msg?.type === 'health-share:request-approved') {
            if (!submittedRequestId || msg.requestId === submittedRequestId) {
              if (msg.patientId) setApprovedPatientId(msg.patientId);
              setRequestStatus('APPROVED');
            }
          } else if (msg?.status === 'REJECTED' || msg?.type === 'health-share:request-rejected') {
            if (!submittedRequestId || msg.requestId === submittedRequestId) {
              setRequestStatus('REJECTED');
            }
          }
        };
      } catch {}
    }

    // 3. Fallback polling every 2.5 seconds
    const intervalId = setInterval(verifyApprovalStatus, 2500);

    return () => {
      isSubscribed = false;
      unsubscribeSocket();
      bc?.close();
      clearInterval(intervalId);
    };
  }, [stage, submittedRequestId, validationData]);

  const handleValidateToken = async (tokenString: string) => {
    const cleanedToken = cleanAndExtractToken(tokenString);
    if (!cleanedToken) {
      setErrorMessage('Please scan or enter a valid MED-QR reference token.');
      isProcessingRef.current = false;
      return;
    }

    if (cleanedToken.toLowerCase().includes('@abdm')) {
      setErrorMessage(
        'Static ABHA IDs cannot be scanned directly. Ask the patient to open "My Health QR → View QR Card" and scan or enter their temporary MED-QR token.'
      );
      isProcessingRef.current = false;
      return;
    }

    setIsScanning(true);
    setErrorMessage(null);
    try {
      const data = await healthShareApi.validateQRToken(cleanedToken);
      setValidationData(data);
      if (data.availablePurposes?.length) {
        setSelectedPurpose(data.availablePurposes[0]);
      }
      if (data.availableScopes?.length) {
        setSelectedScopes(data.availableScopes);
      }
      setStage('ACCESS_REQUEST');
      stopCamera();
    } catch (err: any) {
      setErrorMessage(err.message || 'Invalid or expired QR token. Please verify and try again.');
      isProcessingRef.current = false;
    } finally {
      setIsScanning(false);
      if (stage === 'SCANNING') {
        isProcessingRef.current = false;
      }
    }
  };

  const handleDemoScan = async () => {
    setErrorMessage(
      'Clinician accounts cannot self-generate patient tokens. Please scan, upload, or enter an active MED-QR token generated from a patient session.'
    );
    isProcessingRef.current = false;
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsScanning(true);
    setErrorMessage(null);

    const decodeCanvasWithJsQR = (
      source: HTMLImageElement,
      targetWidth: number,
      targetHeight: number
    ): string | null => {
      const canvas = document.createElement('canvas');
      canvas.width = targetWidth;
      canvas.height = targetHeight;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return null;

      // Paint opaque white background so transparent PNGs/SVGs preserve QR contrast
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, targetWidth, targetHeight);
      ctx.drawImage(source, 0, 0, targetWidth, targetHeight);

      const imageData = ctx.getImageData(0, 0, targetWidth, targetHeight);
      const qr = jsQR(imageData.data, imageData.width, imageData.height, {
        inversionAttempts: 'attemptBoth',
      });
      return qr?.data?.trim() ? qr.data : null;
    };

    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new Image();
      img.onload = async () => {
        try {
          let decodedRaw: string | null = null;

          // Pass 1: native resolution (up to 1600px max to avoid excessive memory usage)
          const maxDim = Math.max(img.width || 1, img.height || 1);
          const scale1 = maxDim > 1600 ? 1600 / maxDim : 1;
          decodedRaw = decodeCanvasWithJsQR(
            img,
            Math.max(1, Math.round(img.width * scale1)),
            Math.max(1, Math.round(img.height * scale1))
          );

          // Pass 2: downscaled retry for noisy phone camera screenshots
          if (!decodedRaw && maxDim > 700) {
            const scale2 = 640 / maxDim;
            decodedRaw = decodeCanvasWithJsQR(
              img,
              Math.max(1, Math.round(img.width * scale2)),
              Math.max(1, Math.round(img.height * scale2))
            );
          }

          // Pass 3: native BarcodeDetector fallback when available
          if (!decodedRaw && barcodeDetectorRef.current) {
            try {
              const barcodes = await barcodeDetectorRef.current.detect(img);
              if (barcodes?.length > 0 && barcodes[0].rawValue) {
                decodedRaw = String(barcodes[0].rawValue).trim();
              }
            } catch {
              // ignore BarcodeDetector errors on static image
            }
          }

          if (decodedRaw) {
            const token = cleanAndExtractToken(decodedRaw);
            handleValidateToken(token);
          } else {
            setIsScanning(false);
            setErrorMessage('No readable QR code found in the uploaded image. Please ensure the QR is clear or enter the token manually.');
          }
        } catch {
          setIsScanning(false);
          setErrorMessage('Failed to decode QR code from the uploaded image.');
        }
      };
      img.onerror = () => {
        setIsScanning(false);
        setErrorMessage('Failed to read image file.');
      };
      img.src = event.target?.result as string;
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleToggleScope = (scope: string) => {
    setSelectedScopes((prev) =>
      prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope]
    );
  };

  const handleSendAccessRequest = async () => {
    if (!validationData) return;
    if (selectedScopes.length === 0) {
      setErrorMessage('Please select at least one permission scope to request access.');
      return;
    }

    setIsSubmittingRequest(true);
    setErrorMessage(null);

    try {
      const res: any = await healthShareApi.createAccessRequest({
        token: validationData.token,
        purpose: selectedPurpose,
        permissionScope: selectedScopes,
      });
      const reqId = res?.requestId || res?.request?.id || res?.id || `req-${Date.now()}`;
      setSubmittedRequestId(reqId);
      setRequestStatus('PENDING');
      setStage('WAITING_APPROVAL');

      const doctorUser: any = validationData.doctor || {};

      // Broadcast cross-tab event
      if (typeof BroadcastChannel !== 'undefined') {
        const crossBc = new BroadcastChannel('health_share_channel');
        crossBc.postMessage({
          type: 'health-share:request-created',
          event: 'health-share:request-created',
          requestId: reqId,
          status: 'PENDING',
          data: {
            id: reqId,
            requestId: reqId,
            doctor: doctorUser,
            doctorName: doctorUser.fullName,
            doctorHospital: doctorUser.hospital,
            doctorSpeciality: doctorUser.speciality,
            purpose: selectedPurpose,
            permissionScope: selectedScopes,
            requestedAt: new Date().toISOString(),
          },
        });
        crossBc.close();
      }

      window.dispatchEvent(new CustomEvent('health-share:request-created', { detail: { id: reqId, doctor: doctorUser } }));
      window.dispatchEvent(new Event('notifications_updated'));
    } catch (err: any) {
      setErrorMessage(err.message || 'Failed to send access request to patient');
    } finally {
      setIsSubmittingRequest(false);
    }
  };

  const handleResetScanner = () => {
    isProcessingRef.current = false;
    lastScannedTokenRef.current = null;
    setStage('SCANNING');
    setValidationData(null);
    setManualToken('');
    setErrorMessage(null);
    setCameraError(null);
    setRequestStatus('PENDING');
    setSubmittedRequestId(null);
    setApprovedPatientId(null);
    setApprovedPatientName(null);
    startCamera();
  };

  const handleOpenPatient360 = () => {
    const targetPatientId = approvedPatientId || validationData?.patient?.id;
    if (targetPatientId && onScanSuccess) {
      onScanSuccess(targetPatientId);
    } else if (onNavigateToDashboard) {
      onNavigateToDashboard();
    }
  };

  return (
    <div className="max-w-3xl mx-auto py-6">
      {/* 1. STAGE: SCANNING */}
      {stage === 'SCANNING' && (
        <div>
          <div className="text-center mb-8">
            <h1 className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white tracking-tight mb-2">
              {t("doctor.scan.title", "Scan Patient QR")}
            </h1>
            <p className="text-slate-500 dark:text-slate-400 font-medium max-w-lg mx-auto">
              {t("doctor.scan.scan_subtitle", "Scan the patient's secure temporary MediCare Health QR code to request authorized clinical access.")}
            </p>
          </div>

          <motion.div
            initial={{ opacity: 0, scale: 0.98 }}
            animate={{ opacity: 1, scale: 1 }}
            className="bg-white dark:bg-slate-900 rounded-[2rem] border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden relative"
          >
            {/* Security Indicator */}
            <div className="absolute top-4 right-4 z-20 flex items-center gap-2 bg-teal-50 dark:bg-teal-900/30 text-teal-700 dark:text-teal-300 px-3 py-1.5 rounded-full text-xs font-bold border border-teal-200 dark:border-teal-800/50">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
              <span>{t("doctor.scan.zero_phi", "Zero-PHI Encrypted QR")}</span>
            </div>

            {/* Scanner Viewport */}
            <div className="aspect-square sm:aspect-video bg-slate-950 relative flex items-center justify-center overflow-hidden">
              <div className="absolute inset-0 opacity-30 bg-[radial-gradient(ellipse_at_center,_var(--tw-gradient-stops))] from-teal-900 via-slate-900 to-black pointer-events-none"></div>

              {/* Live Camera Video Feed */}
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-300 ${
                  isCameraActive && !cameraError ? 'opacity-100' : 'opacity-0 pointer-events-none'
                }`}
              />

              {/* Target Frame */}
              <div className="relative w-64 h-64 sm:w-72 sm:h-72 pointer-events-none z-10">
                <div className="absolute top-0 left-0 w-8 h-8 border-t-4 border-l-4 border-teal-400 rounded-tl-xl"></div>
                <div className="absolute top-0 right-0 w-8 h-8 border-t-4 border-r-4 border-teal-400 rounded-tr-xl"></div>
                <div className="absolute bottom-0 left-0 w-8 h-8 border-b-4 border-l-4 border-teal-400 rounded-bl-xl"></div>
                <div className="absolute bottom-0 right-0 w-8 h-8 border-b-4 border-r-4 border-teal-400 rounded-br-xl"></div>

                {/* Laser scan animation */}
                {(isScanning || (isCameraActive && !cameraError)) && (
                  <motion.div
                    animate={{ top: ['0%', '100%', '0%'] }}
                    transition={{ repeat: Infinity, duration: 2.2, ease: 'linear' }}
                    className="absolute left-0 w-full h-1 bg-teal-400 shadow-[0_0_16px_4px_rgba(45,212,191,0.6)] z-10 rounded-full"
                  />
                )}

                <div className="absolute inset-0 flex flex-col items-center justify-center text-center p-4">
                  {cameraError ? (
                    <div className="flex flex-col items-center justify-center max-w-sm text-center p-4 pointer-events-auto bg-slate-900/95 rounded-2xl border border-slate-800 shadow-2xl backdrop-blur-md z-20">
                      <div className="w-10 h-10 rounded-full bg-rose-500/10 text-rose-400 flex items-center justify-center mb-2 border border-rose-500/20">
                        <AlertCircle className="w-5 h-5 text-rose-400" />
                      </div>
                      <p className="text-xs font-semibold text-slate-200 mb-3 px-2 leading-relaxed">
                        {cameraError}
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 w-full mb-2">
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className="py-2 px-3 bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold rounded-xl transition-all flex items-center justify-center gap-1.5 shadow-md cursor-pointer"
                        >
                          <Upload className="w-3.5 h-3.5" />
                          <span>Upload QR File</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleDemoScan}
                          disabled={isScanning}
                          className="py-2 px-3 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-xs font-bold rounded-xl transition-all flex items-center justify-center gap-1.5 shadow-md cursor-pointer disabled:opacity-50"
                        >
                          <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                          <span>{isScanning ? 'Loading...' : 'Test Sample QR'}</span>
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setCameraError(null);
                          setErrorMessage(null);
                          startCamera();
                        }}
                        className="text-[11px] font-semibold text-slate-400 hover:text-teal-400 transition-colors flex items-center gap-1.5 pt-1 cursor-pointer"
                      >
                        <RefreshCw className="w-3 h-3" />
                        <span>Retry Camera Connection</span>
                      </button>
                    </div>
                  ) : (
                    <>
                      {!isCameraActive && (
                        <Scan
                          className={`w-14 h-14 ${
                            isScanning ? 'text-teal-400 animate-pulse' : 'text-white/25'
                          }`}
                        />
                      )}
                      <p className="text-xs font-bold text-slate-300 mt-auto mb-2 bg-black/50 px-3 py-1 rounded-full backdrop-blur-sm">
                        {isCameraActive
                          ? t("doctor.scan.point_camera", "Point camera at the patient's MediCare Health QR")
                          : t("doctor.scan.camera_off", "Camera is off. Click below to start scanning.")}
                      </p>
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* Error banner - Only for non-camera general errors */}
            {errorMessage && errorMessage !== cameraError && (
              <div className="p-4 bg-rose-50 dark:bg-rose-950/40 border-t border-b border-rose-200 dark:border-rose-800/60 flex items-center justify-between gap-3 text-rose-700 dark:text-rose-300 text-xs font-bold">
                <div className="flex items-center gap-3">
                  <AlertCircle className="w-5 h-5 shrink-0 text-rose-500" />
                  <span>{errorMessage}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setErrorMessage(null)}
                  className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer text-sm font-bold px-2 py-1"
                >
                  ✕
                </button>
              </div>
            )}

            {/* Controls & Manual Token Input */}
            <div className="p-6 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 space-y-5">
              <div className="flex flex-col sm:flex-row gap-3 justify-center">
                <button
                  type="button"
                  onClick={() => {
                    if (isCameraActive) {
                      stopCamera();
                    } else {
                      setCameraError(null);
                      setErrorMessage(null);
                      startCamera();
                    }
                  }}
                  disabled={isScanning}
                  className={`flex-1 py-3 font-black rounded-xl transition-colors flex items-center justify-center gap-2 cursor-pointer ${
                    isCameraActive
                      ? 'bg-teal-500/10 text-teal-600 border border-teal-500/30'
                      : 'bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <Camera className="w-4 h-4" />
                  {isCameraActive ? t("doctor.scan.camera_active", "Camera Active") : t("doctor.scan.start_cam", "Start Camera")}
                </button>

                <input
                  type="file"
                  ref={fileInputRef}
                  onChange={handleFileUpload}
                  accept="image/*"
                  className="hidden"
                />

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isScanning}
                  className="flex-1 py-3 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-black rounded-xl transition-colors flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Upload className="w-4 h-4" /> {t("doctor.scan.upload_qr", "Upload QR Image")}
                </button>
              </div>

              {/* Manual Token Verification Entry */}
              <div className="pt-4 border-t border-slate-100 dark:border-slate-800">
                <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-2">
                  {t("doctor.scan.manual_label", "Or enter secure QR reference token directly:")}
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={manualToken}
                    onChange={(e) => setManualToken(e.target.value.toUpperCase())}
                    placeholder="e.g. MED-QR-A1B2-C3D4-E5F6"
                    className="flex-1 px-4 py-2.5 bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono font-bold focus:outline-none focus:border-teal-500 uppercase placeholder:normal-case"
                  />
                  <button
                    type="button"
                    onClick={() => handleValidateToken(manualToken)}
                    disabled={!manualToken || isScanning}
                    className="px-5 py-2.5 bg-teal-600 hover:bg-teal-500 text-white font-black text-xs rounded-xl transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    {isScanning ? t("doctor.scan.verifying", "Verifying...") : t("doctor.scan.validate", "Validate QR")}
                  </button>
                </div>
              </div>

              {/* Demo Scan */}
              <div className="pt-2 text-center">
                <button
                  type="button"
                  onClick={handleDemoScan}
                  disabled={isScanning}
                  className="text-xs font-black text-teal-600 dark:text-teal-400 hover:underline cursor-pointer"
                >
                  {isScanning ? t("doctor.scan.validating", "Validating Token...") : t("doctor.scan.test_sample", "Test with sample patient QR")}
                </button>
              </div>
            </div>
          </motion.div>
        </div>
      )}

      {/* 2. STAGE: ACCESS REQUEST (NO MEDICAL DATA DISPLAYED) */}
      {stage === 'ACCESS_REQUEST' && validationData && (
        <motion.div
          initial={{ opacity: 0, y: 15 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-white dark:bg-slate-900 rounded-[2rem] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
        >
          {/* Header */}
          <div className="p-6 bg-gradient-to-r from-teal-500 to-cyan-500 text-white flex items-center justify-between">
            <div>
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/20 text-white text-[11px] font-black uppercase tracking-wider mb-2 backdrop-blur-md">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>{t("doctor.scan.identified", "Patient Identified Successfully")}</span>
              </div>
              <h2 className="text-2xl font-black">{t("doctor.scan.access_request", "Patient Access Request")}</h2>
              <p className="text-xs text-teal-50 mt-0.5">
                {t("doctor.scan.access_desc", "Medical records are confidential. Request patient consent to view authorized data.")}
              </p>
            </div>
            <div className="w-12 h-12 bg-white/20 rounded-2xl flex items-center justify-center backdrop-blur-md">
              <CheckCircle2 className="w-7 h-7" />
            </div>
          </div>

          <div className="p-6 sm:p-8 space-y-6">
            {errorMessage && (
              <div className="p-3.5 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-xl flex items-center gap-2.5 text-rose-700 dark:text-rose-300 text-xs font-bold">
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-500" />
                <span>{errorMessage}</span>
              </div>
            )}

            {/* Identified Patient Identity Card (Basic Info Only) */}
            <div className="p-5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                <div className="w-14 h-14 rounded-2xl bg-teal-500/20 text-teal-700 dark:text-teal-300 flex items-center justify-center font-black text-xl font-mono border border-teal-500/30">
                  {validationData.patient.fullName.charAt(0)}
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-lg font-black text-slate-900 dark:text-white">
                      {validationData.patient.fullName}
                    </h3>
                    <span className="px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-[10px] font-black border border-emerald-300/40">
                      {t("doctor.scan.verified", "Verified")}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 mt-1 text-xs font-bold text-slate-500 dark:text-slate-400">
                    {validationData.patient.age != null ? (
                      <>
                        <span>{String(validationData.patient.age).replace(/years?|yrs?/i, '').trim()} {t("doctor.patients.years", "Yrs")}</span>
                        {validationData.patient.gender && (
                          <>
                            <span>•</span>
                            <span>{t(`doctor.patients.${validationData.patient.gender.toLowerCase()}`, validationData.patient.gender)}</span>
                          </>
                        )}
                        {validationData.patient.bloodGroup && (
                          <>
                            <span>•</span>
                            <span className="text-rose-600 dark:text-rose-400">
                              {t("doctor.patients.blood_group", "Blood Group")}: {validationData.patient.bloodGroup}
                            </span>
                          </>
                        )}
                      </>
                    ) : (
                      <span>{t("doctor.scan.consent_protected", "Protected profile unlocks after patient approval")}</span>
                    )}
                  </div>
                </div>
              </div>

              <div className="text-right text-xs font-mono font-bold text-slate-400">
                {t("doctor.scan.token", "Token")}: <span className="text-teal-600 dark:text-teal-400">{validationData.token}</span>
              </div>
            </div>

            {/* Authenticated Doctor Details (Retrieved from DB Session) */}
            <div className="p-5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 space-y-3">
              <p className="text-[11px] font-black uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                <Stethoscope className="w-3.5 h-3.5 text-teal-500" />
                {t("doctor.scan.doctor_requesting", "Doctor Requesting Access")}
              </p>
              
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <span className="text-slate-400 block text-[10px] font-bold">{t("doctor.scan.doc_name", "Doctor Name")}</span>
                  <span className="font-black text-slate-900 dark:text-white">
                    {validationData.doctor.fullName?.startsWith('Dr') ? validationData.doctor.fullName : `Dr. ${validationData.doctor.fullName}`}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 block text-[10px] font-bold">{t("doctor.scan.doc_id", "Doctor / License ID")}</span>
                  <span className="font-mono font-bold text-slate-800 dark:text-slate-200">{validationData.doctor.licenseNumber || validationData.doctor.id}</span>
                </div>
                <div>
                  <span className="text-slate-400 block text-[10px] font-bold">{t("doctor.scan.hospital", "Hospital / Clinic")}</span>
                  <span className="font-bold text-slate-800 dark:text-slate-200">{validationData.doctor.hospital}</span>
                </div>
                <div>
                  <span className="text-slate-400 block text-[10px] font-bold">{t("doctor.scan.specialization", "Specialization & Dept")}</span>
                  <span className="font-bold text-slate-800 dark:text-slate-200">{validationData.doctor.speciality}</span>
                </div>
              </div>
            </div>

            {/* Access Purpose Dropdown */}
            <div>
              <label className="block text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-300 mb-2">
                {t("doctor.scan.purpose_label", "Purpose of Access")}
              </label>
              <select
                value={selectedPurpose}
                onChange={(e) => setSelectedPurpose(e.target.value)}
                className="w-full px-4 py-3 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-900 dark:text-white focus:outline-none focus:border-teal-500"
              >
                {validationData.availablePurposes.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>

            {/* Permission Scope Checkboxes */}
            <div>
              <label className="block text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-300 mb-2">
                {t("doctor.scan.scope_label", "Requested Information Scope")}
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {validationData.availableScopes.map((scope) => {
                  const checked = selectedScopes.includes(scope);
                  return (
                    <button
                      type="button"
                      key={scope}
                      onClick={() => handleToggleScope(scope)}
                      className={`p-3 rounded-xl border text-left flex items-center justify-between gap-2 transition-all cursor-pointer ${
                        checked
                          ? 'bg-teal-50 dark:bg-teal-950/40 border-teal-500 text-teal-900 dark:text-teal-200 font-black'
                          : 'bg-slate-50 dark:bg-slate-800/40 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 font-bold'
                      }`}
                    >
                      <span className="text-xs">{scope}</span>
                      <div
                        className={`w-4 h-4 rounded flex items-center justify-center text-[10px] ${
                          checked ? 'bg-teal-600 text-white' : 'border border-slate-400'
                        }`}
                      >
                        {checked && <Check className="w-3 h-3" />}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Actions */}
            <div className="flex flex-col sm:flex-row items-center gap-3 pt-4 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={handleResetScanner}
                disabled={isSubmittingRequest}
                className="w-full sm:w-auto px-6 py-3.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-black text-xs transition-colors cursor-pointer"
              >
                {t("doctor.scan.cancel", "Cancel")}
              </button>

              <button
                type="button"
                onClick={handleSendAccessRequest}
                disabled={isSubmittingRequest || selectedScopes.length === 0}
                className="w-full sm:flex-1 py-3.5 rounded-xl bg-gradient-to-r from-teal-500 to-cyan-500 hover:from-teal-400 hover:to-cyan-400 text-white font-black text-xs transition-all shadow-lg shadow-teal-500/20 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <Send className="w-4 h-4" />
                <span>{isSubmittingRequest ? t("doctor.scan.sending", "Sending Request...") : t("doctor.scan.send_request", "Send Access Request")}</span>
              </button>
            </div>
          </div>
        </motion.div>
      )}

      {/* 3. STAGE: WAITING OR APPROVED/REJECTED STATE */}
      {stage === 'WAITING_APPROVAL' && validationData && (
        <motion.div
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          className="bg-white dark:bg-slate-900 rounded-[2rem] border border-slate-200 dark:border-slate-800 shadow-2xl p-8 text-center max-w-xl mx-auto space-y-6"
        >
          {/* Status Header / Icon */}
          {requestStatus === 'APPROVED' ? (
            <div className="w-20 h-20 rounded-full bg-emerald-50 dark:bg-emerald-950/50 border-2 border-emerald-400 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto shadow-lg shadow-emerald-500/20 animate-bounce">
              <CheckCircle2 className="w-10 h-10" />
            </div>
          ) : requestStatus === 'REJECTED' ? (
            <div className="w-20 h-20 rounded-full bg-rose-50 dark:bg-rose-950/50 border-2 border-rose-400 text-rose-600 dark:text-rose-400 flex items-center justify-center mx-auto shadow-lg shadow-rose-500/20">
              <XCircle className="w-10 h-10" />
            </div>
          ) : (
            <div className="w-20 h-20 rounded-full bg-amber-50 dark:bg-amber-950/50 border-2 border-amber-400 text-amber-600 dark:text-amber-400 flex items-center justify-center mx-auto shadow-lg shadow-amber-500/10">
              <Clock className="w-10 h-10 animate-spin" />
            </div>
          )}

          <div>
            <h2 className="text-2xl font-black text-slate-900 dark:text-white">
              {requestStatus === 'APPROVED' 
                ? t("doctor.scan.approved", "Access Approved & Active ✓") 
                : requestStatus === 'REJECTED' 
                ? t("doctor.scan.declined", "Access Request Declined") 
                : t("doctor.scan.sent", "Access Request Sent ✓")}
            </h2>
            <p className="text-sm font-bold text-teal-600 dark:text-teal-400 mt-1">
              {t("doctor.scan.patient_label", "Patient:")} {approvedPatientName || validationData.patient.fullName}
            </p>
          </div>

          {/* Details Card */}
          <div className="p-5 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-left space-y-2.5 text-xs">
            <div className="flex justify-between">
              <span className="text-slate-400 font-bold">{t("doctor.scan.requested_by", "Requested by:")}</span>
              <span className="font-black text-slate-900 dark:text-white">
                {validationData.doctor.fullName?.startsWith('Dr') ? validationData.doctor.fullName : `Dr. ${validationData.doctor.fullName}`}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400 font-bold">{t("doctor.scan.purpose", "Purpose:")}</span>
              <span className="font-bold text-slate-800 dark:text-slate-200">{selectedPurpose}</span>
            </div>
            <div className="flex justify-between items-center pt-2 border-t border-slate-200 dark:border-slate-700">
              <span className="text-slate-400 font-bold">{t("doctor.scan.status", "Status:")}</span>
              {requestStatus === 'APPROVED' ? (
                <span className="px-3 py-1 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 font-black text-[11px] border border-emerald-400/50 flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                  {t("doctor.scan.status_approved", "ACCESS APPROVED / ACTIVE")}
                </span>
              ) : requestStatus === 'REJECTED' ? (
                <span className="px-3 py-1 rounded-full bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 font-black text-[11px] border border-rose-400/50 flex items-center gap-1.5">
                  <XCircle className="w-3.5 h-3.5 text-rose-500" />
                  {t("doctor.scan.status_rejected", "REQUEST REJECTED / DECLINED")}
                </span>
              ) : (
                <span className="px-2.5 py-1 rounded-full bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-400 font-black text-[11px] border border-amber-300/40 animate-pulse flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-amber-500 animate-ping" />
                  {t("doctor.scan.status_waiting", "WAITING FOR PATIENT APPROVAL")}
                </span>
              )}
            </div>
          </div>

          {/* Description text */}
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed font-medium">
            {requestStatus === 'APPROVED'
              ? t("doctor.scan.consent_granted", "Consent granted by patient. Clinical records, medications, vitals, and AI summaries are now unlocked for this authorized session.")
              : requestStatus === 'REJECTED'
              ? t("doctor.scan.consent_declined", "The patient declined this access request. No medical records can be accessed without explicit patient authorization.")
              : t("doctor.scan.consent_waiting", "The patient has received a notification and must click \"ACCEPT & SHARE\" on their device before clinical health records can be viewed.")}
          </p>

          {/* Action Buttons */}
          <div className="pt-2 flex flex-col sm:flex-row gap-3">
            {requestStatus === 'APPROVED' ? (
              <>
                <button
                  type="button"
                  onClick={handleOpenPatient360}
                  className="flex-1 py-3.5 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-black text-xs rounded-xl transition-all shadow-lg shadow-emerald-500/25 flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Eye className="w-4 h-4" />
                  <span>{t("doctor.scan.view_360", "View Patient 360° & AI Records")}</span>
                </button>
                <button
                  type="button"
                  onClick={handleResetScanner}
                  className="px-5 py-3.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-black text-xs rounded-xl transition-all cursor-pointer"
                >
                  {t("doctor.scan.scan_another", "Scan Another")}
                </button>
              </>
            ) : requestStatus === 'REJECTED' ? (
              <>
                <button
                  type="button"
                  onClick={handleResetScanner}
                  className="flex-1 py-3.5 bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-white text-white dark:text-slate-900 font-black text-xs rounded-xl transition-all cursor-pointer"
                >
                  {t("doctor.scan.scan_another_pt", "Scan Another Patient")}
                </button>
                <button
                  type="button"
                  onClick={onNavigateToDashboard || handleResetScanner}
                  className="px-5 py-3.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-black text-xs rounded-xl transition-all cursor-pointer"
                >
                  {t("doctor.scan.dashboard", "Dashboard")}
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={onNavigateToDashboard || handleResetScanner}
                className="w-full py-3.5 bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-white text-white dark:text-slate-900 font-black text-xs rounded-xl transition-all cursor-pointer shadow-md"
              >
                {t("doctor.scan.back_dashboard", "Back to Dashboard")}
              </button>
            )}
          </div>
        </motion.div>
      )}
    </div>
  );
};
