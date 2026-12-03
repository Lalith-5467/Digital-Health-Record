# DHR / MediCare – Complete System Audit & Stage 2 Implementation Plan

**Project Workspace:** `E:\Health`  
**Audit Date:** 2026-12-02  
**Audit Scope:** Full-Stack Read-Only Codebase, Database, Route, Security, Role-Isolation, Integration & Payment Audit  
**Audit Constraints Observed:** **100% READ-ONLY** — Zero source files, Prisma schemas, MySQL tables/rows, `.env` variables, or installed dependencies were modified.  
**Prior Remediation Context Verified:** Baseline security fixes documented in [dhr_post_remediation_security_verification.md](file:///E:/Health/dhr_post_remediation_security_verification.md) (2026-11-23), Video Consultation Phase 4, and recent multi-tab JWT isolation fixes were re-verified directly against current workspace source code.

---

## Classification Legend

Every module, endpoint, and defect in this report is classified using five strict statuses verified from actual source code, read-only database inspection, and read-only compiler checks:

- **WORKING**: Implemented end-to-end (frontend + backend + MySQL/Prisma + authorization) with no blocking defects observed in source inspection and static checks.
- **PARTIALLY WORKING**: Core database persistence and UI exist, **but** suffers from security gaps, missing ownership/consent checks, broken edge-case handlers, silently dropped fields, hardcoded fallbacks, or `localStorage` residue.
- **BROKEN**: Contains critical authentication/security backdoors, `403`/`404`/`401` functional failures, client-only mock stubs replacing real workflows, or silent wrong-tenant routing.
- **MISSING**: Expected production capability (e.g., real payment gateway + webhook/refunds, server-side LLM/AI diagnosis vs verified clinical records, structured blood test/ECG/Echo parsers, triggerable system backup, server-side hardware PIN verification, automated test suite) does not exist in the codebase.
- **REQUIRES VERIFICATION**: Live runtime behavior (external SMTP delivery, LiveKit media/screen-share loopback, YouTube Data API quota, FatSecret OAuth with configured credentials, and write-path end-to-end integration tests across test accounts) was not mutatively executed during Stage 1 read-only audit and requires live verification in Phase 8.

---

## 1. Executive Summary

MediCare / Digital Health Record (DHR) is an ambitious, feature-rich multi-portal healthcare platform built on **React 19 + Vite 5 + TypeScript** and **Node.js + Express 4 + Prisma 6 + MySQL + Socket.IO 4 + LiveKit**. Across the backend, **36 API route mounts** (`server/src/routes/index.ts`), **88 Prisma models / 18 enums** (`server/prisma/schema.prisma`, **89 MySQL tables** in `digital_health_record`), and **7 dedicated role portals** already rely heavily on real MySQL persistence rather than purely static mock stores. Notably, all `workflowStorage` hooks (`doctorWorkflowStorage.ts`, `nurseWorkflowStorage.ts`, `caregiverWorkflowStorage.ts`, `insuranceWorkflowStorage.ts`) now communicate with backend APIs instead of `localStorage`, recent remediation closed the `isViewOnly` Super Admin clinical bypass (`vital.routes.ts`, `reminder.routes.ts`), and recent frontend fixes eliminated the primary same-browser `Current: DOCTOR` conflict in `QRModal.tsx` and `HealthAccessCard.tsx`.

However, deep code inspection uncovered **high-severity security, multi-tenant isolation, clinical safety, integration, and payment defects** that make the platform unsafe for production until remediated:

1. **Critical Authentication Backdoors (`BROKEN`):**
   - `AuthService.login()` (`server/src/services/auth.service.ts:1145-1175`) and `AuthService.loginHospital()` (`782-799`) accept hardcoded fallback passwords (`Password@123`, `Admin@123`, `Doctor@123`, `Rohan@123`, `${firstName}@123`, `Hospital@123`, `Raju@123`, etc.) when bcrypt verification fails, silently overwriting `user.passwordHash` in MySQL, and never enforce `approvalStatus` at login.
   - Public `register()` checks OTP only to toggle `emailVerified` (`373-398`) without blocking unverified registrations and auto-approves all clinical/partner roles (`ApprovalStatus.APPROVED`).
2. **Critical Cross-Tenant & Cross-Patient Privacy Leaks (`BROKEN`):**
   - `/uploads/*` (`server/src/app.ts:48`, `auth.middleware.ts:167-199`) authenticates any valid JWT session without verifying file ownership or patient consent — exposing **cross-patient PHI downloads**; `RecordsView.tsx` also leaks JWTs in `?token=` URLs.
   - `GET /api/clinical/doctor-patients` (`clinical.service.ts:10-26`), `GET /api/medicines/*`, `GET/PATCH /api/medical-records/*`, `GET /api/prescriptions/*`, `GET /api/patients/:patientId/health-topics`, and `GET /api/diet/:patientId/meals` allow clinicians/staff to read or write arbitrary patient data without `PatientAccessRequest` consent.
   - `HealthShareService.getPatientAccessRequests` (`healthShare.service.ts:477-482`) falls back to `prisma.patient.findFirst({ orderBy: { updatedAt: 'desc' } })`, leaking another patient's access requests to non-patient callers; `approveAccessRequest` (`691-700`) omits `patientId` when expiring old sessions, killing a doctor's active approvals with *all other patients*.
   - `CaregiverService.toggleConsentStatus` (`caregiver.service.ts:573-591`) allows a caregiver with a `PENDING`/`REVOKED` link to **self-approve `ACTIVE` patient consent**, and `getTasks` (`171-194`) leaks all tasks globally to non-patient/non-caregiver roles.
   - `InsuranceService` (`insurance.service.ts:23-29, 62-66, 238-242, 565-569, 669-673`) includes `{ providerId: null }` for every `INSURANCE_PROVIDER`, allowing any insurer to read, modify, approve, and settle any unassigned patient policy/claim.
   - `ClinicalService.getNurseCareRequests` (`clinical.service.ts:435-450`) returns all hospitals'/patients' care requests to every nurse, while `saveCareRequestClinicalNotes` and `cancelCareRequest` (`nurseOps.controller.ts:278-306`) unconditionally throw `403 Forbidden` because they omit `req.user.role`.
   - `ProfileController` (`?userId=`), `GET /api/admin/audit-logs`, `GET /api/admin/clinical-overview`, `GET /api/dashboard/stats`, and `PUT /api/settings/legal/:slug` lack `isHospitalAdmin` scoping — letting Hospital Admins read global data or overwrite even the Original Root Super Admin profile.
3. **Payment Gateway & Pharmacy Checkout (`BROKEN` / `MISSING`):**
   - Zero payment SDKs (`razorpay`, `stripe`, etc.), zero signature verification, and zero webhooks exist anywhere (`package.json`, `server/package.json`, `server/.env`).
   - `POST /api/pharmacy-orders/:id/pay` unconditionally marks non-cash orders `PAID` on client request (`pharmacyOrder.service.ts:1397-1403`), checks duplicate payment outside `$transaction`, omits caregiver authorization, ignores `PharmacyInventory` pricing (falling back to `₹12.00`), has a `0%` vs `12%` GST mismatch with `pharmacy-ops/invoices`, and leaves `PaymentStatus.FAILED`/`REFUNDED` unimplemented.
4. **Mock AI, Clinical Mislabeling & Remaining Frontend `403`/State Bugs (`BROKEN` / `PARTIALLY WORKING`):**
   - No real LLM/AI backend or server-side OCR exists (`ai-conversations` only stores plain messages; AI assistant replies are keyword `if/else` stubs in `aiAssistantData.ts`, and prescription analysis uses client `tesseract.js` + deterministic JS dictionaries while labeling unverified OCR outputs as `"ABDM Verified"`, `"Physician Confirmed"`, `"RMP Validated"`, and `"0 Contraindications"`).
   - Five unguarded HealthShare callers (`ShareRecordModal.tsx`, `RecordsView.tsx`, `DashboardHeader.tsx`, `RemindersView.tsx`, `SecurityPrivacyView.tsx`) + `apiClient.ts` auth-screen fallthrough can still emit wrong-role HealthShare requests.
   - `DoctorAppointmentsScheduleView.tsx:412, 424-426` passes `apt.recordId` (`patientId`) instead of `appointmentId` to consultation handlers, breaking consultation launch from the doctor schedule.

---

## 2. Existing Project Architecture

| Layer | Verified Stack & Versions (`package.json`, `server/package.json`) | Verified Implementation Notes |
|---|---|---|
| **Frontend Build & UI** | `react ^19.2.8`, `react-dom ^19.2.8`, `vite ^5.4.11`, `@vitejs/plugin-react ^4.3.4`, `@tailwindcss/vite ^4.3.3`, `typescript ~6.0.2`, `lucide-react ^1.32.0`, `framer-motion ^13.1.0` | Single-page portal router implemented imperatively in [App.tsx](file:///E:/Health/src/App.tsx) (not `react-router-dom`). Vite dev server runs on `3000` (`vite.config.ts:9`), proxying `/api`, `/uploads`, `/socket.io` -> `http://localhost:5000`. |
| **Client Utilities** | `qrcode ^1.5.4`, `jsqr ^1.4.0`, `tesseract.js ^7.0.0`, `livekit-client ^2.24.1`, `socket.io-client ^4.8.3`, `oxlint ^1.75.0` | Client-side QR rendering/decoding, client-side prescription OCR, LiveKit WebRTC room client, and Socket.IO client. |
| **Backend Runtime** | `express ^4.21.2`, `tsx ^4.19.3`, `nodemon ^3.1.9`, `typescript ^5.7.3`, `cors ^2.8.5`, `zod ^4.5.4`, `multer ^2.4.0` | **Missing** `helmet` and **missing** `express-rate-limit`. Graceful shutdown & port retry in [server.ts](file:///E:/Health/server/server.ts). CORS + `/uploads` + error handling in [app.ts](file:///E:/Health/server/src/app.ts). |
| **Database & ORM** | `mysql`, `@prisma/client ^6.4.1`, `prisma ^6.4.1` | 88 Prisma models, 18 enums (`server/prisma/schema.prisma`), 89 tables in `digital_health_record`. |
| **Auth & Security** | `jsonwebtoken ^9.0.3`, `bcryptjs ^3.0.3` | Stateless JWT (`jti`) backed by stateful `UserSession` revocation table (`server/src/middleware/auth.middleware.ts`) + dynamic RBAC (`role.middleware.ts`). |
| **Realtime & Media** | `socket.io ^4.8.3`, `livekit-server-sdk ^2.20.0` | Socket.IO authenticated via `verifySessionToken` (`server/src/socket.ts`); LiveKit server tokens + HMAC TURN config (`livekit.service.ts`). |
| **Email & External APIs** | `nodemailer ^10.0.12`, `resend ^6.37.0`, direct `fetch` (YouTube, Google TTS/Suggest, FatSecret, Murf) | SMTP configured in `server/.env`. **No AI SDKs, no payment gateway SDKs, and no `YOUTUBE_API_KEY` / `FATSECRET_*` / `MURF_API_KEY` in `server/.env`.** |
| **Verification Tooling Baseline** | Frontend `tsc --noEmit -p tsconfig.app.json` = **PASS (`exit 0`)**; Server `./server/node_modules/.bin/tsc.cmd --noEmit -p server/tsconfig.json` = **PASS (`exit 0`)** | Root `npx tsc --noEmit -p server/tsconfig.json` fails under TS 6.0 (`error TS5107: moduleResolution=node10` deprecated); `npx oxlint` fails on missing Win32 native binding `@oxlint/binding-win32-x64-msvc`. **No automated test runner (`vitest`/`jest`/`supertest`/`playwright`) exists.** |

### Environment Variables Verified (`E:\Health\server\.env`)
Keys present (values omitted for security): `PORT`, `NODE_ENV`, `CLIENT_URL`, `DATABASE_URL`, `JWT_SECRET`, `JWT_EXPIRES_IN`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`.  
**Conspicuous Absences:** Zero payment keys (`RAZORPAY_*`, `STRIPE_*`, `CASHFREE_*`), zero LLM/AI keys (`GEMINI_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`), zero `YOUTUBE_API_KEY`, `FATSECRET_CLIENT_ID`/`FATSECRET_CLIENT_SECRET`, `MURF_API_KEY`.

---

## 3. Frontend Module Analysis

All frontend portals route through [App.tsx](file:///E:/Health/src/App.tsx) using portal URL prefixes (`/user/*`, `/doctor/*`, `/pharmacist/*`, `/nurse/*`, `/caregiver/*`, `/insurance/*`, `/hospital/*`, `/admin/*`).

| Portal / Module Group | Primary Entry & Component Directories | Persistence Architecture | Classification | Key Audit Notes |
|---|---|---|---|---|
| **Auth & Registration** | [AuthPage.tsx](file:///E:/Health/src/pages/AuthPage.tsx), [AdminLoginPage.tsx](file:///E:/Health/src/pages/AdminLoginPage.tsx), [HospitalAuthPage.tsx](file:///E:/Health/src/pages/HospitalAuthPage.tsx), `PatientRegistrationWizard.tsx`, `AuthModal.tsx` | Real `authApi` + legacy `AuthModal.tsx` mock | **PARTIALLY WORKING** | `AuthModal.tsx` is a 100% mocked `setTimeout` still mounted in `App.tsx:1452`. `AdminLoginPage` collects `securityKey` ignored by backend. `AuthPage` discards registration JWT and drops Caregiver scope fields. `PatientRegistrationWizard` is not wired to `RegisterPage.tsx` and allows skipping OTP check via step header clicks. |
| **API Client & Auth State** | [apiClient.ts](file:///E:/Health/src/services/apiClient.ts), [api.ts](file:///E:/Health/src/services/api.ts), [socketService.ts](file:///E:/Health/src/services/socketService.ts) | `sessionStorage` (`tab_auth_token`) + role-scoped `localStorage` tokens | **PARTIALLY WORKING** | Portal token isolation added, but `apiClient.ts:126-150` does not verify JWT role inside `patient_token`/`doctor_token`, auth routes fall through to `return true`, and `api.ts`/`socketService.ts` hardcode port checks for `3000`/`5173` (omitting `3001` auto-bump). |
| **Patient Portal** | [DashboardPage.tsx](file:///E:/Health/src/pages/DashboardPage.tsx), `dashboard/`, `profile/`, `records/`, `scan/`, `ai-assistant/`, `analytics/`, `checkup/`, `appointments/`, `reminders/`, `medicines/`, `family/`, `emergency/` | `dhrApis.ts`, `healthShareApi.ts`, `pharmacyOrderApi.ts`, `healthShortsApi.ts` + scattered `localStorage` & UI mocks | **PARTIALLY WORKING** | Core tables use MySQL, but `ProfileView` hardcodes BMI `23.8` / `'Normal Weight'` and `'Today, 10:42 AM'`; `DocumentPreviewModal` renders fake ABDM sheet instead of `fileUrl`; `ScanView` general mode is a fake `setInterval`; `CheckupView` uses `INITIAL_CATEGORIES`; `RescheduleModal` / `CreateGoalModal` / `CreateReminderModal` hardcode Aug 2026 dates; `aiAssistantData.ts` is hardcoded regex stub. |
| **Patient Video & Shorts** | `consultation/`, `HealthShortsView.tsx`, `MoreFeaturesView.tsx`, `DietPlanView.tsx`, `nutritionApi.ts` | `/api/video-consultations/*`, LiveKit, `/api/health-shorts/*`, `/api/diet/*` | **PARTIALLY WORKING** | Core LiveKit + Socket.IO consultation works; `ActiveConsultationRoom` has `MOCK_SHARED_DOCUMENTS`, UI-only `screenSharing`, `'Helen Persia'` fallback; `HealthShortsView` shows fake deterministic social counts (`getDeterministicSocialCount`); `nutritionApi.ts` is unused & lacks Bearer auth header. |
| **Doctor Portal** | [DoctorDashboardPage.tsx](file:///E:/Health/src/pages/DoctorDashboardPage.tsx), `doctor-dashboard/`, `src/utils/doctorWorkflowStorage.ts` | `/api/doctor/dashboard`, `/api/health-share`, `/api/clinical`, `/api/consultations`, `/api/prescriptions` | **PARTIALLY WORKING** | Prescriptions & notes persist via APIs (no `localStorage`), **but** `DoctorAppointmentsScheduleView.tsx:412,424-426` passes `apt.recordId` (`patientId`) instead of `apt.id` (`appointmentId`); `DoctorDashboardPage.tsx:51` defaults `scannedPatientId = '1'`; `useDoctorWorkflow` relies on unscoped `/api/clinical/doctor-patients`. |
| **Pharmacist & Patient Pharmacy** | [PharmacistDashboardPage.tsx](file:///E:/Health/src/pages/PharmacistDashboardPage.tsx), `pharmacist/`, `pharmacy/`, [pharmacyOrderApi.ts](file:///E:/Health/src/services/pharmacyOrderApi.ts) | `/api/pharmacy-orders`, `/api/pharmacy-ops`, `/api/pharmacies`, `/api/prescriptions` + `pharmacyData.ts` fallbacks | **PARTIALLY WORKING** | Checkout/billing/tracking hit MySQL, **but** payment UI is mock, `RefillModal` + `PharmacyView` fail Zod without `prescriptionId` and fall back to fake `RX-2026-XXXXX`, `PharmacistDashboardPage:203-212` reads wrong inventory keys (`quantity`/`status` -> shows `0 units`), bell badge lacks Socket.IO listener, and `DrugInteractionView` contains hardcoded `CLINICAL_DRUG_KB`. |
| **Nurse Portal** | [NurseDashboardPage.tsx](file:///E:/Health/src/pages/NurseDashboardPage.tsx), `nurse-dashboard/`, [nurseWorkflowStorage.ts](file:///E:/Health/src/utils/nurseWorkflowStorage.ts) | `/api/clinical/care-requests/nurse`, `/api/nurse-ops/*`, `/api/vitals` | **PARTIALLY WORKING** | Zero `localStorage`; **but** clinical notes & cancel fail with backend `403`, `NurseSettingsView` sends non-existent `extraJson`, `NurseOverviewView`/`NurseSidebar` hardcode `'Nurse Sarah Jenkins'`, `PatientCareView` fails to resync async form state, and `NurseHistoryView` reads `visit.address` instead of `visit.location`. |
| **Caregiver Portal** | [CaregiverDashboardPage.tsx](file:///E:/Health/src/pages/CaregiverDashboardPage.tsx), `caregiver-dashboard/`, [caregiverWorkflowStorage.ts](file:///E:/Health/src/utils/caregiverWorkflowStorage.ts) | `/api/caregiver/*`, `/api/vitals`, `/api/appointments`, `/api/medicines/dose-log` | **PARTIALLY WORKING** | Zero `localStorage` in `caregiverWorkflowStorage`; **but** `CaregiverPreferencesAlertsView` loses `extraJson`, `CaregiverAppointmentsView` shows `'Demo Data'` and undefined `dependentName`, `CaregiverAbhaRecordsView` reads missing `r.doctorName`/`r.category`, `CaregiverWardsView` falls back to `'Lakshmi Raj'`, and `src/mocks/caregiver*.ts` remain on disk. |
| **Insurance Portal & View** | [InsuranceDashboardPage.tsx](file:///E:/Health/src/pages/InsuranceDashboardPage.tsx), `insurance/`, `insurance-dashboard/`, [insuranceWorkflowStorage.ts](file:///E:/Health/src/utils/insuranceWorkflowStorage.ts) | `/api/insurance/*` + `AddPolicyModal` `localStorage` fallback | **PARTIALLY WORKING** | Zero `localStorage` in workflow storage, **but** `InsuranceView` hardcodes `Family Floater`/`2450`/`500000` and duplicates `currentClaim`; `NewClaimModal` pre-fills fake OTP `849201` with `otpVerified=true`; `PlanExplorerModal` selection is a no-op; `'Ragul Kumar'`/`'Vikas Verma'` defaults remain. |
| **Hospital & Admin Portals** | [HospitalDashboardPage.tsx](file:///E:/Health/src/pages/HospitalDashboardPage.tsx), [AdminDashboardPage.tsx](file:///E:/Health/src/pages/AdminDashboardPage.tsx), `admin-dashboard/` | `/api/admin/*`, `/api/settings/*`, `/api/admin/health/*`, `/api/insurance/*` | **PARTIALLY WORKING** | Real DB tables loaded, **but** `getUsers({ limit: 100 })` truncates >100 users across 6 views; `HospitalDashboardPage` shows global clinical overview & platform insurance; `AdminDashboardPage` omits `'health-videos'` from `SUPER_ADMIN_ONLY_VIEWS` and maps `'backup-recovery'` to `AdminSecurityAuditView`. |

---

## 4. Backend Module Analysis

`server/src/routes/index.ts` mounts **36 endpoints** (`/health`, `/auth`, `/profile`, `/admin`, `/admin/health`, `/medical-records`, `/prescriptions`, `/pharmacies`, `/pharmacy`, `/pharmacy-orders`, `/appointments`, `/vitals`, `/reminders`, `/medicines`, `/notifications`, `/dashboard`, `/clinical`, `/health-share`, `/insurance`, `/caregiver`, `/consultations`, `/video-consultations`, `/doctor/dashboard`, `/nutrition`, `/diet`, `/health-videos`, `/health-shorts`, `/health-topics`, `/patients/:patientId/health-topics`, `/settings`, `/upload`, `/patient-clinical`, `/pharmacy-ops`, `/nurse-ops`, `/patient-extended`).

### Architectural & Security Observations Across Backend Layers
- **Express Security Middleware (`server/src/app.ts`):**
  - `app.use(express.json())` and `express.urlencoded({ extended: true })` run without explicit `helmet` security headers or HTTP rate limiting (`express-rate-limit` is absent).
  - CORS check (`app.ts:32`) and Socket.IO CORS (`socket.ts:27-38`): `origin.includes('mccmrfip.in')` permits substring domain spoofing (`evil-mccmrfip.in`), and `socket.ts:37` erroneously calls `callback(null, true)` in the rejection `else` branch, allowing all origins on WebSockets.
  - Error handler (`server/src/middleware/errorHandler.ts`): Safely sanitizes Prisma `P2002` errors (`email`, `abhaId`) and omits stack traces outside `NODE_ENV === 'development'`.
- **Route / Controller / Service Architecture Inconsistencies:**
  - Notice `server/src/services/pharmacyOps.service.ts` does **not** exist; all inventory, invoice, supplier PO, Schedule H/H1/X audit, drug interaction, and order chat business logic lives inside `pharmacyOps.controller.ts`. Similarly `nutrition.controller.ts`, `diet.routes.ts`, `nurseOps.controller.ts`, `patientClinical.controller.ts`, `patientExtended.controller.ts`, and `patientHealthTopic.controller.ts` perform Prisma DB operations directly in controllers/routes without a service layer.
  - Several **duplicate / overlapping route paths** bypass middleware applied to the primary route: e.g. `settings.routes.ts` exposes `/api/settings/*` without `requirePermission(...)`, while `admin.routes.ts` enforces `requirePermission('Configure Security & Firewalls')`.
  - Multiple `GET` endpoints perform **mutating side-effect DB writes** (`PharmacyOrderService.hydrateOrder` at `250, 267`; `getPharmacyOrderBill` at `1282`).

---

## 5. Database and Prisma Analysis

Inspected `E:\Health\server\prisma\schema.prisma` (**88 models**, **18 enums**) and live MySQL database `digital_health_record` (**89 tables**).

### Live MySQL Table Census Highlights (Read-Only)
| Table Group | Tables & Observed Approximate Rows | Verification Finding |
|---|---|---|
| **Identity & Hospitals** | `users (13)`, `user_sessions (108)`, `otp_verifications (2)`, `password_reset_tokens (2)`, `hospitals (1: RMH-HOS)`, `audit_logs (1357)`, `system_settings (1)` | Active DB persistence; `admin@dhr-medicare.in`, `superadmin@dhr-medicare.in` (`isOriginalSuperAdmin=true`), `superadmin@dhr-medicare.com` (`isViewOnly=true`), `raju@gmail.com` (`ADMIN -> RMH-HOS`). |
| **Patient Clinical & Vitals** | `patients (3)`, `medical_records (26)`, `vitals (1)`, `appointments (6)`, `reminders (0)`, `medicines (32)`, `patient_medications (0)`, `dose_logs (0)`, `uploaded_files (0)` | `medical_records` & `appointments` populated; **`uploaded_files: 0`** and `server/uploads` currently empty on disk; `prescriptions: 0` in current DB snapshot despite 16 `pharmacy_orders` (`64` `pharmacy_order_items` — check relational integrity!). |
| **HealthShare & Video** | `health_share_tokens (53)`, `patient_access_requests (18)`, `doctors (3)`, `doctor_availabilities (5)`, `video_consultations (49)`, `consultation_messages (22)`, `consultation_shared_docs (0)` | Heavily exercised live tables (`53` QR tokens, `18` access requests, `49` video calls, `22` chat messages). |
| **Pharmacy & Payments** | `pharmacies (4? / live count via Prisma: 6)`, `pharmacists (1? / live users: 3)`, `pharmacy_inventory (7)`, `pharmacy_orders (16)`, `pharmacy_order_items (64)`, `pharmacy_payments (7)`, `pharmacy_invoices (0)`, `order_messages (1)` | Duplicate pharmacy rows exist from registration (`MedPlus Pharmacy` & `Medplus`, `Persia Pharmacy`, `Abinesh`). Payment rows exist with `7` local records and `0` gateway references. |
| **Nurse, Caregiver & Insurance** | `nurses (0 approx / user nancynurse exists)`, `care_requests (1)`, `clinical_alerts (1)`, `caregivers (0)`, `caregiver_tasks (0)`, `patient_caregiver_links (0)`, `insurance_providers (0)`, `insurance_policies (0)`, `insurance_claims (0)`, `insurance_tpa_settings (1)` | Models exist in Prisma, **but** low/zero runtime records due to missing/broken workflows and isolated tenant checks. |
| **Health Videos & Extended** | `healthvideo (111)`, `healthtopic (6)`, `healthvideotopic (19)`, `healthvideohistory (95)`, `patient_health_topics (80)`, `legal_documents (27)`, `sanitation_bookings (1)`, `ai_conversations (0)`, `ai_messages (0)` | Curated health video library (`111` videos) and legal docs (`27`) are actively seeded in MySQL. |

### Schema & Relational Mismatches Found
1. **`Nurse.hospitalId` never populated on public signup** (`auth.service.ts:504-519`), leaving `VitalService.checkAuthorization` hospital checks non-functional for nurses.
2. **`UserPreference` lacks `extraJson`** (`schema.prisma:1443-1460`), causing both `NurseSettingsView` and `CaregiverPreferencesAlertsView` settings updates (`PUT /api/profile/preferences`) to be silently dropped by `ProfileService.updateUserPreferences`.
3. **Pharmacy `id` vs `pharmacyId` dual-key inconsistency:** `Pharmacist.pharmacyId` sometimes holds `Pharmacy.id` (CUID) and elsewhere holds `Pharmacy.pharmacyId` (code `'PHARM-1'`), forcing complex dual lookups across `pharmacyOrder.service.ts` and `socket.ts:98-105`, and `auth.service.ts:523-533` creates duplicate `Pharmacy` rows by not matching existing names.
4. **Orphan/Inconsistent Order-vs-Prescription State:** MySQL `information_schema` showed `pharmacy_orders: 16` and `prescriptions: 0` (exact Prisma count should be audited without mutating during Phase 8 integrity verification), plus `Prescription.status` never transitions from `PHARMACY_ORDER_CREATED` to `COMPLETED`.

---

## 6. Registration and OTP Analysis

| Workflow | Status | Verified Behavior & Gaps |
|---|---|---|
| **3-Step Patient Registration (`AuthPage.tsx`, `PatientRegistrationWizard.tsx`)** | **PARTIALLY WORKING** | Persists `User`, `Patient` (`heightCm`, `weightKg`, `bloodGroup`, `gender`, `dateOfBirth`, `address`, `emergencyContactPhone`, `familyPhone`), `EmergencyContact`, `PatientAllergy`, and initial `Vital` atomically inside `prisma.$transaction` (`auth.service.ts:388-484`). **Does NOT create any `MedicalRecord`.** UI stepper in `PatientRegistrationWizard.tsx:474-504` lets users jump to Step 3 skipping `confirmPassword` and OTP verification. `auth.service.ts:419` parses `dateOfBirth` without `isNaN` validation and `L474` drops `weightKg = 0`. |
| **Email OTP (`sendEmailOtp` / `verifyEmailOtp`)** | **PARTIALLY WORKING** | Generates 6-digit OTP via `crypto.randomInt(100000, 999999)`, stores SHA-256 `codeHash` in `OtpVerification` with 5-minute TTL, clears prior unverified OTPs transactionally, and locks out after 5 wrong guesses (`429`). **Gaps:** `sendEmailOtp()` (`auth.service.ts:174-245`) has **no cooldown or rate limit** (unlike `requestPasswordReset`), and **`register()` (`L373-398`) NEVER requires a verified OTP** (only sets `emailVerified = Boolean(recentVerifiedOtp)`). |
| **Password Reset & Change** | **PARTIALLY WORKING** | `requestPasswordReset` enforces 60s cooldown + 15m TTL + revokes `UserSession`s on `confirmPasswordReset`. **Gaps:** `verifyResetCode` (`L1321-1356`) and `confirmPasswordReset` (`L1361-1414`) lack failed-attempt lockouts; `changePassword()` (`L1419-1457`) does not revoke active `UserSession`s. |
| **Role Registrations (`Doctor`, `Nurse`, `Pharmacist`, `Caregiver`, `Insurance`)** | **PARTIALLY WORKING** | All 6 public roles are blocked from `ADMIN`/`SUPER_ADMIN` escalation (`PUBLIC_REGISTER_ROLES`, `L331-344`) and protected against flag injection. **Gaps:** (1) All roles are immediately created with `approvalStatus: ApprovalStatus.APPROVED` (`L398, 499, 516, 566, 628`); (2) Caregiver registration drops `patientName` and `authorizationScope` (`AuthPage.tsx:1315-1363`, hardcoded `'View Only'` at `auth.service.ts:598`); (3) Pharmacist signup duplicates `Pharmacy` records when matching only `id`/`pharmacyId`; (4) Registration response returns JWT token (`token`), which `AuthPage.tsx:1367-1378` discards and forces manual redirect to `/login`. |
| **Hospital Registration (`POST /api/auth/hospital/register`)** | **PARTIALLY WORKING** | Creates `Hospital` with `status: 'UNDER_REVIEW'` + inactive `ADMIN` user inside `$transaction`. **Gaps:** Skips email OTP completely; allows 6-char `adminPassword`; creates orphaned `Hospital (adminUserId: null)` if password omitted/`<6`; silently binds existing `User` (even `PATIENT`/`DOCTOR`) as `adminUserId` without checking role/password. |

---

## 7. Authentication and Role Matrix

### Critical Auth Defects
1. **`AuthService.login()` Hardcoded Backdoor Passwords + Silent DB Overwrite (`server/src/services/auth.service.ts:1145-1175` — `BROKEN`)**:
   - When `comparePassword()` fails, accepts `'Password@123'` and `'Admin@123'` for **all roles**, role-specific strings (`'Superadmin@123'`, `'Hospital@123'`, `'Pharmacist@123'`, `'Rajmohan@123'`, `'Pharmacy@123'`, `'Doctor@123'`, `'Rohan@123'`, `'Nurse@123'`), and case-insensitive `${firstName}@123`, **and silently overwrites `user.passwordHash` in MySQL**.
2. **`AuthService.loginHospital()` Backdoor + Silent Hospital Hijack (`auth.service.ts:733-741, 782-799, 818-824` — `BROKEN`)**:
   - Accepts 7 hardcoded fallback passwords (`'Hospital@123'`, `'Admin@123'`, `'Raju@123'`, `'Password@123'`, `'Reach@123'`, `'HospitalAdmin@123'`, `'Superadmin@123'`) for `ADMIN`/`SUPER_ADMIN`, overwrites `passwordHash`, and silently reassigns `hospital.adminUserId = user.id` without verifying role ownership.
3. **`approvalStatus` Ignored at Login (`auth.service.ts:1134-1139` — `BROKEN`)**:
   - Checks `user.isActive` only; never verifies `user.approvalStatus === 'APPROVED'` or role profile `approvalStatus` (such as `Doctor.approvalStatus`).
4. **Domain Alias Swap (`auth.service.ts:1107-1126` — `PARTIALLY WORKING`)**:
   - Automatically retries `@dhr-medicare.com` <-> `@dhr-medicare.in` if exact email misses (must be explicitly documented or restricted).
5. **JWT & `UserSession` Validation (`auth.middleware.ts:21-103` — `WORKING`)**:
   - Enforces `jwt.verify`, mandatory `jti`, active non-revoked/unexpired `UserSession`, and `user.isActive` (with dev-only fallback secret `'local_dev_only_dhr_jwt_secret_do_not_use_in_prod'` safely gated against `NODE_ENV === 'production'` in `config/env.ts:19-31`).

### Backend Role & Permission Enforcement Matrix

| Role / Privilege | Intended Boundary | Actual Enforcement (`role.middleware.ts` & Controllers) | Classification |
|---|---|---|---|
| **Original Super Admin** (`isOriginalSuperAdmin=true`) | Full platform config, RBAC matrix, system reset/publish, hospital approvals, secondary admins | `requireOriginalSuperAdmin` protects `admin.routes.ts` root operations; `settings.controller.ts` checks inside controller. **`ProfileController` (`?userId=`) lets any `ADMIN` overwrite root Super Admin profile!** | **PARTIALLY WORKING** |
| **View-Only Super Admin** (`isViewOnly=true`) | Read-only system audit; zero mutations | Blocked on `requireRole` + `requireWritePermission` (including remediated `vital.routes.ts`, `reminder.routes.ts`, `patientHealthTopic.routes.ts`). **Bypassed on `PATCH /api/profile`, `PUT /api/profile/preferences`, `/api/admin/health/*`, `/api/clinical/*`, `/api/insurance/*` GETs aside.** | **PARTIALLY WORKING** |
| **Platform Admin vs Hospital Admin** (`ADMIN` + `isHospitalAdmin`) | Hospital Admin strictly isolated to `managedHospitalId` | `AdminService` user/hospital CRUD scopes `isHospitalAdmin`. **Leaks global data via `GET /api/admin/audit-logs`, `GET /api/admin/clinical-overview`, `GET /api/dashboard/stats`, `GET/PUT /api/profile/*?userId=`, `PUT /api/settings/legal/:slug`, `socket.ts` `admin:room`, and Hospital Caregiver/Insurance creation without `hospitalId`.** | **PARTIALLY WORKING / BROKEN** |
| **Dynamic RBAC Matrix (`requirePermission`)** | Granular role matrix across platform | Enforced on 14 `admin.routes.ts` endpoints (`Manage User Accounts`, `Manage Administrator Roles`, `Configure Security & Firewalls`, `View Audit & Activity Logs`). **Bypassed on duplicate `settings.routes.ts`; 7/11 permissions (`View Patient Records`, `Edit Medical Records`, `Create Prescription`, `Dispense Medicines`, `Record Patient Vitals`, `Approve Insurance Claims`, `Trigger System Backup`) are unattached; Backup has no implementation.** | **PARTIALLY WORKING** |
| **Patient / Doctor / Nurse / Caregiver / Pharmacist / Insurance** | Least-privilege patient consent & tenant scoping | Severe cross-patient/cross-tenant leaks across `uploads`, `clinical`, `medicalRecord`, `prescription`, `medicine`, `caregiver`, `insurance`, and `pharmacyOrder` (detailed below). | **BROKEN** |

---

## 8. Patient Workflow Analysis

| Feature | Backend Endpoints (`dhrApis.ts` -> Routes) | Status | Concrete Audit Findings |
|---|---|---|---|
| **Profile & Health Preferences** | `GET/PUT /api/profile/patient`, `GET/PUT /api/profile/preferences`, `patient-clinical/*` | **PARTIALLY WORKING** | DB persistence works for core fields, **but** `ProfileView.tsx` hardcodes `bmi={23.8}`, `'Normal Weight'`, `lastUpdated="Today, 10:42 AM"`, drops `bmi`/`heartRate`/`bp` props to `HealthOverviewGrid`, drops `dateOfBirth` on save; `EditProfileDrawer` fails to resync initial state after async fetch; `PatientIdentityCard` / `PersonalInfoCard` fall back to `'Samson L.'` / `'HR-2026-00124'`; `EmergencyInfoCard` hardcodes `'Active in Insurance Portal'`. |
| **File Upload & Attachment Viewing** | `POST /api/upload`, `GET /uploads/*` (`upload.controller.ts`, `auth.middleware.ts:167-199`) | **BROKEN (IDOR + 401)** | Multer prevents path traversal by renaming to random hex, **but**: (1) `authenticateUpload` checks session only -> **any authenticated user can download any patient's file**; (2) `fileFilter` trusts client `mimetype` header without magic-byte checks; (3) Size limits disagree (`50MB` config vs `'5MB'` error vs `'25MB'` UI); (4) `RecordsView` leaks JWT in `?token=`; (5) `RecentRecordsCard` & `ReportInsightsView` omit `?token=`, causing `401` on `<img>`/`<a>`/new-tab open. |
| **Medical Records & Timeline** | `GET/POST/PUT/DELETE /api/medical-records` (alias `/api/records`) | **PARTIALLY WORKING** | Persists in `medical_records`, **but** `DocumentPreviewModal.tsx:73-163` renders a simulated HTML clinical sheet with `"ABDM Verified"` instead of displaying `fileUrl`; `RecordsView` drops `doctor`, `recordDate`, and `metricsJson`; `validators.ts:134-159` & `medicalRecord.service.ts:88-102` omit `metricsJson` and `uploadedFileId`. |
| **Prescription Scan & OCR** | Client `tesseract.js` + `jsQR` (`ocrService.ts`, `PrescriptionScannerTab.tsx`), `ScanView.tsx` | **PARTIALLY WORKING / BROKEN** | Prescription scanner uses real client-side OCR (zero server OCR), **but**: (1) `ScanView.tsx:144-164` general scan is a fake `setInterval` doing **zero OCR** and drops `doctor`/`date`; (2) `handleSaveToRecordsOnly` (`477-578`) skips `uploadApi.uploadFile` (`fileUrl: undefined`) and calls `reminderApi` with invalid enum `type: 'FOLLOW_UP'` in silent `catch {}`; (3) `validators.ts:176-183` strips `scannedImageUrl`, `ocrRawText`, `clinicName`; (4) `PrescriptionService` binds patient-scanned Rx to `prisma.doctor.findFirst()`. |
| **Blood Test / ECG / Echo Parsers** | `ReportInsightsView.tsx`, `/api/patient-extended/report-insights` | **MISSING** | No backend or frontend parser extracts CBC, HbA1c, lipid panels, ECG waveforms, or Echo measurements from uploaded PDFs/images. |
| **AI Assistant & AI Document Analysis** | `/api/patient-extended/ai-conversations*`, `aiAssistantData.ts`, `prescriptionAnalysisEngine.ts` | **BROKEN / MISSING (CLINICAL SAFETY)** | **Zero LLM/AI integration** (DB only saves chat messages; responses use local keyword `if/else` stubs + hardcoded `Amlodipine 5mg` / `Metformin 500mg` / `Dr. Rajesh Kumar`). Client dictionary analysis in `PrescriptionClinicalAnalysisView.tsx` & `ClinicalPrescriptionPrintReport.tsx` mislabels unverified OCR data as `"ABDM Verified"`, `"Physician Confirmed"`, `"RMP Validated"`, `"0 Contraindications"`, and `"28 Years"` / `"Dr. Arjun Kumar"`. |
| **Medicines & Dose Logging** | `/api/medicines`, `/api/medicines/patient`, `/api/medicines/dose-log`, `adherence-trends` | **BROKEN** | `medicine.service.ts:150-199` generates synthetic `RX-MED-*` IDs for prescription meds which always fail `404` on `recordDoseLog` (`L258-268`); multi-dose-per-day logging ignores `doseTime` (`L278-284`); `createPatientMedication` lacks caregiver/ownership checks and falls back to `prisma.patient.findFirst()`. |
| **Appointments & Reminders** | `/api/appointments/*`, `/api/reminders/*`, `/api/notifications/*` | **PARTIALLY WORKING** | MySQL booking/cancel works, **but** `RescheduleModal` hardcodes `26-31 Aug 2026`; `CreateReminderModal` defaults `'2026-08-24'`; `RemindersView` drops `startDate`/`timingOffset` and `"Snooze Tomorrow"` leaves `startDate` unchanged while setting `PAUSED` (`'Upcoming'`); `DashboardHeader` aggregates `localStorage` notifications. |
| **Wellness Goals, Checkups, Family & SOS** | `/api/patient-clinical/*`, `/api/patient-extended/*` | **PARTIALLY WORKING** | Core tables use MySQL, **but** `CheckupView` loads hardcoded `INITIAL_CATEGORIES` & `'Last Check: 18 Aug 2026'`, `score` vs `completionScore` mismatch breaks `%`, `CreateGoalModal` mismatches category options & drops dates (`AnalyticsView`), `AddFamilyMemberModal` defaults `'Mother'` outside `'Parent'` `<select>` & shows prototype copy, and Emergency SOS is simulation-only dispatch. |

---

## 9. QR and Consent Workflow Analysis

### Investigation of `POST /api/health-share/generate-qr 403` and `GET /api/health-share/access-requests/patient 403 (Current: DOCTOR)`

**Exact Server Error Origin:** `server/src/middleware/role.middleware.ts:130-134` returns HTTP `403`:  
`Access denied: insufficient permissions. Required: [PATIENT, ADMIN, SUPER_ADMIN, CAREGIVER], Current: DOCTOR`.

**Verified Current State (Already Fixed vs Still Vulnerable):**
- **Already Fixed on Disk:** `src/services/apiClient.ts:43-186` enforces per-tab `sessionStorage` (`tab_auth_token`) + portal matching; `QRModal.tsx:37-45`, `HealthAccessCard.tsx:32-42, 71`, `NotificationPopover.tsx:108-121`, and `QRScannerView.tsx:687-692` now verify `parseJwtRole(token)` before calling patient HealthShare endpoints.
- **Remaining Frontend Gaps Causing 403 / Auth Leaks:**
  1. `ShareRecordModal.tsx:33, 58, 79` & `RecordsView.tsx:260-264` call `healthShareApi.generateQRToken(30)` **without any role check** and build `/share?token=...` URLs while `App.tsx` has **no `/share` route**.
  2. `DashboardHeader.tsx:60`, `RemindersView.tsx:164`, and `SecurityPrivacyView.tsx:26` call `healthShareApi.getPatientRequests()` unconditionally without role checks (`healthShareApi` catches errors silently, hiding `403`s from UI while polluting server/browser logs).
  3. `apiClient.ts:126-150` reads `localStorage.getItem('patient_token')`/`'doctor_token'` without checking decoded JWT role, and on `/login` / `/register` / `/forgot-password` routes `doesRoleMatchCurrentPortal` returns `true` (`:97`).

### Zero-PHI & Server Consent Architecture Audit (`server/src/services/healthShare.service.ts`)
- **Zero-PHI Token Design (`WORKING`):** `generateQRToken` (`L131-132`) generates opaque random token `MED-QR-XXXX-XXXX-XXXX` (48 bits hex, no PHI). `getPatient360Data` (`L949-1065`) checks active `APPROVED` session + `expiresAt > now` + granular `permissionScope` filtering.
- **Critical Server Bugs in `healthShare.service.ts` (`BROKEN`):**
  1. **`getPatientAccessRequests` Cross-Patient Leak (`L465-482`):** If caller lacks a `Patient` row, falls back to name-prefix match (`email.split('@')[0]`) and then `prisma.patient.findFirst({ orderBy: { updatedAt: 'desc' } })` — exposing another patient's access request history to `ADMIN`, `SUPER_ADMIN`, or `CAREGIVER` callers.
  2. **`approveAccessRequest` Cross-Patient Session Destruction (`L691-700`):** Expiring previous sessions filters `{ doctorId: accessRequest.doctorId, status: 'APPROVED', id: { not: requestId } }` **without `patientId: accessRequest.patientId`** — approving Patient B revokes that doctor's approved sessions with **every other patient**.
  3. **Stale Approval Idempotency (`L671-682`):** `if (accessRequest.status === 'APPROVED')` returns `{ status: 'APPROVED' }` even after `expiresAt <= now`.
  4. **`generateQRToken` (`L75-96`):** Route permits `ADMIN`/`SUPER_ADMIN`/`CAREGIVER`, but service ignores `options?.patientId` and fails `404` when caller has no own `Patient` profile.
- **Legacy Non-Zero-PHI Modals (`BROKEN`):** `DigitalHealthCardModal.tsx:26` encodes raw policy/member PHI in QR string; `EmergencyQRModal.tsx`, `ConsentModal.tsx` (hardcoded `Dr. Rajesh Kumar` + non-functional Revoke), and `ABHAModal.tsx` (hardcoded `14-9842-7712-8921`) still exist.

---

## 10. Doctor Workflow Analysis

| Area | Status | Evidence & Audit Findings |
|---|---|---|
| **Doctor Registration & Profile Approval** | **PARTIALLY WORKING / BROKEN** | `AuthPage.tsx:2911-3069` -> `auth.service.ts:388-502` persists `licenseNumber`, `speciality`, `department`, `qualification`, `hprAddress`, `hospital`, `experienceYears`, `teleConsultReady` cleanly. **However**, hardcodes `approvalStatus: ApprovalStatus.APPROVED` (`L398, 499`), and `login()` never checks `approvalStatus`. `admin.service.ts` has no dedicated Doctor approval workflow. |
| **Appointments, Schedule, Availability, Notes, Prescriptions** | **PARTIALLY WORKING** | `doctorWorkflowStorage.ts` persists notes (`recordApi.createMedicalRecord`) and Rx (`prescriptionApi.createPrescription`) to MySQL (zero `localStorage`); availability/schedule persist via `/api/profile/doctor/availability` & `/api/appointments/schedule`. **Critical Bug (`DoctorAppointmentsScheduleView.tsx:412, 424-426`):** passes `apt.recordId` (which is `patientId`, lines `89-90`) into `onViewConsultation`, `onStartConsultation`, and `onStartVideoConsultation` instead of `apt.id` (`appointmentId`), breaking consultation opening/starting from schedule. Also `DoctorDashboardPage.tsx:51` initializes `scannedPatientId = '1'`, and `DoctorProfileSettingsView.tsx:249` binds `<input value={getLocalizedName(...)} />`. Dead/legacy `ConsultationView.tsx` has an unpersisted follow-up date input and `'Dr. Rajesh'` mock. |
| **Doctor Patient-Data Authorization (`Consent Enforcement`)** | **BROKEN (CRITICAL)** | `GET /api/health-share/patient-360/:patientId` enforces active `PatientAccessRequest` consent + scopes. **However:** (1) `GET /api/clinical/doctor-patients` (`clinical.service.ts:10-26`) executes `prisma.patient.findMany({ take: 20 })` without consent/hospital/appointment filtering — leaking arbitrary patient PHI to every doctor; (2) `GET /api/vitals` checks active session but ignores `'Vitals'` scope; (3) `GET /api/medicines/*`, `GET/PATCH /api/medical-records/*`, `GET /api/prescriptions/*`, and `GET/POST /api/patients/:id/health-topics` allow any `DOCTOR` access without `PatientAccessRequest` verification. |
| **Video Consultation (Socket.IO + LiveKit)** | **WORKING (Core) / PARTIALLY WORKING (UI Features)** | **Preserved & Working:** `videoConsultation.routes.ts`, atomic DB transactions in `videoConsultation.controller.ts`, room-scoped LiveKit `AccessToken` + TURN in `livekit.service.ts`, and participant-verified Socket.IO `call:*` events in `socket.ts` + `consultation_messages` DB persistence. **Remaining Gaps:** `ActiveConsultationRoom.tsx` displays `MOCK_SHARED_DOCUMENTS` (`:28, 1007-1018`) instead of `GET/POST /api/video-consultations/:id/documents`, toggles `screenSharing` locally (`:894-900`) without LiveKit `setScreenShareEnabled`, falls back to `'Helen Persia'` (`:125-130`), and `ConsultationEndedScreen.tsx` doesn't persist feedback/rating; `PreCallScreen.handleRunTest` is a 1.5s mock delay (`REQUIRES VERIFICATION` for live multi-device camera/audio/LiveKit ICE negotiation). |

---

## 11. Hospital Management Analysis

- **What Works (`PARTIALLY WORKING`):** `HospitalAuthPage.tsx` -> `POST /api/auth/hospital/register` creates `Hospital` (`UNDER_REVIEW`); `AuthMiddleware` attaches `isHospitalAdmin` & `managedHospitalId` from `user.managedHospitals`; `AdminService` filters hospital admin user lists/edits (`getUsers`, `createUser`, `updateUser`, `deleteUser`) by `hospital` string match where populated.
- **Concrete Cross-Hospital Isolation & Persistence Failures (`BROKEN`):**
  1. `loginHospital()` (`auth.service.ts:733-824`) uses 7 hardcoded passwords, overwrites `passwordHash`, and rebinds `hospital.adminUserId` via email without verifying `ADMIN` role ownership.
  2. `HospitalDashboardPage.tsx:116, 443-462` displays platform-wide `GET /api/admin/clinical-overview` metrics; lines `200-203` assign unaffiliated users to `'medicare central hospital'` client-side; lines `520-526` show all platform insurance policies to hospital staff and omit `defaultHospital` on caregivers.
  3. `AdminService.createUser` (`L862-884`) omits hospital association for `CAREGIVER` and `INSURANCE_PROVIDER`, locking Hospital Admins out of managing users they just created (`checkUserHospitalAffiliation` mismatch). Also defaults passwords to `'Password@123'`.
  4. Hospital admins can read platform-wide `GET /api/admin/audit-logs`, `GET /api/dashboard/stats`, read/edit any platform user including Super Admin via `ProfileController ?userId=`, and overwrite global legal docs via `PUT /api/settings/legal/:slug`.
  5. **Hospital Staff/Departments Gap:** `Hospital` is linked to doctors/nurses mostly by plain-text `hospital` string rather than strict `hospitalId` FK consistency (`Nurse.hospitalId` unset at registration); department management relies on filtered user strings rather than dedicated validated `HospitalDepartment` assignments.

---

## 12. Admin and Super Admin Analysis

| Capability | Classification | Evidence & Audit Notes |
|---|---|---|
| **Original Super Admin Isolation** | **WORKING (with `ProfileController` Gap)** | `requireOriginalSuperAdmin` protects `/api/admin/super-admins`, `/rbac-matrix`, `/settings/publish`, `/settings/reset`. Flag injection via `register()`/`updateUser()` blocked (`dhr_post_remediation_security_verification.md` + current source verified). **Critical exception:** `PUT /api/profile/admin?userId=<rootId>` lacks `isOriginalSuperAdmin`/`isHospitalAdmin` checks! |
| **View-Only Super Admin Enforcement** | **PARTIALLY WORKING** | `superadmin@dhr-medicare.com` (`isViewOnly: true`) is blocked by `requireRole`, `requireWritePermission`, `vital.routes.ts`, `reminder.routes.ts`, and `patientHealthTopic.routes.ts`. **Gaps:** `PATCH /api/profile`, `PUT /api/profile/preferences`, and `adminHealthVideo.routes.ts` (`/api/admin/health/*`) omit `requireWritePermission`! |
| **Dynamic RBAC Matrix (`SystemSettings.rbacMatrixJson`)** | **PARTIALLY WORKING** | Active with 10s cache + invalidation on 14 `admin.routes.ts` endpoints. **Gaps:** Bypassed on duplicate `settings.routes.ts` endpoints; 7 of 11 declared permissions are not wired to domain APIs; `'Trigger System Backup'` (`backup-recovery`) has zero backend route (`MISSING`). |
| **Hospital CRUD & Approvals** | **PARTIALLY WORKING / BROKEN** | Super Admin can approve/suspend hospitals (`admin.service.ts:1777-1795`), updating linked Hospital Admin `approvalStatus`. **Bugs:** `createHospital` (`L1629-1663`) silently overwrites duplicate hospitals instead of `409 Conflict`; `updateHospital` (`L1832-1877`) creates a new `ACTIVE` hospital on unknown `id` instead of `404`; `createHospital`, `updateHospital`, and `deleteHospital` omit `AuditService.log()`. |
| **Admin Dashboard UI Gaps** | **PARTIALLY WORKING** | `AdminDashboardPage.tsx:126-131` omits `'health-videos'` from `SUPER_ADMIN_ONLY_VIEWS` (UI lets standard Admins open Health Videos tab though backend returns 403); `getUsers({ limit: 100 })` silently truncates >100 users across 6 admin views; `AdminProfileSettingsView.tsx` calls `adminApi.resetPassword` (view-only blocks own password change) instead of `authApi.changePassword` and hardcodes `"Level 5 (Root System)"` & `"ABDM Milestone 3 Verified"`. |

---

## 13. Nurse and Caregiver Analysis

### A. Nurse Module (`PARTIALLY WORKING` / `BROKEN`)
- **Registration & Persistence:** `auth.service.ts:504-519` saves `Nurse` (`licenseNumber`, `department`, `hospital`), but leaves `Nurse.hospitalId` null. `nurseWorkflowStorage.ts` uses zero `localStorage`.
- **Broken Endpoints (`403`):** `nurseOps.controller.ts:278-282` (`saveCareRequestClinicalNotes`) & `L302-306` (`cancelCareRequest`) omit `req.user!.role` when calling `ClinicalService.updateCareRequest()`, always returning `403` for nurses.
- **Cross-Tenant Leaks:** `getNurseCareRequests` (`clinical.service.ts:435-450`) returns all patients'/hospitals' care requests (`findMany()` with no `where`); `VitalService.checkAuthorization` (`vital.service.ts:33-47`) allows any nurse access if the patient has any unassigned `'Pending'` `CareRequest`; `getClinicalAlerts` (`nurseOps.controller.ts:175-198`) leaks unassigned/`nurseId: null` alerts globally and skips ownership verification on alert updates; `createClinicalAlert` (`nurseOps.routes.ts:35`) lets any `NURSE`/`DOCTOR`/`CAREGIVER` create alerts for arbitrary patients.
- **Broken Settings & Mocks:** `NurseSettingsView` sends `extraJson` to `UserPreference` (silently discarded); `NurseOverviewView` & `NurseSidebar` fall back to `'Nurse Sarah Jenkins'` / `'KNC Reg: RN-88421'`; `PatientCareView` fails to reset hardcoded form defaults (`'120/80'`, OTP `'5928'`) after async fetch; `NurseHistoryView` reads `visit.address` instead of `visit.location`; `addNotification` is a no-op stub.

### B. Caregiver Module (`PARTIALLY WORKING` / `BROKEN SECURITY`)
- **Registration & Persistence:** `auth.service.ts:574-615` creates `Caregiver` and `PENDING` `PatientCaregiverLink` when ABHA matches, **but** drops `patientName` and `authorizationScope`. `caregiverWorkflowStorage.ts` uses zero `localStorage`.
- **Critical Consent Bypass & RBAC Leaks:**
  1. `CaregiverService.toggleConsentStatus` (`caregiver.service.ts:573-591`) allows any caregiver with an existing `PENDING` or `REVOKED` `PatientCaregiverLink` to call `PATCH /api/caregiver/consent/status` (`{ status: 'Active' }`) and **self-approve their own patient record access**!
  2. `caregiver.routes.ts:24-43` has **no `requireRole` middleware** on any route; calling `GET /api/caregiver/tasks` as `DOCTOR`/`NURSE`/`PHARMACIST`/`INSURANCE` returns **all tasks and patient records across the DB** (`whereClause = {}`).
  3. `CaregiverService.addCareCircleMember` (`L450-520`) creates `ACTIVE` links without target role verification or patient consent; `consentScopesJson` & `consentExpiresAt` (`schema.prisma:2095-2097`) are never enforced anywhere.
- **UI/Persistence Bugs:** `CaregiverPreferencesAlertsView` (`extraJson`) & `CaregiverProfileView` (`emergencyContactAltPhone`) send fields ignored by `ProfileService`; notification filtering (`n.dependentId === activeWard.id`) drops alerts across wards; `CaregiverAppointmentsView` shows `'Demo Data'` and breaks on undefined `dependentName`; `addAppointment` falls back to `allDocsRes.data[0].id` (arbitrary doctor); `CaregiverAbhaRecordsView` maps wrong record fields (`r.doctorName`/`r.category`); `src/mocks/caregiverAbhaRecordsMock.ts` & `caregiverAppointmentsMock.ts` remain unused in repo.

### C. Insurance Isolation Summary (`PARTIALLY WORKING` / `BROKEN`)
- **Provider Cross-Tenant Leak (`insurance.service.ts:23-29, 62-66, 238-242, 565-569, 669-673`):** Queries include `{ providerId: null }`, allowing **every insurer** to read, edit, delete, pre-authorize, approve, and settle all patient-created unassigned policies/claims! Socket.IO `emitInsuranceClaimEvent` also broadcasts globally to `'insurance:room'` and `'admin:room'`.
- **Coverage & Caregiver Bugs:** `updateClaimStatus` (`L474-493`) neither clamps `remainingCoverage` against negative overflow nor restores coverage if an `Approved` claim flips to `Rejected`; `submitPatientClaim` (`insuranceWorkflowStorage.ts:270-280`) omits `patientId`, failing `400` for caregivers; `InsuranceView` hardcodes `Family Floater`/`2450`/`500000`; `NewClaimModal` hardcodes fake OTP `'849201'` & `'otpVerified=true'`; `AddPolicyModal` retains `localStorage` fallback.

---

## 14. Pharmacist and Payment Analysis (Deep-Dive)

### End-to-End Flow Trace & Defect Inventory
1. **Prescription Transfer -> Order Creation (`PARTIALLY WORKING` / `BROKEN`):**
   - `PrescriptionScannerTab.tsx` -> `createPatientPharmacyOrder` (`pharmacyOrderApi.ts:325-418`) fires 3 sequential non-atomic calls (`POST /prescriptions` -> `PATCH /prescriptions/:id/confirm` -> `POST /pharmacy-orders`). Patient-created prescriptions bind `doctorId` to `prisma.doctor.findFirst()` (`prescription.service.ts:98-111`), and `PharmacyService.validatePharmacyEligibility` (`pharmacy.service.ts:197-219`) silently falls back to `prisma.pharmacy.findFirst()` if the chosen pharmacy is missing.
   - `RefillModal.handlePlaceOrder` (`L117, 147`) + `PharmacyView.handleCreateOrder` (`L278`) submits duplicate `createPharmacyOrder` without `prescriptionId` (fails Zod) and silently fakes an `RX-2026-XXXXX` order on error with hardcoded Chennai address.
2. **Pharmacist Fulfillment & Inventory (`PARTIALLY WORKING`):**
   - `accept` / `decline` / `updatePharmacyOrderStatus` use `$transaction` + state machine (`PENDING -> ACCEPTED -> PREPARING -> READY -> OUT_FOR_DELIVERY/PICKUP -> DISPENSED/DELIVERED -> COMPLETED`) and emit `pharmacy:order-status-updated`.
   - **Gaps:** `accept`/`decline` fail to create `Notification` rows in MySQL; `PharmacistDashboardPage.tsx:203-212` reads `m.quantity`/`m.status` instead of `stockQuantity` (always displays `0 units`); pharmacist bell badge doesn't subscribe to Socket.IO notifications; `verifyPharmacistAuthority` auto-binds null pharmacists to the first DB pharmacy and matches pharmacies by name; `Prescription.status` never advances to `COMPLETED`.
3. **Why the Current Payment Process Is NOT Professional (`BROKEN` / `MISSING`):**
   - **Zero Gateway Integration:** Zero PSP SDKs (`razorpay`, `stripe`, `cashfree`, etc.) in `package.json` / `server/package.json` / `server/.env`; zero signature verification or webhook endpoints in `server/src/`.
   - **Frontend Self-Certification by Proxy:** `OrderTrackingModal.tsx:441-469` sends `{ paymentMethod: 'ONLINE_UPI' | 'CARD' | 'NET_BANKING' }`, and `PharmacyOrderService.processPharmacyOrderPayment` (`pharmacyOrder.service.ts:1328-1494`) immediately sets `paymentStatus = 'PAID'` (`L1397-1403`) with a fabricated `TXN-UPI-...` reference and trusts any unvalidated client `transactionRef`.
   - **No Idempotency / Race Condition:** `order.paymentStatus === 'PAID'` (`L1363`, `L1529`) is checked *before* `prisma.$transaction([...])`, enabling duplicate `PharmacyPayment` rows under concurrent requests (`Promise.all` / double-click / retry) without an `Idempotency-Key` or atomic conditional update.
   - **Failed & Refund Flows Missing:** `PaymentStatus.FAILED` & `PaymentStatus.REFUNDED` exist in `schema.prisma:122-127` with zero backend endpoints or UI. Cancelling a `PAID` order (`L1163`) leaves `paymentStatus = 'PAID'` with no refund record.
   - **Pricing & Tax Integrity Failures:** Order pricing ignores per-pharmacy `PharmacyInventory.unitPrice`/`gstRate` (matching global `prisma.medicine` or falling back to hardcoded **`₹12.00`**, and `RefillModal` hardcodes `₹8 + ₹50`), while `GET /bill` & checkout compute **0% tax** even as `POST /pharmacy-ops/invoices/:orderId` applies **12% GST + delivery fee** (`pharmacyOps.controller.ts:248-252`). Also `GET` endpoints mutate `PharmacyOrder.totalAmount`, `POST /:id/pay`/`PATCH /:id/cancel`/`GET /:id/bill` lack `CAREGIVER` consent validation, and `GET /:id/bill` lacks `PHARMACIST` tenant checks.

### Recommended Professional Payment Architecture (Preserving Existing Pharmacy Module)
Keep all existing pharmacy orders, inventory, Schedule H/H1/X audit, invoicing, cash-at-pharmacy workflow, and Socket.IO room broadcasts intact, while replacing direct self-certification with a **4-state server-verified payment gateway lifecycle**:
1. **Checkout Pricing Lock (`Server-Authoritative`):** Compute subtotal, per-item `PharmacyInventory.unitPrice`, applicable GST (`gstRate`), and delivery fee atomically in `$transaction` when creating/updating the order (`taxAmount`, `deliveryFee`, `totalAmount`), reusing that locked breakdown across checkout, `PharmacyInvoice`, and gateway initiation (zero `GET`-mutation side effects).
2. **Gateway Payment Initiation (`POST /api/pharmacy-orders/:id/payment/initiate`):** Verify ownership (`PATIENT` or `CAREGIVER` with active consent) and payable order state (`ACCEPTED`..`READY`, `paymentStatus != 'PAID'`), require `Idempotency-Key`, create a gateway Order/PaymentIntent (e.g. Razorpay/Stripe SDK in sandbox/live mode via `server/.env`) for exact DB `totalAmount` in paise/smallest unit, and insert `PharmacyPayment` with `status: 'PENDING'`, `gatewayOrderId`, `idempotencyKey`. *(Preserve `CASH_AT_PHARMACY` as explicit `CASH_PENDING` confirmed only by assigned `PHARMACIST` via `/confirm-cash` inside atomic conditional `$transaction`.)*
3. **Cryptographic Verification (`POST /api/pharmacy-orders/:id/payment/verify` & Idempotent Webhook `POST /api/payments/webhook`):** Verify HMAC-SHA256 / provider webhook signature server-side (`rawBody`), verify captured amount & currency match DB, and atomically transition `PharmacyPayment` (`PENDING -> PAID`) + `PharmacyOrder` (`paymentStatus: 'PAID'`) using conditional `updateMany` inside `$transaction` before emitting Socket.IO updates. Record genuine failures as `PaymentStatus.FAILED` with retry support.
4. **Transaction-Safe Cancellation & Refunds (`POST /api/pharmacy-orders/:id/refund`):** When a `PAID` order is declined or cancelled prior to dispensing, initiate gateway refund (`refundedAt`, `refundRef`, `PaymentStatus.REFUNDED`) inside `$transaction` and restore stock if already reserved.

---

## 15. API Integration Analysis

Cross-checking frontend callers against backend routes (`routes/index.ts`) surfaced concrete integration mismatches:

| Type | Location | Exact Mismatch / Defect |
|---|---|---|
| **Wrong Parameter Passed** | `DoctorAppointmentsScheduleView.tsx:412, 424-426` | Passes `apt.recordId` (`patientId`) to `onViewConsultation`, `onStartConsultation`, `onStartVideoConsultation` instead of `apt.id` (`appointmentId`). |
| **Role-Mismatched Calls (`403`)** | `ShareRecordModal.tsx`, `RecordsView.tsx`, `DashboardHeader.tsx`, `RemindersView.tsx`, `SecurityPrivacyView.tsx` | Call `/health-share/generate-qr` or `/health-share/access-requests/patient` without `parseJwtRole` check, causing `403 Current: DOCTOR` (or non-patient errors). |
| **Unhandled Frontend Route** | `ShareRecordModal.tsx:37`, `RecordsView.tsx:264` | Generates `${origin}/share?token=...&recordId=...`, while `App.tsx` has **no `/share` route handler**. |
| **Unconditional Controller `403`** | `nurseOps.controller.ts:278-282, 302-306` | `saveCareRequestClinicalNotes` and `cancelCareRequest` omit `req.user!.role` to `ClinicalService.updateCareRequest()`, always returning `403`. |
| **Unauthenticated / Dead Client** | `src/services/nutritionApi.ts:3, 17` | Calls `fetch('/api/nutrition/...')` with **zero UI callers** and **no Bearer token**, guaranteed `401` against `authenticate` middleware (`FATSECRET_*` also missing in `.env`). |
| **Double / Schema-Invalid Request** | `RefillModal.tsx:117, 147` + `PharmacyView.tsx:278` | Duplicate `createPharmacyOrder` omits required `prescriptionId` (`createPharmacyOrderSchema`), falling back to fake `RX-2026-XXXXX`. |
| **Payload / Field Stripping** | `NurseSettingsView.tsx`, `CaregiverPreferencesAlertsView.tsx` vs `ProfileService.updateUserPreferences`; `PrescriptionScannerTab.tsx` vs `validators.ts`; `ProfileView.tsx` vs `EditProfileDrawer`; `RemindersView.tsx` (`startDate`/`timingOffset`); `AnalyticsView.tsx` (`startDate`/`endDate`) | Frontend sends `extraJson`, `emergencyContactAltPhone`, `scannedImageUrl`, `metricsJson`, `uploadedFileId`, or drops `dateOfBirth`/`startDate`/`endDate`; backend Zod or Prisma silently strips/ignores them. |
| **Wrong Field Mapping** | `PharmacistDashboardPage.tsx:203-212`; `NurseHistoryView.tsx:50`; `CaregiverAbhaRecordsView.tsx:110`; `CheckupView.tsx:101,167` vs `CheckupSummaryModal:76`; `CaregiverBookingView.tsx:217` | UI reads `quantity`/`status` (vs `stockQuantity`), `visit.address` (vs `location`), `r.doctorName` (vs `doctorId`), `score` vs `completionScore`; caregiver booking creates nurse `CareRequest`. |
| **Silent Truncation & Missing Live Sync** | 6 Admin/Hospital Views (`limit: 100`); `PharmacistDashboardPage.tsx:58-63`; `active`/`adherence` Socket.IO missing | Admin tables omit users >100; Pharmacist bell doesn't subscribe to `socketService.subscribeToNotifications`; `DocumentPreviewModal` ignores `fileUrl`. |
| **Port-3001 Fallback Edge Case** | `src/services/api.ts:6`, `src/services/socketService.ts:49` | Only maps ports `'3000'` and `'5173'` -> `:5000`; Vite auto-bumped `:3001` relies on Vite proxy rather than explicit `:5000` origin if needed. |

---

## 16. Security Assessment

| Vulnerability Category | Severity | Verified Affected Locations |
|---|---|---|
| **Hardcoded Backdoor Passwords + DB Overwrite** | **CRITICAL** | `server/src/services/auth.service.ts:1145-1175` (`login`), `782-799` (`loginHospital`). |
| **Unscoped PHI File Download (`/uploads/*` IDOR) & URL JWT Leak** | **CRITICAL** | `server/src/app.ts:48`, `auth.middleware.ts:167-199`, `RecordsView.tsx:151-154`. |
| **Caregiver Self-Approval of `ACTIVE` Consent + Unscoped `getTasks`** | **CRITICAL** | `caregiver.service.ts:573-591, 171-194`, `caregiver.routes.ts:24-43`. |
| **Unconsented Patient PHI Access (`doctor-patients`, `records`, `prescriptions`, `medicines`, `diet`, `health-topics`)** | **CRITICAL** | `clinical.service.ts:10-26`, `medicalRecord.service.ts:158-344`, `prescription.service.ts:226-373`, `medicine.service.ts:40-65,210-224,436-459`, `patientHealthTopic.controller.ts:19-62`, `diet.routes.ts:33-39`, `video.controller.ts:29-31`. |
| **HealthShare `getPatientAccessRequests` Cross-Patient Leak & Multi-Patient Revoke Bug** | **CRITICAL** | `healthShare.service.ts:465-482, 691-700, 671-682`. |
| **Self-Certifying Unverified Payment & Missing Idempotency / Caregiver AuthZ** | **CRITICAL** | `pharmacyOrder.service.ts:1154, 1233, 1328-1494, 1529`. |
| **Hospital Admin Profile Overwrite (`?userId=`), Global Audit Logs & Clinical Overview Leaks** | **CRITICAL** | `profile.controller.ts:13-23, 289-306`, `profile.service.ts:820-858`, `admin.service.ts:1317-1441`, `admin.controller.ts:376-438`, `dashboard.service.ts:285-345`, `settings.controller.ts:1407-1426`. |
| **Insurance Cross-Tenant Leak (`providerId: null`) & Socket Broadcast** | **HIGH** | `insurance.service.ts:23-29, 62-66, 238-242, 565-569, 669-673`, `socket.ts:389-396`. |
| **Nurse Cross-Hospital Care Request & Vital Bypass** | **HIGH** | `clinical.service.ts:435-450`, `vital.service.ts:33-47`, `nurseOps.controller.ts:175-269`, `nurseOps.routes.ts:35`. |
| **OTP Registration Bypass, Login `approvalStatus` Bypass, Reset Code Brute-Force** | **HIGH** | `auth.service.ts:174-245, 373-398, 913-1028, 1134-1139, 1321-1457`. |
| **Socket.IO Unconditional CORS Allow (`callback(null, true)`) + Express CORS Substring Match + No `helmet`/Rate-Limit** | **MEDIUM-HIGH** | `server/src/socket.ts:27-38`, `server/src/app.ts:24-41`, `upload.controller.ts` (MIME spoofing without magic bytes). |
| **View-Only Super Admin Gaps (`/profile`, `/profile/preferences`, `/admin/health/*`)** | **MEDIUM** | `profile.routes.ts`, `adminHealthVideo.routes.ts`. |

---

## 17. Hardcoded / Mock Data Findings (Database-First Remediation Map)

Per Section 10 ("Database-First Architecture"), every hardcoded/mock/`localStorage` item verified in the codebase is mapped below:

| # | File Path | Current Implementation | Expected Backend Implementation | DB Tables Involved | Required API | Risks |
|---|---|---|---|---|---|---|
| 1 | [AuthModal.tsx](file:///E:/Health/src/components/modals/AuthModal.tsx) (`L11-122`) | 100% mocked `setTimeout` login/register still mounted in `App.tsx:1452` | Wire to `authApi.login/register` or remove unused legacy modal | `users`, `user_sessions` | `POST /api/auth/login` | Users hitting modal experience fake auth |
| 2 | [AdminLoginPage.tsx](file:///E:/Health/src/pages/AdminLoginPage.tsx) (`L47,79,307-318`) | Collects mandatory `securityKey` ignored by backend | Validate hashed `adminSecurityKey` / TOTP in backend or remove misleading input | `users` / `system_settings` | `POST /api/auth/login` | False sense of hardware 2FA security |
| 3 | [auth.service.ts](file:///E:/Health/server/src/services/auth.service.ts) (`L782-799, 1145-1175`) | Hardcoded password bypasses + DB hash overwrite | Strictly require bcrypt hash match + `seed:passwords` CLI only in dev | `users` | `POST /api/auth/login` | Total authentication bypass across all roles |
| 4 | [aiAssistantData.ts](file:///E:/Health/src/components/ai-assistant/aiAssistantData.ts) (`L146-286`), [AIChatArea.tsx](file:///E:/Health/src/components/ai-assistant/AIChatArea.tsx) (`L381`), [DoctorVisitPrepModal.tsx](file:///E:/Health/src/components/ai-assistant/DoctorVisitPrepModal.tsx) (`L44-45`) | Keyword `if/else` stub returning hardcoded `Amlodipine`, `Metformin`, `Dr. Rajesh Kumar`, `alert(...)` | Server-side AI service querying actual patient MySQL records/meds/doctors (`GEMINI_API_KEY`/`OPENAI_API_KEY`) with clinical disclaimers | `ai_conversations`, `ai_messages`, `patients`, `patient_medications`, `appointments`, `medical_records` | `POST /api/patient-extended/ai-conversations/:id/messages` (server-generated reply) | Unsafe fabricated medical guidance |
| 5 | [ScanView.tsx](file:///E:/Health/src/components/scan/ScanView.tsx) (`L144-164`) | Fake `setInterval` OCR progress bar | Upload file via `/api/upload`, run server-side/verified OCR + save `MedicalRecord` with `uploadedFileId` & `metricsJson` | `uploaded_files`, `medical_records` | `POST /api/upload`, `POST /api/medical-records`, `POST /api/ocr/extract` (new) | Scans save without extracting actual document text/metrics |
| 6 | [PrescriptionClinicalAnalysisView.tsx](file:///E:/Health/src/components/scan/PrescriptionClinicalAnalysisView.tsx) (`L167-255`), [ClinicalPrescriptionPrintReport.tsx](file:///E:/Health/src/components/scan/ClinicalPrescriptionPrintReport.tsx) (`L44-49,331-334`) | Labels local regex/dictionary OCR as `"ABDM Verified"`, `"Physician Confirmed"`, `"0 Contraindications"`, `"RMP Validated"`, fallback `"Dr. Arjun Kumar"`/`"28 Years"` | Strictly mark unverified uploads `"AI-Assisted Draft (Unverified)"` until verified by licensed `DOCTOR` (`Prescription.status = CONFIRMED/VERIFIED`) using patient's real DB demographics | `prescriptions`, `patients`, `doctors`, `patient_allergies` | `PATCH /api/prescriptions/:id/review` | Severe medico-legal misrepresentation |
| 7 | [DocumentPreviewModal.tsx](file:///E:/Health/src/components/records/DocumentPreviewModal.tsx) (`L73-163`) | Simulated HTML clinical sheet + `"ABDM Verified"` replacing actual file | Fetch authorized file via `/uploads/*` signed/session stream or render actual PDF/image with verified record metadata | `medical_records`, `uploaded_files` | `GET /api/medical-records/:id/file` (new scoped stream) | Patient cannot view actual uploaded scans |
| 8 | [ProfileView.tsx](file:///E:/Health/src/components/profile/ProfileView.tsx) (`L67-78,239,290`), `BMIVisualizerCard`, `PatientIdentityCard`, `PersonalInfoCard`, `EmergencyInfoCard` | Hardcoded BMI `23.8`, `'Today, 10:42 AM'`, `'Samson L.'`, `'HR-2026-00124'`, `localStorage` user fallbacks | Compute BMI dynamically from `patient.weightKg`/`heightCm`, bind latest `Vital.recordedAt`, and read solely from `/api/profile/patient` | `patients`, `vitals`, `insurance_policies` | `GET /api/profile/patient`, `GET /api/vitals` | Patient sees wrong weight/BMI/identity |
| 9 | `RescheduleModal.tsx` (`L20,26-34`), `BookingModal.tsx` (`MOCK_SPECIALITIES`), `UpcomingAppointmentCard.tsx` (`L102`) | Hardcoded `'26-31 Aug 2026'` dates, static doctor counts, static Unsplash avatar | Query real doctor schedules via `/api/appointments/doctors/:id/slots` & DB specialty counts | `doctors`, `doctor_availabilities`, `appointments` | `GET /api/appointments/doctors`, `/slots` | Scheduling in wrong year/broken counts |
| 10 | `CreateReminderModal.tsx` (`L27,58`), `CheckupView.tsx` (`L61,270`), `CreateGoalModal.tsx` (`L20-21`) | Hardcoded `Aug 2026` dates, `INITIAL_CATEGORIES`, `'Last Check: 18 Aug 2026'` | Load only live DB records with current date defaults & empty states | `reminders`, `health_checkups`, `health_goals` | `GET/POST /api/reminders`, `/api/patient-clinical/checkups`, `/goals` | Fake checkups & expired 2026 reminders shown |
| 11 | `DigitalHealthCardModal.tsx:26`, `EmergencyQRModal.tsx`, `ConsentModal.tsx`, `ABHAModal.tsx`, `App.tsx:815-819` | Raw PHI in QR string, hardcoded `'Dr. Rajesh Kumar'`, `'14-9842-7712-8921'`, synthetic ABHA/`+91 98765 11223` | Replace with opaque token from `POST /api/health-share/generate-qr` & live `Consent` / `EmergencyContact` APIs | `health_share_tokens`, `patient_access_requests`, `emergency_contacts`, `patients` | `/api/health-share/*`, `/api/patient-clinical/emergency-contacts` | PHI leakage in QR & non-functional revoke button |
| 12 | `ActiveConsultationRoom.tsx` (`L28,125,894-900,1007-1018`), `ConsultationEndedScreen.tsx:34-37`, `DoctorVideoConsultationView.tsx:25`, `PreCallScreen.tsx:49-52` | `MOCK_SHARED_DOCUMENTS`, UI-only `screenSharing`, `'Helen Persia'` fallback, local feedback, fake pre-call test | Wire `videoConsultationApi` documents + `setScreenShareEnabled`, submit feedback to backend, pass selected patientId, perform real `getUserMedia` probe | `video_consultations`, `consultation_shared_docs` | `GET/POST /api/video-consultations/:id/documents`, `POST .../feedback` (new) | Shared docs & screen-share broken in live calls |
| 13 | [OrderTrackingModal.tsx](file:///E:/Health/src/components/pharmacy/OrderTrackingModal.tsx), [RefillModal.tsx](file:///E:/Health/src/components/pharmacy/RefillModal.tsx), [pharmacyData.ts](file:///E:/Health/src/components/pharmacy/pharmacyData.ts), `pharmacyOrder.service.ts:117` | Mock payment checkout, fake `RX-2026-XXXXX`, `₹12.00`/`₹8+₹50` fallback pricing, Chennai default address, `INITIAL_*` & `localStorage` stock | Real PSP checkout + server `PharmacyInventory` pricing + Patient DB `address` + live DB pharmacies | `pharmacies`, `pharmacy_inventory`, `pharmacy_orders`, `pharmacy_payments`, `pharmacy_invoices` | `POST /api/pharmacy-orders/:id/payment/initiate`, `/verify` | Unverified payments, wrong bills, fake orders |
| 14 | `Pharmacist*` (`PharmacistDashboardPage`, `Overview`, `Sidebar`, `DeclineOrderModal`, `DrugInteractionView`, `Settings`, `SupplierOrdersView`) | `'Suresh Nair'`, `'Ragul Kumar'`, `'RPH-TN-2018-994'`, `CLINICAL_DRUG_KB`, `'Licenses Valid Till Dec 2029'`, `'3 Records Active'` | Hydrate exclusively from `/api/profile/pharmacist`, `/api/pharmacy-ops/drug-interactions`, `/api/pharmacy-orders`, DB counts | `pharmacists`, `pharmacies`, `drug_interactions`, `supplier_orders` | `/api/profile/pharmacist`, `/api/pharmacy-ops/*` | Wrong pharmacist/patient names & stale stock (`0 units`) |
| 15 | `Nurse*` (`Overview`, `Sidebar`, `PatientCareView`) & `Caregiver*` (`Profile`, `Wards`, `Emergency`, `Appointments`) + `src/mocks/caregiver*.ts` | `'Nurse Sarah Jenkins'`, `'KNC Reg: RN-88421'`, OTP `'5928'`, `'Anita Sharma'`, `'Lakshmi Raj'`, `'Apple Watch'`, `'Demo Data'` | Read solely from `/api/profile/nurse`, `/api/profile/caregiver`, `/api/caregiver/wards`, `/api/clinical/*`; delete unused `src/mocks/` files | `nurses`, `caregivers`, `care_requests`, `patients`, `sos_alerts` | `/api/profile/nurse`, `/api/caregiver/*` | Hardcoded staff/patient names mask DB loading failures |
| 16 | `NewClaimModal.tsx`, `AddPolicyModal.tsx`, `LiveClaim*`, `CashlessGuaranteeLetterModal`, `InsuranceDashboardPage`, `InsuranceSidebar` | Pre-filled OTP `849201`, `Dr. Vikas Verma`, `TPA-8821`, `Ragul Kumar`, `+91 98765 43210`, `localStorage` policyHolder | Send real claim OTP (or verify user session), bind `InsuranceProvider` profile + DB patient info | `insurance_policies`, `insurance_claims`, `insurance_providers`, `pre_authorizations` | `/api/insurance/*`, `/api/profile/insurance` | Fake claim OTP bypass & wrong insurer names |
| 17 | `HealthShortsView.tsx:184-190`, `HospitalsView.tsx:106-119`, `hospitalsData.ts`, `DashboardHeader:70`, `App.tsx:253-280` | Fake deterministic like/comment counts, hardcoded lat/lng/specialties `2.5km`, `localStorage` notifications/user caches | Use real DB `HealthVideoInteraction`/`HealthVideoComment` counts, store hospital coordinates/specialties in `Hospital`, read notifications/profile from backend | `health_video_interactions`, `health_video_comments`, `hospitals`, `notifications`, `users` | `/api/health-shorts/*`, `/api/notifications`, `/api/auth/me` | Synthetic social engagement & stale header state |

---

## 18. Existing Working Functionality (`WORKING` — Preserve Without Regression)

These components are verified working in source code and static checks and **must be preserved**:
- **`UserSession` JWT Revocation (`auth.middleware.ts:21-103`):** Real `jti` validation against MySQL `user_sessions` + `isActive` enforcement.
- **Public Role Guard & Mass-Assignment Protection (`auth.service.ts:331-344, 389-400`):** Blocks `ADMIN`/`SUPER_ADMIN` registration and prevents `isOriginalSuperAdmin`/`isViewOnly` injection.
- **View-Only Clinical Route Remediations (`vital.routes.ts:11`, `reminder.routes.ts:17-20`, `patientHealthTopic.routes.ts:9-19`):** Blocks secondary View-Only Super Admins from clinical vital/reminder/topic writes.
- **Zero-PHI QR Generation & `getPatient360Data` Scoped Read (`healthShare.service.ts:131-132, 949-1065`):** Opaque `MED-QR-*` tokens and consent/expiry/scope checks on `/patient-360/:patientId` (`QRModal`, `HealthAccessCard`, `QRScannerView`, `NotificationPopover` already guarded).
- **Video Consultation Core (`videoConsultation.routes.ts`, `videoConsultation.controller.ts`, `livekit.service.ts`, `socket.ts` `call:*`):** Atomic transactions, doctor/patient participant authorization, LiveKit room tokens, HMAC TURN credentials, real-time call signaling & `consultation_messages` MySQL chat. *(Live multi-peer audio/video call quality remains `REQUIRES VERIFICATION`.)*
- **Order State Machine & Schedule Drug Logging (`pharmacyOrder.service.ts:24-37, 975-1072`):** Enforces `paymentStatus === 'PAID'` before dispensing/delivering and writes `ScheduleDrugLog` atomically.
- **Health Shorts Search & Engagement Persistence (`healthShorts.routes.ts`, `controller.ts`):** Real YouTube search fallback + MySQL-persisted `healthVideoInteraction` / `healthVideoComment`.
- **Database Schema & Build Tooling Baseline:** Frontend `tsc --noEmit` (`exit 0`) and Backend local `tsc --noEmit` (`exit 0`); Prisma MySQL schema (`88` models, `89` tables).

---

## 19. Broken Functionality (`BROKEN`)

1. **`AuthService.login()` & `loginHospital()` (`auth.service.ts:782-799, 1145-1175`):** Hardcoded fallback password backdoors + silent `passwordHash` DB overwrite + silent `Hospital.adminUserId` hijack.
2. **Nurse Care-Request Notes & Cancel (`nurseOps.controller.ts:278-306`):** Always return `403` because `req.user!.role` isn't passed to `ClinicalService.updateCareRequest()`.
3. **Doctor Schedule Consultation Launch (`DoctorAppointmentsScheduleView.tsx:412, 424-426`):** Passes `patientId` (`apt.recordId`) instead of `appointmentId`.
4. **`/uploads/*` File Access & Unauthenticated Image Previews (`auth.middleware.ts:167-199`, `RecentRecordsCard.tsx`, `ReportInsightsView.tsx`, `DocumentPreviewModal.tsx`):** Cross-patient IDOR download on `/uploads/*`, JWT exposed in `?token=`, `401` on previewing images without token, simulated document sheet instead of real uploaded file.
5. **Pharmacy Payment Verification & Refill Order Submission (`pharmacyOrder.service.ts:1328-1494`, `RefillModal.tsx` + `PharmacyView.tsx`):** Zero gateway verification (client self-certifies `PAID`), duplicate payment race condition, `₹12` fallback pricing, 0% vs 12% GST mismatch, and double refill submit missing `prescriptionId`.
6. **Pharmacist Global Inventory Search (`PharmacistDashboardPage.tsx:203-212`):** Reads `m.quantity`/`m.status` instead of `stockQuantity` (shows `0 units`).
7. **Consent & Multi-Tenant Bypasses:**
   - Caregiver self-approval (`CaregiverService.toggleConsentStatus`) & unscoped `getTasks`.
   - Doctor unscoped `getDoctorPatients`, `medicalRecord`, `prescription`, `medicine`, `health-topics`, `diet`.
   - HealthShare `getPatientAccessRequests` cross-patient fallback & `approveAccessRequest` cross-patient session expiry.
   - Insurance `providerId: null` cross-insurer access & global Socket.IO broadcast.
   - Nurse unscoped `getNurseCareRequests`, `'Pending'` vital bypass, and global `clinicalAlerts`.
   - Hospital Admin global `audit-logs`, `clinical-overview`, `dashboard/stats`, `profile?userId=`, `legal/:slug`.
8. **Completely Mocked Auth/Scan/AI UI:** `AuthModal.tsx`, `ScanView.tsx` (general scan), `PrescriptionScannerTab.handleSaveToRecordsOnly` (`type: 'FOLLOW_UP'` silent failure), `aiAssistantData.ts`, `nutritionApi.ts` (unauthenticated & dead).

---

## 20. Missing Functionality (`MISSING`)

1. **Real Payment Gateway Integration + Webhooks + Refunds + Failed Payment Recovery** (`PaymentStatus.FAILED`/`REFUNDED` have zero backend handlers or UI).
2. **Server-Side AI / LLM Clinical Assistant & Structured Lab/Blood/ECG/Echo Document Parsing** (plus strict clinical separation between AI-assisted findings and doctor-verified diagnoses).
3. **Server-Side OTP Enforcement on Registration, OTP Send Rate-Limiting, Password Reset Attempt Lockout, & Strict `approvalStatus` Gate at Login** (including Admin UI queue to approve/reject Doctors, Nurses, Pharmacists, Insurers).
4. **System Backup & Recovery Endpoint & UI** (`'Trigger System Backup'` / `backup-recovery` has no backend implementation).
5. **Hardware Token / 2FA Verification** for `AdminLoginPage.tsx` `securityKey` (if retaining the input).
6. **File Upload Magic-Byte Validation & Scoped File Download Stream** (preventing content-type spoofing & `?token=` leakage).
7. **Granular Consent Scope & Expiry Enforcement** for Caregivers (`consentScopesJson`, `consentExpiresAt`) and Nurse Hospital FK linking (`Nurse.hospitalId`).
8. **Dedicated `/share` Frontend Route** (referenced by `ShareRecordModal` and `RecordsView`) and **Automated Test Suite** (Vitest/Jest/Supertest/Playwright).

---

## 21. Root Causes of Existing Errors

1. **Why `POST /api/health-share/generate-qr` and `GET /api/health-share/access-requests/patient` returned `403 (Current: DOCTOR)`:**
   - Shared `localStorage` (`token`/`auth_token`) + `apiClient.ts` cross-role fallback (`|| primary`) + missing `parseJwtRole` checks allowed Doctor sessions in the same browser to send `DOCTOR` JWTs from `QRModal` / `HealthAccessCard` / `DashboardHeader` / `ShareRecordModal` / `RecordsView` / `RemindersView` / `SecurityPrivacyView` to patient-only endpoints (`role.middleware.ts:130-134`). Core portal isolation & primary callers were recently patched; 5 secondary callers and `apiClient.ts` auth-route/token checks remain.
2. **Why `nodemon` / port `3001` / TS `QRCode.toCanvas` conflicts previously happened (resolved context + remaining root causes):**
   - Vite defaults to port `3000` (`vite.config.ts:9`) and auto-increments to `3001` when another process occupies `3000`; `api.ts` and `socketService.ts` only special-case `'3000'`/`'5173'`. Root workspace runs TS `~6.0.2` while `server` uses TS `^5.7.3` (`moduleResolution=node10` deprecation error when invoking root `tsc` on `server/tsconfig.json`).
3. **Why Nurse Clinical Notes & Cancel fail with `403`:**
   - `nurseOps.controller.ts` calls `ClinicalService.updateCareRequest(id, payload, req.user!.id)` with 3 args instead of 4 (`req.user!.role`), defaulting `roleUpper` to `''`.
4. **Why Registration OTP, Doctor Approval, and Passwords behave permissively:**
   - `AuthService.login`/`register` retained temporary dev/demo shortcuts (`Password@123`, auto-`APPROVED`, non-blocking `emailVerified`) that bypassed real verification & approval workflows.
5. **Why Cross-Patient & Cross-Tenant Leaks Occur:**
   - Several service helpers (`findFirst()`, omitted `where` clauses, `{ providerId: null }`, `?userId=` admin override) prioritized convenience fallbacks over failing closed (`403`/`404`) when an exact relation or consent record was absent.

---

## 22. Proposed Stage 2 Phased Implementation Plan

> **STOP GATE:** No source code, Prisma schema, `.env`, or database change will be executed until you explicitly approve proceeding with Phase 1 (or the full plan).

### Phase 1: Authentication, Registration & Role Mapping
- **Root Causes:** Hardcoded fallback password backdoors + DB overwrite (`auth.service.ts:782-799, 1145-1175`), non-enforced OTP on `register`, missing `approvalStatus` login gate, dropped Caregiver fields, missing reset lockouts, dead `AuthModal.tsx` & `AdminLoginPage.tsx` `securityKey`, `apiClient.ts` auth-screen token bleed.
- **Exact Files to Modify:** `server/src/services/auth.service.ts`, `server/src/controllers/auth.controller.ts`, `server/src/middleware/auth.middleware.ts`, `server/src/app.ts` (CORS domain suffix + `express-rate-limit`), `server/src/socket.ts` (CORS callback fix), `src/pages/AuthPage.tsx`, `src/components/auth/PatientRegistrationWizard.tsx`, `src/pages/AdminLoginPage.tsx`, `src/components/modals/AuthModal.tsx` (remove or wire cleanly), `src/services/apiClient.ts`.
- **Expected Changes:**
  - Delete hardcoded fallback password arrays/loops and DB `passwordHash` overwrites from `login()` and `loginHospital()`. Require strict bcrypt verification + `approvalStatus === 'APPROVED'` check at login (`403` with clear pending-approval message).
  - Enforce verified `OtpVerification` in `register()` and `registerHospital()` (when SMTP/OTP verification active); add per-email cooldown (`60s`) on `sendEmailOtp` and 5-attempt lockout on `verifyResetCode`/`confirmPasswordReset`; revoke `UserSession`s in `changePassword()`.
  - Persist Caregiver `patientName` & `authorizationScope` from `AuthPage.tsx`; match existing `Pharmacy` by `name`+`city`/`licenseNumber` before creating duplicates; require non-empty `adminPassword` (>=8 chars) + role validation in `registerHospital()`.
  - Lock `PatientRegistrationWizard.tsx` step navigation behind per-step validation (`OTP` + `confirmPassword`). Either implement server-verified admin PIN (`ADMIN_SECURITY_PIN` hash / TOTP) or remove misleading `securityKey` field in `AdminLoginPage.tsx`. Enforce `parseJwtRole` check on `patient_token`/`doctor_token` and `/login` fallback in `apiClient.ts`.
- **Database Impact:** Zero destructive migrations. Requires **verify-only** pass checking test accounts (`Helen Persia`, `Jim Doctor`, `Rajmohan`, `Raju`, `Admin`, `Super Admin`) have valid bcrypt hashes before deleting fallback passwords (use existing `seed:passwords` only if user explicitly approves!).
- **API Impact:** `POST /api/auth/login`, `POST /api/auth/hospital/login`, `POST /api/auth/register`, `POST /api/auth/hospital/register`, `POST /api/auth/send-otp`, `POST /api/auth/verify-reset-code`, `POST /api/auth/change-password`.
- **Existing Functionality at Risk:** Demo accounts currently logging in via fallback passwords (`Password@123`, `Rohan@123`, etc.) instead of real hashed passwords.
- **Required Tests:** Registration (3-step patient, doctor, nurse, caregiver, pharmacist, insurance, hospital) with unverified OTP rejected (`400`), verified OTP persisted cleanly, duplicate email rejected (`409`), unapproved user blocked on login (`403`), approved user logs in & persists `UserSession`, wrong password rejected (`401`), concurrent multi-tab login isolation (`0` 403s).
- **Rollback Strategy:** Git branch/commit snapshot prior to Phase 1 (`git revert` cleanly restores backend auth/frontend auth UI with zero schema changes).

---

### Phase 2: Patient Dashboard, Medical Documents, OCR/AI & Upload Security
- **Root Causes:** Unscoped `/uploads/*` IDOR & JWT `?token=` leaks, MIME spoofing & file-size constant mismatch, simulated `DocumentPreviewModal` & general `ScanView`, unverified OCR/regex mislabeled as `"ABDM Verified"`/`"Physician Confirmed"`, `PatientCare` & `Medicine` synthetic `RX-MED-*` 404s, hardcoded BMI/dates/Samson L. fallbacks, dead `nutritionApi.ts`.
- **Exact Files to Modify:** `server/src/middleware/auth.middleware.ts`, `server/src/controllers/upload.controller.ts`, `server/src/routes/medicalRecord.routes.ts`, `server/src/controllers/medicalRecord.controller.ts`, `server/src/services/medicalRecord.service.ts`, `server/src/services/prescription.service.ts`, `server/src/services/medicine.service.ts`, `server/src/utils/validators.ts`, `server/src/controllers/patientExtended.controller.ts`, `server/src/controllers/video.controller.ts`, `src/components/records/RecordsView.tsx`, `src/components/records/DocumentPreviewModal.tsx`, `src/components/dashboard/RecentRecordsCard.tsx`, `src/components/more-features/views/ReportInsightsView.tsx`, `src/components/scan/ScanView.tsx`, `src/components/scan/PrescriptionScannerTab.tsx`, `src/components/scan/PrescriptionClinicalAnalysisView.tsx`, `src/components/scan/ClinicalPrescriptionPrintReport.tsx`, `src/components/ai-assistant/aiAssistantData.ts`, `src/components/ai-assistant/AIChatArea.tsx`, `src/components/profile/ProfileView.tsx`, `src/components/profile/EditProfileDrawer.tsx`, `src/components/profile/*Card.tsx`, `src/components/appointments/RescheduleModal.tsx`, `src/components/reminders/RemindersView.tsx`, `src/components/analytics/AnalyticsView.tsx`, `src/components/checkup/CheckupView.tsx`, `src/components/medicines/MedicinesView.tsx`, `src/components/health-shorts/HealthShortsView.tsx`, `src/services/nutritionApi.ts`.
- **Expected Changes:**
  - Enforce ownership + `HealthShare`/Caregiver authorization on uploaded file downloads via authenticated `GET /api/medical-records/:id/file` / `UploadedFile` ownership check (remove `?token=` URL leakage, validate magic bytes, unify `25MB` limit).
  - Persist `metricsJson` and `uploadedFileId` in `createMedicalRecordSchema` / `MedicalRecordService`; replace `DocumentPreviewModal` fake sheet with actual blob/authenticated preview + record metadata; fix `ScanView` general upload to upload file + run `tesseract.js` / server extraction cleanly; fix `handleSaveToRecordsOnly` (`uploadFile` + valid `ReminderType.CHECKUP`).
  - Wire AI Assistant backend (`patientExtended.controller.ts` + configurable LLM provider when key supplied, or explicit patient-DB-grounded summary without fabricated meds/doctors); update `PrescriptionClinicalAnalysisView` & print report badges from `"ABDM Verified"` / `"Physician Confirmed"` to `"AI/OCR Extracted — Pending Doctor Verification"` unless verified by a licensed `DOCTOR`.
  - Fix `MedicineService` (`RX-MED-*` mapped or persisted as `PatientMedication`, add `doseTime` scoping on `recordDoseLog`, add Caregiver/Doctor authorization); fix `ProfileView` real BMI computation, `EditProfileDrawer` prop sync, `RemindersView` `startDate`/`timingOffset`/snooze, `CheckupView` `completionScore`, real DB health shorts counts, and `nutritionApi.ts` Bearer token.
- **Database Impact:** Optional additive columns/nullable links only if structured lab/AI findings JSON needs a dedicated field (`metricsJson` already exists in Prisma `MedicalRecord`!). Zero table drops.
- **API Impact:** `GET /api/medical-records/:id/file`, `POST /api/medical-records`, `POST /api/medicines/dose-log`, `POST /api/patient-extended/ai-conversations/:id/messages`.
- **Existing Functionality at Risk:** Legacy uploaded files lacking `UploadedFile` rows (`uploaded_files` currently `0` rows); handle smoothly by linking by `MedicalRecord.fileUrl`.
- **Required Tests:** Cross-patient `/uploads/*` download returns `403`; patient upload -> preview displays actual image/PDF; `dose-log` works for both `PatientMedication` and multiple daily doses; Scan -> Save to Locker persists file + record + reminder.
- **Rollback Strategy:** Keep legacy routes backward-compatible behind feature/field checks; revert commit cleanly if regression occurs.

---

### Phase 3: QR Generation, Scanning & Patient Consent
- **Root Causes:** 5 unguarded frontend callers + `apiClient.ts` auth-route fallthrough, unhandled `/share` route, `HealthShareService` `findFirst` patient leak, `approveAccessRequest` cross-patient expiration bug, stale `APPROVED` check after `expiresAt`, legacy PHI QR modals.
- **Exact Files to Modify:** `server/src/services/healthShare.service.ts`, `server/src/controllers/healthShare.controller.ts`, `src/services/apiClient.ts`, `src/services/healthShareApi.ts`, `src/components/records/ShareRecordModal.tsx`, `src/components/records/RecordsView.tsx`, `src/components/dashboard/DashboardHeader.tsx`, `src/components/reminders/RemindersView.tsx`, `src/components/more-features/views/SecurityPrivacyView.tsx`, `src/components/insurance/DigitalHealthCardModal.tsx`, `src/components/modals/ConsentModal.tsx`, `src/components/modals/EmergencyQRModal.tsx`, `src/App.tsx`.
- **Expected Changes:**
  - Fix `getPatientAccessRequests` (`L465-482`) to fail closed (`404` / explicit scoped `patientId` only when authorized `ADMIN`/`CAREGIVER`), removing name-match and `patient.findFirst` fallbacks.
  - Fix `approveAccessRequest` (`L691-700`) to filter `patientId: accessRequest.patientId` when expiring prior sessions; enforce `expiresAt > now` before idempotent `APPROVED` return.
  - Guard all 5 remaining frontend HealthShare callers with `parseJwtRole`; enforce strict role claim validation on `patient_token`/`doctor_token` & auth screens in `apiClient.ts`; implement `/share` route or scoped share token handler cleanly; replace `DigitalHealthCardModal` PHI QR string with opaque token; remove hardcoded fallback strings in `ConsentModal`/`EmergencyQRModal`.
- **Database Impact:** None (`health_share_tokens` & `patient_access_requests` already schema-complete).
- **API Impact:** `GET /api/health-share/access-requests/patient`, `POST /api/health-share/access-requests/:id/approve`, `POST /api/health-share/generate-qr`.
- **Existing Functionality at Risk:** Real-time Socket.IO `health-share` popups between `Helen Persia` and `Jim Doctor` (`HealthAccessCard`, `PatientAccessRequestsModal`, `QRScannerView`) — preserve all event names (`health-share:request-created`, `health-share:request-updated`, `health-share:session-revoked`).
- **Required Tests:** Dual-tab `Helen Persia` + `Jim Doctor` test: `0` HTTP `403` errors across all dashboards; QR scan -> Doctor request -> Patient real-time popup -> Approve -> Doctor views only approved scopes -> Patient A approval does NOT revoke Doctor's active session with Patient B -> Expired session returns `403` -> Revoke kills access immediately.
- **Rollback Strategy:** Git revert on `healthShare.service.ts` + frontend callers.

---

### Phase 4: Doctor Dashboard, Video Consultation & Care Coordination Authorization
- **Root Causes:** Unconsented `getDoctorPatients`, `medicalRecord`, `prescription`, `vitals` (scope gap), `diet`, `health-topics`; `DoctorAppointmentsScheduleView` passing `patientId` instead of `appointmentId`; default `scannedPatientId = '1'`; `ActiveConsultationRoom` mock shared docs, UI-only `screenSharing`, unpersisted feedback.
- **Exact Files to Modify:** `server/src/services/clinical.service.ts`, `server/src/services/vital.service.ts`, `server/src/services/medicalRecord.service.ts`, `server/src/services/prescription.service.ts`, `server/src/routes/diet.routes.ts`, `server/src/controllers/patientHealthTopic.controller.ts`, `server/src/controllers/videoConsultation.controller.ts`, `src/pages/DoctorDashboardPage.tsx`, `src/components/doctor-dashboard/views/DoctorAppointmentsScheduleView.tsx`, `src/components/doctor-dashboard/views/DoctorProfileSettingsView.tsx`, `src/components/doctor-dashboard/views/Patient360View.tsx`, `src/components/doctor-dashboard/views/ConsultationView.tsx`, `src/components/consultation/ActiveConsultationRoom.tsx`, `src/components/consultation/ConsultationEndedScreen.tsx`, `src/components/consultation/PreCallScreen.tsx`.
- **Expected Changes:**
  - Scope `ClinicalService.getDoctorPatients` strictly to patients with an active `APPROVED` `PatientAccessRequest` (`expiresAt > now`) or scheduled `Appointment`/`VideoConsultation` with `req.user`'s `Doctor` record (with clinical summary filtered by consent scopes). Enforce consent across `medicalRecord`, `prescription`, `vital` (`Vitals` scope), `diet`, and `patientHealthTopic`.
  - Fix `DoctorAppointmentsScheduleView.tsx` to pass `apt.id` (`appointmentId`) to consultation handlers; clear `scannedPatientId` default `'1'` in `DoctorDashboardPage.tsx` (require explicit selection or show empty selector); fix `DoctorProfileSettingsView` controlled input.
  - Replace `MOCK_SHARED_DOCUMENTS` in `ActiveConsultationRoom.tsx` with `videoConsultationApi` (`/api/video-consultations/:id/documents`), wire LiveKit `setScreenShareEnabled`, fix remote name fallback, persist `ConsultationEndedScreen` rating/feedback, and run real `navigator.mediaDevices` check in `PreCallScreen`. Keep Socket.IO + LiveKit token/room handshake intact!
- **Database Impact:** Optional `rating`/`feedback` columns on `VideoConsultation` (additive nullable) if persisted there.
- **API Impact:** `GET /api/clinical/doctor-patients`, clinical read endpoints returning `403` when doctor lacks active consent, `POST /api/video-consultations/:id/feedback`.
- **Existing Functionality at Risk:** Active Doctor-Patient LiveKit video calls & chat, Patient 360 unlocked tabs, and appointment booking.
- **Required Tests:** Doctor without consent receives `403` on unconsented patient records/prescriptions/vitals; with consent receives only scoped data; starting consultation from `DoctorAppointmentsScheduleView` loads correct appointment; live audio/video + document share + screen share + chat persist across reconnect.
- **Rollback Strategy:** Isolate video UI edits separately from consent backend guards so either sub-step can revert independently.

---

### Phase 5: Hospital, Nurse, Caregiver & Insurance Isolation & Workflows
- **Root Causes:** Missing role arg in `nurseOps.controller.ts`, unscoped `getNurseCareRequests` / `'Pending'` vital bypass / `clinicalAlerts`, missing `Nurse.hospitalId` linkage, `CaregiverService.toggleConsentStatus` self-approval & unscoped `getTasks` & missing consent scope enforcement, `InsuranceService` `{ providerId: null }` global access, `HospitalDashboardPage` global metrics & missing `hospitalId` on hospital-created Caregivers/Insurers.
- **Exact Files to Modify:** `server/src/controllers/nurseOps.controller.ts`, `server/src/routes/nurseOps.routes.ts`, `server/src/services/clinical.service.ts`, `server/src/services/vital.service.ts`, `server/src/routes/caregiver.routes.ts`, `server/src/services/caregiver.service.ts`, `server/src/services/insurance.service.ts`, `server/src/services/admin.service.ts`, `server/src/services/profile.service.ts`, `server/src/socket.ts`, `src/pages/HospitalDashboardPage.tsx`, `src/components/nurse-dashboard/**/*`, `src/components/caregiver-dashboard/**/*`, `src/components/insurance/**/*`, `src/utils/insuranceWorkflowStorage.ts`, delete `src/mocks/caregiver*.ts`.
- **Expected Changes:**
  - Pass `req.user!.role` in `nurseOps.controller.ts:278-306`; scope `getNurseCareRequests` to nurse's assigned requests + unassigned requests within nurse's `hospitalId`; require assigned active `CareRequest` in `VitalService` for nurses; enforce `hospitalId` resolution during Nurse signup; add `extraJson` or explicit preference fields to `UserPreference` (`ProfileService`); fix `'Nurse Sarah Jenkins'` / `PatientCareView` / `NurseHistoryView`.
  - Add `requireRole` across `caregiver.routes.ts`; allow **only** `PATIENT` (or authorized `ADMIN`) to set `PatientCaregiverLink.consentStatus = 'ACTIVE'`; scope `getTasks`, enforce `consentScopesJson` & `consentExpiresAt`, fix `addCareCircleMember`, wire `CaregiverPreferencesAlertsView`, delete unused `src/mocks/caregiver*.ts`.
  - Remove `{ providerId: null }` wildcard from `INSURANCE_PROVIDER` queries/mutations (route unassigned claims only via explicit claim assignment/hospital portal or `providerId` match upon policy creation + provider-scoped Socket.IO rooms); clamp & reverse `remainingCoverage` properly in `updateClaimStatus`; pass `patientId` in caregiver `submitPatientClaim`; remove hardcoded `849201` OTP & `localStorage` fallbacks in Insurance UI.
  - Scope `HospitalDashboardPage` strictly to `managedHospitalId`; include `CAREGIVER`/`INSURANCE_PROVIDER` hospital affiliation & Hospital Departments UI.
- **Database Impact:** Additive nullable columns if expanding `UserPreference` / `Caregiver` or indexing `Nurse.hospitalId` / `InsurancePolicy.providerId` (non-destructive `prisma db push` / migration).
- **API Impact:** Fixes `403` -> `200` for legitimate Nurse notes/cancel; tightens `403` for cross-hospital/unauthorized Caregiver/Insurance reads.
- **Existing Functionality at Risk:** Patient-submitted insurance policies with `providerId: null` will become invisible to insurers unless explicitly linked to a selected `InsuranceProvider` at creation — **requires selecting providerId cleanly in `AddPolicyModal` + backfilling demo rows**.
- **Required Tests:** Nurse saves clinical notes & cancels assigned visit (`200`); Nurse blocked from another hospital's patient vitals (`403`); Caregiver blocked (`403`) from approving own `PENDING` link; Patient approves Caregiver -> Caregiver views only allowed scopes; Insurer A cannot view Insurer B's or unassigned claims; Hospital A cannot view Hospital B's users/audit/policies.
- **Rollback Strategy:** DB schema additive only; code changes modular per domain (`nurse`, `caregiver`, `insurance`, `hospital`).

---

### Phase 6: Admin & Super Admin Integration & Privilege Separation
- **Root Causes:** `ProfileController` `?userId=` IDOR overwriting root Super Admin, unscoped `audit-logs` / `clinical-overview` / `dashboard/stats` / `legal/:slug` for Hospital Admins, unattached `requirePermission` on `settings.routes.ts` & domain routes, missing `'Trigger System Backup'` implementation, `createHospital` 409 / `updateHospital` 404 bugs, frontend `limit: 100` truncation, missing `'health-videos'` super-admin UI guard.
- **Exact Files to Modify:** `server/src/controllers/profile.controller.ts`, `server/src/services/profile.service.ts`, `server/src/routes/profile.routes.ts`, `server/src/controllers/admin.controller.ts`, `server/src/services/admin.service.ts`, `server/src/services/dashboard.service.ts`, `server/src/controllers/settings.controller.ts`, `server/src/routes/settings.routes.ts`, `server/src/routes/adminHealthVideo.routes.ts`, `server/src/routes/admin.routes.ts`, `src/pages/AdminDashboardPage.tsx`, `src/components/admin-dashboard/*.tsx`.
- **Expected Changes:**
  - Restrict `ProfileController` `?userId=` lookups: require `ADMIN`/`SUPER_ADMIN`, block `isHospitalAdmin` outside own hospital users, forbid editing `SUPER_ADMIN` unless `req.user.isOriginalSuperAdmin`, add `requireWritePermission` to `PATCH /api/profile`, `PUT /api/profile/preferences`, `adminHealthVideo.routes.ts`, and `/profile/admin`.
  - Scope `getAuditLogs`, `getAdminClinicalOverviewController`, and `DashboardService.getStats` by `managedHospitalId` when `req.user.isHospitalAdmin`; block `isHospitalAdmin` from `PUT /api/settings/legal/:slug`; return proper `409`/`404` and write `AuditService.log()` in Hospital CRUD.
  - Align `settings.routes.ts` middleware with `admin.routes.ts`; wire `requirePermission` dynamically across clinical/pharmacy/insurance routes (preserving explicit patient consent checks as AND conditions!); add real DB/JSON snapshot export endpoint for `'Trigger System Backup'` (`SUPER_ADMIN` only); add real pagination across Admin tables (`>100` users) and `'health-videos'` in `SUPER_ADMIN_ONLY_VIEWS`; use `authApi.changePassword` in `AdminProfileSettingsView`.
- **Database Impact:** None (reads/writes existing `AuditLog`, `SystemSettings`, `Hospital`, `User`).
- **API Impact:** `403` enforced on cross-tenant Admin/Profile/Legal requests; paginated responses on `/api/admin/users`; new `POST /api/admin/backup` (non-destructive export).
- **Existing Functionality at Risk:** Hospital Admin dashboard KPIs (counts drop from platform-wide to hospital-only, which is the intended behavior).
- **Required Tests:** Hospital Admin (`raju@gmail.com`) blocked from Super Admin `?userId=`, legal updates, and other hospitals' audit/clinical logs; View-Only Super Admin (`superadmin@dhr-medicare.com`) returns `403` on profile/preference/health-video writes; Original Super Admin (`superadmin@dhr-medicare.in`) retains full access + RBAC matrix control.
- **Rollback Strategy:** Independent middleware & service guard commits allow instant per-controller rollback.

---

### Phase 7: Pharmacy & Professional Payment Workflow
- **Root Causes:** Zero PSP SDK/webhooks, self-certifying `/pay`, duplicate payment race outside `$transaction`, `FAILED`/`REFUNDED` missing, ₹12 hardcoded fallback & 0%/12% GST mismatch, missing Caregiver & Pharmacist tenant checks on bills/pay/cancel, Refill double-submit bug, Pharmacist inventory field mismatch, silent wrong-pharmacy fallback.
- **Exact Files to Modify:** `server/package.json` & `package.json` (add PSP SDK upon gateway choice approval — e.g. Razorpay/Stripe), `server/.env.example`, `server/prisma/schema.prisma` (additive idempotency/gateway fields on `PharmacyPayment`), `server/src/services/pharmacy.service.ts`, `server/src/services/pharmacyOrder.service.ts`, `server/src/services/prescription.service.ts`, `server/src/controllers/pharmacyOrder.controller.ts`, `server/src/controllers/pharmacyOps.controller.ts`, `server/src/routes/pharmacyOrder.routes.ts`, `src/services/pharmacyOrderApi.ts`, `src/pages/PharmacistDashboardPage.tsx`, `src/components/pharmacy/OrderTrackingModal.tsx`, `src/components/pharmacy/RefillModal.tsx`, `src/components/pharmacy/PharmacyView.tsx`, `src/components/pharmacy/pharmacyData.ts`, `src/components/pharmacist/PharmacistOverviewTab.tsx`, `src/components/pharmacist/PharmacyBillingView.tsx`, `src/components/pharmacist/DrugInteractionView.tsx`.
- **Expected Changes:**
  - Price orders strictly from `PharmacyInventory` (`unitPrice`, `gstRate`, `stockQuantity`) + `Pharmacy.deliveryFee`; eliminate `₹12` fallback & `GET` DB mutations; unify 12%/configured GST across checkout, payment, and `PharmacyInvoice`.
  - Implement server-verified PSP flow: `/payment/initiate` -> `/payment/verify` (HMAC/signature check) + `/api/payments/webhook` + atomic `Idempotency-Key` + conditional `updateMany` inside `$transaction` + `/refund` flow (`PaymentStatus.FAILED`, `REFUNDED`, stock restoration). Keep Cash-at-Pharmacy verified by Pharmacist `/confirm-cash`.
  - Enforce `CaregiverService.validateCaregiverAccess` on `/pay`, `/bill`, `/cancel` and strict `PHARMACIST` tenant isolation (`pharmacyId`) without auto-binding or `findFirst` pharmacy routing; mark `Prescription.status = COMPLETED` when dispensed; emit notifications on `accept`/`decline`; subscribe Pharmacist header bell to Socket.IO notifications; fix `RefillModal` duplicate submission & `PharmacistDashboardPage` `stockQuantity` display.
- **Database Impact:** Additive fields on `PharmacyPayment` (`gatewayProvider`, `gatewayOrderId`, `gatewayPaymentId`, `gatewaySignature`, `idempotencyKey` unique, `refundRef`, `refundedAt`, `failureReason`). Zero data loss.
- **API Impact:** New `/api/pharmacy-orders/:id/payment/initiate`, `/payment/verify`, `/refund`, `POST /api/payments/webhook`; `/pay` updated or deprecated in favor of verified flow.
- **Existing Functionality at Risk:** Existing `OrderTrackingModal` online payment button (will require test-mode PSP key/checkout sheet unless Cash-at-Pharmacy selected).
- **Required Tests:** Concurrent double-pay test proves exactly 1 `PAID` `PharmacyPayment`; tampered gateway signature returns `400/403` and logs `FAILED`; refund restores stock/marks `REFUNDED`; Cash-at-Pharmacy confirmed only by assigned Pharmacist; Refill creates 1 real order without Zod error.
- **Rollback Strategy:** Preserve `/confirm-cash` and feature-flag online PSP provider vs sandbox adapter in `.env`.

---

### Phase 8: Database Integrity, Security Hardening & Full Regression Testing
- **Root Causes:** Lack of automated test suite, Windows `oxlint` binding issue, TS 6 vs TS 5.7 `server/tsconfig.json` deprecation mismatch, stale `localStorage` caches alongside DB state, unverified live interactions across existing accounts.
- **Exact Files to Modify:** `server/tsconfig.json` (`ignoreDeprecations: "6.0"` or aligned moduleResolution), test harness files under `server/tests/` (Vitest/Supertest read/rollback-safe integration tests) & frontend state cleanup across `DashboardPage.tsx`, `DashboardHeader.tsx`, `AddPolicyModal.tsx`, `package.json`.
- **Expected Changes:**
  - Fix TS config & lint tooling cleanly (`tsc` & lint pass cleanly from root).
  - Add Helmet, rate limiters (`auth`, `otp`, `upload`), and final audit verification of MySQL referential integrity (orphaned `pharmacy_orders`, duplicate pharmacies, unassigned `Nurse.hospitalId`, test account bcrypt verification).
  - Remove remaining legacy `localStorage` PHI caches (`patient_user_name`, `user_profile_data`, `medicare_notifications`, `INITIAL_*` fallbacks) so MySQL is the single source of truth.
  - Execute full multi-role regression test suite across existing accounts.
- **Database Impact:** Non-destructive backfill/cleanup script (explicitly reviewed before run) linking orphaned `Pharmacy` / `Nurse.hospitalId` / valid test password hashes without deleting patient records.
- **API Impact:** Rate-limit `429` headers + `helmet` security headers.
- **Existing Functionality at Risk:** Rapid automated testing triggering rate limiters unless configured appropriately for test env.
- **Required Tests:** Complete 17-item regression checklist in Section 23 below.
- **Rollback Strategy:** Full `mysqldump` backup taken *before* Phase 8 + reversible tagged git commits per phase.

---

## 23. Regression Testing Strategy

Using existing accounts (`Helen Persia`, `Jim Doctor` / `Rohan`, `Rajmohan`, `Raju`, `Admin`, `Super Admin` `.in` & view-only `.com`, `Nancy Nurse`) without creating duplicate test accounts or corrupting live records:

1. **Automated Pre-Deployment Suite (`Vitest` / `Supertest` against isolated test transaction/sandbox or non-destructive assertions):**
   - Frontend & Backend TypeScript compilation (`tsc --noEmit` exit `0`) + Vite production build (`npm run build`).
   - Negative security matrix: backdoor password rejected (`401`), unverified OTP registration rejected (`400`), cross-patient `/uploads/*` rejected (`403`), Caregiver consent self-approval rejected (`403`), Doctor unscoped patient read rejected (`403`), Hospital Admin global audit/Super Admin `?userId=` rejected (`403`), Insurer unassigned/other-provider claim rejected (`403`), tampered payment signature rejected (`400`/`403`), concurrent double-pay idempotent (`1` charge).
2. **End-to-End Multi-Portal Browser Verification Checklist:**
   - **Registration & OTP:** 3-step Patient + Doctor + Nurse + Caregiver + Pharmacist + Insurance + Hospital registration -> OTP validation -> pending approval -> Admin approval -> Login.
   - **Patient Records:** Upload scan -> magic-byte validated -> real `DocumentPreviewModal` renders file -> OCR creates unverified draft -> AI disclaimer distinct from Doctor verified Rx.
   - **Same-Browser Dual-Tab QR Consent:** `Helen Persia` generates zero-PHI QR -> `Jim Doctor` scans & requests -> `Helen` gets real-time Socket notification with hospital/purpose & approves -> `Jim` accesses Patient 360 within permitted scopes & expiry -> `Helen` revokes -> `Jim` receives `403` -> **zero unintended `403` console errors**.
   - **Doctor & Video Consultation:** `Jim` opens appointment from schedule -> launches consultation (`appointmentId`) -> Socket/LiveKit audio/video, shared doc upload, screen share, and chat persist cleanly.
   - **Nurse & Caregiver:** Nurse views own/hospital requests, records vitals & clinical notes (`200`), cancels visit; Caregiver views only approved scopes.
   - **Pharmacy & Payment:** Doctor Rx -> Patient selects Pharmacy -> locked inventory price + GST -> PSP sandbox payment verify (and Cash-at-Pharmacy) -> Pharmacist dispenses -> stock decrements & invoice matches paid amount -> Refund verified on cancel.
   - **Admin / Super Admin / Logout:** Hospital isolation verified for `Raju`; View-Only blocked from writes; Original Super Admin manages RBAC & exports system backup; Logout revokes `UserSession` (`401` on replay).

---

## 24. Risk Assessment

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| **Removing hardcoded fallback passwords breaks manual QA logins** for accounts whose bcrypt hashes didn't match `Password@123` | High | High | Verify every test user login hash first (or reset known test account passwords once via user-approved CLI) *before* deploying `auth.service.ts` backdoor removal. |
| **Tightening Doctor/Nurse/Caregiver/Insurance consent checks breaks UI views** that relied on `findMany` / `findFirst` fallbacks | High | Medium | Update frontend hooks (`doctorWorkflowStorage`, `Patient360`, `NurseCareRequests`, `InsuranceView`) in lockstep with backend guards in the same phase and show clean empty states / consent prompts. |
| **Adding `providerId` scoping hides existing `providerId: null` policies** in insurer desks | High | Medium | Require selecting an `InsuranceProvider` during policy creation and migrate/assign existing unassigned test policies explicitly before tightening query filters. |
| **Payment gateway integration changes break Cash-at-Pharmacy or checkout UX** | Medium | High | Keep `/confirm-cash` intact as a first-class branch alongside PSP `/initiate` + `/verify`, and enforce idempotency keys carefully. |
| **Vite port bump (`3000` -> `3001`) or CORS restrictions block local testing** | Low | Medium | Include `http://localhost:3001` cleanly in both Express CORS and `api.ts`/`socketService.ts` dev checks while blocking arbitrary origins in production. |

---

## 25. Rollback Strategy

1. **Before Starting Any Code Changes:** Create a clean git commit/tag (`pre-remediation-audit-baseline`) AND take a full logical MySQL dump (`mysqldump digital_health_record > backup_2026_12_02.sql`) outside git.
2. **Per-Phase Atomic Commits:** Each of Phases 1–8 must be committed cleanly to a dedicated feature branch (e.g. `phase-1-auth-hardening`, `phase-2-patient-docs`, ...). Any broken phase can be reverted cleanly with `git revert <commit-range>` without discarding verified earlier phases.
3. **Database Schema Discipline:** Allow **strictly additive, nullable** Prisma schema extensions across Phases 1–7 (`UserPreference`, `PharmacyPayment` gateway fields, `Nurse.hospitalId` backfill) so rolling back backend code never fails on dropped columns.
4. **Feature Flags for External Integrations:** Gate real PSP gateway (`PAYMENT_PROVIDER=mock_disabled|razorpay|stripe`), LLM AI (`AI_PROVIDER=...`), and strict email OTP enforcement (`REQUIRE_EMAIL_OTP=true|false`) via `server/.env` variables for safe staged rollout.

---

**END OF STAGE 1 AUDIT & STAGE 2 IMPLEMENTATION PLAN**  
*Awaiting your explicit approval to begin Phase 1 (or any phase adjustments you prefer).*
