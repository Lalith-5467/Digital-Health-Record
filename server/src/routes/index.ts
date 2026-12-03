import { Router } from 'express';
import healthRoutes from './health.routes';
import authRoutes from './auth.routes';
import profileRoutes from './profile.routes';
import adminRoutes from './admin.routes';
import medicalRecordRoutes from './medicalRecord.routes';
import prescriptionRoutes from './prescription.routes';
import pharmacyRoutes from './pharmacy.routes';
import pharmacyOrderRoutes from './pharmacyOrder.routes';
import appointmentRoutes from './appointment.routes';
import vitalRoutes from './vital.routes';
import reminderRoutes from './reminder.routes';
import medicineRoutes from './medicine.routes';
import notificationRoutes from './notification.routes';
import dashboardRoutes from './dashboard.routes';
import clinicalRoutes from './clinical.routes';
import healthShareRoutes from './healthShare.routes';
import insuranceRoutes from './insurance.routes';
import caregiverRoutes from './caregiver.routes';
import consultationRoutes from './consultation.routes';
import videoConsultationRoutes from './videoConsultation.routes';
import doctorDashboardRoutes from './doctorDashboard.routes';
import nutritionRoutes from './nutrition.routes';
import dietRoutes from './diet.routes';
import videoRoutes from './video.routes';
import adminHealthVideoRoutes from './adminHealthVideo.routes';
import patientHealthTopicRoutes from './patientHealthTopic.routes';
import healthShortsRoutes from './healthShorts.routes';
import settingsRoutes from './settings.routes';
import uploadRoutes from './upload.routes';
import patientClinicalRoutes from './patientClinical.routes';
import pharmacyOpsRoutes from './pharmacyOps.routes';
import nurseOpsRoutes from './nurseOps.routes';
import patientExtendedRoutes from './patientExtended.routes';

const router = Router();

// Base API Index
router.get('/', (_req, res) => {
  res.status(200).json({
    success: true,
    name: 'MediCare Digital Health Record (DHR) API Gateway',
    version: '1.0.0',
    status: 'online',
    timestamp: new Date().toISOString(),
  });
});

// Health Check APIs
router.use('/health', healthRoutes);

// Authentication APIs
router.use('/auth', authRoutes);

// Profile Management APIs
router.use('/profile', profileRoutes);

// Admin User Management APIs
router.use('/admin', adminRoutes);

// Admin Health Video APIs
router.use('/admin/health', adminHealthVideoRoutes);

// Medical Records APIs
router.use('/medical-records', medicalRecordRoutes);

// Prescription Management APIs
router.use('/prescriptions', prescriptionRoutes);

// Registered Pharmacy Network APIs
router.use('/pharmacies', pharmacyRoutes);
router.use('/pharmacy', pharmacyRoutes);

// Pharmacy Order Routing APIs
router.use('/pharmacy-orders', pharmacyOrderRoutes);

// Appointments APIs
router.use('/appointments', appointmentRoutes);

// Vitals & Telemetry APIs
router.use('/vitals', vitalRoutes);

// Reminders & Follow-up Tracking APIs
router.use('/reminders', reminderRoutes);

// Medicines Inventory & Active Doses APIs
router.use('/medicines', medicineRoutes);

// Notifications APIs
router.use('/notifications', notificationRoutes);

// Dashboard Aggregates & Stats APIs
router.use('/dashboard', dashboardRoutes);

// Clinical Workflows APIs (Doctor & Nurse)
router.use('/clinical', clinicalRoutes);

// Secure QR & Health Share APIs
router.use('/health-share', healthShareRoutes);

// Insurance Policies, Claims & Settlements APIs
router.use('/insurance', insuranceRoutes);

// Caregiver Wards, Tasks & Telemetry APIs
router.use('/caregiver', caregiverRoutes);

// Consultation APIs
router.use('/consultations', consultationRoutes);
router.use('/video-consultations', videoConsultationRoutes);

// Doctor Dashboard APIs
router.use('/doctor/dashboard', doctorDashboardRoutes);

// Nutrition External Integration APIs
router.use('/nutrition', nutritionRoutes);

// Diet Meals APIs
router.use('/diet', dietRoutes);

// Health Videos APIs
router.use('/health-videos', videoRoutes);

// Dynamic Health Shorts APIs
router.use('/health-shorts', healthShortsRoutes);

// General Health Topics (public/authenticated read)
import { getAllHealthTopics } from '../controllers/healthTopic.controller';
import { authenticate } from '../middleware/auth.middleware';
import {
  downloadUploadByIdController,
  serveUploadByFileNameController,
} from '../controllers/document.controller';
router.get('/health-topics', authenticate, getAllHealthTopics);

// Patient Health Topics APIs
router.use('/patients/:patientId/health-topics', patientHealthTopicRoutes);

// Shared System Settings APIs
router.use('/settings', settingsRoutes);

// Secure File Upload & Authenticated Download APIs
router.use('/upload', uploadRoutes);
router.get('/uploads/file/:id', authenticate, downloadUploadByIdController);
router.get('/uploads/:fileName', authenticate, serveUploadByFileNameController);

// Patient Clinical History, Wellness, Emergency/SOS, Analytics Goals & Checkups
router.use('/patient-clinical', patientClinicalRoutes);

// Pharmacy Operations: Scoped Inventory, Invoices, Supplier POs, Schedule Audit, Interactions & Order Chat
router.use('/pharmacy-ops', pharmacyOpsRoutes);

// Nurse Operations: Inventory, Restock Requests, Clinical Alerts & Care Request Notes/Cancel
router.use('/nurse-ops', nurseOpsRoutes);

// Extended Patient Modules: Family Connect, Hospitals/Reviews, Lab Tests, Sanitation, Insights, Diet Assessment, AI Conversations
router.use('/patient-extended', patientExtendedRoutes);

export default router;
