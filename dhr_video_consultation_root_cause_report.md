# DHR Video Consultation – Production-Safe Root Cause Analysis Report

**Analysis Mode:** Strictly READ-ONLY (no source code, Prisma schema, MySQL data, `.env`, dependencies, or live services were modified).  
**Workspace:** `E:/Health`  
**Target Stack:** React + Vite + LiveKit Client (`livekit-client ^2.24.1`) + Socket.IO Client (`socket.io-client ^4.8.3`) | Node.js + Express + Prisma (`MySQL`) + `livekit-server-sdk ^2.20.0` + `socket.io ^4.8.3`.

---

## 1. Existing Architecture and Workflow

The DHR application splits video tele-consultation across three subsystems, separate from in-clinic `Consultation` / `Appointment` workflows (`server/src/controllers/consultation.controller.ts` and `src/components/doctor-dashboard/views/ConsultationView.tsx`):

```
[Patient Browser]                              [Backend API + Socket.IO]                         [Doctor Browser]
ConsultationView.tsx                           videoConsultation.routes.ts                       DoctorDashboardPage.tsx
  ├─ PreCallScreen.tsx                           └─ POST /request ──► MySQL (PENDING)              ├─ IncomingCallModal.tsx
  │   └─ DoctorSelectionModal.tsx                └─ io.to("doctor:<id>").emit('call:incoming')     │   └─ teleConsultationService
  ├─ WaitingRoom.tsx                           PATCH /:id/accept ──► MySQL (ACCEPTED + roomId)     └─ DoctorVideoConsultationView.tsx
  ├─ ActiveConsultationRoom.tsx                  └─ io.to("patient:<id>").emit('call:accepted')        └─ ActiveConsultationRoom.tsx
  │   └─ livekit-client Room ◄────────────────── POST /:id/livekit-token ──► LiveKit Cloud (SFU) ◄── livekit-client Room
  │   └─ Chat / Notes / Docs                     GET/POST /:id/messages, socket 'call:chat-message'
  └─ ConsultationEndedScreen.tsx               PATCH /:id/end ──► MySQL (COMPLETED + endedAt)
```

### Intended End-to-End Workflow (Steps 1–11) vs. Actual Behavior

| Step | Expected Behavior | Actual Behavior Observed | Status |
| :--- | :--- | :--- | :--- |
| 1 | Patient opens Video Consultation, previews cam/mic | Fetches real DB doctors async, initializes with mock `AVAILABLE_CONSULTATION_DOCTORS[0]`; only requests camera (`audio: false`); blocks joining if camera disabled | **Broken / Partial** |
| 2 | Patient selects a doctor & requests consultation | Opening "Select Doctor" loads hardcoded mock IDs (`DOC-101..104`) instead of DB doctors -> HTTP `404`. Also `createRequest` swallows `409 Conflict` / `404` and enters WaitingRoom with `consultationId = undefined` | **Broken (Critical)** |
| 3 | Request persisted in MySQL & visible to doctor | DB insert works for valid non-conflicting doctor, emits `call:incoming` to `doctor:${doctor.id}`; Doctor only polls `PENDING` requests once on modal mount | **Partial (Medium gap)** |
| 4 | Doctor receives request (`IncomingCallModal`) | Receives `call:incoming` if Socket.IO connected & tab open; `IncomingCallModal` polls once on mount only | **Partial** |
| 5 | Doctor accepts or declines | `handleAccept` calls `PATCH /:id/accept`, swallows any error, discards returned `roomId`, and forces local state `'connected'` | **Flawed** |
| 6 | Both participants join the consultation room | Doctor view defaults `stage` to `'active'` before `syncActiveConsultation()` resolves; Patient `WaitingRoom` auto-triggers `onDoctorJoined()` via 120s timer or "Connect Call Now" bypassing doctor acceptance. Neither side ever calls `PATCH /:id/join` | **Broken (Critical)** |
| 7 | Camera & mic permissions requested cleanly | `PreCallScreen` opens a camera stream and drops it on unmount; rapid mount into `ActiveConsultationRoom` can trigger camera lock; mic is not tested pre-call | **Flawed** |
| 8 | Both connect to same LiveKit room | `ActiveConsultationRoom` runs on `[appointment.id]`, sends `'LIVE-CONSULT'` or `'APT-2026-00482'` to `/livekit-token` -> `404`, or sends `PENDING` consultation -> `400` | **Broken (Critical)** |
| 9 | Bidirectional audio & video & chat work | Remote `<audio>` elements created detached from DOM and leaked; local cam OFF->ON never re-attaches video track; Socket.IO chat listener registered while `socket === null`; Screen share & Shared Docs are mock stubs | **Broken (High)** |
| 10 | Consultation DB status updates (`WAITING_*`, `IN_PROGRESS`) | `videoConsultationApi.joinConsultation()` has **zero callers** in frontend; DB stays stuck in `ACCEPTED` | **Broken (High)** |
| 11 | Consultation ends cleanly and saves status & summary | Double `PATCH /:id/end` calls on Patient side; `endVideoConsultation` never stores `durationSeconds` or `notes`; default hardcoded `notesText` creates medical records even on failed calls | **Broken (High)** |

---

## 2. Exact Failure Points

The Video Consultation failure is **not a single LiveKit server outage** (LiveKit credentials load cleanly and the LiveKit Cloud endpoint responds `200 OK`). Instead, **LiveKit room joining and end-to-end call flow fail due to a chain of Critical frontend-backend state desynchronizations and missing lifecycle calls**:

1. **Unconditional Doctor Room Mount with Fake `'LIVE-CONSULT'` ID + Async Race (`DoctorVideoConsultationView.tsx:26, 45-87, 111` & `ActiveConsultationRoom.tsx:142-172`):**  
   `DoctorVideoConsultationView` initializes `stage` directly to `'active'`. On first render (before `syncActiveConsultation()` finishes, or whenever no `ACCEPTED` consultation exists), `ActiveConsultationRoom` resolves `consultationId` to `'LIVE-CONSULT'` (`appointment.id`), calls `POST /api/video-consultations/LIVE-CONSULT/livekit-token`, receives **HTTP 404 (`Video consultation record not found`)**, and enters `connectionStatus = 'Failed'`.
2. **Stuck `ACCEPTED` DB Record Causing `409 Conflict` + Swallowed Error in Patient Flow (`ConsultationView.tsx:99-125` & MySQL evidence):**  
   Because `videoConsultationApi.joinConsultation()` is never called and calls aborted early stay open, MySQL currently contains an unclosed `ACCEPTED` record (`cmwloln310003i03w5e6pff03`, accepted `2026-11-18T05:29:52.311Z`, `endedAt: null`). Subsequent requests from that patient to that doctor fail with **HTTP `409 Conflict`**, which `ConsultationView.tsx:110-112` catches and suppresses (`console.warn`), leaving `consultationId = undefined` and continuing into the waiting room anyway.
3. **Doctor Selector Modal Sends Non-Existent Mock IDs (`DoctorSelectionModal.tsx:18, 45` & `ConsultationView.tsx:48-59`):**  
   Selecting any doctor via "Select Doctor" sets `appointment.doctor.id` to `'DOC-101'..'DOC-104'` from `consultationData.ts`, causing `POST /api/video-consultations/request` to return **HTTP `404`**, which `handleJoinWaitingRoom` again swallows while entering the Waiting Room with `consultationId = undefined`.
4. **Simulated `WaitingRoom` Auto-Join Without Doctor Acceptance (`WaitingRoom.tsx:28-42, 110-120` & `ConsultationView.tsx:200-203`):**  
   Clicking `"Connect Call Now"` or waiting `120s` fires `onDoctorJoined()`, calling `teleConsultationService.acceptCall()` and entering `ActiveConsultationRoom` while the consultation in MySQL is still `PENDING` (or non-existent), causing `/livekit-token` (`400`) and `call:join-room` (`call:error`) to fail.
5. **Broken LiveKit Media Attachment & Dead Socket.IO Chat (`ActiveConsultationRoom.tsx:215-228, 246-296` & `socketService.ts:333-338` & `teleConsultationService.ts:82`):**  
   Remote `<audio>` elements are never mounted to the DOM, toggling camera OFF->ON fails to re-attach the LiveKit local video track to `<video ref={selfVideoRef}>`, and `call:chat-message` never registers on `socketService.socket` because `teleConsultationService` runs its constructor before `socketService.connect(token)`.

---

## 3. Root Causes with File Paths and Line Numbers

### Finding 1 — [CRITICAL] `DoctorVideoConsultationView` mounts `ActiveConsultationRoom` immediately with `'LIVE-CONSULT'`, racing with async fetch
- **Exact File Path:** `src/components/doctor-dashboard/views/DoctorVideoConsultationView.tsx` (`src/components/consultation/ActiveConsultationRoom.tsx`)
- **Relevant Component/Function:** `DoctorVideoConsultationView` (`syncActiveConsultation`), `ActiveConsultationRoom` (`connectLiveKit`)
- **Line Numbers:** `DoctorVideoConsultationView.tsx:26, 45-87, 109-130, 219-243`; `ActiveConsultationRoom.tsx:132-174, 271-278`
- **Current Implementation Behavior:**
  - `stage` defaults to `'active'` (`DoctorVideoConsultationView.tsx:26`) even when no active consultation exists.
  - `appointment.id` (`line 111`) resolves to `activeCall?.appointmentId || activeConsultation?.id || 'LIVE-CONSULT'`.
  - `ActiveConsultationRoom` mounts on frame 1 and immediately runs `connectLiveKit()`. If `teleConsultationService.getActiveSession()?.consultationId` is not yet populated (e.g. direct navigation, reload, or `IncomingCallModal` session cleared/not synced), `ActiveConsultationRoom` falls back to `consultationId = appointment.id` (`line 165`, value `'LIVE-CONSULT'`), hits `POST /api/video-consultations/LIVE-CONSULT/livekit-token`, and receives `404`.
  - When `syncActiveConsultation()` later resolves (`lines 50-73`), changing `activeCall` mutates `appointment.id` from `'LIVE-CONSULT'` to `'APT-XXXXX'`, firing `useEffect(..., [appointment.id])` cleanup (`ActiveConsultationRoom.tsx:271-278`) and disconnecting/restarting LiveKit mid-handshake.
  - Line 51 only filters for `ACCEPTED`, `IN_PROGRESS`, or `WAITING_FOR_DOCTOR`, ignoring `WAITING_FOR_PATIENT` (which occurs when a doctor calls `/join` first).
- **Expected Behavior:** Doctor consultation view should remain in a lobby/queue or loading state until a valid backend `VideoConsultation` record (`ACCEPTED`, `WAITING_FOR_PATIENT`, `WAITING_FOR_DOCTOR`, `IN_PROGRESS`) is confirmed, and `ActiveConsultationRoom` should key off a verified `consultationId` (and not pass `'LIVE-CONSULT'` to token APIs).
- **Root Cause:** Unconditional `'active'` default state paired with fallback to display string `appointment.id` (`'LIVE-CONSULT'`) instead of guarding against missing `consultationId`.
- **Evidence Supporting Finding:** Direct inspection of `DoctorVideoConsultationView.tsx:26, 45-130` and `ActiveConsultationRoom.tsx:141-172, 278`.
- **Possible Impact on Other Working Modules:** Isolated to doctor tele-consultation view; navigating via `DoctorOverviewView.tsx:255` triggers immediate failed API calls (`/LIVE-CONSULT/livekit-token`).

### Finding 2 — [CRITICAL] `ConsultationView.handleJoinWaitingRoom` swallows backend errors (`409` / `404`) and proceeds with `consultationId = undefined`
- **Exact File Path:** `src/components/consultation/ConsultationView.tsx`
- **Relevant Function:** `handleJoinWaitingRoom`
- **Line Numbers:** `ConsultationView.tsx:99-138`
- **Current Implementation Behavior:** Calls `setStage('waiting')` at `line 101` before the API call, wraps `videoConsultationApi.createRequest(...)` in a `try/catch` that only logs `console.warn` (`lines 106-112`), and then invokes `teleConsultationService.initiateCall({ consultationId, ... })` (`line 115`) and `globalNotificationService.dispatchNotification(...)` even if `createRequest` failed (`consultationId === undefined`).
- **Expected Behavior:** Only enter `'waiting'` if `POST /api/video-consultations/request` succeeds (or cleanly offers resuming the existing active consultation returned inside the backend's `409` JSON payload at `videoConsultation.controller.ts:78-82`), and surface actionable errors instead of faking an active call.
- **Root Cause:** Optimistic UI stage transition with swallowed exceptions and client-side notification dispatch detached from DB persistence.
- **Evidence Supporting Finding:** Verified `ConsultationView.tsx:99-138` and live MySQL row `cmwloln310003i03w5e6pff03` stuck in `ACCEPTED` (`videoConsultation.controller.ts:69-84` returns `409` whenever this patient/doctor pair retries).
- **Possible Impact on Other Working Modules:** Pollutes local doctor notifications (`globalNotificationService`) without a DB consultation record; blocks repeat patient testing against existing stuck consultations.

### Finding 3 — [CRITICAL] `DoctorSelectionModal` renders hardcoded mock doctors (`DOC-101`..`DOC-104`) instead of DB doctors
- **Exact File Path:** `src/components/consultation/DoctorSelectionModal.tsx`, `src/components/consultation/PreCallScreen.tsx`, `src/components/consultation/ConsultationView.tsx`
- **Relevant Components:** `DoctorSelectionModal`, `PreCallScreen`, `ConsultationView`
- **Line Numbers:** `DoctorSelectionModal.tsx:18, 45`; `PreCallScreen.tsx:378-387`; `ConsultationView.tsx:48-59, 170-182`
- **Current Implementation Behavior:** `ConsultationView.tsx:49-51` fetches real doctors via `getAvailableDoctors()` into `availableDoctors`, but never passes `availableDoctors` as a prop to `PreCallScreen` or `DoctorSelectionModal`. `DoctorSelectionModal` imports `AVAILABLE_CONSULTATION_DOCTORS` from `consultationData.ts:40-85` (`id: 'DOC-101'..'DOC-104'`). Selecting any doctor from the modal sends a mock `doctorId` to `/api/video-consultations/request`, failing with `404 Requested doctor not found or is currently inactive` (`videoConsultation.controller.ts:58-66`).
- **Expected Behavior:** `DoctorSelectionModal` should display the live doctors loaded from `/api/video-consultations/doctors` (and show an empty/error state if none exist), never mock IDs.
- **Root Cause:** Missing prop plumbing from `ConsultationView` -> `PreCallScreen` -> `DoctorSelectionModal` and fallback import of mock fixture array.
- **Evidence Supporting Finding:** Direct inspection of `ConsultationView.tsx:39-59, 170-182` and `DoctorSelectionModal.tsx:17-64`; MySQL confirms 3 real active doctors exist with CUID IDs (e.g., `cmv930ua50002i0z8pn3whsx0`).
- **Possible Impact on Other Working Modules:** None on other modules; breaks multi-doctor selection for video consultations whenever user clicks "Select Doctor".

### Finding 4 — [CRITICAL] `WaitingRoom` simulates auto-acceptance via 120s timer and `"Connect Call Now"` button, bypassing doctor approval
- **Exact File Path:** `src/components/consultation/WaitingRoom.tsx`, `src/components/consultation/ConsultationView.tsx`
- **Relevant Component/Callback:** `WaitingRoom`, `onDoctorJoined`
- **Line Numbers:** `WaitingRoom.tsx:24-42, 110-120`; `ConsultationView.tsx:189-204`
- **Current Implementation Behavior:** `WaitingRoom` counts down from `120`s and calls `onDoctorJoined()` when reaching `0`, and also provides a `"Connect Call Now"` button that calls `onDoctorJoined()`. `ConsultationView.tsx:200-203` executes `teleConsultationService.acceptCall(); setStage('active');`.
- **Expected Behavior:** Patient should transition from `'waiting'` to `'active'` **only** when backend confirms `ACCEPTED` / `WAITING_*` / `IN_PROGRESS` (via `call:accepted` Socket.IO event or backend status check), never via a local timer or bypass button. On timeout, `WaitingRoom` should show an unanswered/retry/cancel state instead of falsely entering the video room.
- **Root Cause:** Leftover prototype simulation code left wired after LiveKit/MySQL integration; triggers `400 Cannot generate LiveKit token for consultation in status PENDING` (`videoConsultation.controller.ts:840-846`) and `call:error` (`socket.ts:199-208`).
- **Evidence Supporting Finding:** `WaitingRoom.tsx:28-42, 110-120`; `ConsultationView.tsx:200-203`; `videoConsultation.controller.ts:832-846`.
- **Possible Impact on Other Working Modules:** Leaves orphaned `PENDING` rows in MySQL when patient thinks call started.

### Finding 5 — [HIGH] `PATCH /api/video-consultations/:id/join` is never called anywhere; DB status transitions (`WAITING_*`, `IN_PROGRESS`) and `startedAt` / `durationSeconds` / `notes` are dead
- **Exact File Path:** `src/services/videoConsultationApi.ts`, `src/components/consultation/ActiveConsultationRoom.tsx`, `server/src/controllers/videoConsultation.controller.ts`
- **Relevant Functions:** `videoConsultationApi.joinConsultation`, `joinVideoConsultation`, `endVideoConsultation`
- **Line Numbers:** `videoConsultationApi.ts:96-99`; `ActiveConsultationRoom.tsx:168-235`; `videoConsultation.controller.ts:467-565, 600-606`
- **Current Implementation Behavior:**
  - Searching the entire `src/` tree confirms `videoConsultationApi.joinConsultation` has **0 call sites**.
  - As a result, `joinVideoConsultation` (`videoConsultation.controller.ts:528-555`) never runs, so status never transitions `ACCEPTED -> WAITING_FOR_DOCTOR / WAITING_FOR_PATIENT -> IN_PROGRESS`, and `startedAt` stays `null`.
  - Additionally, `joinVideoConsultation` never emits a Socket.IO status update (`emitVideoConsultationEvent`), and `endVideoConsultation` (`lines 600-606`) ignores duration/notes, leaving `durationSeconds: null` and `notes: null` in DB.
- **Expected Behavior:** Before/upon connecting to LiveKit, each participant calls `PATCH /:id/join`, backend persists `WAITING_*` / `IN_PROGRESS` + `startedAt` and emits `call:status-changed`, and `PATCH /:id/end` computes/persists `durationSeconds` and `notes`.
- **Root Cause:** Incomplete integration between backend state-machine endpoints and `ActiveConsultationRoom` mount/end lifecycle.
- **Evidence Supporting Finding:** Repository-wide `Select-String` across `src/` plus live MySQL records: completed record `cmwkkv4500001i0t8rq42bod2` has `status: "COMPLETED"`, `acceptedAt: "2026-11-17T10:56:52.468Z"`, **`startedAt: null`**, **`durationSeconds: null`**; record `cmwloln310003i03w5e6pff03` has `status: "ACCEPTED"`, **`startedAt: null`**.
- **Possible Impact on Other Working Modules:** `requestVideoConsultation` (`lines 69-74`) checks `PENDING`/`ACCEPTED`/`IN_PROGRESS` (not `WAITING_FOR_DOCTOR`/`WAITING_FOR_PATIENT`); fixing `/join` without updating that `in: [...]` filter would permit duplicate concurrent requests while a participant is in `WAITING_*`.

### Finding 6 — [HIGH] LiveKit remote audio detachment/leak, self-video toggle break, and missing participant disconnect cleanup
- **Exact File Path:** `src/components/consultation/ActiveConsultationRoom.tsx`
- **Relevant Effect/Listeners:** `connectLiveKit`, `TrackSubscribed`, `TrackUnsubscribed`, camera toggle `useEffect`
- **Line Numbers:** `ActiveConsultationRoom.tsx:56, 208-228, 246-257, 278, 290-296, 462-475`
- **Current Implementation Behavior:**
  1. **Detached Remote `<audio>` (`lines 215-219`):** Creates `document.createElement('audio')`, sets `autoplay = true`, calls `track.attach(audioElement)`, **never appends `audioElement` to the DOM**, never binds `speakerEnabled` (`_speakerEnabled` unused at `line 56`), and on `TrackUnsubscribed` calls `track.detach()` without cleaning up orphaned elements. Modern Chromium/Edge frequently suppresses audio playback or autoplay on detached `<audio>` nodes.
  2. **Camera OFF -> ON Broken (`lines 249-252, 290-296, 462-475`):** When `cameraEnabled` becomes `false`, `<video ref={selfVideoRef}>` is unmounted (`line 471`). Toggling `cameraEnabled` back to `true` re-mounts `<video>` and invokes `setCameraEnabled(true)`, **without awaiting publication or re-calling `videoTrack.attach(selfVideoRef.current)`** — leaving the self-view tile blank.
  3. **No `ParticipantDisconnected` / cleanup & dependency bug (`lines 202-228, 278`):** `hasRemoteVideo` is not reset on `ParticipantDisconnected`, existing `LocalTrackPublished` isn't observed, and the LiveKit effect depends only on `[appointment.id]` (`line 278`).
- **Expected Behavior:** Attach `<audio>` elements to a mounted container (and control `.muted` / `.volume` via `speakerEnabled`, cleaning up removed nodes); re-attach local video track after `setCameraEnabled(true)` resolves or on `LocalTrackPublished`; reset remote video state if remote participant leaves.
- **Root Cause:** Imperative DOM/LiveKit track attachment done only once inside initial mount `connectLiveKit()`.
- **Evidence Supporting Finding:** Verified verbatim in `ActiveConsultationRoom.tsx:56, 208-228, 246-296, 462-475`.
- **Possible Impact on Other Working Modules:** None outside `ActiveConsultationRoom`.

### Finding 7 — [HIGH] Socket.IO real-time consultation chat (`call:chat-message`) is dead on load, and chat persistence creates duplicate DB rows when fired
- **Exact File Path:** `src/services/teleConsultationService.ts`, `src/services/socketService.ts`, `server/src/socket.ts`
- **Relevant Methods:** `TeleConsultationService.constructor`, `sendChatMessage`, `SocketService.onConsultationChatMessage`, `SocketService.connect`
- **Line Numbers:** `teleConsultationService.ts:82, 298-318, 377`; `socketService.ts:68-190, 333-338`; `server/src/socket.ts:336-352`
- **Current Implementation Behavior:**
  - `teleConsultationService` (`line 377`) instantiates at module load and immediately calls `socketService.onConsultationChatMessage(...)` (`line 82`). At module load time, `socketService.socket` is `null` (because `connect()` runs after login in `App.tsx:472`, `DashboardPage.tsx:237`, `DoctorDashboardPage.tsx:94`).
  - `socketService.onConsultationChatMessage` (`lines 333-338`) calls `this.socket?.on(...)` directly instead of maintaining a `Set` bound in `connect()`. Therefore **live cross-browser `call:chat-message` events are never received**. (Note: `webrtc:*` and `call:participant-joined` listeners at `socketService.ts:293-319` share this same flaw, though WebRTC signaling is superseded by LiveKit.)
  - Additionally, `sendChatMessage` (`teleConsultationService.ts:299-307`) simultaneously emits socket `call:chat-message` (which inserts a `ConsultationMessage` in `server/src/socket.ts:337-345`) **and** calls `POST /api/video-consultations/:id/messages` (which inserts a second `ConsultationMessage` in `videoConsultation.controller.ts:939-947`).
- **Expected Behavior:** Store chat listeners in a `Set` inside `SocketService` and attach `'call:chat-message'` inside `connect()` alongside `'call:incoming'`; persist each message in a single place (either via REST returning persisted record and emitting, or via Socket handler alone).
- **Root Cause:** Direct optional-chaining `this.socket?.on(...)` executed before socket initialization, plus redundant dual persistence.
- **Evidence Supporting Finding:** Exact code inspection of `teleConsultationService.ts:82, 298-318, 377` and `socketService.ts:68-190, 333-338`; DB currently has `msgCount: 0`.
- **Possible Impact on Other Working Modules:** None; fixes isolated cleanly to `socketService` chat subscription and tele-consultation chat persistence.

### Finding 8 — [HIGH] `IncomingCallModal.handleAccept` swallows API errors, discards `roomId`, and lacks reconnect/interval resync
- **Exact File Path:** `src/components/common/IncomingCallModal.tsx`, `src/services/teleConsultationService.ts`
- **Relevant Functions:** `IncomingCallModal.handleAccept`, `checkPendingRequests`, `teleConsultationService.acceptCall`
- **Line Numbers:** `IncomingCallModal.tsx:87-112, 129-141`; `teleConsultationService.ts:217-231`
- **Current Implementation Behavior:**
  - `handleAccept` awaits `videoConsultationApi.acceptRequest(activeSession.consultationId)` inside a `try/catch` (`lines 131-135`), ignores both the returned `VideoConsultationResponse` (which carries the newly generated `roomId`) and any failure (e.g. `409` if already cancelled/accepted), and unconditionally runs `teleConsultationService.acceptCall()` and navigates to `'video-consultation'`.
  - `checkPendingRequests` (`line 112`) runs only once when `IncomingCallModal` mounts (`[currentDoctorName]`), so if the doctor missed the socket event during brief disconnect, pending requests won't re-appear.
- **Expected Behavior:** Capture the accepted consultation object (`roomId`, `status`), abort/notify if `acceptRequest` fails (`409`/`404`), pass `consultationId`/`roomId` into active call state, and re-sync `PENDING` requests on `socketService.onConnectionChange(true)` / lightweight poll.
- **Root Cause:** Fire-and-forget error handling and discarding the backend response DTO.
- **Evidence Supporting Finding:** `IncomingCallModal.tsx:87-141`; `videoConsultation.controller.ts:259-295`.
- **Possible Impact on Other Working Modules:** None outside Doctor incoming call popup.

### Finding 9 — [HIGH] Ending consultation triggers duplicate `PATCH /:id/end`, persists hardcoded placeholder clinical notes to `MedicalRecord`, and fails to sync remote `ended` state reliably
- **Exact File Path:** `src/components/consultation/ConsultationView.tsx`, `src/components/doctor-dashboard/views/DoctorVideoConsultationView.tsx`, `src/components/consultation/ActiveConsultationRoom.tsx`, `server/src/controllers/videoConsultation.controller.ts`
- **Relevant Functions:** `ConsultationView.onConfirm`, `handleEndCallConfirmed`, `DoctorVideoConsultationView.handleEndCallConfirmed`, `endVideoConsultation`
- **Line Numbers:** `ConsultationView.tsx:140-163, 272-285`; `DoctorVideoConsultationView.tsx:150-177`; `ActiveConsultationRoom.tsx:88`; `videoConsultation.controller.ts:571-627`
- **Current Implementation Behavior:**
  - In `ConsultationView.tsx:280-283`, confirming `"End Call"` invokes `videoConsultationApi.endConsultation(currentConsultationId)` at line 281 **and** inside `handleEndCallConfirmed` at line 145 (two concurrent PATCH requests).
  - `DoctorVideoConsultationView.tsx:154-156` only uses `activeCall?.consultationId || activeConsultation?.id`; if the doctor reached `active` before `syncActiveConsultation()` finished or via `ActiveConsultationRoom` fallback, `endConsultation` is skipped.
  - Both Patient and Doctor blindly execute `recordApi.createMedicalRecord(...)` on call exit (`ConsultationView.tsx:150-157`, `DoctorVideoConsultationView.tsx:163-170`) using `ActiveConsultationRoom.tsx:88`'s hardcoded default `notesText = 'Patient reported mild fatigue and requested review of fasting glucose and vitals.'` — writing fabricated clinical text into real `medical_records` rows even if no conversation occurred!
  - Backend `endVideoConsultation` (`lines 600-606`) performs **no status validation** (even a `CANCELLED`/`DECLINED` call can be overwritten to `COMPLETED`) and never saves `durationSeconds` or `notes` on `VideoConsultation`.
- **Expected Behavior:** Call `PATCH /:id/end` once with validated terminal transition (`ACCEPTED | WAITING_* | IN_PROGRESS -> COMPLETED`), persist actual `durationSeconds` (or compute from `startedAt`) on `VideoConsultation`, and only save clinical `MedicalRecord` summaries when real user-entered notes exist (or explicitly confirmed by the doctor).
- **Root Cause:** Duplicated handler calls, prototype default `notesText`, and missing backend status guard.
- **Evidence Supporting Finding:** Verbatim code in `ConsultationView.tsx:140-163, 280-284`, `ActiveConsultationRoom.tsx:88`, `videoConsultation.controller.ts:594-606`.
- **Possible Impact on Other Working Modules:** Writes spurious `"Consultation Summary"` rows containing fake fatigue/glucose notes into `medical_records` visible in Patient Records and Doctor Patient-360 views.

### Finding 10 — [MEDIUM] Pre-call equipment check omits microphone request, blocks audio-only calls, and risks Windows camera hardware lock on transition
- **Exact File Path:** `src/components/consultation/PreCallScreen.tsx`, `src/components/consultation/DeviceSettingsDrawer.tsx`, `src/components/consultation/ActiveConsultationRoom.tsx`
- **Relevant Components:** `PreCallScreen`, `DeviceSettingsDrawer`
- **Line Numbers:** `PreCallScreen.tsx:44-78, 248`; `DeviceSettingsDrawer.tsx:13-98`; `ActiveConsultationRoom.tsx:246-256`
- **Current Implementation Behavior:**
  - `PreCallScreen.tsx:53` only requests `getUserMedia({ video: true, audio: false })` — mic permission is never verified before joining, and `handleRunTest` (`lines 44-47`) is a 1.5s spinner timeout (`Equipment Status` reads props `cameraEnabled`/`micEnabled` rather than real hardware/permission probes).
  - Line 248 sets `disabled={!cameraEnabled || !micEnabled}`, preventing users without a working camera from starting an audio consultation even though `ActiveConsultationRoom` explicitly supports audio-only fallback (`line 255`).
  - `DeviceSettingsDrawer.tsx:56-98` shows hardcoded device names (`Realtek High Definition Audio`, etc.) and never reads `enumerateDevices()` or switches LiveKit active devices.
- **Expected Behavior:** Probe mic/camera permissions non-destructively (releasing tracks cleanly before `ActiveConsultationRoom` mounts), allow joining with mic-only when camera is unavailable/disabled, and wire real device enumeration if device settings remain exposed.
- **Root Cause:** Mocked UI controls in `PreCallScreen` and `DeviceSettingsDrawer`.
- **Evidence Supporting Finding:** `PreCallScreen.tsx:44-78, 248`; `DeviceSettingsDrawer.tsx:13-98`.
- **Possible Impact on Other Working Modules:** None.

### Finding 11 — [MEDIUM] Screen Sharing & Shared Medical Records inside `ActiveConsultationRoom` are non-functional UI stubs
- **Exact File Path:** `src/components/consultation/ActiveConsultationRoom.tsx`
- **Relevant JSX Blocks:** Screen share overlay & `documents` panel
- **Line Numbers:** `ActiveConsultationRoom.tsx:28, 74, 446-453, 551-563, 634-645`
- **Current Implementation Behavior:** Clicking Share Screen only toggles local state `screenSharing` (`line 636`) and draws a local overlay `"Live Screen Share Active"` without calling `room.localParticipant.setScreenShareEnabled(...)`. Opening `Shared Records` renders hardcoded `MOCK_SHARED_DOCUMENTS` instead of `/api/video-consultations/:id/documents`.
- **Expected Behavior:** Wire LiveKit `setScreenShareEnabled` (and handle remote `Track.Source.ScreenShare`) and load/share records via `getConsultationSharedDocs` / `shareConsultationDocument`, or clearly hide unimplemented mock items.
- **Root Cause:** UI prototype placeholders not connected to existing backend endpoints (`videoConsultation.controller.ts:954-1009`) or LiveKit screen-share API.
- **Evidence Supporting Finding:** `ActiveConsultationRoom.tsx:446-453, 551-563, 634-645`; backend routes exist at `videoConsultation.routes.ts:65-66`.
- **Possible Impact on Other Working Modules:** None.

### Finding 12 — [MEDIUM] Appointment "Join Consultation" links (`AppointmentsView`) only navigate to static pre-call tab without context
- **Exact File Path:** `src/components/appointments/AppointmentsView.tsx`, `src/pages/DashboardPage.tsx`, `src/components/consultation/ConsultationView.tsx`
- **Line Numbers:** `AppointmentsView.tsx:577-585`; `DashboardPage.tsx:401-405`; `ConsultationView.tsx:24-45`
- **Current Implementation Behavior:** Clicking "Join Consultation" on a booked video `Appointment` navigates to `'video-consultation'`, but `ConsultationView` accepts no `appointmentId` or `doctorId` prop and neither reads booked `Appointment` data nor creates any link in `VideoConsultation` (Prisma `VideoConsultation` has no foreign key to `Appointment`).
- **Expected Behavior:** Pass/consume selected doctor context when navigating from a video appointment (or document instant tele-consultation vs scheduled appointment separation clearly).
- **Root Cause:** Separate subsystems without navigation state handoff.
- **Evidence Supporting Finding:** `AppointmentsView.tsx:577-585`, `DashboardPage.tsx:401-405`, `server/prisma/schema.prisma:578-630`.
- **Possible Impact on Other Working Modules:** None, if preserved as instant consult; avoids confusion if context is forwarded optionally.

### Finding 13 — [LOW] LiveKit server SDK loaded as ESM by `livekit-server-sdk@2.20.0` in CommonJS `server` project
- **Exact File Path:** `server/package.json`, `server/tsconfig.json`, `server/src/services/livekit.service.ts`
- **Line Numbers:** `server/package.json:26`, `server/tsconfig.json:4-5`, `livekit.service.ts:1`
- **Current Implementation Behavior:** `npx --prefix server tsc --noEmit` currently exits `0` (`tsx` executes TypeScript in dev cleanly), **however** running compiled JS (`node dist/...`) with `module: "CommonJS"` against `livekit-server-sdk` (ESM-only `dist/index.js`) threw `ERR_REQUIRE_ESM` when invoked directly via CJS `require()` in Node v22 diagnostic testing.
- **Expected Behavior:** Verify production start command (`npm run start` -> `node dist/server.js`) compatibility if building for production outside `tsx`.
- **Root Cause:** `livekit-server-sdk@^2.20.0` ships ESM while `server/tsconfig.json` compiles to CommonJS (`esModuleInterop: true`). (Node `v22.12+` supports `require(esm)` natively, whereas this environment runs Node `v22.1.0`.)
- **Evidence Supporting Finding:** Direct Node v22.1.0 execution of `require('./server/node_modules/livekit-server-sdk')` returned `ERR_REQUIRE_ESM`; `npx --prefix server tsc --noEmit` returned exit code `0`.
- **Possible Impact on Other Working Modules:** Affects production `tsc` + `node dist/server.js` execution if deployed without `tsx` or Node >= 22.12.

---

## 4. Frontend Investigation

- **Component Mounting & Lifecycle (`ConsultationView`, `DoctorVideoConsultationView`, `ActiveConsultationRoom`):**
  - `ConsultationView` (`src/components/consultation/ConsultationView.tsx:85-97`) subscribes to `teleConsultationService` and ignores reload recovery (`getPatientRequests()` is never called in `ConsultationView` on mount).
  - `DoctorVideoConsultationView` (`src/components/doctor-dashboard/views/DoctorVideoConsultationView.tsx:26, 33-102`) mounts directly into `'active'` (`ActiveConsultationRoom`) before `syncActiveConsultation()` resolves, calls `teleConsultationService.acceptCall()` synchronously at line 87 even when no session exists, and stores overlapping state in both `activeCall` (`teleConsultationService`) and `activeConsultation` (`useState`).
  - `ActiveConsultationRoom` (`src/components/consultation/ActiveConsultationRoom.tsx:132-278`) connects LiveKit inside `useEffect(..., [appointment.id])`. Changing `appointment.id` from `'LIVE-CONSULT'` to `'APT-XXXXX'` mid-flight triggers disconnect & reconnect.
- **Unverified / Unobserved UI States:** `DoctorVideoConsultationView` displays no "No active consultation / waiting for patient requests" empty state when `stage === 'active'` without a session; instead, it puts the Doctor straight into a failing black call room showing `"Connection Failed"` (`LIVE-CONSULT` 404).
- **Duplicate Listeners & Cleanup:**
  - `teleConsultationService` (`lines 323-336`) properly returns unsubscribe callbacks and uses `Set` for `call` & `chat` listeners in its own service, **but** its constructor (`line 82`) passes an inline callback to `socketService.onConsultationChatMessage` which never attaches to any socket (`socket === null`).
  - `PreCallScreen.tsx:50-78` stops `activeStream` cleanly on unmount/toggle (`line 74`), **unless** `navigator.mediaDevices.getUserMedia` resolves after unmount — Wait: `PreCallScreen.tsx:54-61` does **not** check a cancelled/unmounted boolean inside `.then((s) => ...)`, so if `PreCallScreen` unmounts (when entering `WaitingRoom`) before `getUserMedia` resolves, `activeStream` is never assigned until after cleanup and leaks open on Windows!
- **Client vs. Server Identity:** `ConsultationView.tsx:117` passes `user?.abhaId || 'ABHA-9941-02'` as `patientId` to `teleConsultationService.initiateCall`, rather than DB `patient.id`.

---

## 5. Backend Investigation

- **Routes (`server/src/routes/videoConsultation.routes.ts:1-68`):** All 15 routes under `/api/video-consultations` require `authenticate` (`auth.middleware.ts:105-162`, enforcing JWT signature, non-revoked unexpired `UserSession` via `jti`, and `user.isActive`). Role guards (`PATIENT`, `DOCTOR`) are applied appropriately via `requireRole` (`role.middleware.ts:90-140`).
- **Controllers (`server/src/controllers/videoConsultation.controller.ts:1-1010`):**
  - `requestVideoConsultation` (`lines 37-123`): Validates active patient & active doctor in MySQL, enforces single active consultation (`PENDING | ACCEPTED | IN_PROGRESS` -> `409 Conflict`, omitting `WAITING_FOR_PATIENT` / `WAITING_FOR_DOCTOR`), creates DB row, and emits `call:incoming`.
  - `acceptVideoConsultation` (`lines 225-317`): Uses `prisma.$transaction`, verifies `consultation.doctorId === doctor.id` and `status === PENDING`, sets `ACCEPTED`, `acceptedAt`, and `roomId = tele-${id.slice(-8)}-${8hex}`, and emits `call:accepted`.
  - `declineVideoConsultation` (`lines 323-387`) & `cancelVideoConsultation` (`lines 393-461`): Enforce ownership and valid non-terminal statuses, update DB, and emit `call:declined` / `call:cancelled`.
  - `joinVideoConsultation` (`lines 467-565`): Correctly transitions `ACCEPTED` -> `WAITING_FOR_DOCTOR` / `WAITING_FOR_PATIENT` -> `IN_PROGRESS` with `startedAt`, **but returns HTTP 200 without emitting any Socket.IO event**, and is never called by frontend.
  - `endVideoConsultation` (`lines 571-627`): Checks participant ownership, **lacks status guard** (allows ending `PENDING`/`CANCELLED`/`DECLINED`/`COMPLETED`), updates only `status: COMPLETED` and `endedAt`, never saves `durationSeconds` or `notes`, and emits `call:ended`.
  - `getLiveKitToken` (`lines 795-883`): Strictly enforces participant identity (`isDoctor || isPatient`) and allowed status (`ACCEPTED`, `WAITING_FOR_PATIENT`, `WAITING_FOR_DOCTOR`, `IN_PROGRESS`), then delegates to `LiveKitService.generateToken`.
  - `getAvailableDoctors` (`lines 751-789`), `getConsultationById` (`lines 633-687`), `getIceServers` (`lines 694-745`), Messages & Shared Docs (`lines 885-1009`): All query MySQL properly; only participant authorization in `assertVideoConsultationParticipant` (`lines 885-905`) also grants `ADMIN` / `SUPER_ADMIN` access to consultation chat and shared document lists.

---

## 6. LiveKit Investigation

- **Server Configuration (`server/.env`, `server/src/services/livekit.service.ts:12-30`):**
  - Read-only `dotenv` runtime check verified `LIVEKIT_URL` (`wss://` scheme, no whitespace in value), `LIVEKIT_API_KEY` (present), and `LIVEKIT_API_SECRET` (present) all load cleanly into `process.env` (note: `.env` keys have a space before `=`, which `dotenv@16.4.7` trims automatically).
  - Read-only HTTPS reachability probe to the configured LiveKit host returned **`200 OK` (`OK`)**.
- **Token Generation (`server/src/services/livekit.service.ts:35-59` & read-only ESM test):**
  - Executed `AccessToken` (`livekit-server-sdk@2.20.0`) with the configured credentials: successfully generated a signed JWT (`ttl: '2h'`) containing `video` grants `{ roomJoin: true, room: ..., canPublish: true, canSubscribe: true, canPublishData: true }` and distinct `identity` (`doctor_${doctor.id}` vs `patient_${patient.id}`).
  - **Both participants receive the exact same `roomName`:** `consultation.roomId || consultation_${consultation.id}` (`videoConsultation.controller.ts:848`).
- **Why LiveKit Connects Fail Today:** Token issuance is blocked at `/api/video-consultations/:id/livekit-token` with `404` (because frontend passes `'LIVE-CONSULT'` or `'APT-2026-00482'`) or `400` (because `WaitingRoom` lets Patient proceed while DB row is still `PENDING`), plus detached `<audio>` playback and broken self-video re-attachment in `ActiveConsultationRoom.tsx`.
- **TURN Note:** `TURN_SERVER` is not set in `server/.env`; LiveKit Cloud provides managed WebRTC ICE/TURN routing automatically for LiveKit connections, whereas legacy `webrtcConfig.ts` (`getRtcConfiguration`) is unused by LiveKit.
- **Unverified:** Live two-browser audio/video WebRTC media flow across LAN/NAT networks was **not** executed during this read-only audit (LiveKit server reachability, token signing, and client SDK integration paths were verified statically/read-only).

---

## 7. Socket.IO Investigation

- **Authentication (`server/src/socket.ts:46-62`):** Validates JWT + active `UserSession` (`verifySessionToken`) via `socket.handshake.auth?.token` or Bearer header.
- **Room Membership (`server/src/socket.ts:71-88, 174-223`):**
  - On connect, sockets join `user:${user.id}` plus `patient:${patient.id}` or `doctor:${doctor.id}`.
  - `emitVideoConsultationEvent` (`lines 479-498`) broadcasts to `doctor:${doctorId}`, `patient:${patientId}`, `consultation:${consultationId}`, and `roomId` (if set). Because Doctor joins `doctor:${doctor.id}` on connect (`line 87`), `call:incoming` reaches the Doctor reliably if connected.
  - `call:join-room` (`lines 174-223`) verifies participant ownership and active status (`ACCEPTED`, `WAITING_*`, `IN_PROGRESS`), emitting `'call:error'` on invalid status (`line 205`), **which the frontend never listens for**.
- **Client Defects (`src/services/socketService.ts` & `src/services/teleConsultationService.ts`):**
  - **`call:chat-message` never received (`socketService.ts:333-338`, `teleConsultationService.ts:82`):** `this.socket` is `null` when `teleConsultationService` constructs at import time, and `connect()` (`lines 84-188`) never attaches `'call:chat-message'`.
  - **Token Expiry / Re-login (`socketService.ts:74-81`):** Safe — checks `this.currentToken === authToken` and reconnects if changed, **but** direct `this.socket?.on(...)` listeners registered outside `connect()` (such as chat/WebRTC listeners) would be dropped across reconnects too.
  - **`teleConsultationService` treats socket/client transitions as truth:** Calling `teleConsultationService.acceptCall()` directly in `WaitingRoom` (`ConsultationView.tsx:201`) and `DoctorVideoConsultationView.tsx:87` mutates client state without DB verification.

---

## 8. Database Persistence Investigation

Read-only inspection of MySQL tables via `@prisma/client` (`video_consultations`, `consultation_messages`, `consultation_shared_docs`, `doctors`, `patients`):

- **Schema (`server/prisma/schema.prisma:85-95, 605-630, 1844-1873`):** `VideoConsultation`, `ConsultationMessage`, and `ConsultationSharedDoc` relations, indexes, and enum `VideoConsultationStatus` are properly defined and migrated.
- **Observed Database Counts:** `doctors = 3` (all 3 active), `patients = 3`, `consultation_messages = 0`, `consultation_shared_docs = 0`.
- **Observed `video_consultations` Rows (3 rows total):**
  1. `cmwloln310003i03w5e6pff03`: `status = "ACCEPTED"`, `roomId = "tele-5e6pff03-abe9caf2"`, `livekitRoomSid = null`, `acceptedAt = "2026-11-18T05:29:52.311Z"`, **`startedAt = null`**, **`endedAt = null`**, **`durationSeconds = null`**
     - *Diagnosis:* Left permanently open in `ACCEPTED`; blocks any new call request between that patient (`cmuw9hjdj0002i0lclefh6cvf`) and doctor (`cmv930ua50002i0z8pn3whsx0`) with `409 Conflict`.
  2. `cmwloikfb0001i03w3m8dcc3x`: `status = "CANCELLED"`, `roomId = null`, `acceptedAt = null`, `startedAt = null`, `endedAt = null`.
  3. `cmwkkv4500001i0t8rq42bod2`: `status = "COMPLETED"`, `roomId = "tele-rq42bod2-fc7f344b"`, `acceptedAt = "2026-11-17T10:56:52.468Z"`, **`startedAt = null`**, `endedAt = "2026-11-18T05:16:44.501Z"`, **`durationSeconds = null`**.
     - *Diagnosis:* Confirms in production data that neither `startedAt` (`/join`) nor `durationSeconds` (`/end`) was ever recorded during a completed call.

---

## 9. Security and Authorization Findings

1. **[HIGH / Integrity] Missing Terminal State Guard on `endVideoConsultation` (`videoConsultation.controller.ts:571-627`):** Participants can overwrite `PENDING`, `DECLINED`, `CANCELLED`, or `COMPLETED` records back to `COMPLETED` with updated `endedAt`.
2. **[MEDIUM / Data Integrity] Spurious Clinical Record Creation (`ConsultationView.tsx:149-160`, `DoctorVideoConsultationView.tsx:160-174`, `ActiveConsultationRoom.tsx:88`):** Hardcoded default placeholder notes (`"Patient reported mild fatigue and requested review of fasting glucose and vitals."`) are written into `medical_records` even when no consultation took place or notes were untouched.
3. **[LOW / Hygiene] Socket WebRTC Signaling Handlers Lack Consultation Status Check (`server/src/socket.ts:226-304`):** `webrtc:offer`/`answer`/`ice-candidate` check participant identity (`isAuthorized`) but omit the status check used in `call:join-room` (`lines 199-209`). (Note: these events are unused while LiveKit handles media.)
4. **[VERIFIED OK] Auth & Participant Isolation:** All HTTP endpoints enforce JWT + `UserSession` (`authenticate`), role checks (`requireRole`), and strict participant ownership (`getLiveKitToken`, `accept`, `decline`, `cancel`, `join`, `getConsultationById`, `shareConsultationDocument` verifies `record.patientId === check.consultation.patientId` at lines 987-994). No secrets are exposed in client code or `getIceServers`.

---

## 10. Regression Risks

- **Authentication & JWT (`auth.middleware.ts`, `App.tsx`, `socketService.ts`):** Modifying `socketService.connect()` could impact order updates (`PharmacyView`, `PharmacistOrdersView`), `HealthShare`, `Insurance`, and `GlobalNotificationListener` if connection caching or existing listener `Set`s are altered. *Safe boundary:* only add `chatListeners` alongside `videoCallListeners` inside `socketService.ts` without changing `connect()` auth or existing event maps.
- **Clinical Consultations & Appointments (`consultation.controller.ts`, `DoctorAppointmentsScheduleView.tsx`, `AppointmentsView.tsx`):** `Consultation` (tied 1:1 to `Appointment`) is a separate model/flow from `VideoConsultation`. Leaving `Consultation` routes/models untouched prevents breaking in-clinic consultations, prescriptions, or appointment booking.
- **Medical Records (`medicalRecord.service.ts`):** Do not change `POST /api/medical-records` backend behavior; guard only the automatic `createMedicalRecord` calls inside `ConsultationView.tsx` and `DoctorVideoConsultationView.tsx`.
- **Patient & Doctor Dashboards (`DashboardPage.tsx`, `DoctorDashboardPage.tsx`):** Preserve existing nav keys (`'consultation'`, `'video-consultation'`, `'teleconsult'`) and `<IncomingCallModal>` mount point so notifications and sidebar routing stay intact.
- **RBAC (`role.middleware.ts`) & Socket Rooms (`server/src/socket.ts`):** Preserve existing `user:`, `patient:`, `doctor:` room joins so Health Share, Pharmacy Orders, Insurance, and Notifications remain unaffected.

---

## 11. Minimal Recommended Fixes

1. **`DoctorSelectionModal.tsx` / `PreCallScreen.tsx` / `ConsultationView.tsx`:** Pass `availableDoctors` fetched from `/api/video-consultations/doctors` into `PreCallScreen` -> `DoctorSelectionModal` instead of filtering hardcoded `AVAILABLE_CONSULTATION_DOCTORS`.
2. **`ConsultationView.tsx` (`handleJoinWaitingRoom` & `WaitingRoom` & reload recovery):**
   - Await `videoConsultationApi.createRequest(...)` *before* switching `stage` to `'waiting'`. On `409 Conflict`, offer resuming/cancelling `err.consultation` instead of proceeding with `consultationId = undefined`.
   - Remove the simulated `WaitingRoom` 120s auto-accept and `"Connect Call Now"` bypass (`WaitingRoom.tsx:28-42, 110-120`, `ConsultationView.tsx:200-203`); allow transition to `'active'` only upon verified backend `ACCEPTED`/`WAITING_*`/`IN_PROGRESS` status (from Socket `call:accepted` or polling fallback).
   - Fetch active patient requests on `ConsultationView` mount so reloads recover an ongoing `PENDING`/`ACCEPTED`/`IN_PROGRESS` session cleanly.
   - Remove duplicate `endConsultation` call in `ConfirmLeaveModal.onConfirm` (`ConsultationView.tsx:281`).
3. **`DoctorVideoConsultationView.tsx` & `IncomingCallModal.tsx`:**
   - Default `stage` to `'waiting'` / selection state until a real `VideoConsultation` (`ACCEPTED`, `WAITING_FOR_PATIENT`, `WAITING_FOR_DOCTOR`, `IN_PROGRESS`) is confirmed; render a clear "No active video consultation" screen with incoming/accepted queue list instead of mounting `ActiveConsultationRoom` with `'LIVE-CONSULT'`.
   - In `IncomingCallModal.handleAccept`, inspect errors from `acceptRequest`, capture returned `consultation` (including `roomId`), and pass real `consultationId` state forward; re-poll `getDoctorRequests()` on socket reconnect.
4. **`ActiveConsultationRoom.tsx`:**
   - Guard LiveKit connection behind a verified CUID `consultationId` (never `appointment.id` placeholders like `'LIVE-CONSULT'`), include `[consultationId]` in effect dependencies, and call `videoConsultationApi.joinConsultation(consultationId)` on join.
   - Append remote `<audio>` elements to a hidden mounted container (respecting `speakerEnabled`), track/detach them on `TrackUnsubscribed` and unmount, reset `hasRemoteVideo` on `ParticipantDisconnected`, and re-attach `localParticipant` video track whenever `cameraEnabled` toggles back `true` (and guard async `PreCallScreen` `getUserMedia` resolution against unmounted state).
5. **`socketService.ts` & `teleConsultationService.ts`:**
   - Store `'call:chat-message'` callbacks in a `Set` inside `SocketService` registered during `connect()` (matching `videoCallListeners`), and eliminate dual DB writes (let REST `POST /:id/messages` persist once, or let socket handler persist once — not both).
6. **`server/src/controllers/videoConsultation.controller.ts`:**
   - Include `WAITING_FOR_PATIENT` and `WAITING_FOR_DOCTOR` in `requestVideoConsultation`'s active-request conflict query (`lines 73`).
   - Emit `call:status-changed` from `joinVideoConsultation`.
   - Enforce allowed pre-completion statuses (`ACCEPTED | WAITING_FOR_PATIENT | WAITING_FOR_DOCTOR | IN_PROGRESS`) and persist `durationSeconds` / `notes` in `endVideoConsultation`.
7. **`PreCallScreen.tsx` / `ActiveConsultationRoom.tsx` (Secondary UX/Data Hygiene):**
   - Allow joining audio-only when camera is off/unavailable; probe microphone permission in pre-call; change default `notesText` to `''` and save `MedicalRecord` only when actual notes exist.

---

## 12. Safe Implementation Order

1. **Backend State-Machine Hardening (Zero Breaking Schema Changes):**
   - Update `videoConsultation.controller.ts` (`requestVideoConsultation` active statuses, `joinVideoConsultation` socket emit, `endVideoConsultation` status guard + duration/notes save). Verify with `npx --prefix server tsc --noEmit`.
2. **Real-Time Transport Layer (`socketService.ts` & `teleConsultationService.ts`):**
   - Add listener `Set` for `call:chat-message` in `socketService.ts` (`connect()`) and remove duplicate chat DB write.
3. **Patient Initiation & Waiting Flow (`ConsultationView.tsx`, `PreCallScreen.tsx`, `DoctorSelectionModal.tsx`, `WaitingRoom.tsx`):**
   - Wire DB doctors into `DoctorSelectionModal`, gate `'waiting'` on persisted `consultationId`, recover active/409 sessions, remove auto-accept timer/bypass, remove double `/end` call, fix unmounted `getUserMedia` leak.
4. **Doctor Acceptance & Room Guard (`IncomingCallModal.tsx`, `DoctorVideoConsultationView.tsx`):**
   - Preserve `roomId` on accept, eliminate `'LIVE-CONSULT'` 404 mount race, support `WAITING_FOR_PATIENT`.
5. **LiveKit Track & Audio/Video Lifecycle (`ActiveConsultationRoom.tsx`):**
   - Call `PATCH /:id/join`, key LiveKit effect on verified `consultationId`, fix detached remote `<audio>` and self-view camera re-attach, guard `createMedicalRecord` on non-empty notes.
6. **Stale DB Record Handling (Operational Step, Separate from Code):**
   - Inspect/close orphaned test record `cmwloln310003i03w5e6pff03` cleanly only when ready to verify end-to-end calling with that test pair.

---

## 13. Testing Plan

After applying fixes in a staging/dev verification pass:
1. **Typecheck & Build Safety:** Run `npx --prefix server tsc --noEmit` and `npm run build` cleanly; smoke-test existing non-video modules (Auth, Appointments, Pharmacy Orders, Health Share, Medical Records).
2. **Backend API & Auth Verification:**
   - Patient selects real DB doctor -> `POST /api/video-consultations/request` returns `201` (`PENDING`). Duplicate attempt returns `409` cleanly handled by UI.
   - Non-participant Patient/Doctor attempting `GET /:id`, `PATCH /:id/accept`, `PATCH /:id/join`, `POST /:id/livekit-token`, or `PATCH /:id/end` returns `403`.
   - `POST /:id/livekit-token` in `PENDING` returns `400`; after `PATCH /:id/accept` returns `200` with matching `roomName` (`tele-...`) and valid JWTs for both participants.
3. **Cross-Browser End-to-End Video Call (Two Separate Sessions / Browsers):**
   - Patient initiates call -> Doctor receives `IncomingCallModal` -> Doctor clicks Accept -> both transition to `ActiveConsultationRoom` cleanly with no `404`/`400` in Network tab.
   - Verify `VideoConsultation.status` transitions `PENDING -> ACCEPTED -> WAITING_FOR_* -> IN_PROGRESS -> COMPLETED`, with `startedAt`, `endedAt`, and `durationSeconds` populated.
   - Verify bidirectional audio and video streams, camera toggle OFF -> ON restores self-view, mic mute/unmute, speaker mute, and bidirectional real-time chat (single DB row per message).
   - Verify WaitingRoom cancellation and Doctor decline return Patient cleanly to pre-call with `CANCELLED` / `DECLINED` in DB.

---

## 14. Non-Modification Confirmation

- **Source Code:** Zero existing source files modified.
- **Database & Schema:** Zero Prisma schema changes, zero migrations, zero `prisma db push`, and zero record inserts/updates/deletes performed (database inspected strictly via read-only `groupBy`/`findMany`/`count`).
- **Environment & Secrets:** `.env` untouched; no API keys, LiveKit secrets, passwords, or access tokens printed or included in this report.
- **Live Services:** Existing running dev servers (`task-7211`) were not stopped, restarted, or modified.
- **Deliverable Created:** Only this report file (`dhr_video_consultation_root_cause_report.md`) was written.
