import { prisma } from '../config/prisma';

export interface LegalSection {
  heading: string;
  body: string;
  icon?: string;
}

export interface LegalDocumentDTO {
  id: string;
  portal: string;
  slug: string;
  title: string;
  subtitle: string | null;
  badgeText: string | null;
  version: string;
  effectiveDate: string;
  summaryBanner: string;
  sections: LegalSection[];
  displayOrder: number;
  updatedAt: string;
}

export const SUPPORTED_LEGAL_PORTALS = [
  'general',
  'patient',
  'doctor',
  'nurse',
  'pharmacist',
  'caregiver',
  'insurance',
  'hospital',
  'admin',
] as const;

export type SupportedLegalPortal = (typeof SUPPORTED_LEGAL_PORTALS)[number];

interface PortalBlueprint {
  portal: SupportedLegalPortal;
  label: string;
  termsSubtitle: string;
  termsBadge: string;
  termsSummary: string;
  termsSections: LegalSection[];
  abdmSubtitle: string;
  abdmBadge: string;
  abdmSummary: string;
  abdmSections: LegalSection[];
  privacySubtitle: string;
  privacyBadge: string;
  privacySummary: string;
  privacySections: LegalSection[];
}

const PORTAL_BLUEPRINTS: PortalBlueprint[] = [
  {
    portal: 'general',
    label: 'MediCare Platform',
    termsSubtitle: 'MediCare Digital Health Record Platform Agreement',
    termsBadge: 'DPDP Act & Healthcare Aligned',
    termsSummary:
      'By accessing MediCare Digital Health Record (DHR), you agree to these general platform terms governing encrypted personal health storage, verified role workflows, and national healthcare interoperability.',
    termsSections: [
      {
        heading: '1. Platform Purpose & Verified Access',
        body: 'MediCare provides an integrated health record wallet and clinical coordination network for Patients, Physicians, Nurses, Licensed Pharmacies, Caregivers, Insurers, and Hospitals. All users agree to provide truthful identity and statutory registration credentials.',
        icon: 'check',
      },
      {
        heading: '2. OTP Verification & Session Security',
        body: 'Onboarding requires verified email ownership via one-time passcodes (valid for 5 minutes) and strong password protection. Users are responsible for maintaining token security and reviewing active sessions.',
        icon: 'key',
      },
      {
        heading: '3. Clinical Advisory Disclaimer',
        body: 'OCR prescription scanning, vitals analytics, and drug-interaction checks are clinical support tools and do not substitute licensed medical diagnosis or emergency services (108 / 112).',
        icon: 'activity',
      },
      {
        heading: '4. Statutory Compliance',
        body: 'All professional and institutional accounts must adhere strictly to healthcare confidentiality, clinical ethics, and national digital personal data protection law.',
        icon: 'scale',
      },
    ],
    abdmSubtitle: 'Ayushman Bharat Digital Mission Interoperability Standard',
    abdmBadge: 'ABDM Consent Architecture',
    abdmSummary:
      'The ABDM Healthcare Protocol aligns MediCare’s interoperable record exchange with consent-first health information sharing, verified ABHA/HPR/HFR identifiers, and immutable access logging.',
    abdmSections: [
      {
        heading: '1. Explicit Patient Consent Manager',
        body: 'Clinical records can only be viewed by providers, pharmacies, caregivers, or insurers after explicit, time-scoped digital consent is approved by the patient or authorized guardian.',
        icon: 'shield',
      },
      {
        heading: '2. ABHA, HPR & HFR Federation',
        body: 'Patient health lockers align with 14-digit ABHA IDs, while clinicians and facilities connect through verified HPR and HFR registration identifiers.',
        icon: 'activity',
      },
      {
        heading: '3. Emergency SOS Telemetry',
        body: 'QR Health Passes and Emergency SOS alerts expose only critical emergency attributes (blood group, allergies, emergency contacts) where enabled, with every read logged.',
        icon: 'key',
      },
      {
        heading: '4. Verifiable Audit Trails',
        body: 'Every upload, share-token validation, and dispense event writes an immutable audit log preserving clinical accountability.',
        icon: 'eye',
      },
    ],
    privacySubtitle: 'Platform-Wide Data Protection & Encryption Policy',
    privacyBadge: 'Zero Third-Party Sale',
    privacySummary:
      'Patients retain ownership of their personal health records, lab reports, and vitals history. MediCare never sells or monetizes health data for external advertising.',
    privacySections: [
      {
        heading: '1. Minimal Purpose-Bound Collection',
        body: 'MediCare collects only identity, contact, licensing, and clinical data strictly necessary for healthcare delivery and account security.',
        icon: 'file',
      },
      {
        heading: '2. Role-Isolated Portal Tokens',
        body: 'Credentials are hashed at rest, encrypted in transit, and strictly partitioned by portal role so cross-portal token leakage is blocked.',
        icon: 'lock',
      },
      {
        heading: '3. Export, Correction & Revocation Rights',
        body: 'Users may inspect, export, update, or revoke record sharing permissions and active sessions at any time.',
        icon: 'check',
      },
      {
        heading: '4. Security Incident Governance',
        body: 'Verified security anomalies are logged, investigated, and communicated promptly in accordance with statutory timelines.',
        icon: 'shield',
      },
    ],
  },
  {
    portal: 'patient',
    label: 'Patient Portal',
    termsSubtitle: 'Patient Health Wallet & Personal Health Record Terms',
    termsBadge: 'Patient-Owned Records',
    termsSummary:
      'These Terms apply specifically to your Patient Portal account governing your personal ABHA health wallet, vitals tracking, e-prescription orders, tele-consultations, and family caregiver links.',
    termsSections: [
      {
        heading: '1. Personal Health Wallet Ownership',
        body: 'You retain full legal ownership over medical reports, lab scans, vitals logs, allergies, and prescriptions uploaded or received inside your Patient Portal.',
        icon: 'check',
      },
      {
        heading: '2. Email OTP & Account Verification',
        body: 'Patient registration requires 5-minute OTP email verification and password protection to safeguard personal health records and ABHA-linked medical timelines.',
        icon: 'key',
      },
      {
        heading: '3. Tele-Consultation & AI Health Assistant',
        body: 'AI health summaries, OCR prescription extraction, and diet insights support wellness tracking and do not replace direct examination by a registered physician or emergency response (108 / 112).',
        icon: 'activity',
      },
      {
        heading: '4. Pharmacy Refills & Caregiver Authorizations',
        body: 'You authorize MediCare to transmit only the selected prescription items to your chosen licensed pharmacy and to grant read/manage scopes solely to caregivers you explicitly approve.',
        icon: 'scale',
      },
    ],
    abdmSubtitle: 'ABHA Health Locker & Patient Consent Protocol',
    abdmBadge: 'Patient Consent Control',
    abdmSummary:
      'Your Patient Portal implements the ABDM Consent Manager standard, ensuring you decide which doctor, caregiver, pharmacy, or insurer accesses your health records and for how long.',
    abdmSections: [
      {
        heading: '1. 14-Digit ABHA Identifier Linkage',
        body: 'Your digital health profile maps lab diagnostics, prescriptions, and discharge summaries to your verified ABHA ID for seamless portability across hospitals.',
        icon: 'shield',
      },
      {
        heading: '2. Granular QR Pass & Time-Bound Sharing',
        body: 'QR Health Passes and share tokens grant doctors temporary, revocable views of specific medical records—never blanket permanent access without your approval.',
        icon: 'key',
      },
      {
        heading: '3. Emergency SOS Break-Glass Profile',
        body: 'When SOS alerts are triggered, emergency responders receive only essential survival metadata (blood group, critical allergies, emergency contacts, and live location if permitted).',
        icon: 'activity',
      },
      {
        heading: '4. Access Transparency Log',
        body: 'You can inspect every doctor scan, caregiver request, and record access timestamp inside your Security & Consent logs.',
        icon: 'eye',
      },
    ],
    privacySubtitle: 'Patient Medical Data Confidentiality & Privacy Policy',
    privacyBadge: 'Patient Privacy First',
    privacySummary:
      'Your medical history, vitals, medications, and family messages are strictly confidential. MediCare isolates Patient data from unauthorized portals and never sells patient records.',
    privacySections: [
      {
        heading: '1. Health Information Collected',
        body: 'Demographic info, blood group, vitals (BP, SpO2, HR, BMI), allergies, chronic conditions, uploaded PDFs/images, and medication schedules stored strictly for your care.',
        icon: 'file',
      },
      {
        heading: '2. Strict Consent Before Sharing',
        body: 'Doctors, nurses, caregivers, and insurance providers cannot inspect your records unless you approve their access request or initiate a consultation/claim.',
        icon: 'lock',
      },
      {
        heading: '3. Right to Revoke & Deactivate',
        body: 'You may revoke any caregiver or physician link instantly and export or deactivate your account from Privacy & Security settings.',
        icon: 'check',
      },
    ],
  },
  {
    portal: 'doctor',
    label: 'Doctor Portal',
    termsSubtitle: 'Physician Clinical Workspace & Tele-Medicine Terms',
    termsBadge: 'NMC / SMC Licensed Clinicians',
    termsSummary:
      'These Terms govern Physician access to patient consultations, diagnostic record reviews, digital prescription authoring, and live video tele-medicine inside the MediCare Doctor Portal.',
    termsSections: [
      {
        heading: '1. Active Medical Registration Warranty',
        body: 'By registering as a Physician, you warrant that your NMC / State Medical Council registration number and clinical qualifications are valid, active, and in good standing.',
        icon: 'scale',
      },
      {
        heading: '2. Patient-Consented Record Access Only',
        body: 'Physicians may access patient files exclusively through approved Patient Access Requests, active consultations, or verified QR Health Pass scans for genuine clinical care.',
        icon: 'shield',
      },
      {
        heading: '3. E-Prescription & Clinical Responsibility',
        body: 'Every digital prescription, dosage instruction, and diagnostic order issued through the Doctor Portal carries your verified clinical signature and professional responsibility.',
        icon: 'activity',
      },
      {
        heading: '4. Portal Security & Confidentiality',
        body: 'Clinicians must verify identity via email OTP, keep consultation rooms confidential, and prevent unauthorized third-party viewing of patient charts.',
        icon: 'key',
      },
    ],
    abdmSubtitle: 'HPR Clinician Registry & ABDM E-Prescription Protocol',
    abdmBadge: 'HPR Clinical Protocol',
    abdmSummary:
      'Doctor Portal workflows comply with ABDM Healthcare Professionals Registry (HPR) standards for verifiable tele-consultations, consent-scoped record inspection, and structured digital prescriptions.',
    abdmSections: [
      {
        heading: '1. HPR & Medical Council Linkage',
        body: 'Physician accounts bind clinical actions to your verified NMC/SMC Registration No. and optional HPR address for trusted cross-facility verification.',
        icon: 'shield',
      },
      {
        heading: '2. Scoped Consultation Access',
        body: 'Patient record access granted via QR scan or consent request expires automatically per patient policy and logs every record viewed.',
        icon: 'eye',
      },
      {
        heading: '3. Interoperable Structured Prescriptions',
        body: 'Issued prescriptions use standardized drug, dosage, and frequency fields so patient-selected pharmacies can dispense safely and accurately.',
        icon: 'activity',
      },
    ],
    privacySubtitle: 'Physician Credential & Clinical Consultation Privacy Policy',
    privacyBadge: 'Clinical Secrecy',
    privacySummary:
      'Doctor Portal data protection safeguards both clinician registry credentials and sensitive patient consultation transcripts, prescriptions, and shared diagnostics.',
    privacySections: [
      {
        heading: '1. Clinician Data & Verification Records',
        body: 'Registration numbers, hospital affiliations, specializations, and verification emails are stored securely for licensing verification and appointment discovery.',
        icon: 'file',
      },
      {
        heading: '2. Zero Unauthorized Chart Retention',
        body: 'Patient diagnostic documents reviewed during tele-consultation remain encrypted within the clinical session and must not be exported to unsecured personal devices.',
        icon: 'lock',
      },
      {
        heading: '3. Consultation & Audit Traceability',
        body: 'Doctor-patient consultation messages, shared documents, and e-prescriptions are audit-logged for clinical continuity and medico-legal integrity.',
        icon: 'check',
      },
    ],
  },
  {
    portal: 'pharmacist',
    label: 'Pharmacist Portal',
    termsSubtitle: 'Pharmacy Store, Drug License & E-Dispense Terms',
    termsBadge: 'Form 20/21 & PCI Verified',
    termsSummary:
      'These Terms apply exclusively to Licensed Pharmacies and Pharmacists using the MediCare Pharmacist Portal for digital prescription fulfillment, billing, inventory control, and Schedule drug logging.',
    termsSections: [
      {
        heading: '1. Statutory Drug License & PCI Verification',
        body: 'By onboarding a Pharmacy, you certify that your Drug License (Form 20/21) and Registered Pharmacist State Pharmacy Council (PCI) registration number are valid, active, and legally authorized for retail/hospital dispensing.',
        icon: 'scale',
      },
      {
        heading: '2. Accurate Prescription Verification & Dispensing',
        body: 'Pharmacists must verify prescriber details, patient identity, dosage clarity, and drug-interaction warnings before marking any e-prescription order as Prepared, Ready, or Dispensed.',
        icon: 'activity',
      },
      {
        heading: '3. Schedule H / H1 / X & Narcotic Compliance',
        body: 'All controlled and scheduled medicines must be logged accurately in the Schedule Drug Audit register with prescription references, batch numbers, and quantity dispensed.',
        icon: 'file',
      },
      {
        heading: '4. Authentic Stock & Billing Integrity',
        body: 'Pharmacies agree not to dispense expired, counterfeit, or unverified inventory and to issue transparent itemized invoices matching fulfilled items.',
        icon: 'check',
      },
    ],
    abdmSubtitle: 'ABDM E-Prescription & Dispense Gateway Protocol',
    abdmBadge: 'PCI Dispense Gateway',
    abdmSummary:
      'The Pharmacist Portal follows ABDM e-prescription validation standards, enforcing strict order-scoped prescription access, Schedule drug audit logs, and real-time status telemetry.',
    abdmSections: [
      {
        heading: '1. Prescription-Scoped Patient Visibility',
        body: 'Pharmacies only view the prescription items, delivery address, and safety allergy flags relevant to an active order—never unrelated patient medical histories.',
        icon: 'shield',
      },
      {
        heading: '2. Drug Interaction & Safety Checks',
        body: 'Automated interaction alerts highlight contraindications so the licensed pharmacist can consult the prescribing physician or patient prior to dispense.',
        icon: 'activity',
      },
      {
        heading: '3. Immutable Dispense & Invoice Audit',
        body: 'Every status transition, Schedule drug entry, and pharmacy invoice generates a traceable audit record tied to the store’s Drug License and PCI registration.',
        icon: 'eye',
      },
    ],
    privacySubtitle: 'Pharmacy Store & Patient Prescription Privacy Policy',
    privacyBadge: 'Rx Data Protection',
    privacySummary:
      'MediCare protects pharmacy commercial records, supplier orders, and patient prescription details through strict pharmacist-portal isolation and encrypted order transmission.',
    privacySections: [
      {
        heading: '1. Pharmacy License & Store Metadata',
        body: 'Store address, hotline, Drug License Form 20/21, PCI registration, inventory, and supplier invoices are restricted solely to your authorized pharmacy portal.',
        icon: 'lock',
      },
      {
        heading: '2. Patient Prescription Confidentiality',
        body: 'Patient prescriptions, contact numbers, and order messages may be used strictly for fulfilling and delivering ordered medicines.',
        icon: 'shield',
      },
      {
        heading: '3. Payment & Settlement Security',
        body: 'Pharmacy payment records and tax invoices are protected with role-scoped access controls and never shared with competing pharmacies.',
        icon: 'check',
      },
    ],
  },
  {
    portal: 'nurse',
    label: 'Nurse Portal',
    termsSubtitle: 'Nursing Care Team, Vitals Charting & Ward Terms',
    termsBadge: 'State Nursing Council Verified',
    termsSummary:
      'These Terms govern Registered Nurses and Care Team personnel recording patient vitals, administering ward care notes, managing restock requests, and supporting clinical alerts.',
    termsSections: [
      {
        heading: '1. Nursing Council Credential Warranty',
        body: 'Nurses confirm that their State Nursing Council registration number, clinical qualification, and institutional/home-visit authorization are current and valid.',
        icon: 'scale',
      },
      {
        heading: '2. Accurate Vitals & Ward Care Documentation',
        body: 'All recorded vitals (BP, SpO2, temperature, heart rate), ward notes, and patient observations must be entered promptly and accurately under assigned care workflows.',
        icon: 'activity',
      },
      {
        heading: '3. Clinical Escalation Protocol',
        body: 'Critical vital thresholds and clinical alerts must be escalated immediately to the supervising physician or emergency care team.',
        icon: 'shield',
      },
    ],
    abdmSubtitle: 'ABDM Nursing Telemetry & Care Coordination Protocol',
    abdmBadge: 'Clinical Care Protocol',
    abdmSummary:
      'Nurse Portal actions follow ABDM-aligned clinical attribution standards, timestamping every vitals observation, ward note, and ward inventory restock request.',
    abdmSections: [
      {
        heading: '1. Attributed Vitals & Care Logs',
        body: 'Every vital reading and ward note recorded through the Nurse Portal is attributed to the authenticated clinician profile for continuity across shifts.',
        icon: 'eye',
      },
      {
        heading: '2. Authorized Patient Assignment',
        body: 'Nurses access only patients assigned under their hospital unit, doctor collaboration, or authorized home-visit schedule.',
        icon: 'shield',
      },
      {
        heading: '3. Supply & Medication Safety Tracking',
        body: 'Ward nursing inventory adjustments and restock requests maintain clean clinical supply traceability.',
        icon: 'check',
      },
    ],
    privacySubtitle: 'Nursing Care & Bedside Patient Privacy Policy',
    privacyBadge: 'Bedside Confidentiality',
    privacySummary:
      'Clinical vitals, ward notes, and home-visit patient addresses remain protected within encrypted Nurse Portal sessions and are never shared externally.',
    privacySections: [
      {
        heading: '1. Patient Care & Home-Visit Discretion',
        body: 'Patient contact details, diagnostic summaries, and ward observations must be handled with strict clinical confidentiality both in-facility and during home care.',
        icon: 'lock',
      },
      {
        heading: '2. Nurse Identity & Shift Records',
        body: 'Your nursing registration number, specialty, and shift assignment records are isolated to administrative credentialing and care coordination.',
        icon: 'file',
      },
    ],
  },
  {
    portal: 'caregiver',
    label: 'Caregiver Portal',
    termsSubtitle: 'Family Guardian & Assisted Caregiver Terms',
    termsBadge: 'Patient Consent Linked',
    termsSummary:
      'These Terms govern Family Members and Authorized Caregivers supporting dependent patients with daily care tasks, medication adherence, appointment coordination, and emergency alerts.',
    termsSections: [
      {
        heading: '1. Explicit Patient Authorization Requirement',
        body: 'Caregiver access to any patient profile requires explicit patient consent approval (via ABHA link or patient approval) and remains bounded by the granted access level.',
        icon: 'shield',
      },
      {
        heading: '2. Fiduciary Care Duty & Accurate Logging',
        body: 'Caregivers agree to act in the patient’s best health interest when logging medication doses, daily care tasks, or vitals readings.',
        icon: 'check',
      },
      {
        heading: '3. Revocable Guardian Access',
        body: 'The linked patient (or legal representative) may modify permissions or revoke caregiver access at any time without prior notice.',
        icon: 'key',
      },
    ],
    abdmSubtitle: 'ABDM Consent-Linked Care Circle Protocol',
    abdmBadge: 'Care Circle Guardian',
    abdmSummary:
      'The Caregiver Portal implements consent-gated guardian access aligned with ABDM standards, separating View-Only vs Manage scopes and logging shared family notifications.',
    abdmSections: [
      {
        heading: '1. Scope-Bounded Record Views',
        body: 'Caregivers see only the dashboards, medications, and records permitted by the patient’s active link consent status.',
        icon: 'lock',
      },
      {
        heading: '2. Emergency Alert & Dose Tracking Telemetry',
        body: 'SOS alerts and missed-dose notifications dispatch promptly to primary linked caregivers while preserving timestamped accountability.',
        icon: 'activity',
      },
    ],
    privacySubtitle: 'Family Care Circle Privacy & Consent Policy',
    privacyBadge: 'Guardian Privacy',
    privacySummary:
      'Family messages, shared medication schedules, and patient vitals inside the Caregiver Portal are encrypted and never exposed outside approved family links.',
    privacySections: [
      {
        heading: '1. Caregiver Identity Verification',
        body: 'Relationship details, email OTP verification, and optional ID references protect patients against unauthorized third-party linking.',
        icon: 'file',
      },
      {
        heading: '2. Respect for Patient Autonomy',
        body: 'Caregivers must not share patient records, screenshots, or health details outside the authorized care team and family circle.',
        icon: 'shield',
      },
    ],
  },
  {
    portal: 'insurance',
    label: 'Insurance / TPA Portal',
    termsSubtitle: 'Insurer & TPA Clearinghouse Agreement (IRDAI)',
    termsBadge: 'IRDAI & Cashless Compliant',
    termsSummary:
      'These Terms apply to Insurance Providers, Third-Party Administrators (TPAs), and Claims Officers reviewing policies, processing pre-authorizations, and settling healthcare claims on MediCare.',
    termsSections: [
      {
        heading: '1. IRDAI Clearinghouse Authority',
        body: 'By registering an Insurance / TPA account, you certify valid IRDAI authorization and corporate authority to adjudicate health policies, pre-authorizations, and settlements.',
        icon: 'scale',
      },
      {
        heading: '2. Policy & Claims Adjudication Integrity',
        body: 'Pre-authorization approvals, claim assessments, and bank settlement updates must follow statutory settlement timelines and documented clinical criteria.',
        icon: 'check',
      },
      {
        heading: '3. Strict Purpose Limitation',
        body: 'Clinical summaries attached to claims may be used solely for policy verification and claim settlement—never for unauthorized underwriting or marketing.',
        icon: 'shield',
      },
    ],
    abdmSubtitle: 'HCX / ABDM Health Claims Exchange Protocol',
    abdmBadge: 'Clearinghouse Protocol',
    abdmSummary:
      'Insurance Portal claims and cashless pre-auth exchanges align with ABDM Health Claims Exchange (HCX) security standards for verifiable, consent-based claims adjudication.',
    abdmSections: [
      {
        heading: '1. Claim-Scoped Medical Verification',
        body: 'Claims officers receive access strictly to documents, discharge summaries, and billing artifacts submitted for active claims or pre-auth requests.',
        icon: 'lock',
      },
      {
        heading: '2. Immutable Pre-Auth & Settlement Audit',
        body: 'Every cashless guarantee letter, adjudication decision, and settlement payout status is logged with officer ID and timestamp.',
        icon: 'eye',
      },
    ],
    privacySubtitle: 'Policyholder Financial & Medical Claims Privacy Policy',
    privacyBadge: 'Claims Confidentiality',
    privacySummary:
      'MediCare enforces strict isolation between insurer organizations so policyholder benefits, TPA settings, claims files, and payouts remain confidential.',
    privacySections: [
      {
        heading: '1. Policyholder & Family Member Privacy',
        body: 'Insurer portals protect subscriber coverage details, dependent rosters, and premium histories using encrypted portal-isolated sessions.',
        icon: 'lock',
      },
      {
        heading: '2. Statutory Audit & Retention',
        body: 'Claims documents and settlement audit trails are maintained securely in compliance with insurance regulatory retention rules.',
        icon: 'file',
      },
    ],
  },
  {
    portal: 'hospital',
    label: 'Hospital Portal',
    termsSubtitle: 'Hospital & Medical Facility Network Agreement',
    termsBadge: 'NABH & HFR Facility Standard',
    termsSummary:
      'These Terms govern Hospitals, Clinics, and Medical Centers onboarding into the MediCare Hospital Portal for institutional management, clinical staff coordination, and bed/operations telemetry.',
    termsSections: [
      {
        heading: '1. Facility Registration & Administrative Authority',
        body: 'The onboarding administrator certifies legal authority to represent the healthcare facility and confirms the accuracy of Facility Code, Accreditation (e.g., NABH/JCI), bed capacity, and contact records.',
        icon: 'scale',
      },
      {
        heading: '2. Directorate Verification & Approval',
        body: 'Newly registered hospital facilities undergo review and approval before full clinical directory listing and institutional portal activation.',
        icon: 'check',
      },
      {
        heading: '3. Multi-Department Data Governance',
        body: 'Hospital administrators must provision staff access responsibly and enforce strict patient privacy across inpatient, outpatient, and emergency units.',
        icon: 'shield',
      },
    ],
    abdmSubtitle: 'HFR Institutional Interoperability & Facility Protocol',
    abdmBadge: 'ABDM Facility Network',
    abdmSummary:
      'Hospital Portal operations align with ABDM Health Facility Registry (HFR) guidelines for accredited care delivery, interoperable discharge summaries, and audited institutional access.',
    abdmSections: [
      {
        heading: '1. Verified Facility Registry Mapping',
        body: 'Approved hospitals receive verified facility badges, searchable hospital directory profiles, and department-level care integration.',
        icon: 'activity',
      },
      {
        heading: '2. Patient-Approved Record Exchange',
        body: 'Hospital staff and doctors access patient longitudinal records solely under approved ABDM consent tokens or emergency protocols.',
        icon: 'eye',
      },
    ],
    privacySubtitle: 'Hospital Facility & Institutional Data Privacy Policy',
    privacyBadge: 'Facility Isolation',
    privacySummary:
      'Each registered hospital operates in an isolated institutional tenant protecting facility credentials, staff directories, and patient operational telemetry.',
    privacySections: [
      {
        heading: '1. Facility & Administrator Security',
        body: 'Hospital administrator emails, credentials, and operational KPIs are segregated by facility ID and protected from unauthorized external access.',
        icon: 'lock',
      },
      {
        heading: '2. Patient Review & Public Listing Governance',
        body: 'Public hospital profiles expose only approved directory attributes (name, city, accreditation, facilities) while keeping internal clinical telemetry private.',
        icon: 'file',
      },
    ],
  },
  {
    portal: 'admin',
    label: 'Admin Directorate Console',
    termsSubtitle: 'System Administrator & Directorate Governance Terms',
    termsBadge: 'Privileged RBAC Governance',
    termsSummary:
      'These Terms govern System Administrators and Super Administrators operating the MediCare Admin Console for user verification, hospital approvals, RBAC policies, and global platform settings.',
    termsSections: [
      {
        heading: '1. Fiduciary Privilege & Least-Privilege Conduct',
        body: 'Administrative privileges, hardware/security keys, and RBAC controls may be exercised strictly for legitimate platform operations, compliance verification, and incident response.',
        icon: 'scale',
      },
      {
        heading: '2. View-Only vs Super Admin Boundaries',
        body: 'Role-based mutating restrictions apply automatically; secondary view-only accounts cannot alter system configurations, legal documents, or global security mandates.',
        icon: 'shield',
      },
      {
        heading: '3. Mandatory Audit Accountability',
        body: 'Every administrative approval, suspension, RBAC matrix edit, maintenance mode toggle, and legal document update is permanently logged.',
        icon: 'eye',
      },
    ],
    abdmSubtitle: 'ABDM Platform Security & Governance Protocol',
    abdmBadge: 'Directorate Governance',
    abdmSummary:
      'Admin Directorate operations enforce ABDM system-wide compliance, mandatory 2FA policies, facility vetting standards, and immutable security audit monitoring.',
    abdmSections: [
      {
        heading: '1. Provider & Facility Vetting Integrity',
        body: 'Admins verify doctor, pharmacist, nurse, insurer, and hospital credentials against statutory records prior to granting elevated clinical access.',
        icon: 'check',
      },
      {
        heading: '2. Global Policy & Legal Version Control',
        body: 'Updates to platform settings, security timeouts, and MySQL legal compliance documents take effect with tracked version history and author attribution.',
        icon: 'key',
      },
    ],
    privacySubtitle: 'Administrative Access & Audit Privacy Policy',
    privacyBadge: 'Zero Silent Access',
    privacySummary:
      'MediCare enforces strict administrative privacy guardrails so privileged operators monitor platform health without exposing private patient clinical narratives unnecessarily.',
    privacySections: [
      {
        heading: '1. Logged Directorate Access',
        body: 'All Admin Console logins, session revocations, and configuration changes are stamped with operator identity and timestamp in immutable audit logs.',
        icon: 'lock',
      },
      {
        heading: '2. Separation of Clinical & Operational Metadata',
        body: 'System health metrics, user directory reviews, and compliance audits operate without revealing decrypted private patient-doctor consultations.',
        icon: 'shield',
      },
    ],
  },
];

export const normalizeLegalPortal = (rawPortal?: string): string => {
  const val = (rawPortal || '').toLowerCase().trim();
  if (!val) return 'general';
  if (val === 'all') return 'all';
  if (val === 'insurance_provider' || val === 'tpa') return 'insurance';
  if (val === 'super_admin' || val === 'superadmin' || val === 'super-admin') return 'admin';
  if (val === 'user' || val === 'patients') return 'patient';
  if (val === 'doctors') return 'doctor';
  if (val === 'nurses') return 'nurse';
  if (val === 'pharmacists' || val === 'pharmacy') return 'pharmacist';
  if (val === 'caregivers') return 'caregiver';
  if (val === 'hospitals') return 'hospital';
  if ((SUPPORTED_LEGAL_PORTALS as readonly string[]).includes(val)) return val;
  return 'general';
};

const parseSections = (rawJson: string): LegalSection[] => {
  try {
    const parsed = JSON.parse(rawJson);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const toDTO = (doc: any): LegalDocumentDTO => ({
  id: doc.id,
  portal: doc.portal || 'general',
  slug: doc.slug,
  title: doc.title,
  subtitle: doc.subtitle ?? null,
  badgeText: doc.badgeText ?? null,
  version: doc.version,
  effectiveDate: doc.effectiveDate,
  summaryBanner: doc.summaryBanner,
  sections: parseSections(doc.sectionsJson),
  displayOrder: doc.displayOrder,
  updatedAt: doc.updatedAt instanceof Date ? doc.updatedAt.toISOString() : String(doc.updatedAt),
});

export class LegalService {
  private static seedingPromise: Promise<void> | null = null;

  /**
   * Ensure all portal-specific legal documents exist in MySQL `legal_documents`
   * without overwriting any customizations saved by administrators.
   */
  static async ensureSeeded(): Promise<void> {
    const expectedCount = PORTAL_BLUEPRINTS.length * 3;
    const existingCount = await prisma.legalDocument.count();
    if (existingCount >= expectedCount) return;

    if (this.seedingPromise) {
      await this.seedingPromise;
      return;
    }

    this.seedingPromise = (async () => {
      try {
        for (const bp of PORTAL_BLUEPRINTS) {
          const docsForPortal = [
            {
              portal: bp.portal,
              slug: 'terms',
              title: `${bp.label} — Terms of Service`,
              subtitle: bp.termsSubtitle,
              badgeText: bp.termsBadge,
              version: '2026.1',
              effectiveDate: 'January 1, 2026',
              summaryBanner: bp.termsSummary,
              sectionsJson: JSON.stringify(bp.termsSections),
              displayOrder: 1,
            },
            {
              portal: bp.portal,
              slug: 'abdm',
              title: 'ABDM Healthcare Protocol',
              subtitle: bp.abdmSubtitle,
              badgeText: bp.abdmBadge,
              version: '2026.1',
              effectiveDate: 'January 1, 2026',
              summaryBanner: bp.abdmSummary,
              sectionsJson: JSON.stringify(bp.abdmSections),
              displayOrder: 2,
            },
            {
              portal: bp.portal,
              slug: 'privacy',
              title: `${bp.label} — Privacy Policy`,
              subtitle: bp.privacySubtitle,
              badgeText: bp.privacyBadge,
              version: '2026.1',
              effectiveDate: 'January 1, 2026',
              summaryBanner: bp.privacySummary,
              sectionsJson: JSON.stringify(bp.privacySections),
              displayOrder: 3,
            },
          ];

          for (const item of docsForPortal) {
            await prisma.legalDocument.upsert({
              where: {
                portal_slug: {
                  portal: item.portal,
                  slug: item.slug,
                },
              },
              update: {},
              create: {
                ...item,
                isActive: true,
                updatedBy: 'SYSTEM_SEED',
              },
            });
          }
        }
      } finally {
        this.seedingPromise = null;
      }
    })();

    await this.seedingPromise;
  }

  /**
   * Fetch active legal documents from MySQL filtered by portal (or 'all' for admin manager)
   */
  static async getAllDocuments(rawPortal?: string): Promise<LegalDocumentDTO[]> {
    await this.ensureSeeded();
    const portal = normalizeLegalPortal(rawPortal);

    if (portal === 'all') {
      const allDocs = await prisma.legalDocument.findMany({
        where: { isActive: true },
        orderBy: [{ portal: 'asc' }, { displayOrder: 'asc' }],
      });
      return allDocs.map(toDTO);
    }

    const portalDocs = await prisma.legalDocument.findMany({
      where: { isActive: true, portal },
      orderBy: { displayOrder: 'asc' },
    });

    if (portalDocs.length > 0) {
      return portalDocs.map(toDTO);
    }

    // Fallback to 'general' portal rows in MySQL if a custom portal had none
    const fallbackDocs = await prisma.legalDocument.findMany({
      where: { isActive: true, portal: 'general' },
      orderBy: { displayOrder: 'asc' },
    });
    return fallbackDocs.map(toDTO);
  }

  /**
   * Fetch a single active legal document by portal & slug ('terms' | 'abdm' | 'privacy')
   */
  static async getDocumentBySlug(slug: string, rawPortal?: string): Promise<LegalDocumentDTO | null> {
    await this.ensureSeeded();
    const normalizedSlug = slug.toLowerCase().trim();
    const portal = normalizeLegalPortal(rawPortal);

    const doc = await prisma.legalDocument.findUnique({
      where: {
        portal_slug: {
          portal: portal === 'all' ? 'general' : portal,
          slug: normalizedSlug,
        },
      },
    });
    if (!doc || !doc.isActive) return null;
    return toDTO(doc);
  }

  /**
   * Update a portal-specific legal document in MySQL (Admin / Super Admin)
   */
  static async updateDocument(
    slug: string,
    payload: {
      portal?: string;
      title?: string;
      subtitle?: string;
      badgeText?: string;
      version?: string;
      effectiveDate?: string;
      summaryBanner?: string;
      sections?: LegalSection[];
      isActive?: boolean;
    },
    updatedBy?: string,
    rawPortal?: string
  ): Promise<LegalDocumentDTO> {
    await this.ensureSeeded();
    const normalizedSlug = slug.toLowerCase().trim();
    const portal = normalizeLegalPortal(rawPortal || payload.portal);
    const targetPortal = portal === 'all' ? 'general' : portal;

    const existing = await prisma.legalDocument.findUnique({
      where: {
        portal_slug: {
          portal: targetPortal,
          slug: normalizedSlug,
        },
      },
    });
    if (!existing) {
      const err: any = new Error(`Legal document '${normalizedSlug}' for portal '${targetPortal}' not found`);
      err.statusCode = 404;
      throw err;
    }

    const updated = await prisma.legalDocument.update({
      where: { id: existing.id },
      data: {
        title: payload.title !== undefined ? payload.title.trim() : existing.title,
        subtitle: payload.subtitle !== undefined ? payload.subtitle.trim() : existing.subtitle,
        badgeText: payload.badgeText !== undefined ? payload.badgeText.trim() : existing.badgeText,
        version: payload.version !== undefined ? payload.version.trim() : existing.version,
        effectiveDate: payload.effectiveDate !== undefined ? payload.effectiveDate.trim() : existing.effectiveDate,
        summaryBanner: payload.summaryBanner !== undefined ? payload.summaryBanner.trim() : existing.summaryBanner,
        sectionsJson: payload.sections !== undefined ? JSON.stringify(payload.sections) : existing.sectionsJson,
        isActive: payload.isActive !== undefined ? payload.isActive : existing.isActive,
        updatedBy: updatedBy || 'ADMIN',
      },
    });

    return toDTO(updated);
  }
}
