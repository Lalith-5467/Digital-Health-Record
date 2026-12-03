import { Request, Response } from 'express';
import { prisma } from '../config/prisma';
import { Role } from '@prisma/client';
import { ClinicalAuthService } from '../services/clinicalAuth.service';

const HEALTH_TOPIC_SCOPES = ['Medical Records', 'Prescriptions', 'Basic Information'];

/**
 * GET /api/patients/:patientId/health-topics
 * Fetches the mapped health topics for a patient with strict consent/care authorization
 */
export const getPatientHealthTopics = async (req: Request, res: Response): Promise<void> => {
  try {
    const patientId = req.params.patientId as string;
    await ClinicalAuthService.assertPatientAccess(req.user!, patientId, {
      healthShareScopes: HEALTH_TOPIC_SCOPES,
      caregiverScope: 'healthRecords',
    });

    const topics = await prisma.patientHealthTopic.findMany({
      where: { patientId },
      include: {
        healthTopic: true
      },
      orderBy: { createdAt: 'desc' }
    });

    res.json({ success: true, data: topics });
  } catch (error: any) {
    const statusCode = error?.statusCode || 500;
    console.error('Error fetching patient health topics:', error);
    res.status(statusCode).json({ success: false, message: error.message });
  }
};

/**
 * POST /api/patients/:patientId/health-topics
 * Assigns a new health topic to a patient (authorized Doctor, Hospital-scoped Admin, or Super Admin)
 */
export const assignPatientHealthTopic = async (req: Request, res: Response): Promise<void> => {
  try {
    const patientId = req.params.patientId as string;
    const { healthTopicId, sourceType, sourceRecordId } = req.body;
    const user = req.user!;

    if (!healthTopicId) {
      res.status(400).json({ success: false, message: 'healthTopicId is required' });
      return;
    }

    if (user.role !== Role.DOCTOR && user.role !== Role.ADMIN && user.role !== Role.SUPER_ADMIN) {
      res.status(403).json({ success: false, message: 'Only clinicians or admins can assign health topics' });
      return;
    }

    await ClinicalAuthService.assertPatientAccess(user, patientId, {
      isWrite: true,
      allowNurse: false,
      allowCaregiver: false,
      healthShareScopes: HEALTH_TOPIC_SCOPES,
    });

    // Verify topic exists and is enabled
    const topic = await prisma.healthTopic.findUnique({ where: { id: healthTopicId } });
    if (!topic || !topic.enabled) {
      res.status(400).json({ success: false, message: 'Health topic not found or is disabled' });
      return;
    }

    const patientTopic = await prisma.patientHealthTopic.create({
      data: {
        patientId,
        healthTopicId,
        sourceType: sourceType || 'CLINICIAN_SELECTED',
        sourceRecordId,
        assignedBy: user.id
      }
    });

    res.status(201).json({ success: true, data: patientTopic });
  } catch (error: any) {
    if (error.code === 'P2002') {
      res.status(400).json({ success: false, message: 'This topic is already assigned to the patient' });
      return;
    }
    const statusCode = error?.statusCode || 500;
    console.error('Error assigning patient health topic:', error);
    res.status(statusCode).json({ success: false, message: error.message });
  }
};

/**
 * DELETE /api/patients/:patientId/health-topics/:topicId
 * Removes an assigned topic (authorized Doctor, Hospital-scoped Admin, or Super Admin)
 */
export const removePatientHealthTopic = async (req: Request, res: Response): Promise<void> => {
  try {
    const patientId = req.params.patientId as string;
    const topicId = req.params.topicId as string;
    const user = req.user!;

    if (user.role !== Role.DOCTOR && user.role !== Role.ADMIN && user.role !== Role.SUPER_ADMIN) {
      res.status(403).json({ success: false, message: 'Only clinicians or admins can remove health topics' });
      return;
    }

    await ClinicalAuthService.assertPatientAccess(user, patientId, {
      isWrite: true,
      allowNurse: false,
      allowCaregiver: false,
      healthShareScopes: HEALTH_TOPIC_SCOPES,
    });

    await prisma.patientHealthTopic.delete({
      where: {
        patientId_healthTopicId: {
          patientId,
          healthTopicId: topicId
        }
      }
    });

    res.json({ success: true, message: 'Topic removed successfully' });
  } catch (error: any) {
    if (error.code === 'P2025') {
      res.status(404).json({ success: false, message: 'Patient health topic not found' });
      return;
    }
    const statusCode = error?.statusCode || 500;
    console.error('Error removing patient health topic:', error);
    res.status(statusCode).json({ success: false, message: error.message });
  }
};
