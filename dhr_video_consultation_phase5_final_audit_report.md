# DHR Video Consultation – Phase 5 Final Reliability, Security & End-to-End Audit Report

**Audit Date:** 2026-12-01  
**Environment:** Localhost only (`http://localhost:3000`, `http://localhost:5000`, MySQL `digital_health_record`)  
**Mode:** Audit & Verification Only (no application source code, `.env`, Prisma schema, or dependencies were modified; no database tables/records were dropped, reset, or truncated).

---

## 1. Audit Scope

Comprehensive final audit of the Video Consultation module after Phases 1–4 across:
1. Concurrent request integrity & duplicate medical record prevention
2. Physical media & network testing instructions vs automated synthetic-media telemetry
3. Backend HTTP & Socket.IO security, RBAC, and IDOR checks
4. Complete end-to-end patient-to-doctor workflow regression (including declined, cancelled, expired, and disconnect/reconnect paths)
5. Unrelated module regression (`Auth`, `Appointments`, `Pharmacy Orders`, `Medical Records`, `Notifications`, `HealthShare`, `In-Clinic Consultations`)
6. Backend/frontend TypeScript checks & Vite production build

---

## 2. Files Inspected

- **Backend:**
  - [videoConsultation.routes.ts](file:///E:/Health/server/src/routes/videoConsultation.routes.ts)
  - [videoConsultation.controller.ts](file:///E:/Health/server/src/controllers/videoConsultation.controller.ts)
  - [socket.ts](file:///E:/Health/server/src/socket.ts)
  - [livekit.service.ts](file:///E:/Health/server/src/services/livekit.service.ts)
  - [medicalRecord.routes.ts](file:///E:/Health/server/src/routes/medicalRecord.routes.ts)
  - [medicalRecord.controller.ts](file:///E:/Health/server/src/controllers/medicalRecord.controller.ts)
  - [medicalRecord.service.ts](file:///E:/Health/server/src/services/medicalRecord.service.ts)
  - [consultation.routes.ts](file:///E:/Health/server/src/routes/consultation.routes.ts)
  - [consultation.controller.ts](file:///E:/Health/server/src/controllers/consultation.controller.ts)
  - [healthShare.routes.ts](file:///E:/Health/server/src/routes/healthShare.routes.ts)
  - [schema.prisma](file:///E:/Health/server/prisma/schema.prisma)
- **Frontend:**
  - [ConsultationView.tsx](file:///E:/Health/src/components/consultation/ConsultationView.tsx)
  - [DoctorVideoConsultationView.tsx](file:///E:/Health/src/components/doctor-dashboard/views/DoctorVideoConsultationView.tsx)
  - [ActiveConsultationRoom.tsx](file:///E:/Health/src/components/consultation/ActiveConsultationRoom.tsx)
  - [WaitingRoom.tsx](file:///E:/Health/src/components/consultation/WaitingRoom.tsx)
  - [PreCallScreen.tsx](file:///E:/Health/src/components/consultation/PreCallScreen.tsx)
  - [DoctorSelectionModal.tsx](file:///E:/Health/src/components/consultation/DoctorSelectionModal.tsx)
  - [ConsultationEndedScreen.tsx](file:///E:/Health/src/components/consultation/ConsultationEndedScreen.tsx)
  - [ConfirmLeaveModal.tsx](file:///E:/Health/src/components/consultation/ConfirmLeaveModal.tsx)
  - [IncomingCallModal.tsx](file:///E:/Health/src/components/common/IncomingCallModal.tsx)
  - [teleConsultationService.ts](file:///E:/Health/src/services/teleConsultationService.ts)
  - [socketService.ts](file:///E:/Health/src/services/socketService.ts)
  - [videoConsultationApi.ts](file:///E:/Health/src/services/videoConsultationApi.ts)

---

## 3. Summary Matrix (PASS / FAIL / NOT TESTED)

| Category | Check | Status | Notes / Evidence |
| :--- | :--- | :---: | :--- |
| **Task 1: Concurrency** | Simultaneous `PATCH /end` & repeat `PATCH /end` idempotency | **PASS** *(caveat)* | `[200, 200]`, repeat `200`; `endedAt`, `durationSeconds` (`2s`), `notes` preserved; patient notes ignored. *Caveat:* if Patient's `/end` commits milliseconds before Doctor's concurrent `/end` carrying `notes`, Doctor's notes are discarded as `ALREADY_COMPLETED`. |
| **Task 1: Concurrency** | Simultaneous `POST /request` race condition | **FAIL** | Two parallel requests both returned `201` and created `2` `PENDING` `VideoConsultation` rows. |
| **Task 1: Concurrency** | Concurrent `PATCH /decline` + `PATCH /cancel` | **FAIL** | Both returned `200`; `cancel` overwrote `DECLINED` to `CANCELLED` due to non-atomic `findUnique` + `update`. |
| **Task 1: Concurrency** | Duplicate `MedicalRecord` on `POST /api/medical-records` retry | **FAIL** | Two identical retries returned `[201, 201]` and inserted `2` duplicate `MedicalRecord` rows (`rowsCreatedOnTwoIdenticalRetries: 2`). Also creates a ~936ms async gap between `PATCH /end` completion and `MedicalRecord` insertion in E2E. |
| **Task 1: DB Integrity** | Pre-existing `MedicalRecord` records preserved | **PASS** | Baseline `3` pre-existing records remained unchanged (`existingMedicalRecordsUnchanged: true`). |
| **Task 2: Physical Media** | Real webcam, mic, speaker, Wi-Fi loss, permission prompt | **NOT TESTED** | Local automation ran headless Chrome (`--use-fake-device-for-media-stream`). Manual two-device verification guide provided in Section 7. |
| **Task 3: Security** | Unauthenticated HTTP (`401`) & Socket.IO auth | **PASS** | Unauthenticated `/doctors`, `/:id`, `/end` returned `401`; Socket.IO rejected unauthenticated handshake. |
| **Task 3: Security** | Pre-acceptance lifecycle guards (`PENDING` join / token) | **PASS** | `PATCH /:id/join` and `POST /:id/livekit-token` returned `400` before Doctor acceptance. |
| **Task 3: Security** | Non-participant (`PHARMACIST` outsider) IDOR across all routes | **PASS** | Returned `403` on `GET /:id`, `join`, `livekit-token`, `end`, `GET/POST /messages`, `GET/POST /documents`. |
| **Task 3: Security** | Role isolation (Patient vs Doctor action boundaries & cross-patient doc share) | **PASS** | Patient `accept` (`403`), Doctor `request`/`cancel` (`403`), cross-patient `POST /:id/documents` (`403`), Patient `notes` injection via `PATCH /end` ignored. |
| **Task 3: Security** | Wrong-Doctor `accept`/`decline` & Wrong-Patient `cancel` runtime test | **NOT TESTED** | No second active `DOCTOR` or `PATIENT` session in local DB; statically verified in `videoConsultation.controller.ts` lines 321–323, 445–448, 515–518 (`403`). |
| **Task 3: Security** | Socket.IO `call:join-room` & `call:chat-message` outsider rejection | **PASS** | Outsider emitted `call:join-room` -> received `call:error: "Unauthorized to join consultation room"`; chat broadcast blocked & `0` DB rows inserted. |
| **Task 3: Security** | Status validation on closed consultation chat (`POST /:id/messages` & legacy Socket.IO handler) | **FAIL** | `POST /api/video-consultations/:id/messages` returned `201` on an already `COMPLETED` consultation; legacy `socket.on('call:chat-message')` remains active in `socket.ts`. |
| **Task 4: Workflow** | Full 12-step Patient–Doctor E2E (`guru@gmail.com` + `rohan@gmail.com`) | **PASS** *(synthetic media)* | Request -> Doctor receive -> Accept -> Join x2 -> LiveKit bidirectional synthetic video+audio -> Chat -> Refresh recovery -> Patient disconnect/reconnect without false `COMPLETED` -> Doctor notes saved (`17s` duration) -> Patient `GET /api/medical-records?limit=50` retrieved matching record. `0` console errors. |
| **Task 4: Workflow** | `DECLINED` & `CANCELLED` lifecycle scenarios | **PASS** | Declined persisted `DECLINED`; Cancelled persisted `CANCELLED`. |
| **Task 4: Workflow** | `EXPIRED` pending timeout runtime execution | **NOT TESTED** | Not artificially backdated to avoid altering DB timestamps; statically verified in `isConsultationStale` & `acceptVideoConsultation` (`409`). |
| **Task 5: Regressions** | Auth, Appointments, Pharmacy, Records, Notifications, HealthShare | **PASS** | All `GET` checks returned `200`. |
| **Task 5: Regressions** | In-clinic `GET /api/consultations/:appointmentId` runtime call | **NOT TESTED** | No `Appointment` row for test pair in DB (`NO_SAMPLE_APPT`); verified untouched via static inspection of `consultation.controller.ts`. |
| **Task 6: Builds** | Backend `tsc`, Frontend `tsc`, Vite production build | **PASS** | `npx --prefix server tsc --noEmit` (`0`), `npx tsc --noEmit` (`0`), `npm run build` (`0`, `2765` modules, `19.55s`). |

---

## 4. Detailed Findings & Recommended Minimal Fixes (Unfixed Pending Approval)

### Finding 1 (High – Reliability): Duplicate `MedicalRecord` Creation on API Retry & Post-Completion Race Gap
- **Root Cause:** [DoctorVideoConsultationView.tsx](file:///E:/Health/src/components/doctor-dashboard/views/DoctorVideoConsultationView.tsx#L254-L270) calls `recordApi.createMedicalRecord(...)` (`POST /api/medical-records`) as an un-idempotent second request *after* `PATCH /api/video-consultations/:id/end`. In [medicalRecord.service.ts](file:///E:/Health/server/src/services/medicalRecord.service.ts#L49-L153), `createMedicalRecord` has no `videoConsultationId` uniqueness check or idempotency key.
- **Observed Impact:**
  - Sending two identical `POST /api/medical-records` requests returned `[201, 201]` and created `2` identical `MedicalRecord` records (`Audit Retry Check 1796120042360`).
  - During the live E2E test, `MedicalRecord` creation committed **936ms after** `PATCH /end` (`endedAt: 10:14:32.416Z` vs `record.createdAt: 10:14:33.352Z`), meaning immediately querying `/api/medical-records` upon receiving `call:ended` missed the record until after completion, and closing the doctor browser mid-flight would drop clinical record creation altogether.
- **Risk:** Duplicate clinical entries + duplicate patient notifications on network retry, or lost clinical summary on abrupt tab close.
- **Recommended Minimal Fix:** Move doctor tele-consultation `MedicalRecord` creation **into the `endVideoConsultation` backend transaction** in [videoConsultation.controller.ts](file:///E:/Health/server/src/controllers/videoConsultation.controller.ts#L711-L759) (triggered atomically only when `isDoctor && rawNotes.length > 0 && consultation.status !== COMPLETED`), and remove the secondary `recordApi.createMedicalRecord` call from [DoctorVideoConsultationView.tsx](file:///E:/Health/src/components/doctor-dashboard/views/DoctorVideoConsultationView.tsx#L254-L270).

---

### Finding 2 (Medium – Concurrency): Concurrent `POST /request` Creates Duplicate `PENDING` Consultations
- **Root Cause:** [requestVideoConsultation](file:///E:/Health/server/src/controllers/videoConsultation.controller.ts#L107-L171) checks for active consultations (`findMany`) and inserts (`create`) outside a transaction or serialized lock.
- **Observed Impact:** Two parallel `POST /api/video-consultations/request` requests returned `[201, 201]` and inserted `2` concurrent `PENDING` rows for the same patient–doctor pair.
- **Risk:** Double-click network race or concurrent client tabs can enqueue duplicate `PENDING` call requests for the same doctor.
- **Recommended Minimal Fix:** Wrap the stale-expiry check + active check + `create` inside `prisma.$transaction` with `Serializable` isolation (or check inside an atomic transaction / unique active slot guard) so the second concurrent request returns `409`.

---

### Finding 3 (Medium – Concurrency): Non-Atomic `decline` & `cancel` Transition Race + Doctor Notes Race on Simultaneous `end`
- **Root Cause:**
  1. [declineVideoConsultation](file:///E:/Health/server/src/controllers/videoConsultation.controller.ts#L436-L463) and [cancelVideoConsultation](file:///E:/Health/server/src/controllers/videoConsultation.controller.ts#L506-L539) read `consultation` via `findUnique` then execute unguarded `.update({ where: { id } })` without status conditions or `$transaction`.
  2. In [endVideoConsultation](file:///E:/Health/server/src/controllers/videoConsultation.controller.ts#L730-L759), if a Patient ends the call milliseconds before/simultaneously with a Doctor submitting `notes`, Patient wins the transaction (`notes: null`) and Doctor's concurrent request hits `ALREADY_COMPLETED` and drops the Doctor's `notes`.
- **Observed Impact:** Concurrent `PATCH /decline` + `PATCH /cancel` both returned `200` and overwrote `DECLINED` to `CANCELLED`.
- **Risk:** Conflicting status events (`call:declined` + `call:cancelled`) and potential loss of Doctor clinical notes if both participants click End Call simultaneously.
- **Recommended Minimal Fix:**
  - Use atomic `prisma.$transaction` + conditional `updateMany({ where: { id, status: ... } })` in `declineVideoConsultation` and `cancelVideoConsultation` returning `409` if `count === 0`.
  - Allow an authenticated assigned Doctor inside `endVideoConsultation` to persist initial `notes` once when `consultation.status === COMPLETED && consultation.notes === null && rawNotes.length > 0` (preserving `endedAt` & `durationSeconds`) or provide a dedicated Doctor notes finalization check.

---

### Finding 4 (Low/Medium – Security & Hygiene): Chat Messages Allowed on Closed Consultations + Legacy Socket Persistence Handler
- **Root Cause:**
  - `postConsultationMessage` ([videoConsultation.controller.ts](file:///E:/Health/server/src/controllers/videoConsultation.controller.ts#L1105-L1153)) checks participant ownership (`assertVideoConsultationParticipant`) but does **not** check `consultation.status` (`ACCEPTED`, `WAITING_*`, `IN_PROGRESS`), returning `201` even on `COMPLETED`, `DECLINED`, or `CANCELLED` consultations.
  - Legacy `socket.on('call:chat-message')` in [socket.ts](file:///E:/Health/server/src/socket.ts#L307-L372) still directly calls `prisma.consultationMessage.create` (bypassing REST validation if invoked directly over Socket.IO, e.g., empty text without `400`).
- **Observed Impact:** Verified `POST /api/video-consultations/:id/messages` returned `201` on a `COMPLETED` consultation.
- **Risk:** Post-call / declined consultation message tampering and dual backend entry point maintenance surface.
- **Recommended Minimal Fix:** Reject `POST /:id/messages` with `409` when status is not active (`ACCEPTED`, `WAITING_FOR_PATIENT`, `WAITING_FOR_DOCTOR`, `IN_PROGRESS`), and remove or restrict the legacy direct DB write inside `socket.on('call:chat-message')`.

---

### Finding 5 (Low – Data Minimization / Access Control Context):
1. [getDoctorRequests](file:///E:/Health/server/src/controllers/videoConsultation.controller.ts#L224) exposes `patient.user.email` and `patient.user.phoneNumber` on `PENDING` requests before the doctor accepts. Consider restricting contact fields until `ACCEPTED`/`IN_PROGRESS` unless required by the queue UI.
2. [MedicalRecordService.createMedicalRecord](file:///E:/Health/server/src/services/medicalRecord.service.ts#L49-L103) allows any authenticated `DOCTOR`/`NURSE`/`CAREGIVER` to pass any `patientId` without verifying an active consultation/caregiver assignment. Auditing broader `MedicalRecord` RBAC is outside Video Consultation scope but mitigated for tele-consultation if Finding 1 moves summary creation into `endVideoConsultation`.

---

## 5. Security Audit Verification Details

### HTTP Endpoints Tested (Live against `http://localhost:5000`)
- Unauthenticated `GET /doctors`, `GET /:id`, `PATCH /:id/end`: `401`, `401`, `401`
- Pre-acceptance `PATCH /:id/join`, `POST /:id/livekit-token`: `400`, `400`
- Non-participant (`abineshkumar072@gmail.com`, `PHARMACIST`) across `GET /:id`, `PATCH /:id/join`, `POST /:id/livekit-token`, `PATCH /:id/end`, `GET/POST /:id/messages`, `GET/POST /:id/documents`: all returned **`403`**
- Patient attempting `PATCH /:id/accept`: **`403`**
- Doctor attempting `POST /request`, `PATCH /:id/cancel`: **`403`**, **`403`**
- Cross-patient document share (`POST /:id/documents` with another patient's `medicalRecordId`): **`403`**
- Patient submitting `{ notes }` on `PATCH /:id/end`: ignored on backend (`dbNotes` remained un-tampered)

### Socket.IO Events Tested (Live against `ws://localhost:5000`)
- Connection without token: rejected (`Authentication error: Token required`)
- Non-participant emitting `call:join-room`: rejected with `call:error` (`"Unauthorized to join consultation room"`)
- Non-participant emitting `call:chat-message`: `0` DB rows inserted, no broadcast received

---

## 6. Database Integrity Results

- Baseline patient `MedicalRecord` count for `guru@gmail.com` before audit: `3`.
- All `3` pre-existing records remained completely identical (`existingMedicalRecordsUnchanged: true`).
- Audit runs appended real test `VideoConsultation` rows, `ConsultationMessage` rows, and `MedicalRecord` rows only (`audit_phase5.mjs`), with zero deletions/truncations/resets.

---

## 7. Manual Two-Device Physical Media Verification Checklist (`NOT TESTED`)

Run the following checklist manually on **two separate physical devices/browsers** (e.g., Desktop Chrome for Doctor + Laptop/Phone Chrome for Patient on separate networks/audio environments) at `http://localhost:3000`:

1. **Real Webcam & Microphone Capture:** On Patient Pre-Call screen, grant camera & mic permissions; verify live physical webcam preview renders and voice triggers active audio input in browser mic indicator.
2. **Remote Audio Playback (Echo Check):** Accept on Doctor device; speak into Patient mic and verify Doctor hears clear real-time audio without distortion or echo; speak into Doctor mic and verify Patient hears audio (`remoteAudioContainer` unmuted playback).
3. **Camera OFF / ON Toggle:** Toggle Camera Off on Patient -> verify Patient shows local off-state and Doctor immediately sees audio-session overlay (no frozen last video frame); toggle Camera On -> verify live motion resumes on Doctor screen.
4. **Microphone Mute / Unmute:** Mute Mic on Doctor -> verify `(Muted)` indicator appears and Patient hears silence; Unmute -> verify voice resumes.
5. **Speaker Mute / Unmute:** Toggle Speaker Off on Patient -> verify Doctor's voice stops locally while mic remains active; Unmute -> verify Doctor's voice resumes.
6. **Audio-Only Consultation:** Turn Camera Off *before* clicking `Join Waiting Room`; complete consultation end-to-end and verify bidirectional voice works with `0` video tracks published.
7. **Permission Denied & Restored:** Block camera/mic permissions in Chrome site settings -> reload/enter room and confirm visible permission error banner appears instead of a silent freeze; restore permissions in browser bar -> reload/toggle and confirm tracks publish cleanly.
8. **Wi-Fi Disconnection & Reconnection:** Disable Wi-Fi on Patient device for 5–8 seconds -> verify consultation stays `IN_PROGRESS` in Doctor UI (`Waiting for participant` / reconnecting state without marking `COMPLETED`); re-enable Wi-Fi -> verify LiveKit reconnects audio/video and Socket.IO syncs chat history cleanly.
9. **Hardware Cleanup After Leaving:** End consultation on either device -> verify browser tab camera/microphone hardware LED/indicator turns off immediately and `Ended` screen renders cleanly.

---

## 8. Approval Gate

Audit complete. **No fixes were applied automatically** during Phase 5 per audit rules. Please review **Findings 1–4** and confirm which minimal fixes (recommended: **Finding 1** atomic `MedicalRecord` creation inside `endVideoConsultation`, **Findings 2 & 3** transaction/status guards on `request`/`decline`/`cancel`/notes, and **Finding 4** active-status guard on consultation chat) you would like implemented before production deployment.
