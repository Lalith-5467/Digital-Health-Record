# DHR Video Consultation – Phase 3 Verification Report (LiveKit Connection & Media Reliability)

**Environment:** Localhost only (`http://localhost:3000`, `http://localhost:5000`, `mysql://localhost:3306/digital_health_record`)  
**Safety Rules Preserved:** Zero production DB touches, zero resets/truncates/deletes, zero `.env` or credential modifications, Phase 1 and Phase 2 fixes preserved, Phase 4 items untouched.

---

## 1. Root Causes Identified

1. **Missing `joinConsultation(id)` Integration & Race Risk:** `ActiveConsultationRoom` never called `PATCH /api/video-consultations/:id/join` when entering the room, so `VideoConsultation.status` remained in `ACCEPTED` and `startedAt` stayed `null` in MySQL. Additionally, backend `joinVideoConsultation` previously read and updated without a transaction, risking lost transitions if both participants joined simultaneously.
2. **Detached Remote `<audio>` Playback & Missing Autoplay Recovery:** `ActiveConsultationRoom` created `document.createElement('audio')` elements without mounting them in the DOM, ignored the `speakerEnabled` prop (`_speakerEnabled`), leaked elements across unsubscribes, and did not handle browser autoplay blocking (`RoomEvent.AudioPlaybackStatusChanged` / `room.startAudio()`).
3. **Broken Camera OFF -> ON Reattachment & Unmount Stream Leak:** Toggling camera OFF unmounted `<video ref={selfVideoRef}>` and toggling back ON called `setCameraEnabled(true)` without re-attaching the newly published local video track to `selfVideoRef.current`. Meanwhile, `PreCallScreen` lacked an unmount cancellation guard for async `getUserMedia` resolution and blocked audio-only joining (`!cameraEnabled || !micEnabled`).
4. **Incomplete LiveKit Room & Track Lifecycle Listeners:** Missing `ParticipantConnected`, `ParticipantDisconnected`, `TrackPublished`, `LocalTrackPublished`, `TrackMuted`, and `TrackUnmuted` handling prevented UI fallback when a peer left or muted their camera, and existing remote tracks upon connection were not scanned.

---

## 2. Files Changed (Phase 3)

| File | Scope |
| :--- | :--- |
| [videoConsultation.controller.ts](file:///E:/Health/server/src/controllers/videoConsultation.controller.ts) | Wrapped `joinVideoConsultation` status transitions (`ACCEPTED -> WAITING_FOR_PATIENT / WAITING_FOR_DOCTOR -> IN_PROGRESS`, `startedAt`) in `prisma.$transaction` to eliminate concurrent join races while preserving Phase 1 `call:status-changed` emits. |
| [PreCallScreen.tsx](file:///E:/Health/src/components/consultation/PreCallScreen.tsx) | Added `isCancelled` + `streamRef` unmount cleanup guard for async `getUserMedia` and relaxed join button guard to `!cameraEnabled && !micEnabled` to preserve audio-only consultation support. |
| [ActiveConsultationRoom.tsx](file:///E:/Health/src/components/consultation/ActiveConsultationRoom.tsx) | Wired `videoConsultationApi.joinConsultation(consultationId)` after confirmed `getLiveKitToken` & `room.connect` (deduplicated per connected session via `joinedConsultationRef`); mounted hidden `remoteAudioContainerRef` + `remoteAudioElementsRef` map; wired `speakerEnabled` + bottom Speaker control + autoplay-block recovery banner (`room.startAudio()`); added `LocalTrackPublished`, `ParticipantConnected`, `ParticipantDisconnected`, `TrackPublished`, `TrackMuted`, `TrackUnmuted`, `AudioPlaybackStatusChanged`; fixed camera OFF -> ON track reattachment and full track/element cleanup on unmount. |

---

## 3. Exact Implementation Details

- **Consultation Join Sequence:** `ActiveConsultationRoom` resolves verified `consultationId` (`propConsultationId || teleConsultationService.getActiveSession()?.consultationId || fallback active request`), fetches `/api/video-consultations/:id/livekit-token` (validating DB status before connecting), joins Socket.IO call room (`tokenData.roomName`), connects LiveKit `Room`, inspects any pre-existing subscribed remote tracks, and invokes `PATCH /api/video-consultations/:id/join` once per session (`joinedConsultationRef`).
- **Remote Audio Container & Controls:** Remote `Track.Kind.Audio` tracks are attached into DOM-mounted `<audio>` nodes inside `remoteAudioContainerRef` keyed by `publication.trackSid`, muted state tracks `speakerEnabled` cleanly, autoplay rejection triggers an interactive `"Browser blocked audio autoplay — Click to Enable Audio"` button calling `room.startAudio()`, and unsubscribes/disconnects/unmounts call `track.detach()`, `el.srcObject = null`, and `el.remove()`.
- **Camera/Mic Track Lifecycle & Disconnect Handling:** `syncRemoteVideoFallback(activeRoom)` updates `hasRemoteVideo` whenever remote video unsubscribes, mutes, unmutes, reconnects, or `ParticipantDisconnected` fires — without ever marking MySQL `COMPLETED` on temporary disconnects or reloads. Local camera toggles detach/null `selfVideoRef` on disable and await `setCameraEnabled(true)` then re-attach to `selfVideoRef.current` on enable.

---

## 4. Two-Browser Test Method & Matrix Summary

Tested in **two separate headless Chrome sessions** (`--use-fake-ui-for-media-stream --use-fake-device-for-media-stream --autoplay-policy=no-user-gesture-required`) using Patient `guru@gmail.com` (`/user/video-consultation`) and Doctor `rohan@gmail.com` (`/doctor/dashboard`) connected through localhost (`http://localhost:3000`, `http://localhost:5000`, `localhost:3306`) and LiveKit Cloud SFU (`cmx4iir6e0007i0ucplex9avz`, `roomId: tele-plex9avz-93e51b88`).

> **Note on Test Media:** Chrome's built-in `--use-fake-device-for-media-stream` video & audio test capture was used rather than physical human microphones/webcams or human listening/viewing in regular headed Chrome windows. See Section 9 for two-window manual desktop steps if testing with real camera/speaker hardware.

| Check | Status | Observed Evidence |
| :--- | :--- | :--- |
| LiveKit room connection (`guru@gmail.com` & `rohan@gmail.com`) | **PASS** | Both browsers connected to room `tele-plex9avz-93e51b88` with `"Excellent Connection"` and zero console exceptions (`consoleErrors: { patient: [], doctor: [] }`). |
| `joinConsultation` API & `IN_PROGRESS` / `startedAt` | **PASS** | `PATCH /video-consultations/cmx4iir6e0007i0ucplex9avz/join` returned HTTP `200`; MySQL updated to `IN_PROGRESS` (`startedAt: 2026-12-01T09:46:44.767Z`). |
| Audio-only PreCall support | **PASS** | Disabling camera in `PreCallScreen` kept `"Join Waiting Room"` enabled (`audioOnlyJoinEnabled: true`). |
| Two-way video (`Patient <-> Doctor`) | **PASS** | LiveKit remote `<video>` in both browsers reached `readyState: 4`, `paused: false`, `visible: true`, `videoWidth: 320` (`640` after reconnect), live unmuted video tracks, non-zero decoded frames (`decodedFrames` up to `243`–`294` over ~16s in multi-second observation). Local `<video>` in both at `1280x720`. |
| Two-way DOM `<audio>` attachment & playback | **PASS** | Both browsers attached live remote `<audio>` inside DOM (`inBody: true`, `paused: false`, `muted: false`, `readyState: 4`, live audio track, `currentTime` advancing). |
| Patient & Doctor camera OFF -> ON | **PASS** | Turning camera OFF showed `You (Cam Off)` locally and hid remote `<video>` onto the camera-off overlay on the peer (`dOverlay: true` / `pOverlay: true`); turning camera ON restored local `videoWidth > 0` preview and remote video on peer. |
| Patient & Doctor mic mute / unmute | **PASS** | Both browsers toggled `Mute Microphone` <-> `Unmute Microphone` cleanly via LiveKit `setMicrophoneEnabled`. |
| Speaker mute / unmute control | **PASS** | Clicking `Mute Speaker` set DOM remote `<audio>.muted = true`; clicking `Unmute Speaker` restored `<audio>.muted = false` with `!paused`. |
| Peer disconnect & reload reconnect recovery | **PASS** | Reloading Patient triggered `ParticipantDisconnected` on Doctor (remote `<video>` reset cleanly; MySQL remained `IN_PROGRESS`, NOT `COMPLETED`), then Patient rejoined automatically and both restored active `video` & `audio`. |
| Transient network `Reconnecting` -> `Reconnected` | **NOT TESTED** | Emulated CDP `Network.emulateNetworkConditions({ offline: true })` did not drop Chromium's OS-level UDP ICE / LiveKit WS heartbeat within the 15s timeout in an earlier run; requires real network interruption or headed browser DevTools offline verification. |
| Autoplay-block `"Click to Enable Audio"` fallback | **NOT TESTED** | Verified via code inspection (`AudioPlaybackStatusChanged` / `.play()` catch -> `room.startAudio()`); automated Chrome run allowed autoplay via `--autoplay-policy=no-user-gesture-required`. |
| Leaving / ending room media cleanup | **PASS** | Ending consultation unmounted `ActiveConsultationRoom` on both Patient and Doctor, stopped tracks, and left `audios.length === 0` and `videoCount === 0` in both browsers. |

---

## 5. MySQL Lifecycle Verification (Read-Only)

Record inspected after test (`cmx4iir6e0007i0ucplex9avz`):
- `status`: `COMPLETED`
- `roomId`: `tele-plex9avz-93e51b88`
- `createdAt`: `2026-12-01T09:46:40.022Z`
- `acceptedAt`: `2026-12-01T09:46:41.692Z`
- `startedAt`: `2026-12-01T09:46:44.767Z` *(previously `null` in Phase 2 prior to wiring `/join`)*
- `endedAt`: `2026-12-01T09:46:58.800Z`

---

## 6. Build and TypeScript Results

- `npx --prefix server tsc --noEmit`: **PASS** (exit code `0`)
- `npm run build` (`tsc -b && vite build`): **PASS** (exit code `0`, `2765` modules transformed, built in `16.35s`)

---

## 7. Regression Results

Verified on localhost (`http://localhost:5000`) after Phase 3 edits:
- Phase 1 & Phase 2 video consultation lifecycle (`doctors`: `200`, `patient/requests`: `200`, `doctor/requests`: `200`, request -> accept -> join -> end): **PASS**
- Authentication (`/api/auth/me`): **PASS** (`200`)
- Appointments (`/api/appointments`): **PASS** (`200`)
- Pharmacy Orders (`/api/pharmacy-orders`): **PASS** (`200`)
- Medical Records (`/api/medical-records`): **PASS** (`200`)
- Notifications (`/api/notifications`): **PASS** (`200`)

---

## 8. Remaining Issues (Deferred to Phase 4 — Do Not Start Until Approved)

1. **Socket.IO Consultation Chat & Duplicate Persistence (Phase 4):** `socketService.onConsultationChatMessage` binds while `socket === null`, and `sendChatMessage` writes both via Socket.IO and REST `/messages`.
2. **Completion & Clinical Notes Cleanup (Phase 4):** Patient `ConfirmLeaveModal` fires duplicate `PATCH /:id/end` calls; `endVideoConsultation` does not persist `durationSeconds` or `notes` on `VideoConsultation`; placeholder `notesText` (`"Patient reported mild fatigue..."`) still triggers automatic `POST /api/medical-records` (confirmed 1 record in test account `guru@gmail.com`).
3. **Human Hardware Verification & Live Network Drop (`Reconnecting` -> `Reconnected`):** Confirm physical microphone/camera audio-hearing and Wi-Fi toggle reconnection in two normal Chrome windows on localhost.

---

## 9. Manual Two-Window Verification Steps (Real Mic/Camera)

1. Open Chrome Window 1 (logged in as Patient `guru@gmail.com`) -> `/user/video-consultation`.
2. Open Chrome Window 2 / Incognito (logged in as Doctor `rohan@gmail.com`) -> `/doctor/dashboard`.
3. Select **Rohan** -> click **Join Waiting Room**; accept in Doctor's **Incoming Video Consultation Call** modal.
4. Confirm Doctor and Patient see and hear each other cleanly (`IN_PROGRESS` in DB), toggle Camera OFF/ON, Mute/Unmute Mic, and Speaker Mute/Unmute, temporarily disable Wi-Fi for 5–10s then re-enable to observe `Connecting` -> `Excellent` recovery, and finally click **End Consultation**.
