# DHR Phase 2 – QR Code, HealthShare & Medical Document Security Audit Report

**Audit Mode:** Strictly Read-Only (No source code, Prisma schema, MySQL data, or deployment config modified)  
**Audit Date:** 2026-12-02  
**Baseline State:** Completed Phase 1 (13 active legacy/approved user accounts preserved in MySQL)

---

## Executive Recommendation

**READY FOR PHASE 2 IMPLEMENTATION**

All QR Code, Patient Consent, HealthShare, Doctor Authorization, Medical Document/Upload (`/uploads/*`), Video Consultation, and MySQL relationship paths were inspected end-to-end across backend services, Express routes, middleware, Socket.IO handlers, frontend components, and live read-only MySQL data. No source files or database records were modified during this audit. Implementation should proceed only after user approval of the phased remediation plan in Sections 9 and 10.

---

## 1. Architecture and API Flow

### 1.1 Intended HealthShare / ABDM QR Consent Flow

```mermaid
flowchart LR
  P["Patient / Caregiver UI<br/>(HealthAccessCard / QRModal)"] -->|"POST /api/health-share/generate-qr"| HS_GEN["HealthShareService.generateQRToken"]
  HS_GEN -->|"HealthShareToken (MED-QR-XXXX-XXXX-XXXX)<br/>30m TTL, stored in health_share_tokens"| DB[(MySQL)]
  P -->|"Displays vector QR (ABDMQRCodeSVG)"| D_SCAN["Doctor Scanner UI<br/>(QRScannerView)"]
  D_SCAN -->|"POST /api/health-share/validate-qr"| HS_VAL["HealthShareService.validateQRToken"]
  HS_VAL -->|"Returns Patient basics + Doctor profile + scopes"| D_SCAN
  D_SCAN -->|"POST /api/health-share/access-requests"| HS_REQ["HealthShareService.createAccessRequest"]
  HS_REQ -->|"Creates PENDING row + Notification + Socket event<br/>(patient:ID, user:userId)"| P_MODAL["PatientAccessRequestsModal"]
  P_MODAL -->|"POST /api/health-share/access-requests/:id/approve"| HS_APP["HealthShareService.approveAccessRequest"]
  P_MODAL -->|"POST .../reject or .../access-sessions/:id/revoke"| HS_REJ["rejectAccessRequest / revokeAccess"]
  HS_APP -->|"Sets APPROVED + expiresAt + Socket to doctor"| P360["Doctor Patient360View"]
  P360 -->|"GET /api/health-share/patient-360/:patientId"| HS_360["HealthShareService.getPatient360Data<br/>(Checks APPROVED + expiresAt > now + scopes)"]
```

### 1.2 Actual Parallel Bypass Paths (Current State)

1. **Direct Clinical APIs Bypass HealthShare Consent:** While `HealthShareService.getPatient360Data` enforces active `PatientAccessRequest` approval (`status: 'APPROVED'`, `expiresAt > now`) and scope filtering, other clinical endpoints (`GET /api/clinical/doctor-patients`, `/api/medical-records/*`, `/api/prescriptions/*`, `/api/patient-clinical/*`, `/api/patient-extended/*`, `/api/patients/:patientId/health-topics`, `/api/caregiver/ward-records/:patientId`) allow any authenticated `DOCTOR` or `NURSE` (and sometimes `ADMIN` across tenants) to read arbitrary patient records without checking active consent, appointment relationships, or hospital scoping.
2. **Static `/uploads/*` Bypass:** Files uploaded via `POST /api/upload` are stored on disk under `server/uploads` with metadata in `uploaded_files` (`uploaderId`), then served via `app.use('/uploads', authenticateUpload, express.static(...))`. `authenticateUpload` only verifies that the requester holds *any* valid JWT session, performing zero ownership, patient-consent, or hospital-tenant authorization.
3. **Consultation & Appointment Paths (Scoped):** `AppointmentService`, `consultation.controller.ts`, `VitalService`, and `videoConsultation.controller.ts` enforce participant-level checks (assigned `doctorId` or `patientId`, and `VitalService` checks active `PatientAccessRequest` for Doctors). However, `ActiveConsultationRoom.tsx` still displays `MOCK_SHARED_DOCUMENTS` in the in-call documents panel instead of consuming `/api/video-consultations/:id/documents`.

---

## 2. Files and Functions Inspected

### 2.1 Backend Architecture, Middleware & Real-Time Layer
- `server/src/app.ts` (`app` setup, `/uploads` static mount on line 48, `/api` router mount on line 67)
- `server/src/routes/index.ts` (all mounted API route modules)
- `server/src/middleware/auth.middleware.ts` (`authenticate`, `authenticateUpload` lines 187–220)
- `server/src/middleware/role.middleware.ts` (`requireRole`, `requireOriginalSuperAdmin`, `requireWritePermission`, RBAC cache)
- `server/src/socket.ts` (Socket.IO JWT handshake auth, room auto-joins, `order:subscribe`, `call:join-room`, `webrtc:*`, `call:chat-message`, `emitHealthShareEvent`, `emitVideoConsultationEvent`)
- `server/prisma/schema.prisma` (`User`, `Patient`, `Doctor`, `MedicalRecord`, `VideoConsultation`, `HealthShareToken`, `PatientAccessRequest`, `UploadedFile`, `ConsultationSharedDoc`, `PatientCaregiverLink`)

### 2.2 HealthShare, Clinical, Records & File Upload Modules
- `server/src/routes/healthShare.routes.ts` (9 endpoints and `requireRole` matrices)
- `server/src/controllers/healthShare.controller.ts` (all 9 request handlers)
- `server/src/services/healthShare.service.ts` (`assertPatientConsentAuthority`, `generateQRToken`, `validateQRToken`, `createAccessRequest`, `getPatientAccessRequests`, `getDoctorAccessRequests`, `approveAccessRequest`, `rejectAccessRequest`, `revokeAccess`, `getPatient360Data`)
- `server/src/routes/clinical.routes.ts`, `server/src/controllers/clinical.controller.ts`, `server/src/services/clinical.service.ts` (`getDoctorPatients`, `formatCareRequest`, `createNurseCareRequest`, `getNurseCareRequests`, `getPatientCareRequests`, `updateCareRequest`)
- `server/src/routes/medicalRecord.routes.ts`, `server/src/controllers/medicalRecord.controller.ts`, `server/src/services/medicalRecord.service.ts` (`createMedicalRecord`, `getMedicalRecords`, `getMedicalRecordById`, `updateMedicalRecord`, `deleteMedicalRecord`)
- `server/src/routes/prescription.routes.ts`, `server/src/controllers/prescription.controller.ts`, `server/src/services/prescription.service.ts` (`createPrescription`, `getPrescriptions`, `getPrescriptionById`, `reviewPrescription`, `confirmPrescription`, `updatePrescription`, `addPrescriptionItem`, `deletePrescriptionItem`, `cancelPrescription`)
- `server/src/routes/vital.routes.ts`, `server/src/controllers/vital.controller.ts`, `server/src/services/vital.service.ts` (`checkAuthorization`, `getVitals`, `createVital`)
- `server/src/routes/upload.routes.ts`, `server/src/controllers/upload.controller.ts` (`uploadMiddleware`, `uploadFileHandler`)

### 2.3 Doctor Dashboard, Consultations, Caregiver & Extended Patient Endpoints
- `server/src/routes/doctorDashboard.routes.ts`, `server/src/controllers/doctorDashboard.controller.ts` (`getDashboardData`)
- `server/src/routes/appointment.routes.ts`, `server/src/services/appointment.service.ts` (`getAppointments`, `assertAppointmentAccess`, `getAppointmentById`, `createAppointment`)
- `server/src/routes/consultation.routes.ts`, `server/src/controllers/consultation.controller.ts` (`assertAppointmentParticipant`, `getConsultationByAppointment`, `startConsultation`, `updateConsultation`, `completeConsultation`)
- `server/src/routes/videoConsultation.routes.ts`, `server/src/controllers/videoConsultation.controller.ts` (`requestVideoConsultation`, `getDoctorRequests`, `getPatientRequests`, `acceptVideoConsultation`, `declineVideoConsultation`, `cancelVideoConsultation`, `joinVideoConsultation`, `endVideoConsultation`, `getConsultationById`, `getIceServers`, `getAvailableDoctors`, `getLiveKitToken`, `assertVideoConsultationParticipant`, `getConsultationMessages`, `postConsultationMessage`, `getConsultationSharedDocs`, `shareConsultationDocument`)
- `server/src/routes/patientClinical.routes.ts`, `server/src/controllers/patientClinical.controller.ts` (`resolvePatientId`, allergy/condition/surgery/wellness/emergency/goal handlers)
- `server/src/routes/patientExtended.routes.ts`, `server/src/controllers/patientExtended.controller.ts` (`resolvePatientId`, `getReportInsights`, `createReportInsight`, `updateReportInsight`)
- `server/src/routes/patientHealthTopic.routes.ts`, `server/src/controllers/patientHealthTopic.controller.ts` (`getPatientHealthTopics`, `assignPatientHealthTopic`)
- `server/src/routes/caregiver.routes.ts`, `server/src/controllers/caregiver.controller.ts`, `server/src/services/caregiver.service.ts` (`validateCaregiverAccess`, `getWards`, `getWardRecords`, `toggleConsentStatus`, `addDependent`)
- `server/src/routes/dashboard.routes.ts`, `server/src/controllers/dashboard.controller.ts`, `server/src/services/dashboard.service.ts` (`getStats`)
- `server/src/routes/profile.routes.ts`, `server/src/controllers/profile.controller.ts` (`getTargetUserId`, `getPatientProfile`, `getDoctorProfile`)
- `server/src/routes/insurance.routes.ts`, `server/src/services/insurance.service.ts` (`assertPolicyAccess`, `getPolicies`)
- `server/src/routes/nurseOps.routes.ts`, `server/src/controllers/nurseOps.controller.ts` (`resolveNurseId`)

### 2.4 Frontend QR, HealthShare, Records & Doctor Flows
- `src/services/healthShareApi.ts`, `src/services/apiClient.ts`, `src/services/socketService.ts`, `src/utils/doctorWorkflowStorage.ts`
- `src/components/dashboard/HealthAccessCard.tsx`, `src/components/dashboard/QRModal.tsx`, `src/components/dashboard/PatientAccessRequestsModal.tsx`, `src/components/common/ABDMQRCodeSVG.tsx`, `src/components/common/GlobalToastManager.tsx`, `src/components/modals/EmergencyQRModal.tsx`
- `src/pages/DoctorDashboardPage.tsx`, `src/components/doctor-dashboard/views/QRScannerView.tsx`, `Patient360View.tsx`, `MyPatientsDirectoryView.tsx`, `DoctorOverviewView.tsx`, `ConsultationWorkspaceView.tsx`, `DoctorVideoConsultationView.tsx`
- `src/components/records/RecordsView.tsx`, `DocumentPreviewModal.tsx`, `UploadRecordModal.tsx`, `ShareRecordModal.tsx`
- `src/components/profile/ProfileView.tsx`, `PrivacyControlsCard.tsx`
- `src/components/consultation/ConsultationView.tsx`, `ActiveConsultationRoom.tsx`
- `src/components/caregiver-dashboard/views/CaregiverCareCircleConsentView.tsx`, `CaregiverAbhaRecordsView.tsx`

---

## 3. Confirmed Security Vulnerabilities

| ID | Vulnerability | Location | Severity |
|---|---|---|---|
| **VULN-01** | **Unscoped Patient Clinical Data Exposure (`getDoctorPatients`)** | `server/src/services/clinical.service.ts:10-26`, `server/src/routes/clinical.routes.ts:16` | **CRITICAL** |
| **VULN-02** | **Cross-Patient Access Request IDOR via Substring & Latest-Patient Fallbacks** | `server/src/services/healthShare.service.ts:454-502` | **CRITICAL** |
| **VULN-03** | **Missing Doctor/Nurse/Hospital Authorization on Medical Records & Prescriptions** | `server/src/services/medicalRecord.service.ts:158-415`, `server/src/services/prescription.service.ts:226-514` | **CRITICAL** |
| **VULN-04** | **Caregiver Endpoint Exposed Without Role Guard + Unconditional Doctor/Nurse Bypass** | `server/src/routes/caregiver.routes.ts:24-43`, `server/src/services/caregiver.service.ts:12-49, 125-166` | **CRITICAL** |
| **VULN-05** | **Cross-Patient Consent Tampering on Access Request Approval** | `server/src/services/healthShare.service.ts:690-700` | **HIGH** |
| **VULN-06** | **Unscoped `/uploads/*` PHI File Serving & Query-String JWT Leakage** | `server/src/app.ts:48`, `server/src/middleware/auth.middleware.ts:187-220`, `src/components/records/RecordsView.tsx:151-154` | **HIGH** |
| **VULN-07** | **Missing Consent/Relationship Checks on Patient Clinical, Extended & Health Topic APIs** | `server/src/controllers/patientClinical.controller.ts:8-36`, `patientExtended.controller.ts:7-37, 427-448`, `patientHealthTopic.controller.ts:9-41` | **HIGH** |
| **VULN-08** | **Invalid State Transitions & Unbounded Duration on Access Request Approval/Rejection/Revocation** | `server/src/controllers/healthShare.controller.ts:125-134`, `server/src/services/healthShare.service.ts:652-711, 770-790, 836-856` | **HIGH** |
| **VULN-09** | **Multi-Use Reusable QR Tokens, Low Token Entropy (48-bit), & Missing Rate Limiting** | `server/src/services/healthShare.service.ts:130-143, 156-283`, `server/src/routes/healthShare.routes.ts:22-46` | **MEDIUM** |
| **VULN-10** | **Cross-Hospital / Unrestricted Admin & Nurse Fallback Leakage** | `clinical.service.ts:435-450`, `doctorDashboard.controller.ts:15-17`, `healthShare.service.ts:30-40, 89-96`, `nurseOps.controller.ts:15-22` | **MEDIUM** |
| **VULN-11** | **Frontend Hardcoded Fallback Data & Broken/Simulated Document Workflows** | `DoctorDashboardPage.tsx:51`, `ActiveConsultationRoom.tsx:1007-1018`, `ShareRecordModal.tsx:37`, `Patient360View.tsx:214-237`, `EmergencyQRModal.tsx:19-75`, `PrivacyControlsCard.tsx:12-49` | **LOW** |

### Detailed Technical Analysis of Confirmed Vulnerabilities

1. **VULN-01 (CRITICAL) — Global Patient PHI Dump via `GET /api/clinical/doctor-patients`:**
   - `clinical.routes.ts:16` allows `DOCTOR`, `ADMIN`, `SUPER_ADMIN`.
   - `ClinicalService.getDoctorPatients` (`clinical.service.ts:10-26`) ignores its `userId` parameter completely and runs `prisma.patient.findMany({ include: { user, vitals, medicalRecords, allergies, conditions, patientMedications, prescriptions, appointments }, take: 20 })`. Every doctor receives up to 20 arbitrary patients across all hospitals, complete with ABHA IDs, phone numbers, diagnoses, lab notes, prescriptions, and vitals—even without appointments or QR consent.

2. **VULN-02 (CRITICAL) — Cross-Patient IDOR in `HealthShareService.getPatientAccessRequests`:**
   - `healthShare.routes.ts:31` allows `PATIENT`, `ADMIN`, `SUPER_ADMIN`, `CAREGIVER`.
   - If the authenticated user has no direct `Patient` row, `getPatientAccessRequests` (`healthShare.service.ts:462-482`) falls back to `{ fullName: { contains: user.email.split('@')[0] } }` (`L469`) and then `prisma.patient.findFirst({ orderBy: { updatedAt: 'desc' } })` (`L478-482`), and merges records sharing that patient's email (`L495-502`). Any `CAREGIVER` (before ward linking) or `ADMIN` receives an unrelated patient's access-request history and doctor metadata. (Meanwhile, `GET /api/health-share/access-requests/patient` is also vulnerable to an `ADMIN` triggering consent management for arbitrary patients via `assertPatientConsentAuthority` `L38-40`.)

3. **VULN-03 (CRITICAL) — Missing Doctor/Nurse Consent & Assignment Checks on Medical Records & Prescriptions:**
   - `MedicalRecordService.getMedicalRecords` (`medicalRecord.service.ts:168-196`) enforces isolation only for `CAREGIVER` and `PATIENT`. Any `DOCTOR` or `NURSE` can supply any arbitrary `?patientId=` or omit `?patientId` to dump all records in `medical_records`.
   - `getMedicalRecordById` (`L299-305`), `updateMedicalRecord` (`L339-343`), and `deleteMedicalRecord` (`L397-401`) also check only `PATIENT` (and `CAREGIVER` on read only), permitting any `DOCTOR` or `NURSE` to read or mutate any patient's medical records without consent, appointment, or authorship. Notice also `medicalRecord.routes.ts:21, 42, 47` permits `CAREGIVER` on `POST`/`PUT`/`PATCH`, yet `createMedicalRecord` (`L55-61`) and `updateMedicalRecord` (`L339-343`) do NOT invoke `CaregiverService.validateCaregiverAccess`!
   - `PrescriptionService.getPrescriptions` (`prescription.service.ts:237-261`) and `getPrescriptionById` (`L367-373`) show the identical gap: `DOCTOR`, `NURSE`, and `PHARMACIST` are unchecked when supplying arbitrary `patientId` or prescription `id` (or omitting `patientId`), and `reviewPrescription`/`confirmPrescription` (`L408-417, 470-479`) do not check relationship for `DOCTOR`/`NURSE`.

4. **VULN-04 (CRITICAL) — Caregiver Ward Endpoints Missing Route Role Guards & Allowing Unconditional Doctor/Nurse Access:**
   - `caregiver.routes.ts` mounts only `authenticate` (no `requireRole`), so `GET /api/caregiver/ward-records/:patientId` and `GET /api/caregiver/wards` are reachable by any role.
   - `CaregiverService.validateCaregiverAccess` (`caregiver.service.ts:12-15`) returns `true` unconditionally for `ADMIN`, `SUPER_ADMIN`, `DOCTOR`, and `NURSE`. Consequently, any Doctor or Nurse can call `GET /api/caregiver/ward-records/:patientId` for any `patientId` and extract `medicalRecords`, `prescriptions`, `appointments`, `careRequests`, `vitals`, `wardNotes`, `sosAlerts`, and `emergencyContacts` (`L125-166`), completely bypassing HealthShare consent.

5. **VULN-05 (HIGH) — Cross-Patient Consent Tampering in `approveAccessRequest`:**
   - At `healthShare.service.ts:690-700`, `approveAccessRequest` intends to *"Expire any previous active sessions for this doctor-patient pair to prevent duplicates"*, but omits `patientId: accessRequest.patientId` from the `where` clause:
     ```ts
     await prisma.patientAccessRequest.updateMany({
       where: {
         doctorId: accessRequest.doctorId,
         status: 'APPROVED',
         id: { not: requestId },
       },
       data: { status: 'EXPIRED' },
     });
     ```
   - Approving Doctor D's access for Patient B forcibly expires *all other patients'* active approved sessions with Doctor D (e.g., Patient A's session is unexpectedly terminated).

6. **VULN-06 (HIGH) — Unscoped `/uploads/*` PHI File Access & Query-String Token Exposure:**
   - `app.ts:48` serves `/uploads` via `authenticateUpload` + `express.static`. `authenticateUpload` (`auth.middleware.ts:187-220`) verifies only that a session JWT is active (`verifySessionToken(token)`), with no lookup in `uploaded_files` or `medical_records`, no check against `uploaderId`, `patientId`, active HealthShare consent, or consent revocation. Any logged-in Patient, Pharmacist, Caregiver, Nurse, or Doctor who guesses/receives `/uploads/<timestamp>-<16hex>.ext` can download it indefinitely—even after consent expires or is revoked.
   - `authenticateUpload` (`L194`) and `RecordsView.tsx` (`L151-154`) transmit the session Bearer JWT in `?token=...` query parameters, exposing full session tokens to browser history, Referer headers, and HTTP access logs.
   - Additionally, `upload.controller.ts:55` sets Multer limit to `50 * 1024 * 1024` (50MB), while `L65` returns error text `'File size exceeds 5MB limit.'` (mismatch).

7. **VULN-07 (HIGH) — Missing Consent/Assignment Enforcement on `patientClinical`, `patientExtended`, & `patientHealthTopic`:**
   - `patientClinical.controller.ts:30-33` (`resolvePatientId`) returns any `requestedPatientId` for `DOCTOR`, `NURSE`, `ADMIN`, `SUPER_ADMIN` with zero consent, appointment, or hospital validation, allowing any Doctor/Nurse to read or delete/create allergies, chronic conditions, surgeries, wellness logs, emergency contacts, SOS alerts, goals, and checkups for any patient.
   - `patientExtended.controller.ts:29-34` uses the same unguarded `resolvePatientId` pattern for family connections, lab tests, sanitation bookings, report insights, diet assessments, AI conversations, and saved health notes; `createReportInsight` (`L433-444`) also does not verify that `medicalRecordId` belongs to `patientId`.
   - `patientHealthTopic.controller.ts:9-26` explicitly omits Doctor assignment/consent verification (`// For this Phase, just allowing Doctor role as per standard`) and omits `CAREGIVER` ward verification.

8. **VULN-08 (HIGH) — Missing State Transition & Bounds Validation in HealthShare Lifecycle:**
   - `approveAccessRequest` (`healthShare.service.ts:652-711`) checks only `if (accessRequest.status === 'APPROVED')`. Calling `POST /api/health-share/access-requests/:id/approve` on a `REJECTED`, `REVOKED`, or `EXPIRED` request reactivates it as `'APPROVED'`.
   - `rejectAccessRequest` (`L770-790`) and `revokeAccess` (`L836-856`) do not require `status === 'PENDING'` or active `'APPROVED'` state respectively.
   - `healthShare.controller.ts:10, 72, 132` accepts unvalidated numeric `durationMinutes` (no Zod schema on `healthShare.routes.ts`); negative, zero, `NaN`, or extreme values (e.g. `durationMinutes: 9999999`) are passed directly into `new Date(now.getTime() + durationMinutes * 60 * 1000)` (`service.ts:133, 685`). Neither `createAccessRequest` nor `approveAccessRequest` restricts `permissionScope` against `DEFAULT_PERMISSION_SCOPES`.

9. **VULN-09 (MEDIUM) — Multi-Use QR Tokens, 48-bit Entropy, Pre-Consent PII Lookup & No Rate Limiting:**
   - `generateQRToken` (`healthShare.service.ts:131-132`) slices 12 hex characters (`48 bits`) from `crypto.randomBytes(18)` (`MED-QR-XXXX-XXXX-XXXX`), discarding the remaining 24 hex characters, and keeps tokens multi-scan until expiry or regeneration (`L99-117`; confirmed in DB where two `PatientAccessRequest` rows `cmvj4ya25...` and `cmvj4rs2o...` reused the same `MED-QR-2EFC...`).
   - `validateQRToken` (`L156-247`) is not rate-limited on `healthShare.routes.ts` (zero `rateLimit` middleware exists anywhere in `server/src`), and any active Doctor holding a valid token receives `patient.id`, `fullName`, `gender`, `age`, `bloodGroup`, and `abhaId` prior to patient approval.

10. **VULN-10 (MEDIUM) — Cross-Hospital / Role-Resolution Gaps & Nurse Care Request Broadcast:**
    - `ClinicalService.getNurseCareRequests` (`clinical.service.ts:435-450`) returns all `CareRequest` rows system-wide with no hospital/assignment filter.
    - `doctorDashboard.controller.ts:15-17` falls back to `prisma.doctor.findFirst()` when `ADMIN`/`SUPER_ADMIN` lacks a doctor profile, without hospital scoping.
    - `HealthShareService.generateQRToken` (`L89-96`) permits `ADMIN`, `SUPER_ADMIN`, `CAREGIVER` on `healthShare.routes.ts:22`, yet ignores `options?.patientId`—causing Caregivers and Admins without a patient profile to receive `404 Patient profile not found`, while `superadmin@dhr-medicare.in` resolves to an orphaned `Patient` row (`cmwenpmml0001i0ukw89wp0cy`).
    - `HealthShareService.assertPatientConsentAuthority` (`L38-40`) allows any `ADMIN` across hospitals to approve/reject/revoke any patient's HealthShare request globally without `hospitalId` tenant checks.
    - Hardcoded display fallbacks appear in `validateQRToken` (`'Reach Multispeciality'`, `'REACH-2026'`, lines 231, 234) and `getPatientAccessRequests` (`'Reach Multispeciality'`, `'Cardiologist & General Physician'`, `'TN-MED-48291'`, lines 564–567) when optional doctor metadata is null.

11. **VULN-11 (LOW) — Frontend Legacy Placeholders, Query-Token Downloads & Disconnected Document UIs:**
    - `DoctorDashboardPage.tsx:51, 179, 181, 188` initializes `scannedPatientId` to `'1'` rather than `null`, triggering spurious `GET /api/health-share/patient-360/1` (`404`) requests if opened before scanning/selecting a patient.
    - `Patient360View.tsx:214-237` (`handleDownload`) always synthesizes a `.txt` Blob from record metadata and ignores `fileUrl`; `DocumentPreviewModal.tsx` always renders a simulated report card rather than fetching real attached files via authenticated API.
    - `ActiveConsultationRoom.tsx:1007-1018` renders `MOCK_SHARED_DOCUMENTS` instead of calling the existing backend endpoints `GET/POST /api/video-consultations/:id/documents`.
    - `ShareRecordModal.tsx:37, 59, 80` constructs `${window.location.origin}/share?token=...&recordId=...`, but no `/share` handler route exists in `App.tsx`.
    - `EmergencyQRModal.tsx:19-75` contains hardcoded fallback identity/alerts (`'Akshara Raman'`, `'O+ Positive'`, `'+91 98765 00112'`, Penicillin Allergy, Type-1 Diabetes) when props are absent (though no active caller references it in `src/`).
    - `PrivacyControlsCard.tsx:12-49` saves `qrSharing` (`false` by default) to `UserPreference`, but `HealthShareService` never enforces `UserPreference.privacy.qrSharing`.

---

## 4. Potential Vulnerabilities Requiring Further Verification

1. **Multi-Hospital Tenant Scoping for `ADMIN` Across Services:** `Patient.hospitalId` and `Doctor.hospitalId` are nullable in `schema.prisma`, and only one `Hospital` record (`cmwojrc3h0004i0i8sbgjq6u0`, `Reach Multispeciality`) exists in MySQL today. Whether hospital `ADMIN` accounts (`raju@gmail.com`, `admin@dhr-medicare.in`) have distinct `managedHospitals` assignments vs global admin expectations should be confirmed before restricting `ADMIN` role checks in `assertPatientConsentAuthority`, `medicalRecord.service.ts`, and `doctorDashboard.controller.ts`.
2. **Nurse & Pharmacist Clinical Read Scope:** `VitalService.checkAuthorization` (`vital.service.ts:33-48`) allows a `NURSE` access if assigned to a `CareRequest`, if `status: 'Pending'`, or if matching `hospitalId`. Confirm intended nurse/pharmacist read requirements on `/api/medical-records` and `/api/prescriptions` (e.g., pharmacist should only access confirmed prescriptions/orders assigned to their `pharmacyId`, not arbitrary patient records).
3. **Insurance Provider `providerId: null` Fallback:** `InsuranceService.getPolicies` (`insurance.service.ts:62-66`) returns policies matching `{ OR: [{ providerId }, { providerId: null }] }`, and `authenticateUpload` also serves any `insurance_documents` URLs under `/uploads`. Confirm whether legacy policies have `providerId: null` before removing that fallback.
4. **Notification Content Leakage & Websocket Events:** Socket.IO (`socket.ts:436-448`) emits HealthShare events properly scoped (`patient:${patientId}`, `user:${userId}` on creation; `doctor:${doctorId}`, `user:${doctor.userId}` on approval/rejection/revocation). No cross-doctor leak was seen in `emitHealthShareEvent`, though `admin:room` receives `insurance:*` and `pharmacy:*` broadcasts (`L395, L420`) globally across hospitals.

---

## 5. Existing Functionality That Must Be Preserved

1. **QR Code & HealthShare Patient-Approval Flow (Helen Persia / Guru <-> Jim / Rohan):**
   - `POST /api/health-share/generate-qr` returning active token reuse (`>5m` remaining) or generating fresh `MED-QR-*` tokens when `regenerate: true`.
   - `POST /api/health-share/validate-qr` returning `{ token, patient, doctor, availablePurposes, availableScopes }`.
   - `POST /api/health-share/access-requests` refreshing/creating `PENDING` requests and emitting real-time notifications + Socket.IO `health-share:request-created`.
   - `GET /api/health-share/patient-360/:patientId` resolving by `patient.id`, `userId`, `abhaId`, or `phoneNumber`, enforcing `approvedScopes`, and returning `{ session, patient, vitals, medicalRecords, reports, prescriptions, medicationHistory, adherence }`.
   - Patient approval/rejection/revocation modals (`HealthAccessCard`, `QRModal`, `PatientAccessRequestsModal`) and real-time `QRScannerView` stage transitions (`SCANNING` -> `ACCESS_REQUEST` -> `WAITING_APPROVAL` -> `Patient360View`).
2. **Cross-Hospital ABDM QR Access Compatibility:**
   - Verified in MySQL: **Helen Persia** has `hospitalId: null`, **Jim Doctor** (`JIMS Hospital`) has `hospitalId: null`, and **Dr. Rohan** (`Reach Multispeciality`) has `hospitalId: cmwojrc3h0004i0i8sbgjq6u0`. Explicit patient QR consent *must* continue working even when patient and doctor have different `hospitalId` values or `null` `hospitalId`!
3. **Doctor Dashboard & Directory Workflows:**
   - `MyPatientsDirectoryView` and `DoctorOverviewView` consume `GET /api/clinical/doctor-patients` via `useDoctorWorkflow()` (`src/utils/doctorWorkflowStorage.ts`). Phase 2 must NOT return an empty list or break legitimate patients who have appointments, consultations, video consultations, prescriptions authored by that doctor, or active HealthShare sessions (e.g., **Helen Persia** and **Guru** both have `CONFIRMED` `VIDEO` appointments with **Dr. Rohan**).
   - `GET /api/doctor/dashboard` (appointments & `IN_PROGRESS` consultation queue).
4. **Appointments, In-Person Consultations & Video Consultations:**
   - `AppointmentService`, `consultation.controller.ts`, and `videoConsultation.controller.ts` (including LiveKit tokens, WebRTC signaling, persistent consultation chat, and `consultation_shared_docs`).
5. **Phase 1 Existing Account Integrity & Auth Separation:**
   - All 13 existing accounts (`isActive: true`, `approvalStatus: APPROVED`), original Super Admin vs view-only Super Admin rules (`isOriginalSuperAdmin` / `isViewOnly`), and Patient/Caregiver portals must remain undisturbed.

---

## 6. Database Impact Assessment (Read-Only Live Inspection)

Read-only queries executed against MySQL (`users`, `health_share_tokens`, `patient_access_requests`, `appointments`, `video_consultations`, `medical_records`, `prescriptions`, `vitals`, `care_requests`, `uploaded_files`, `patient_caregiver_links`, `hospitals`, `consultation_shared_docs`) established:

- **Users (`13` total):** Includes `helenpersia@gmail.com` (`PATIENT`, `patientId: cmuw9hjdj0002i0lclefh6cvf`, `hospitalId: null`), `guru@gmail.com` (`PATIENT`, `patientId: cmwvoowxq0002i02gw7ssncz8`, `hospitalId: cmwojrc3h0004i0i8sbgjq6u0`), `jim@doctor.com` (`DOCTOR`, `doctorId: cmv930ua50002i0z8pn3whsx0`, `JIMS Hospital`, `hospitalId: null`), `rohan@gmail.com` (`DOCTOR`, `doctorId: cmwolc0qv0012i0i8tdxzqqt0`, `Reach Multispeciality`, `hospitalId: cmwojrc3h0004i0i8sbgjq6u0`), `drsharon@gmail.com` (`DOCTOR`, `hospitalId: null`), and `superadmin@dhr-medicare.in` (`SUPER_ADMIN` with an orphaned `Patient` row `cmwenpmml0001i0ukw89wp0cy`).
- **`health_share_tokens` (`53` rows):** Only `2` non-revoked tokens exist (`Helen Persia` `MED-QR-D970***`, `Guru` `MED-QR-5EAA***`); `51` prior tokens are marked `isRevoked: true`.
- **`patient_access_requests` (`19` rows):**
  - `2` rows remain stored with `status: 'APPROVED'` despite past `expiresAt` (`cmx66krnc000ri0cwuae99euw`: Helen Persia <- Rohan, expired `2026-12-02T14:47:59.423Z`; `cmwkjbuen0003i0h4vusan1if`: Helen Persia <- Jim, expired `2026-11-17T11:14:06.415Z`).
  - `2` rows (`cmvj4ya25000li0rgz4fmuwpq`, `cmvj4rs2o0005i0rgqge3wpcu`, Helen <- Jim) confirm `MED-QR-2EFC***` was reused across multiple access requests.
  - `15` historical rows are `EXPIRED`, `2` are `REJECTED`.
- **`appointments` (`6` rows):** `5` `CONFIRMED` `VIDEO` appointments between **Guru** and **Rohan** (`2026-12-01`); `1` `CONFIRMED` `VIDEO` appointment between **Helen Persia** and **Rohan** (`2026-11-30`).
- **`video_consultations` (`49` rows):** Predominantly **Helen Persia** <-> **Rohan** (`COMPLETED`), plus `1` `CANCELLED` **Helen Persia** <-> **Jim**.
- **`medical_records` (`28` rows):** `22` for **Helen Persia**, `6` for **Guru** (including lab reports, imaging/X-Ray/2D Echo filenames, prescriptions); currently `fileUrl: null` and `uploadedFileId: null` on all 28 rows.
- **`uploaded_files` (`1` row):** `test-logo.png` (`LOGO`, `/uploads/1791801302064-687acb6c91f7ddcb.png`); `server/uploads/` directory on disk is currently empty (`0` files).
- **Schema Impact for Phase 2:** Zero destructive schema changes are needed. Existing models (`HealthShareToken`, `PatientAccessRequest`, `UploadedFile`, `MedicalRecord`, `ConsultationSharedDoc`, `Appointment`, `VideoConsultation`) already contain all columns required (`patientId`, `doctorId`, `uploaderId`, `uploadedFileId`, `status`, `expiresAt`, `revokedAt`, `hospitalId`). Wait/rate-limit state or optional `consumedAt` on QR tokens (if single-use is adopted) can either be added non-destructively or enforced via existing `isRevoked` without resetting data.

---

## 7. Severity Matrix

- **Critical:** `VULN-01` (Unscoped `getDoctorPatients`), `VULN-02` (`getPatientAccessRequests` cross-patient IDOR), `VULN-03` (Direct `MedicalRecord` / `Prescription` IDOR without doctor consent), `VULN-04` (Unguarded Caregiver routes & Doctor/Nurse unconditional bypass in `validateCaregiverAccess`)
- **High:** `VULN-05` (`approveAccessRequest` expiring other patients' approved sessions), `VULN-06` (`/uploads/*` missing authorization & `?token=` JWT exposure), `VULN-07` (`patientClinical` / `patientExtended` / `patientHealthTopic` missing doctor authorization), `VULN-08` (Missing state machine guards & unvalidated `durationMinutes` in HealthShare)
- **Medium:** `VULN-09` (Multi-use 48-bit QR tokens & no rate limiting), `VULN-10` (Cross-hospital Admin / Nurse scoping gaps, `generateQRToken` ignoring `patientId` for Caregivers, hardcoded doctor display defaults)
- **Low:** `VULN-11` (`DoctorDashboardPage` `'1'` default, `ActiveConsultationRoom` `MOCK_SHARED_DOCUMENTS`, unused `/share` link in `ShareRecordModal`, synthetic `.txt` download in `Patient360View`, unused `EmergencyQRModal` defaults, unenforced `qrSharing` toggle)

---

## 8. Non-Destructive Reproduction Steps (Audit Evidence)

1. **VULN-01 (Global Doctor Patient Dump):** Sign in as `rohan@gmail.com` or `jim@doctor.com` (`DOCTOR` with no active HealthShare session) and request `GET /api/clinical/doctor-patients`. Backend executes `prisma.patient.findMany({ ..., take: 20 })` (`clinical.service.ts:11`) and returns PHI (`fullName`, `phone`, `patientId`/ABHA ID, `allergies`, `vitalsHistory`, `labReports`) for every patient in MySQL, regardless of consent or hospital.
2. **VULN-02 (Cross-Patient Request IDOR):** Sign in as a `CAREGIVER` without a linked `Patient` row or `ADMIN` (`raju@gmail.com`) and call `GET /api/health-share/access-requests/patient`. Because no `Patient` matches `userId`, `healthShare.service.ts:469-482` resolves `patient.findFirst({ orderBy: { updatedAt: 'desc' } })` and returns an unrelated patient's `patientAccessRequests`.
3. **VULN-03 & VULN-07 (Direct Clinical Read Bypass):** As `jim@doctor.com` (whose prior session `cmwkjbuen...` for Helen Persia expired `2026-11-17`), call `GET /api/medical-records?patientId=cmwvoowxq0002i02gw7ssncz8` (Guru's ID) or `GET /api/patient-clinical/allergies?patientId=cmwvoowxq0002i02gw7ssncz8`. `getPatient360Data` correctly denies `403`, whereas `MedicalRecordService.getMedicalRecords` (`L193-196`) and `patientClinical.controller.ts:30-33` return HTTP `200` with Guru's records.
4. **VULN-04 (Caregiver Ward Dump Bypass):** Authenticate as any `DOCTOR` and call `GET /api/caregiver/ward-records/<anyPatientId>`. `caregiver.routes.ts` lacks `requireRole`, and `CaregiverService.validateCaregiverAccess` (`L13-15`) returns `true` for `Role.DOCTOR`, returning medical records, prescriptions, vitals, appointments, ward notes, SOS alerts, and emergency contacts (`200`).
5. **VULN-05 (Cross-Patient Consent Extinction):** With Patient A (`Guru`) having an active `APPROVED` session with Doctor R (`Rohan`), when Patient B (`Helen Persia`) calls `POST /api/health-share/access-requests/:requestId/approve` for Doctor R, `healthShare.service.ts:691-700` runs `updateMany({ where: { doctorId, status: 'APPROVED', id: { not: requestId } }, data: { status: 'EXPIRED' } })`, expiring Patient A's valid session because `patientId` is missing from `where`.
6. **VULN-06 (`/uploads/*` Authorization Bypass & JWT in URL):** Authenticate as any unrelated user (e.g. Patient B or a Pharmacist) and request `GET /uploads/<filename>?token=<unrelated_jwt>` or `Authorization: Bearer <unrelated_jwt>`. `authenticateUpload` (`auth.middleware.ts:208-210`) checks token validity only and `express.static` serves the file with HTTP `200`, even if Patient A's HealthShare consent was revoked or never granted.

---

## 9. Minimal Backward-Compatible Remediation Plan

1. **Centralize Doctor-to-Patient Clinical Authorization Helper (Additive Guard, Zero Schema Breaks):**
   - Introduce a shared helper (e.g., `ClinicalAuthorizationService.assertDoctorCanAccessPatient(user, patientId, requiredScope?)` and `getAuthorizedPatientIdsForDoctor(doctorId)`):
     - **HealthShare Active Consent (`patient_access_requests`):** `status: 'APPROVED'`, `expiresAt > new Date()`.
     - **Established Care Relationship (for scheduled clinical continuity / directory):** Existing non-cancelled/active `Appointment`, `Consultation`, `VideoConsultation`, authored `Prescription`, or created `MedicalRecord` with that `doctorId`—OR keep strict QR-consent requirement for longitudinal external vault reads while scoping `MyPatientsDirectoryView` (`getDoctorPatients`) to `(appointments ∪ consultations ∪ videoConsultations ∪ active APPROVED PatientAccessRequest)`!
   - Preserve cross-hospital ABDM QR sharing by allowing HealthShare active consent (`PatientAccessRequest` `APPROVED` & unexpired) regardless of `hospitalId`, while enforcing strict authorization on non-consented direct reads.
2. **Fix HealthShare Service Integrity (`healthShare.service.ts` & `healthShare.routes.ts`):**
   - Add `patientId: accessRequest.patientId` to `approveAccessRequest` (`L691-696`) so expiring duplicates affects only that specific `(doctorId, patientId)` pair.
   - Enforce state transitions: `approveAccessRequest` only from `PENDING` (keep idempotent return for active `APPROVED`); `rejectAccessRequest` only from `PENDING`; `revokeAccess` only from `APPROVED`. Reject `409`/`400` on invalid transitions.
   - Add Zod validation on `healthShare.routes.ts` (`durationMinutes` clamped e.g. `5..480`, `permissionScope` validated against `DEFAULT_PERMISSION_SCOPES`).
   - Remove the email-prefix substring and `patient.findFirst({ orderBy: { updatedAt: 'desc' } })` fallbacks (`L462-482`) in `getPatientAccessRequests`. Return `[]` when a non-patient caller (e.g., Caregiver with 0 wards) has no linked patients, and accept explicit `?patientId=` validated via `assertPatientConsentAuthority` for Caregivers / Hospital-scoped Admins.
   - Update `generateQRToken`: resolve target patient cleanly via `options?.patientId` when called by `CAREGIVER`/`ADMIN` (checked through `assertPatientConsentAuthority`), increase entropy (e.g. `crypto.randomBytes(12).toString('hex')` / 96 bits or keep compatible format with 24+ hex chars / cryptographic randomness + rate limiting), and revoke/consume QR token (`isRevoked = true` or `maxUses`) when `createAccessRequest` creates the `PENDING` request so scanned tokens cannot be replayed after request creation.
   - Add express rate limiting on `/api/health-share/validate-qr` and `/api/health-share/access-requests`.
   - Scope `assertPatientConsentAuthority` for `Role.ADMIN`: restrict Hospital Admins to patients belonging to their managed hospital (`hospitalId`), reserving cross-tenant administrative override for `SUPER_ADMIN` only (or require patient ownership for consent decisions).
3. **Lock Down Unscoped Clinical, Record, Prescription & Caregiver Endpoints:**
   - Update `ClinicalService.getDoctorPatients` to query only patients linked to the authenticated Doctor (`appointments`, `videoConsultations`, `consultations`, or `APPROVED` unexpired `patientAccessRequests`), and sanitize `MedicalRecord`/PHI projection based on whether active QR consent vs appointment-only continuity applies.
   - Update `ClinicalService.getNurseCareRequests` to scope by nurse's `hospitalId` / `nurseId` assignment.
   - Update `MedicalRecordService` (`getMedicalRecords`, `getMedicalRecordById`, `createMedicalRecord`, `updateMedicalRecord`, `deleteMedicalRecord`), `PrescriptionService` (`getPrescriptions`, `getPrescriptionById`, `reviewPrescription`, `confirmPrescription`), `patientClinical.controller.ts`, `patientExtended.controller.ts`, and `patientHealthTopic.controller.ts`:
     - Enforce `CaregiverService.validateCaregiverAccess` for `CAREGIVER` on all read/write methods (not read-only).
     - Enforce Doctor/Nurse relationship & HealthShare consent verification (never accept arbitrary unverified `patientId`).
     - Restrict `Pharmacist` on `PrescriptionService` strictly to confirmed prescriptions linked to orders at their `pharmacyId`.
   - Restrict `caregiver.routes.ts` with `requireRole('CAREGIVER', 'PATIENT', 'ADMIN', 'SUPER_ADMIN')` and remove `DOCTOR`/`NURSE` bypass from `CaregiverService.validateCaregiverAccess`.
   - Update `doctorDashboard.controller.ts:15-17` to remove cross-tenant `doctor.findFirst()` fallback for `ADMIN`.
4. **Secure Medical Document Serving (`/api/files/:id` / `/uploads/*`) & Remove Query-String JWTs:**
   - Replace raw `app.use('/uploads', authenticateUpload, express.static(...))` with an authorized controller route (or strict file-lookup middleware before static/streaming):
     1. Look up `UploadedFile` by `fileName` (and linked `MedicalRecord`, `ConsultationSharedDoc`, `InsuranceDocument`, etc.).
     2. Allow public/system non-PHI assets only by explicit safe category/record linkage (e.g., hospital/brand logos/doctor avatars) while requiring strict authorization for `MEDICAL_RECORD`, `LAB_REPORT`, `IMAGING`, `PRESCRIPTION`, `INSURANCE`, or `GENERAL` uploads:
        - Uploader (`uploaderId === user.id`), OR
        - Owning Patient, OR
        - Active linked Caregiver, OR
        - Doctor with active `APPROVED` (`expiresAt > now`) `PatientAccessRequest` covering `'Medical Records'` / `'Reports'` / `'Prescriptions'` (or participant in an active `VideoConsultation` where that document is explicitly shared in `consultation_shared_docs`!). Revocation immediately returns `403`.
   - Replace `?token=<jwt>` downloads (`RecordsView.tsx:151-154` and `auth.middleware.ts:194`) with short-lived single-use file download tickets OR `fetch(..., { headers: { Authorization: Bearer ... } })` -> `Blob` object URL download/preview!
5. **Frontend Consistency & Document Cleanup (Minimal UI Adjustments):**
   - Initialize `DoctorDashboardPage.tsx:51` `scannedPatientId` to `null` (avoid `'1'` requests on empty selection).
   - Wire `Patient360View.tsx` & `DocumentPreviewModal.tsx` to preview/download genuine attached files via authenticated `Authorization` `fetch` -> Blob when `fileUrl` is present (keeping DB-field text summary fallback only when `fileUrl` is null).
   - Optionally wire `ActiveConsultationRoom.tsx` `documents` tab to `videoConsultationApi.getConsultationSharedDocs` / `shareConsultationDocument` instead of `MOCK_SHARED_DOCUMENTS`.
   - Enforce or clarify `UserPreference.privacy.qrSharing` before `generateQRToken` if intended (defaulting safely so existing patients aren't unexpectedly locked out).

---

## 10. Ordered Implementation Phases & Regression Tests

### Phase 2A — Core HealthShare & QR Hardening
- Fix `approveAccessRequest` cross-patient expiration filter (`patientId`), state transition guards (`PENDING`/`APPROVED`), Zod bounds (`durationMinutes`, `permissionScope`), rate limiting, QR token entropy & single-use consumption on `createAccessRequest`, `getPatientAccessRequests` fallback removal, Caregiver `generateQRToken({ patientId })` support, and `qrSharing` check (safe default for legacy accounts).
- **Tests:** Multi-patient concurrency test (Guru active session preserved when Helen approves same doctor); expired/rejected/revoked request cannot be re-approved; scanned QR token cannot be replayed twice after request creation; Caregiver with 0 wards gets `[]` instead of another patient's requests.

### Phase 2B — Clinical, Record, Prescription & Caregiver Endpoint Authorization
- Implement shared clinical authorization guard (`getAuthorizedPatientIdsForDoctor`, `assertDoctorCanAccessPatient`) and apply across `clinical.service.ts`, `medicalRecord.service.ts`, `prescription.service.ts`, `patientClinical.controller.ts`, `patientExtended.controller.ts`, `patientHealthTopic.controller.ts`, `caregiver.routes.ts` / `caregiver.service.ts`, and `doctorDashboard.controller.ts`.
- **Tests:**
  - Doctor with NO appointment & NO active HealthShare session gets `403`/excluded on arbitrary patient IDs across all 7 endpoint groups (`clinical/doctor-patients`, `medical-records`, `prescriptions`, `patient-clinical`, `patient-extended`, `health-topics`, `caregiver/ward-records`).
  - Regression: Dr. Rohan still sees Helen Persia & Guru in `MyPatientsDirectoryView` via confirmed appointments/consultations and accesses full Patient 360 when Helen approves HealthShare consent (including cross-hospital null/`Reach Multispeciality` IDs).

### Phase 2C — Document & `/uploads/*` Security + Frontend Authorized File Download
- Replace open `/uploads/*` static serving with DB-verified file authorization middleware + streaming endpoint checking ownership, active HealthShare consent, revocation, and `consultation_shared_docs`.
- Remove `?token=` query-string auth fallback and update `RecordsView.tsx`, `Patient360View.tsx`, `DocumentPreviewModal.tsx`, `DoctorDashboardPage.tsx`, and `ActiveConsultationRoom.tsx`.
- **Tests:**
  - Uploaded medical PDF/image returns `200` to owning Patient and Doctor with active HealthShare approval; immediately returns `403` to Doctor after Patient revokes session or session expires, and `403` to any unrelated user.
  - Zero JWTs transmitted in `?token=` query strings; legacy Helen Persia (`22` records) & Guru (`6` records) with `fileUrl: null` retain working preview & summary downloads.
  - Full frontend (`npm run build`) and backend (`npm run build`) production builds verified with exit code `0`.

---

**Audit Status:** Complete (Read-Only). Awaiting user approval to begin Phase 2 implementation.
