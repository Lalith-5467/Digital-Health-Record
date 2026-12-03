import { Prisma, Role, ApprovalStatus } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { prisma } from '../config/prisma';
import { AppError } from '../middleware/errorHandler';
import { AuditService } from './audit.service';
import { formatOrderCode, formatPatientCode } from '../utils/idFormatters';

export interface UserQueryOptions {
  page?: number;
  limit?: number;
  role?: string;
  status?: string;
  search?: string;
  hospital?: string;
}

export interface HospitalRecord {
  id: string;
  hospitalId: string;
  name: string;
  code: string;
  city: string;
  state: string;
  address: string;
  contactPhone: string;
  email: string;
  adminName: string;
  adminEmail: string;
  bedCapacity: number;
  activeDoctors: number;
  activeNurses: number;
  activePatients: number;
  activePharmacists: number;
  activeCaregivers: number;
  insurancePartnersCount: number;
  status: 'Active' | 'Under Review' | 'Suspended';
  establishedYear: number;
  accreditation: string;
  departments: string[];
}

export class AdminService {
  /**
   * List users with pagination, filters, and safe projection
   */
  static async getUsers(options: UserQueryOptions, actor?: { id?: string; isHospitalAdmin?: boolean; managedHospitalId?: string; managedHospitalName?: string }) {
    const page = Math.max(1, Number(options.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(options.limit) || 20));
    const skip = (page - 1) * limit;

    const where: Prisma.UserWhereInput = {};

    // Hospital Administrator tenant isolation: Only view users belonging to their hospital facility
    if (actor?.isHospitalAdmin && actor?.managedHospitalName) {
      where.OR = [
        { id: actor.id },
        { department: actor.managedHospitalName },
        { doctor: { hospital: actor.managedHospitalName } },
        { nurse: { hospital: actor.managedHospitalName } },
        { pharmacist: { pharmacyName: actor.managedHospitalName } },
        { patient: { hospitalRef: { id: actor.managedHospitalId } } },
        { patient: { appointments: { some: { doctor: { hospital: actor.managedHospitalName } } } } },
        { managedHospitals: { some: { id: actor.managedHospitalId } } },
      ];
    }

    // Filter by role if specified
    if (options.role && Object.values(Role).includes(options.role.toUpperCase() as Role)) {
      where.role = options.role.toUpperCase() as Role;
    }

    // Filter by status (ACTIVE / INACTIVE or ApprovalStatus)
    if (options.status) {
      const upper = options.status.toUpperCase();
      if (upper === 'ACTIVE') where.isActive = true;
      else if (upper === 'INACTIVE') where.isActive = false;
      else if (upper === 'PENDING_REVIEW' || upper === 'PENDING') where.approvalStatus = ApprovalStatus.PENDING_REVIEW;
      else if (upper === 'APPROVED') where.approvalStatus = ApprovalStatus.APPROVED;
      else if (upper === 'REJECTED') where.approvalStatus = ApprovalStatus.REJECTED;
      else if (upper === 'SUSPENDED') where.approvalStatus = ApprovalStatus.SUSPENDED;
    }

    // Search by email
    if (options.search) {
      where.email = { contains: options.search };
    }

    const [total, users] = await Promise.all([
      prisma.user.count({ where }),
      prisma.user.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          email: true,
          role: true,
          fullName: true,
          department: true,
          designation: true,
          location: true,
          phoneNumber: true,
          abhaId: true,
          isActive: true,
          emailVerified: true,
          approvalStatus: true,
          isOriginalSuperAdmin: true,
          isViewOnly: true,
          createdAt: true,
          updatedAt: true,
          patient: {
            include: {
              hospitalRef: true,
            },
          },
          doctor: true,
          nurse: true,
          pharmacist: {
            include: {
              hospitalRef: true,
              pharmacy: true,
            },
          },
          caregiver: true,
          insuranceProvider: true,
          managedHospitals: true,
        } as any,
      }),
    ]);

    const formattedUsers = users.map((u: any) => {
      const profile =
        u.patient ||
        u.doctor ||
        u.nurse ||
        u.pharmacist ||
        u.caregiver ||
        u.insuranceProvider ||
        null;

      const managedHosp = Array.isArray(u.managedHospitals) && u.managedHospitals.length > 0
        ? u.managedHospitals[0].name
        : null;

      const hosp = managedHosp ||
        (u.doctor as any)?.hospital ||
        (u.nurse as any)?.hospital ||
        (u.pharmacist as any)?.hospitalRef?.name ||
        (u.pharmacist as any)?.pharmacyName ||
        (u.pharmacist as any)?.pharmacy?.name ||
        (u.patient as any)?.preferredHospital ||
        (u.patient as any)?.hospitalRef?.name ||
        (u.department && !u.department.toLowerCase().includes('directorate') && u.department !== 'System Administration' ? u.department : null);

      const enhancedPatient = u.patient
        ? {
            ...u.patient,
            patientNumber: formatPatientCode(u.patient.id, (u.patient as any).createdAt || u.createdAt),
            hospital: hosp || (u.patient as any)?.hospitalRef?.name || (u.patient as any)?.preferredHospital || null,
            preferredHospital: (u.patient as any)?.preferredHospital || hosp || (u.patient as any)?.hospitalRef?.name || null,
          }
        : null;

      const enhancedPharmacist = u.pharmacist
        ? {
            ...u.pharmacist,
            hospital: hosp || (u.pharmacist as any)?.hospitalRef?.name || (u.pharmacist as any)?.pharmacyName || null,
            hospitalName: hosp || (u.pharmacist as any)?.hospitalRef?.name || (u.pharmacist as any)?.pharmacyName || null,
          }
        : null;

      const effectiveApproval =
        (u.doctor as any)?.approvalStatus ||
        (u.nurse as any)?.approvalStatus ||
        (u.pharmacist as any)?.approvalStatus ||
        (u.insuranceProvider as any)?.approvalStatus ||
        u.approvalStatus ||
        (u.isActive ? ApprovalStatus.APPROVED : ApprovalStatus.PENDING_REVIEW);

      return {
        id: u.id,
        email: u.email,
        role: u.role,
        isOriginalSuperAdmin: Boolean(u.isOriginalSuperAdmin),
        isViewOnly: Boolean(u.isViewOnly || (u.role === Role.SUPER_ADMIN && !u.isOriginalSuperAdmin)),
        fullName: u.fullName,
        department: u.department,
        designation: u.designation,
        location: u.location,
        hospital: hosp,
        managedHospitals: u.managedHospitals,
        phone: u.phoneNumber,
        phoneNumber: u.phoneNumber,
        abhaId: u.abhaId,
        isActive: u.isActive,
        emailVerified: Boolean(u.emailVerified),
        approvalStatus: u.approvalStatus || effectiveApproval,
        profileApprovalStatus: effectiveApproval,
        status: u.isActive ? 'ACTIVE' : 'INACTIVE',
        createdAt: u.createdAt,
        updatedAt: u.updatedAt,
        profile,
        patient: enhancedPatient,
        doctor: u.doctor,
        nurse: u.nurse,
        pharmacist: enhancedPharmacist,
        caregiver: u.caregiver,
        insuranceProvider: u.insuranceProvider,
      };
    });

    return {
      users: formattedUsers,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1,
      },
    };
  }

  /**
   * Helper to verify if target user belongs to a hospital
   */
  static async checkUserHospitalAffiliation(userId: string, hospitalName?: string, hospitalId?: string): Promise<boolean> {
    if (!hospitalName && !hospitalId) return false;
    const target = await prisma.user.findUnique({
      where: { id: userId },
      include: {
        doctor: true,
        nurse: true,
        pharmacist: {
          include: {
            hospitalRef: true,
            pharmacy: true,
          },
        },
        patient: {
          include: {
            appointments: { include: { doctor: true } },
            medicalRecords: true,
          },
        },
      },
    });
    if (!target) return false;
    const hospName = hospitalName?.trim().toLowerCase();
    if (hospName) {
      if (target.doctor?.hospital?.trim().toLowerCase() === hospName) return true;
      if (target.nurse?.hospital?.trim().toLowerCase() === hospName) return true;
      if (target.pharmacist?.pharmacyName?.trim().toLowerCase() === hospName) return true;
      if (target.pharmacist?.hospitalRef?.name?.trim().toLowerCase() === hospName) return true;
      if (target.pharmacist?.pharmacy?.name?.trim().toLowerCase() === hospName) return true;
      if (target.department?.trim().toLowerCase() === hospName) return true;
      if (target.patient?.appointments?.some((a) => a.doctor?.hospital?.trim().toLowerCase() === hospName)) return true;
      if (target.patient?.medicalRecords?.some((m) => m.hospital?.trim().toLowerCase() === hospName)) return true;
    }
    if (hospitalId) {
      if (target.patient?.hospitalId === hospitalId) return true;
      if (target.doctor?.hospitalId === hospitalId) return true;
      if (target.nurse?.hospitalId === hospitalId) return true;
      if (target.pharmacist?.hospitalId === hospitalId) return true;
    }
    return false;
  }

  /**
   * Get single user with profile (excluding passwordHash)
   */
  static async getUserById(id: string, actor?: any) {
    const user = await prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        email: true,
        role: true,
        phoneNumber: true,
        abhaId: true,
        isActive: true,
        emailVerified: true,
        approvalStatus: true,
        createdAt: true,
        updatedAt: true,
        patient: {
          include: {
            appointments: { select: { doctor: { select: { hospital: true } } } },
            medicalRecords: { select: { hospital: true } },
          },
        },
        doctor: true,
        nurse: true,
        pharmacist: true,
        caregiver: true,
        insuranceProvider: true,
      },
    });

    if (!user) {
      const err: AppError = new Error(`User with ID ${id} not found`);
      err.statusCode = 404;
      throw err;
    }

    // Tenant isolation: Hospital Admin can only view themselves or staff/patients of their own hospital
    if (actor?.isHospitalAdmin && actor?.managedHospitalName) {
      if (user.id !== actor.id) {
        if (user.role === Role.ADMIN || user.role === Role.SUPER_ADMIN) {
          const err: AppError = new Error('Access denied: Hospital administrators cannot view platform administrative accounts');
          err.statusCode = 403;
          throw err;
        }

        const hospName = actor.managedHospitalName.trim().toLowerCase();
        const hospId = actor.managedHospitalId;
        const docMatch = user.doctor?.hospital?.trim().toLowerCase() === hospName || Boolean(hospId && user.doctor?.hospitalId === hospId);
        const nurseMatch = user.nurse?.hospital?.trim().toLowerCase() === hospName || Boolean(hospId && user.nurse?.hospitalId === hospId);
        const pharmMatch = user.pharmacist?.pharmacyName?.trim().toLowerCase() === hospName || Boolean(hospId && user.pharmacist?.hospitalId === hospId);
        const patientHospMatch = user.patient?.hospitalId && hospId && user.patient.hospitalId === hospId;
        const patientApptMatch = user.patient?.appointments?.some((a: any) => a.doctor?.hospital?.trim().toLowerCase() === hospName);
        const patientRecMatch = user.patient?.medicalRecords?.some((m: any) => m.hospital?.trim().toLowerCase() === hospName);

        if (!docMatch && !nurseMatch && !pharmMatch && !patientHospMatch && !patientApptMatch && !patientRecMatch) {
          const err: AppError = new Error('Access denied: Cannot view user details outside your hospital');
          err.statusCode = 403;
          throw err;
        }
      }
    }

    const profile =
      user.patient ||
      user.doctor ||
      user.nurse ||
      user.pharmacist ||
      user.caregiver ||
      user.insuranceProvider ||
      null;

    return {
      id: user.id,
      email: user.email,
      role: user.role,
      phone: user.phoneNumber,
      abhaId: user.abhaId,
      isActive: user.isActive,
      emailVerified: user.emailVerified,
      approvalStatus: user.approvalStatus,
      status: user.isActive ? 'ACTIVE' : 'INACTIVE',
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
      profile,
    };
  }

  /**
   * Activate or deactivate a user account
   */
  static async updateUserStatus(
    targetUserId: string,
    statusInput: string | boolean,
    actorId: string,
    ipAddress?: string,
    actorRole?: Role,
    actorIsOriginal?: boolean,
    actorIsViewOnly?: boolean,
    actorIsHospitalAdmin?: boolean,
    actorHospitalId?: string,
    actorHospitalName?: string
  ) {
    if (actorIsViewOnly) {
      const err: AppError = new Error('Access denied: Secondary Super Admin accounts have view-only clearance and cannot change user status');
      err.statusCode = 403;
      throw err;
    }

    const user = await prisma.user.findUnique({ where: { id: targetUserId } });
    if (!user) {
      const err: AppError = new Error(`User with ID ${targetUserId} not found`);
      err.statusCode = 404;
      throw err;
    }

    if (actorIsHospitalAdmin) {
      if (user.role === Role.ADMIN || user.role === Role.SUPER_ADMIN) {
        const err: AppError = new Error('Access denied: Hospital administrators cannot modify administrative account status');
        err.statusCode = 403;
        throw err;
      }
      if (user.id !== actorId) {
        const isAffiliated = await AdminService.checkUserHospitalAffiliation(targetUserId, actorHospitalName, actorHospitalId);
        if (!isAffiliated) {
          const err: AppError = new Error('Access denied: Cannot change status of users outside your hospital');
          err.statusCode = 403;
          throw err;
        }
      }
    }

    if ((user as any).isOriginalSuperAdmin && !actorIsOriginal) {
      const err: AppError = new Error('Access denied: Cannot modify the status of the Original Root Super Admin account');
      err.statusCode = 403;
      throw err;
    }

    if (user.role === Role.SUPER_ADMIN && actorRole !== Role.SUPER_ADMIN) {
      const err: AppError = new Error('Access denied: Ordinary Admin cannot modify a Super Admin account status');
      err.statusCode = 403;
      throw err;
    }

    let isActive = true;
    if (typeof statusInput === 'boolean') {
      isActive = statusInput;
    } else if (typeof statusInput === 'string') {
      const upper = statusInput.toUpperCase();
      if (upper === 'INACTIVE') isActive = false;
      else if (upper === 'ACTIVE') isActive = true;
    }

    const updated = await prisma.user.update({
      where: { id: targetUserId },
      data: { isActive },
      select: {
        id: true,
        email: true,
        role: true,
        phoneNumber: true,
        abhaId: true,
        isActive: true,
        updatedAt: true,
      },
    });

    if (!isActive) {
      await prisma.userSession.updateMany({
        where: { userId: targetUserId, isRevoked: false },
        data: { isRevoked: true },
      });
    }

    await AuditService.log({
      userId: actorId,
      action: 'USER_STATUS_CHANGED',
      entityType: 'users',
      entityId: targetUserId,
      ipAddress,
      details: {
        previousStatus: user.isActive ? 'ACTIVE' : 'INACTIVE',
        newStatus: isActive ? 'ACTIVE' : 'INACTIVE',
      },
    });

    return {
      id: updated.id,
      email: updated.email,
      role: updated.role,
      phone: updated.phoneNumber,
      abhaId: updated.abhaId,
      status: updated.isActive ? 'ACTIVE' : 'INACTIVE',
      updatedAt: updated.updatedAt,
    };
  }

  /**
   * Approve, reject, suspend, or set pending review for a user & their clinical/provider profile
   */
  static async updateUserApprovalStatus(
    targetUserId: string,
    nextApprovalStatus: ApprovalStatus,
    reason: string | undefined,
    actorId: string,
    ipAddress?: string,
    actorRole?: Role,
    actorIsOriginal?: boolean,
    actorIsViewOnly?: boolean,
    actorIsHospitalAdmin?: boolean,
    actorHospitalId?: string,
    actorHospitalName?: string
  ) {
    if (actorIsViewOnly) {
      const err: AppError = new Error(
        'Access denied: Secondary Super Admin accounts have view-only clearance and cannot approve or reject users'
      );
      err.statusCode = 403;
      throw err;
    }

    const user = await prisma.user.findUnique({
      where: { id: targetUserId },
      include: {
        doctor: true,
        nurse: true,
        pharmacist: {
          include: {
            pharmacy: true,
          },
        },
        insuranceProvider: true,
      },
    });

    if (!user) {
      const err: AppError = new Error(`User with ID ${targetUserId} not found`);
      err.statusCode = 404;
      throw err;
    }

    if (actorIsHospitalAdmin) {
      if (user.role === Role.ADMIN || user.role === Role.SUPER_ADMIN) {
        const err: AppError = new Error(
          'Access denied: Hospital administrators cannot modify administrative account approvals'
        );
        err.statusCode = 403;
        throw err;
      }
      const isAffiliated = await AdminService.checkUserHospitalAffiliation(
        targetUserId,
        actorHospitalName,
        actorHospitalId
      );
      if (!isAffiliated) {
        const err: AppError = new Error(
          'Access denied: Hospital administrators can only review staff accounts belonging to their own hospital'
        );
        err.statusCode = 403;
        throw err;
      }
    }

    if (user.isOriginalSuperAdmin && !actorIsOriginal) {
      const err: AppError = new Error(
        'Access denied: Cannot modify the approval status of the Original Root Super Admin account'
      );
      err.statusCode = 403;
      throw err;
    }

    if (user.role === Role.SUPER_ADMIN && actorRole !== Role.SUPER_ADMIN) {
      const err: AppError = new Error('Access denied: Ordinary Admin cannot approve or suspend a Super Admin');
      err.statusCode = 403;
      throw err;
    }

    const nextActive = nextApprovalStatus === ApprovalStatus.APPROVED;

    const updated = await prisma.$transaction(async (tx) => {
      const u = await tx.user.update({
        where: { id: targetUserId },
        data: {
          approvalStatus: nextApprovalStatus,
          isActive: nextActive,
        },
        select: {
          id: true,
          email: true,
          role: true,
          isActive: true,
          emailVerified: true,
          approvalStatus: true,
          updatedAt: true,
        },
      });

      if (user.role === Role.DOCTOR && user.doctor) {
        await tx.doctor.update({
          where: { id: user.doctor.id },
          data: { approvalStatus: nextApprovalStatus },
        });
      } else if (user.role === Role.NURSE && user.nurse) {
        await tx.nurse.update({
          where: { id: user.nurse.id },
          data: { approvalStatus: nextApprovalStatus },
        });
      } else if (user.role === Role.PHARMACIST && user.pharmacist) {
        await tx.pharmacist.update({
          where: { id: user.pharmacist.id },
          data: { approvalStatus: nextApprovalStatus },
        });
        if (user.pharmacist.pharmacyId) {
          if (nextApprovalStatus === ApprovalStatus.APPROVED) {
            await tx.pharmacy.update({
              where: { id: user.pharmacist.pharmacyId },
              data: { isVerified: true, isActive: true, tieUpStatus: 'ACTIVE' },
            });
          } else {
            const otherApprovedCount = await tx.pharmacist.count({
              where: {
                pharmacyId: user.pharmacist.pharmacyId,
                userId: { not: targetUserId },
                approvalStatus: ApprovalStatus.APPROVED,
              },
            });
            if (otherApprovedCount === 0) {
              await tx.pharmacy.update({
                where: { id: user.pharmacist.pharmacyId },
                data: {
                  isVerified: false,
                  tieUpStatus: nextApprovalStatus === ApprovalStatus.PENDING_REVIEW ? 'PENDING' : 'SUSPENDED',
                },
              });
            }
          }
        }
      } else if (user.role === Role.INSURANCE_PROVIDER && user.insuranceProvider) {
        await tx.insuranceProvider.update({
          where: { id: user.insuranceProvider.id },
          data: { approvalStatus: nextApprovalStatus },
        });
      }

      if (!nextActive) {
        await tx.userSession.updateMany({
          where: { userId: targetUserId, isRevoked: false },
          data: { isRevoked: true },
        });
      }

      return u;
    });

    await AuditService.log({
      userId: actorId,
      action: 'USER_APPROVAL_UPDATED',
      entityType: 'users',
      entityId: targetUserId,
      ipAddress,
      details: {
        previousApprovalStatus: user.approvalStatus,
        newApprovalStatus: nextApprovalStatus,
        reason: reason?.trim() || null,
      },
    });

    return {
      id: updated.id,
      email: updated.email,
      role: updated.role,
      isActive: updated.isActive,
      emailVerified: updated.emailVerified,
      approvalStatus: updated.approvalStatus,
      status: updated.isActive ? 'ACTIVE' : 'INACTIVE',
      updatedAt: updated.updatedAt,
    };
  }

  /**
   * Change user role (SUPER_ADMIN ONLY - Strict Root Check)
   */
  static async updateUserRole(
    targetUserId: string,
    newRole: Role,
    actorRole: Role,
    actorId: string,
    ipAddress?: string,
    actorIsOriginal?: boolean,
    actorIsViewOnly?: boolean
  ) {
    if (actorIsViewOnly || !actorIsOriginal || actorRole !== Role.SUPER_ADMIN) {
      const err: AppError = new Error('Access denied: Only the Original Root Super Admin is authorized to change user roles');
      err.statusCode = 403;
      throw err;
    }

    const user = await prisma.user.findUnique({ where: { id: targetUserId } });
    if (!user) {
      const err: AppError = new Error(`User with ID ${targetUserId} not found`);
      err.statusCode = 404;
      throw err;
    }

    if ((user as any).isOriginalSuperAdmin) {
      const err: AppError = new Error('Access denied: Cannot change the role of the Original Root Super Admin');
      err.statusCode = 403;
      throw err;
    }

    if (!Object.values(Role).includes(newRole)) {
      const err: AppError = new Error(`Invalid role. Allowed values: ${Object.values(Role).join(', ')}`);
      err.statusCode = 400;
      throw err;
    }

    const previousRole = user.role;

    // Update role
    const updated = await prisma.user.update({
      where: { id: targetUserId },
      data: { role: newRole },
      select: {
        id: true,
        email: true,
        role: true,
        phoneNumber: true,
        abhaId: true,
        isActive: true,
        updatedAt: true,
      },
    });

    // Auto-create corresponding profile row if missing for the new role
    const name = user.email.split('@')[0];
    switch (newRole) {
      case Role.DOCTOR:
        await prisma.doctor.upsert({
          where: { userId: targetUserId },
          create: { userId: targetUserId, fullName: name, speciality: 'General Practice' },
          update: {},
        });
        break;
      case Role.NURSE:
        await prisma.nurse.upsert({
          where: { userId: targetUserId },
          create: { userId: targetUserId, fullName: name },
          update: {},
        });
        break;
      case Role.PHARMACIST:
        await prisma.pharmacist.upsert({
          where: { userId: targetUserId },
          create: { userId: targetUserId, fullName: name },
          update: {},
        });
        break;
      case Role.CAREGIVER:
        await prisma.caregiver.upsert({
          where: { userId: targetUserId },
          create: { userId: targetUserId, fullName: name },
          update: {},
        });
        break;
      case Role.INSURANCE_PROVIDER:
        await prisma.insuranceProvider.upsert({
          where: { userId: targetUserId },
          create: { userId: targetUserId, providerName: name },
          update: {},
        });
        break;
      case Role.PATIENT:
        await prisma.patient.upsert({
          where: { userId: targetUserId },
          create: { userId: targetUserId, fullName: name },
          update: {},
        });
        break;
      default:
        break;
    }

    await AuditService.log({
      userId: actorId,
      action: 'USER_ROLE_CHANGED',
      entityType: 'users',
      entityId: targetUserId,
      ipAddress,
      details: { previousRole, newRole },
    });

    return {
      id: updated.id,
      email: updated.email,
      role: updated.role,
      phone: updated.phoneNumber,
      abhaId: updated.abhaId,
      status: updated.isActive ? 'ACTIVE' : 'INACTIVE',
      updatedAt: updated.updatedAt,
    };
  }

  /**
   * Create a new user with role profile in MySQL
   */
  static async createUser(data: {
    email: string;
    password?: string;
    role: Role;
    fullName?: string;
    phoneNumber?: string;
    abhaId?: string;
    isActive?: boolean | string;
    gender?: string;
    dateOfBirth?: string | Date;
    bloodGroup?: string;
    address?: string;
    emergencyContactName?: string;
    emergencyContactPhone?: string;
    familyPhone?: string;
    // Patient vitals
    heightCm?: number | string;
    weightKg?: number | string;
    systolicBp?: number | string;
    diastolicBp?: number | string;
    heartRate?: number | string;
    temperature?: number | string;
    // Doctor
    speciality?: string;
    qualification?: string;
    licenseNumber?: string;
    hospital?: string;
    experienceYears?: number | string;
    consultationFee?: number | string;
    about?: string;
    // Nurse
    department?: string;
    // Pharmacist
    pharmacyName?: string;
    // Caregiver
    relationship?: string;
    // InsuranceProvider
    providerName?: string;
    supportPhone?: string;
    supportEmail?: string;
    // Actor info
    actorId: string;
    actorRole?: Role;
    actorIsOriginalSuperAdmin?: boolean;
    actorIsViewOnly?: boolean;
    actorIsHospitalAdmin?: boolean;
    actorHospitalId?: string;
    actorHospitalName?: string;
    ipAddress?: string;
  }) {
    const {
      email,
      password = 'Password@123',
      role = Role.PATIENT,
      fullName,
      phoneNumber,
      abhaId,
      isActive = true,
      gender,
      dateOfBirth,
      bloodGroup,
      address,
      emergencyContactName,
      emergencyContactPhone,
      familyPhone,
      heightCm,
      weightKg,
      systolicBp,
      diastolicBp,
      heartRate,
      temperature,
      speciality,
      qualification,
      licenseNumber,
      hospital,
      experienceYears,
      consultationFee,
      about,
      department,
      pharmacyName,
      relationship,
      providerName,
      supportPhone,
      supportEmail,
      actorRole,
      actorIsOriginalSuperAdmin,
      actorIsViewOnly,
      actorIsHospitalAdmin,
      actorHospitalId,
      actorHospitalName,
    } = data;

    if (actorIsViewOnly) {
      const err: AppError = new Error('Access denied: Secondary Super Admin accounts have view-only clearance and cannot create users');
      err.statusCode = 403;
      throw err;
    }

    if (actorIsHospitalAdmin) {
      if (role === Role.ADMIN || role === Role.SUPER_ADMIN) {
        const err: AppError = new Error('Access denied: Hospital administrators cannot provision platform administrator or super administrator accounts');
        err.statusCode = 403;
        throw err;
      }
    }

    // Security check: Only the Original Root Super Admin can create another Super Admin account
    if (role === Role.SUPER_ADMIN) {
      if (actorRole !== Role.SUPER_ADMIN || !actorIsOriginalSuperAdmin) {
        const err: AppError = new Error('Access denied: Only the Original Root Super Admin can provision another Super Admin account');
        err.statusCode = 403;
        throw err;
      }
    }

    const normalizedEmail = email.toLowerCase().trim();

    // Check duplicate email
    const existing = await prisma.user.findUnique({ where: { email: normalizedEmail } });
    if (existing) {
      const err: AppError = new Error('An account with this email already exists');
      err.statusCode = 409;
      throw err;
    }

    // Check duplicate abhaId
    const trimmedAbha = abhaId && abhaId.trim().length > 0 ? abhaId.trim() : null;
    if (trimmedAbha) {
      const existingAbha = await prisma.user.findUnique({ where: { abhaId: trimmedAbha } });
      if (existingAbha) {
        const err: AppError = new Error('This ABHA ID is already linked to another account');
        err.statusCode = 409;
        throw err;
      }
    }

    const trimmedLicense = licenseNumber && licenseNumber.trim().length > 0 ? licenseNumber.trim() : null;
    const name = fullName?.trim() || normalizedEmail.split('@')[0];
    const passwordHash = await bcrypt.hash(password, 10);
    const parsedDob = dateOfBirth ? new Date(dateOfBirth) : null;
    const activeBool = typeof isActive === 'string' ? isActive.toUpperCase() === 'ACTIVE' : Boolean(isActive);

    const createdUser = await prisma.$transaction(async (tx) => {
      // New Super Admin accounts are ALWAYS secondary with isOriginalSuperAdmin=false, isViewOnly=true
      const isOriginal = false;
      const isView = role === Role.SUPER_ADMIN ? true : false;

      const user = await tx.user.create({
        data: {
          email: normalizedEmail,
          fullName: name,
          passwordHash,
          role,
          phoneNumber: phoneNumber?.trim() || null,
          abhaId: trimmedAbha,
          isActive: activeBool,
          emailVerified: true,
          approvalStatus: ApprovalStatus.APPROVED,
          isOriginalSuperAdmin: isOriginal,
          isViewOnly: isView,
        } as any,
      });

      switch (role) {
        case Role.PATIENT: {
          const effectiveHospitalName = (actorIsHospitalAdmin && actorHospitalName) ? actorHospitalName : (hospital?.trim() || null);
          let targetHospitalId = (actorIsHospitalAdmin && actorHospitalId) ? actorHospitalId : undefined;
          if (!targetHospitalId && effectiveHospitalName) {
            const matchedHosp = await tx.hospital.findFirst({
              where: {
                OR: [
                  { name: effectiveHospitalName },
                  { code: effectiveHospitalName },
                  { id: effectiveHospitalName },
                ],
              },
            });
            if (matchedHosp) {
              targetHospitalId = matchedHosp.id;
            }
          }

          const patient = await tx.patient.create({
            data: {
              userId: user.id,
              fullName: name,
              gender: gender || null,
              dateOfBirth: parsedDob && !isNaN(parsedDob.getTime()) ? parsedDob : null,
              bloodGroup: bloodGroup || null,
              address: address?.trim() || null,
              emergencyContactName: emergencyContactName?.trim() || null,
              emergencyContactPhone: emergencyContactPhone?.trim() || null,
              familyPhone: familyPhone?.trim() || null,
              heightCm: heightCm ? parseFloat(String(heightCm)) : null,
              hospitalId: targetHospitalId || undefined,
              preferredHospital: effectiveHospitalName || undefined,
            },
          });

          // Create initial Vital record if any vitals provided
          const hasVitals =
            weightKg != null ||
            systolicBp != null ||
            diastolicBp != null ||
            heartRate != null ||
            temperature != null;

          if (hasVitals) {
            await tx.vital.create({
              data: {
                patientId: patient.id,
                recordedById: user.id,
                weightKg: weightKg ? parseFloat(String(weightKg)) : null,
                systolicBp: systolicBp ? Math.round(Number(systolicBp)) : null,
                diastolicBp: diastolicBp ? Math.round(Number(diastolicBp)) : null,
                heartRate: heartRate ? Math.round(Number(heartRate)) : null,
                temperature: temperature ? parseFloat(String(temperature)) : null,
                notes: 'Initial clinical health vitals recorded via Admin',
              },
            });
          }
          break;
        }
        case Role.DOCTOR: {
          const effectiveHospital = (actorIsHospitalAdmin && actorHospitalName) ? actorHospitalName : (hospital?.trim() || null);
          let targetHospId: string | undefined = actorIsHospitalAdmin ? actorHospitalId : undefined;
          if (!targetHospId && effectiveHospital) {
            const h = await tx.hospital.findFirst({
              where: {
                OR: [
                  { name: effectiveHospital },
                  { code: effectiveHospital },
                  { id: effectiveHospital },
                ],
              },
            });
            if (h) targetHospId = h.id;
          }
          await tx.doctor.create({
            data: {
              userId: user.id,
              fullName: name,
              speciality: speciality?.trim() || 'General Medicine',
              qualification: qualification?.trim() || null,
              licenseNumber: trimmedLicense,
              hospital: effectiveHospital,
              hospitalId: targetHospId || null,
              experienceYears: experienceYears ? parseInt(String(experienceYears), 10) : 0,
              consultationFee: consultationFee ? parseFloat(String(consultationFee)) : 0.0,
              about: about?.trim() || null,
              approvalStatus: ApprovalStatus.APPROVED,
            },
          });
          break;
        }
        case Role.NURSE: {
          const effectiveHospital = (actorIsHospitalAdmin && actorHospitalName) ? actorHospitalName : (hospital?.trim() || null);
          let targetHospId: string | undefined = actorIsHospitalAdmin ? actorHospitalId : undefined;
          if (!targetHospId && effectiveHospital) {
            const h = await tx.hospital.findFirst({
              where: {
                OR: [
                  { name: effectiveHospital },
                  { code: effectiveHospital },
                  { id: effectiveHospital },
                ],
              },
            });
            if (h) targetHospId = h.id;
          }
          await tx.nurse.create({
            data: {
              userId: user.id,
              fullName: name,
              hospital: effectiveHospital,
              hospitalId: targetHospId || null,
              department: department?.trim() || null,
              licenseNumber: trimmedLicense,
              approvalStatus: ApprovalStatus.APPROVED,
            },
          });
          break;
        }
        case Role.PHARMACIST: {
          const effectivePharmacy = (actorIsHospitalAdmin && actorHospitalName) ? actorHospitalName : (pharmacyName?.trim() || hospital?.trim() || null);
          let targetHospId: string | undefined = actorHospitalId;
          if (!targetHospId && effectivePharmacy) {
            const h = await tx.hospital.findFirst({
              where: {
                OR: [
                  { name: effectivePharmacy },
                  { code: effectivePharmacy },
                  { id: effectivePharmacy },
                ]
              }
            });
            if (h) targetHospId = h.id;
          }

          let pharmacyRef = null;
          if (effectivePharmacy) {
            pharmacyRef = await tx.pharmacy.findFirst({
              where: {
                OR: [
                  { name: effectivePharmacy },
                  { name: `${effectivePharmacy} Pharmacy` },
                  { name: { contains: effectivePharmacy } },
                ]
              }
            });
            if (!pharmacyRef) {
              const codeClean = (effectivePharmacy.replace(/[^a-zA-Z0-9]/g, '').slice(0, 4).toUpperCase()) || 'PHRM';
              pharmacyRef = await tx.pharmacy.create({
                data: {
                  pharmacyId: `PHARM-${codeClean}-${Date.now().toString().slice(-4)}`,
                  name: effectivePharmacy.toLowerCase().includes('pharmacy') ? effectivePharmacy : `${effectivePharmacy} Pharmacy`,
                  licenseNumber: trimmedLicense || `DL-${codeClean}-${Date.now().toString().slice(-5)}`,
                  address: 'Hospital Pharmacy Desk',
                  isVerified: true,
                  isActive: true,
                  tieUpStatus: 'ACTIVE',
                }
              });
            }
          }

          await tx.pharmacist.create({
            data: {
              userId: user.id,
              fullName: name,
              hospitalId: targetHospId || null,
              pharmacyId: pharmacyRef?.id || null,
              pharmacyName: pharmacyRef?.name || effectivePharmacy,
              licenseNumber: trimmedLicense,
              pciRegistrationNo: trimmedLicense,
              approvalStatus: ApprovalStatus.APPROVED,
            },
          });
          break;
        }
        case Role.CAREGIVER: {
          await tx.caregiver.create({
            data: {
              userId: user.id,
              fullName: name,
              relationship: relationship?.trim() || 'Primary Caregiver',
              phone: phoneNumber?.trim() || null,
            },
          });
          break;
        }
        case Role.INSURANCE_PROVIDER: {
          await tx.insuranceProvider.create({
            data: {
              userId: user.id,
              providerName: providerName?.trim() || name,
              licenseNumber: trimmedLicense,
              supportPhone: supportPhone?.trim() || phoneNumber?.trim() || null,
              supportEmail: supportEmail?.trim() || normalizedEmail,
              approvalStatus: ApprovalStatus.APPROVED,
            },
          });
          break;
        }
        default:
          break;
      }

      return user;
    });

    await AuditService.log({
      userId: data.actorId,
      action: 'USER_CREATED_BY_ADMIN',
      entityType: 'users',
      entityId: createdUser.id,
      ipAddress: data.ipAddress,
      details: { email: createdUser.email, role: createdUser.role },
    });

    return this.getUserById(createdUser.id);
  }

  /**
   * Update user info, profile name, and status in MySQL
   */
  static async updateUser(
    id: string,
    data: {
      email?: string;
      fullName?: string;
      phoneNumber?: string;
      abhaId?: string;
      password?: string;
      role?: Role;
      status?: string | boolean;
      gender?: string;
      bloodGroup?: string;
      address?: string;
      dateOfBirth?: string;
      speciality?: string;
      specialization?: string;
      hospital?: string;
      licenseNumber?: string;
      department?: string;
      pharmacyName?: string;
      actorId: string;
      actorRole?: Role;
      actorIsOriginalSuperAdmin?: boolean;
      actorIsViewOnly?: boolean;
      actorIsHospitalAdmin?: boolean;
      actorHospitalId?: string;
      actorHospitalName?: string;
      ipAddress?: string;
    }
  ) {
    if (data.actorIsViewOnly) {
      const err: AppError = new Error('Access denied: Secondary Super Admin accounts have view-only clearance and cannot modify users');
      err.statusCode = 403;
      throw err;
    }

    const user = await prisma.user.findUnique({
      where: { id },
      include: {
        patient: true,
        doctor: true,
        nurse: true,
        pharmacist: true,
        caregiver: true,
        insuranceProvider: true,
      },
    });

    if (!user) {
      const err: AppError = new Error(`User with ID ${id} not found`);
      err.statusCode = 404;
      throw err;
    }

    if (data.actorIsHospitalAdmin) {
      if (user.id !== data.actorId) {
        if (user.role === Role.ADMIN || user.role === Role.SUPER_ADMIN) {
          const err: AppError = new Error('Access denied: Hospital administrators cannot modify platform administrative accounts');
          err.statusCode = 403;
          throw err;
        }
        const isAffiliated = await AdminService.checkUserHospitalAffiliation(id, data.actorHospitalName, data.actorHospitalId);
        if (!isAffiliated) {
          const err: AppError = new Error('Access denied: Cannot modify users outside your hospital');
          err.statusCode = 403;
          throw err;
        }
      }
      if (data.role && (data.role === Role.ADMIN || data.role === Role.SUPER_ADMIN)) {
        const err: AppError = new Error('Access denied: Hospital administrators cannot assign administrative roles');
        err.statusCode = 403;
        throw err;
      }
    }

    if ((user as any).isOriginalSuperAdmin && !data.actorIsOriginalSuperAdmin) {
      const err: AppError = new Error('Access denied: Cannot modify the Original Root Super Admin account');
      err.statusCode = 403;
      throw err;
    }

    if (user.role === Role.SUPER_ADMIN && data.actorRole !== Role.SUPER_ADMIN) {
      const err: AppError = new Error('Access denied: Ordinary Admin cannot modify a Super Admin account');
      err.statusCode = 403;
      throw err;
    }

    const updateData: any = {};
    if (data.email && data.email.toLowerCase().trim() !== user.email) {
      const normalizedEmail = data.email.toLowerCase().trim();
      const existingEmail = await prisma.user.findUnique({ where: { email: normalizedEmail } });
      if (existingEmail && existingEmail.id !== id) {
        const err: AppError = new Error('An account with this email already exists');
        err.statusCode = 409;
        throw err;
      }
      updateData.email = normalizedEmail;
    }

    if (data.phoneNumber !== undefined) {
      updateData.phoneNumber = data.phoneNumber?.trim() || null;
    }

    if (data.abhaId !== undefined) {
      const trimmedAbha = data.abhaId && data.abhaId.trim().length > 0 ? data.abhaId.trim() : null;
      if (trimmedAbha && trimmedAbha !== user.abhaId) {
        const existingAbha = await prisma.user.findUnique({ where: { abhaId: trimmedAbha } });
        if (existingAbha && existingAbha.id !== id) {
          const err: AppError = new Error('This ABHA ID is already linked to another account');
          err.statusCode = 409;
          throw err;
        }
      }
      updateData.abhaId = trimmedAbha;
    }

    if (data.status !== undefined) {
      if (typeof data.status === 'boolean') updateData.isActive = data.status;
      else if (typeof data.status === 'string') updateData.isActive = data.status.toUpperCase() === 'ACTIVE';
    }

    if (data.password && data.password.trim().length > 0) {
      updateData.passwordHash = await bcrypt.hash(data.password.trim(), 10);
    }

    if (data.role && Object.values(Role).includes(data.role)) {
      if (data.role !== user.role && (!data.actorIsOriginalSuperAdmin || data.actorRole !== Role.SUPER_ADMIN)) {
        const err: AppError = new Error('Access denied: Only the Original Root Super Admin is authorized to change user roles');
        err.statusCode = 403;
        throw err;
      }
      updateData.role = data.role;
    }

    const updatedUser = await prisma.user.update({
      where: { id },
      data: updateData,
    });

    // Persist fullName & extended profile fields on User + role-specific profile in MySQL
    const trimmedName = data.fullName?.trim();
    if (trimmedName) {
      await prisma.user.update({ where: { id }, data: { fullName: trimmedName } });
    }
    if (user.patient) {
      let targetHospId: string | undefined = undefined;
      const targetHospName = data.hospital?.trim();
      if (targetHospName) {
        const matchedHosp = await prisma.hospital.findFirst({
          where: {
            OR: [
              { name: targetHospName },
              { code: targetHospName },
              { id: targetHospName },
            ],
          },
        });
        if (matchedHosp) targetHospId = matchedHosp.id;
      }

      await prisma.patient.update({
        where: { id: user.patient.id },
        data: {
          ...(trimmedName ? { fullName: trimmedName } : {}),
          ...(data.gender !== undefined ? { gender: data.gender || null } : {}),
          ...(data.bloodGroup !== undefined ? { bloodGroup: data.bloodGroup || null } : {}),
          ...(data.address !== undefined ? { address: data.address || null } : {}),
          ...(data.dateOfBirth ? { dateOfBirth: new Date(data.dateOfBirth) } : {}),
          ...(targetHospName !== undefined ? { preferredHospital: targetHospName || null } : {}),
          ...(targetHospId !== undefined ? { hospitalId: targetHospId } : {}),
        },
      });
    } else if (user.doctor) {
      const spec = data.speciality ?? data.specialization;
      await prisma.doctor.update({
        where: { id: user.doctor.id },
        data: {
          ...(trimmedName ? { fullName: trimmedName } : {}),
          ...(spec !== undefined ? { speciality: spec || user.doctor.speciality } : {}),
          ...(data.hospital !== undefined ? { hospital: data.hospital || null } : {}),
          ...(data.licenseNumber !== undefined ? { licenseNumber: data.licenseNumber || null } : {}),
        },
      });
    } else if (user.nurse) {
      await prisma.nurse.update({
        where: { id: user.nurse.id },
        data: {
          ...(trimmedName ? { fullName: trimmedName } : {}),
          ...(data.hospital !== undefined ? { hospital: data.hospital || null } : {}),
          ...(data.department !== undefined ? { department: data.department || null } : {}),
          ...(data.licenseNumber !== undefined ? { licenseNumber: data.licenseNumber || null } : {}),
        },
      });
    } else if (user.pharmacist) {
      let targetHospId: string | undefined = undefined;
      let targetPharmacyId: string | undefined = undefined;
      const targetHospName = (data.hospital || data.pharmacyName)?.trim();
      if (targetHospName) {
        const matchedHosp = await prisma.hospital.findFirst({
          where: {
            OR: [
              { name: targetHospName },
              { code: targetHospName },
              { id: targetHospName },
            ],
          },
        });
        if (matchedHosp) targetHospId = matchedHosp.id;

        const matchedPharm = await prisma.pharmacy.findFirst({
          where: {
            OR: [
              { name: targetHospName },
              { name: `${targetHospName} Pharmacy` },
              { name: { contains: targetHospName } },
            ],
          },
        });
        if (matchedPharm) targetPharmacyId = matchedPharm.id;
      }

      await prisma.pharmacist.update({
        where: { id: user.pharmacist.id },
        data: {
          ...(trimmedName ? { fullName: trimmedName } : {}),
          ...(data.pharmacyName !== undefined ? { pharmacyName: data.pharmacyName || null } : (data.hospital ? { pharmacyName: data.hospital } : {})),
          ...(data.licenseNumber !== undefined ? { licenseNumber: data.licenseNumber || null, pciRegistrationNo: data.licenseNumber || null } : {}),
          ...(targetHospId !== undefined ? { hospitalId: targetHospId } : {}),
          ...(targetPharmacyId !== undefined ? { pharmacyId: targetPharmacyId } : {}),
        },
      });
    } else if (user.caregiver && trimmedName) {
      await prisma.caregiver.update({ where: { id: user.caregiver.id }, data: { fullName: trimmedName } });
    } else if (user.insuranceProvider && trimmedName) {
      await prisma.insuranceProvider.update({ where: { id: user.insuranceProvider.id }, data: { providerName: trimmedName } });
    } else if (trimmedName) {
      if (updatedUser.role === Role.PATIENT) await prisma.patient.create({ data: { userId: id, fullName: trimmedName } });
      else if (updatedUser.role === Role.DOCTOR) await prisma.doctor.create({ data: { userId: id, fullName: trimmedName, speciality: 'General Practice' } });
    }

    const { passwordHash: _redacted, ...safeUpdateData } = updateData as any;

    await AuditService.log({
      userId: data.actorId,
      action: 'USER_UPDATED_BY_ADMIN',
      entityType: 'users',
      entityId: id,
      ipAddress: data.ipAddress,
      details: { updateData: safeUpdateData, fullName: data.fullName },
    });

    return this.getUserById(id);
  }

  /**
   * Delete user from MySQL (cascades to profile)
   */
  static async deleteUser(
    id: string,
    actorId: string,
    ipAddress?: string,
    actorRole?: Role,
    actorIsOriginal?: boolean,
    actorIsViewOnly?: boolean,
    actorIsHospitalAdmin?: boolean,
    actorHospitalId?: string,
    actorHospitalName?: string
  ) {
    if (actorIsViewOnly) {
      const err: AppError = new Error('Access denied: Secondary Super Admin accounts have view-only clearance and cannot delete users');
      err.statusCode = 403;
      throw err;
    }

    const user = await prisma.user.findUnique({ where: { id } });
    if (!user) {
      const err: AppError = new Error(`User with ID ${id} not found`);
      err.statusCode = 404;
      throw err;
    }

    if (actorIsHospitalAdmin) {
      if (user.role === Role.ADMIN || user.role === Role.SUPER_ADMIN) {
        const err: AppError = new Error('Access denied: Hospital administrators cannot delete administrative accounts');
        err.statusCode = 403;
        throw err;
      }
      const isAffiliated = await AdminService.checkUserHospitalAffiliation(id, actorHospitalName, actorHospitalId);
      if (!isAffiliated) {
        const err: AppError = new Error('Access denied: Cannot delete users outside your hospital');
        err.statusCode = 403;
        throw err;
      }
    }

    if ((user as any).isOriginalSuperAdmin || user.email === 'superadmin@dhr-medicare.in') {
      const err: AppError = new Error('Access denied: Cannot delete the Original Root Super Admin account');
      err.statusCode = 403;
      throw err;
    }

    if (user.role === Role.SUPER_ADMIN && (!actorIsOriginal || actorRole !== Role.SUPER_ADMIN)) {
      const err: AppError = new Error('Access denied: Only the Original Root Super Admin can delete a Super Admin account');
      err.statusCode = 403;
      throw err;
    }

    await prisma.user.delete({ where: { id } });

    await AuditService.log({
      userId: actorId,
      action: 'USER_DELETED_BY_ADMIN',
      entityType: 'users',
      entityId: id,
      ipAddress,
      details: { email: user.email, role: user.role },
    });

    return { id, email: user.email, message: 'User deleted successfully' };
  }

  /**
   * Reset user password (ADMIN & SUPER_ADMIN)
   */
  static async resetPassword(
    targetUserId: string,
    newPassword?: string,
    actorId?: string,
    ipAddress?: string,
    actorRole?: Role,
    actorIsOriginal?: boolean,
    actorIsViewOnly?: boolean,
    actorIsHospitalAdmin?: boolean,
    actorHospitalId?: string,
    actorHospitalName?: string
  ) {
    if (actorIsViewOnly) {
      const err: AppError = new Error('Access denied: Secondary Super Admin accounts have view-only clearance and cannot reset passwords');
      err.statusCode = 403;
      throw err;
    }

    const user = await prisma.user.findUnique({ where: { id: targetUserId } });
    if (!user) {
      const err: AppError = new Error(`User with ID ${targetUserId} not found`);
      err.statusCode = 404;
      throw err;
    }

    if (actorIsHospitalAdmin) {
      if (user.id !== actorId) {
        if (user.role === Role.ADMIN || user.role === Role.SUPER_ADMIN) {
          const err: AppError = new Error('Access denied: Hospital administrators cannot reset passwords for administrative accounts');
          err.statusCode = 403;
          throw err;
        }
        const isAffiliated = await AdminService.checkUserHospitalAffiliation(targetUserId, actorHospitalName, actorHospitalId);
        if (!isAffiliated) {
          const err: AppError = new Error('Access denied: Cannot reset password for users outside your hospital');
          err.statusCode = 403;
          throw err;
        }
      }
    }

    if ((user as any).isOriginalSuperAdmin && !actorIsOriginal) {
      const err: AppError = new Error('Access denied: Only the Original Root Super Admin can reset their password');
      err.statusCode = 403;
      throw err;
    }

    if (user.role === Role.SUPER_ADMIN && (!actorIsOriginal || actorRole !== Role.SUPER_ADMIN)) {
      const err: AppError = new Error('Access denied: Only the Original Root Super Admin can reset a Super Admin password');
      err.statusCode = 403;
      throw err;
    }

    const passwordToSet = newPassword && newPassword.trim().length > 0 ? newPassword.trim() : 'Password@123';
    const passwordHash = await bcrypt.hash(passwordToSet, 10);

    await prisma.$transaction([
      prisma.user.update({
        where: { id: targetUserId },
        data: { passwordHash },
      }),
      prisma.userSession.updateMany({
        where: { userId: targetUserId, isRevoked: false },
        data: { isRevoked: true },
      }),
    ]);

    await AuditService.log({
      userId: actorId || null,
      action: 'USER_PASSWORD_RESET',
      entityType: 'users',
      entityId: targetUserId,
      ipAddress,
      details: { email: user.email },
    });

    return {
      id: user.id,
      email: user.email,
      message: 'Password reset successfully',
    };
  }

  /**
   * Paginated audit logs with search and filtering
   */
  static async getAuditLogs(options: {
    page?: number;
    limit?: number;
    search?: string;
    module?: string;
    action?: string;
    userId?: string;
    startDate?: string;
    endDate?: string;
  }) {
    const page = Math.max(1, Number(options.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(options.limit) || 20));
    const skip = (page - 1) * limit;

    const where: Prisma.AuditLogWhereInput = {};

    if (options.module && options.module !== 'All') {
      where.entityType = { contains: options.module };
    }

    if (options.action && options.action !== 'All') {
      where.action = { contains: options.action };
    }

    if (options.userId) {
      where.userId = options.userId;
    }

    if (options.startDate || options.endDate) {
      where.createdAt = {};
      if (options.startDate) {
        where.createdAt.gte = new Date(options.startDate);
      }
      if (options.endDate) {
        where.createdAt.lte = new Date(options.endDate);
      }
    }

    if (options.search && options.search.trim()) {
      const q = options.search.trim();
      const orClauses: Prisma.AuditLogWhereInput[] = [
        { action: { contains: q } },
        { entityType: { contains: q } },
        { entityId: { contains: q } },
        { details: { contains: q } },
        { ipAddress: { contains: q } },
      ];
      const formattedIdMatch = q.match(/^(?:ORD|PAT|RX)-(?:\d{4}-)?([A-Z0-9]{4,})$/i);
      if (formattedIdMatch?.[1]) {
        const suffix = formattedIdMatch[1].toLowerCase();
        orClauses.push(
          { entityId: { endsWith: suffix } },
          { details: { contains: suffix } }
        );
      }
      where.OR = orClauses;
    }

    const [total, logs] = await Promise.all([
      prisma.auditLog.count({ where }),
      prisma.auditLog.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          user: {
            select: {
              id: true,
              email: true,
              role: true,
              patient: { select: { id: true, fullName: true, createdAt: true } },
              doctor: { select: { fullName: true } },
              nurse: { select: { fullName: true } },
              pharmacist: { select: { fullName: true } },
              caregiver: { select: { fullName: true } },
              insuranceProvider: { select: { providerName: true } },
            },
          },
        },
      }),
    ]);

    const parsedDetailsList = logs.map((log) => {
      if (!log.details) return { raw: null as string | null, obj: null as Record<string, any> | null };
      try {
        const parsed = JSON.parse(log.details);
        if (typeof parsed === 'object' && parsed !== null) {
          delete parsed.password;
          delete parsed.passwordHash;
          delete parsed.token;
          delete parsed.pin;
          delete parsed.otp;
          return { raw: JSON.stringify(parsed), obj: parsed as Record<string, any> };
        }
      } catch {
        // ignore non-json
      }
      return { raw: log.details, obj: null as Record<string, any> | null };
    });

    const referencedOrderIds = new Set<string>();
    const referencedPatientIds = new Set<string>();
    logs.forEach((log, idx) => {
      const obj = parsedDetailsList[idx].obj;
      if (obj?.orderId && typeof obj.orderId === 'string') referencedOrderIds.add(obj.orderId);
      if (log.entityType === 'pharmacy_orders' && log.entityId) referencedOrderIds.add(log.entityId);
      if (obj?.patientId && typeof obj.patientId === 'string') referencedPatientIds.add(obj.patientId);
      if (log.entityType === 'patients' && log.entityId) referencedPatientIds.add(log.entityId);
    });

    const [orderRows, patientRows] = await Promise.all([
      referencedOrderIds.size > 0
        ? prisma.pharmacyOrder.findMany({
            where: { id: { in: Array.from(referencedOrderIds) } },
            select: {
              id: true,
              orderedAt: true,
              patientId: true,
              patient: { select: { id: true, fullName: true, createdAt: true } },
            },
          })
        : Promise.resolve([]),
      referencedPatientIds.size > 0
        ? prisma.patient.findMany({
            where: { id: { in: Array.from(referencedPatientIds) } },
            select: { id: true, fullName: true, createdAt: true },
          })
        : Promise.resolve([]),
    ]);

    const orderMap = new Map(orderRows.map((o) => [o.id, o]));
    const patientMap = new Map(patientRows.map((p) => [p.id, p]));

    const sanitizedLogs = logs.map((log, idx) => {
      const { raw: safeDetails, obj: parsedDetails } = parsedDetailsList[idx];

      const rawOrderId =
        (parsedDetails?.orderId && typeof parsedDetails.orderId === 'string' ? parsedDetails.orderId : null) ||
        (log.entityType === 'pharmacy_orders' ? log.entityId : null);
      const matchedOrder = rawOrderId ? orderMap.get(rawOrderId) : undefined;

      const rawPatientId =
        (parsedDetails?.patientId && typeof parsedDetails.patientId === 'string' ? parsedDetails.patientId : null) ||
        matchedOrder?.patientId ||
        (log.entityType === 'patients' ? log.entityId : null) ||
        log.user?.patient?.id ||
        null;
      const matchedPatient =
        matchedOrder?.patient ||
        (rawPatientId ? patientMap.get(rawPatientId) : undefined) ||
        log.user?.patient ||
        null;

      const orderNumber =
        (typeof parsedDetails?.orderNumber === 'string' && parsedDetails.orderNumber) ||
        (rawOrderId ? formatOrderCode(rawOrderId, matchedOrder?.orderedAt || log.createdAt) : null);
      const patientNumber =
        (typeof parsedDetails?.patientNumber === 'string' && parsedDetails.patientNumber) ||
        (rawPatientId ? formatPatientCode(rawPatientId, matchedPatient?.createdAt) : null);
      const patientName =
        (typeof parsedDetails?.patientName === 'string' && parsedDetails.patientName) ||
        matchedPatient?.fullName ||
        null;

      const userName =
        log.user?.patient?.fullName ||
        log.user?.doctor?.fullName ||
        log.user?.nurse?.fullName ||
        log.user?.pharmacist?.fullName ||
        log.user?.caregiver?.fullName ||
        log.user?.insuranceProvider?.providerName ||
        (log.user ? log.user.email.split('@')[0] : 'System Gateway');

      return {
        id: log.id,
        userId: log.userId,
        userName,
        userEmail: log.user?.email || null,
        userRole: log.user?.role || 'SYSTEM',
        action: log.action,
        entityType: log.entityType,
        entityId: log.entityId,
        orderId: rawOrderId,
        orderNumber,
        patientId: rawPatientId,
        patientNumber,
        patientName,
        ipAddress: log.ipAddress || '127.0.0.1',
        details: safeDetails,
        createdAt: log.createdAt,
      };
    });

    return {
      logs: sanitizedLogs,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  // --- Database-Backed Hospital Management Methods ---
  static async getHospitals(actor?: any) {
    try {
      const whereClause: any = {};
      if (actor?.isHospitalAdmin && actor?.managedHospitalId) {
        whereClause.id = actor.managedHospitalId;
      }

      // 1. Fetch hospitals permanently stored in MySQL
      const dbHospitals = await prisma.hospital.findMany({
        where: Object.keys(whereClause).length > 0 ? whereClause : undefined,
        orderBy: { createdAt: 'desc' },
      });

      // 2. Fetch associated practitioners and patients to compute live metrics per hospital
      const [docs, nurses, pharm, cg, ins, patients] = await Promise.all([
        prisma.doctor.findMany({ select: { fullName: true, hospital: true } }),
        prisma.nurse.findMany({ select: { fullName: true, hospital: true } }),
        prisma.pharmacist.findMany({ select: { fullName: true, pharmacyName: true } }),
        prisma.caregiver.findMany({ select: { fullName: true } }),
        prisma.insuranceProvider.findMany({ select: { providerName: true } }),
        prisma.patient.findMany({
          select: {
            fullName: true,
            appointments: { select: { doctor: { select: { hospital: true } } } },
            medicalRecords: { select: { hospital: true } },
          },
        }),
      ]);

      const hospMap = new Map<string, HospitalRecord>();

      // Populate map with database-backed hospitals first
      for (const h of dbHospitals) {
        let depts: string[] = ['General OPD', 'Emergency Care', 'In-Patient Ward', 'Diagnostic Lab'];
        if (h.departments) {
          try {
            depts = JSON.parse(h.departments);
          } catch { }
        }

        // Map HospitalStatus to UI string
        let uiStatus: 'Active' | 'Under Review' | 'Suspended' = 'Under Review';
        if (h.status === 'ACTIVE') uiStatus = 'Active';
        else if (h.status === 'SUSPENDED' || h.status === 'REJECTED') uiStatus = 'Suspended';

        const record: HospitalRecord = {
          id: h.id,
          hospitalId: `HOSP-${h.code}-${h.id.slice(-4).toUpperCase()}`,
          name: h.name,
          code: h.code,
          city: h.city,
          state: h.state,
          address: h.address || `${h.city}, ${h.state}`,
          contactPhone: h.contactPhone || '+91 80 0000 0000',
          email: h.email,
          adminName: h.adminName,
          adminEmail: h.adminEmail,
          bedCapacity: h.bedCapacity || 0,
          activeDoctors: 0,
          activeNurses: 0,
          activePatients: 0,
          activePharmacists: 0,
          activeCaregivers: 0,
          insurancePartnersCount: 0,
          status: uiStatus,
          establishedYear: h.createdAt.getFullYear(),
          accreditation: h.accreditation || 'NABH Accredited',
          departments: depts,
        };
        hospMap.set(h.name.trim().toLowerCase(), record);
      }

      // Tally practitioner affiliations ONLY onto genuine MySQL Hospital rows (no fabricated hospitals)
      docs.forEach((d) => {
        if (d.hospital) {
          const h = hospMap.get(d.hospital.trim().toLowerCase());
          if (h) h.activeDoctors++;
        }
      });

      nurses.forEach((n) => {
        if (n.hospital) {
          const h = hospMap.get(n.hospital.trim().toLowerCase());
          if (h) h.activeNurses++;
        }
      });

      pharm.forEach((p) => {
        if (p.pharmacyName) {
          const h = hospMap.get(p.pharmacyName.trim().toLowerCase());
          if (h) h.activePharmacists++;
        }
      });

      patients.forEach((pt) => {
        const ptHospitals = new Set([
          ...pt.appointments.map((a) => a.doctor?.hospital),
          ...pt.medicalRecords.map((m) => m.hospital),
        ].filter(Boolean) as string[]);

        ptHospitals.forEach((hName) => {
          const h = hospMap.get(hName.trim().toLowerCase());
          if (h) h.activePatients++;
        });
      });

      return Array.from(hospMap.values());
    } catch (e: any) {
      console.error('Error reading hospitals from database:', e?.message);
      throw new AppError('Failed to load hospitals from MySQL database', 500);
    }
  }

  static async getHospitalById(id: string, actor?: any) {
    const cleanId = String(id).trim();
    // Try database by id, code, or email
    const dbHosp = await prisma.hospital.findFirst({
      where: {
        OR: [
          { id: cleanId },
          { code: cleanId },
          { email: cleanId.toLowerCase() },
          { adminEmail: cleanId.toLowerCase() },
          { name: cleanId },
        ],
      },
    });

    if (dbHosp) {
      if (actor?.isHospitalAdmin && actor?.managedHospitalId && dbHosp.id !== actor.managedHospitalId) {
        throw new AppError('Access denied: Hospital administrators cannot view details of other healthcare institutions', 403);
      }

      let uiStatus: 'Active' | 'Under Review' | 'Suspended' = 'Under Review';
      if (dbHosp.status === 'ACTIVE') uiStatus = 'Active';
      else if (dbHosp.status === 'SUSPENDED' || dbHosp.status === 'REJECTED') uiStatus = 'Suspended';

      let depts = ['General OPD', 'Emergency Care', 'In-Patient Ward'];
      if (dbHosp.departments) {
        try { depts = JSON.parse(dbHosp.departments); } catch { }
      }

      return {
        id: dbHosp.id,
        hospitalId: `HOSP-${dbHosp.code}-${dbHosp.id.slice(-4).toUpperCase()}`,
        name: dbHosp.name,
        code: dbHosp.code,
        city: dbHosp.city,
        state: dbHosp.state,
        address: dbHosp.address || '',
        contactPhone: dbHosp.contactPhone || '',
        email: dbHosp.email,
        adminName: dbHosp.adminName,
        adminEmail: dbHosp.adminEmail,
        bedCapacity: dbHosp.bedCapacity,
        activeDoctors: 0,
        activeNurses: 0,
        activePatients: 0,
        activePharmacists: 0,
        activeCaregivers: 0,
        insurancePartnersCount: 0,
        status: uiStatus,
        establishedYear: dbHosp.createdAt.getFullYear(),
        accreditation: dbHosp.accreditation || 'NABH Accredited',
        departments: depts,
      };
    }

    throw new AppError('Hospital record not found', 404);
  }

  static async createHospital(data: Partial<HospitalRecord>, actor?: any) {
    if (actor?.isHospitalAdmin) {
      throw new AppError('Access denied: Hospital administrators cannot register new healthcare institutions', 403);
    }

    if (!data.name?.trim()) throw new AppError('Hospital name is required', 400);
    if (!data.adminEmail?.trim()) throw new AppError('Administrator email is required', 400);

    const normName = data.name.trim();
    const normAdminEmail = data.adminEmail.trim().toLowerCase();
    const normEmail = (data.email?.trim() || normAdminEmail).toLowerCase();
    const code = (data.code?.trim() || normName.slice(0, 3).toUpperCase() + '-' + Math.floor(100 + Math.random() * 900)).toUpperCase();

    // Check duplicate in MySQL
    const existing = await prisma.hospital.findFirst({
      where: {
        OR: [
          { email: normEmail },
          { adminEmail: normAdminEmail },
          { code },
          { name: normName },
        ],
      },
    });

    let dbStatus: 'UNDER_REVIEW' | 'ACTIVE' | 'REJECTED' | 'SUSPENDED' = 'UNDER_REVIEW';
    if (data.status === 'Active') dbStatus = 'ACTIVE';
    else if (data.status === 'Suspended') dbStatus = 'SUSPENDED';

    const deptsJson = JSON.stringify(data.departments && data.departments.length > 0 ? data.departments : ['General OPD', 'Emergency Care', 'In-Patient Ward', 'Diagnostic Lab']);

    let record: any;
    if (existing) {
      // Update existing record safely
      record = await prisma.hospital.update({
        where: { id: existing.id },
        data: {
          name: normName,
          city: data.city?.trim() || existing.city,
          state: data.state?.trim() || existing.state,
          address: data.address?.trim() || existing.address,
          contactPhone: data.contactPhone?.trim() || existing.contactPhone,
          adminName: data.adminName?.trim() || existing.adminName,
          bedCapacity: Number(data.bedCapacity) || existing.bedCapacity,
          accreditation: data.accreditation?.trim() || existing.accreditation,
          status: dbStatus,
          departments: deptsJson,
        },
      });
    } else {
      // Create new hospital row in MySQL
      record = await prisma.hospital.create({
        data: {
          name: normName,
          code,
          city: data.city?.trim() || 'Chennai',
          state: data.state?.trim() || 'Tamil Nadu',
          address: data.address?.trim() || `${normName}, Tamil Nadu`,
          contactPhone: data.contactPhone?.trim() || '+91 80 0000 0000',
          email: normEmail,
          adminName: data.adminName?.trim() || 'Hospital Administrator',
          adminEmail: normAdminEmail,
          bedCapacity: Number(data.bedCapacity) || 0,
          accreditation: data.accreditation?.trim() || 'NABH Accredited',
          status: dbStatus,
          departments: deptsJson,
        },
      });
    }

    let uiStatus: 'Active' | 'Under Review' | 'Suspended' = 'Under Review';
    if (record.status === 'ACTIVE') uiStatus = 'Active';
    else if (record.status === 'SUSPENDED' || record.status === 'REJECTED') uiStatus = 'Suspended';

    const newHospital: HospitalRecord = {
      id: record.id,
      hospitalId: `HOSP-${record.code}-${record.id.slice(-4).toUpperCase()}`,
      name: record.name,
      code: record.code,
      city: record.city,
      state: record.state,
      address: record.address || '',
      contactPhone: record.contactPhone || '',
      email: record.email,
      adminName: record.adminName,
      adminEmail: record.adminEmail,
      bedCapacity: record.bedCapacity,
      activeDoctors: 0,
      activeNurses: 0,
      activePatients: 0,
      activePharmacists: 0,
      activeCaregivers: 0,
      insurancePartnersCount: 0,
      status: uiStatus,
      establishedYear: record.createdAt.getFullYear(),
      accreditation: record.accreditation || 'NABH Accredited',
      departments: ['General OPD', 'Emergency Care', 'In-Patient Ward', 'Diagnostic Lab'],
    };

    return newHospital;
  }

  static async updateHospital(id: string, updates: Partial<HospitalRecord>, actor?: any) {
    const cleanId = String(id).trim();

    // Map status from UI string to DB enum
    let dbStatus: 'UNDER_REVIEW' | 'ACTIVE' | 'REJECTED' | 'SUSPENDED' | undefined;
    if (updates.status) {
      const s = String(updates.status).toUpperCase();
      if (s === 'ACTIVE') dbStatus = 'ACTIVE';
      else if (s === 'UNDER REVIEW' || s === 'UNDER_REVIEW' || s === 'PENDING') dbStatus = 'UNDER_REVIEW';
      else if (s === 'SUSPENDED') dbStatus = 'SUSPENDED';
      else if (s === 'REJECTED') dbStatus = 'REJECTED';
    }

    // Find in database by id, code, email, adminEmail, or name
    let existing = await prisma.hospital.findFirst({
      where: {
        OR: [
          { id: cleanId },
          { code: cleanId },
          { adminEmail: cleanId.toLowerCase() },
          { email: cleanId.toLowerCase() },
          { name: cleanId },
        ],
      },
    });

    if (!existing && updates.name) {
      existing = await prisma.hospital.findFirst({
        where: { name: updates.name.trim() },
      });
    }

    if (actor?.isHospitalAdmin) {
      if (!existing || existing.id !== actor.managedHospitalId) {
        throw new AppError('Access denied: Hospital administrators can only update their own hospital record', 403);
      }
      delete updates.code;
      delete updates.adminEmail;
      updates.status = undefined;
      dbStatus = undefined;
    }

    if (existing) {
      const updated = await prisma.hospital.update({
        where: { id: existing.id },
        data: {
          ...(updates.name ? { name: updates.name.trim() } : {}),
          ...(updates.city ? { city: updates.city.trim() } : {}),
          ...(updates.state ? { state: updates.state.trim() } : {}),
          ...(updates.address ? { address: updates.address.trim() } : {}),
          ...(updates.contactPhone ? { contactPhone: updates.contactPhone.trim() } : {}),
          ...(updates.adminName ? { adminName: updates.adminName.trim() } : {}),
          ...(updates.bedCapacity !== undefined ? { bedCapacity: Number(updates.bedCapacity) } : {}),
          ...(updates.accreditation ? { accreditation: updates.accreditation.trim() } : {}),
          ...(dbStatus ? { status: dbStatus } : {}),
          ...(updates.departments ? { departments: JSON.stringify(updates.departments) } : {}),
        },
      });

      // Synchronize linked hospital admin user account activation on approval/suspension
      if (dbStatus && updated.adminUserId) {
        if (dbStatus === 'ACTIVE') {
          await prisma.user.update({
            where: { id: updated.adminUserId },
            data: { isActive: true, approvalStatus: 'APPROVED' as any },
          }).catch(() => { });
        } else if (dbStatus === 'SUSPENDED' || dbStatus === 'REJECTED') {
          await prisma.$transaction([
            prisma.user.update({
              where: { id: updated.adminUserId },
              data: { isActive: false, approvalStatus: (dbStatus === 'REJECTED' ? 'REJECTED' : 'SUSPENDED') as any },
            }),
            prisma.userSession.updateMany({
              where: { userId: updated.adminUserId, isRevoked: false },
              data: { isRevoked: true },
            }),
          ]).catch(() => { });
        }
      }

      let uiStatus: 'Active' | 'Under Review' | 'Suspended' = 'Under Review';
      if (updated.status === 'ACTIVE') uiStatus = 'Active';
      else if (updated.status === 'SUSPENDED' || updated.status === 'REJECTED') uiStatus = 'Suspended';

      let depts = ['General OPD', 'Emergency Care', 'In-Patient Ward'];
      if (updated.departments) {
        try { depts = JSON.parse(updated.departments); } catch { }
      }

      return {
        id: updated.id,
        hospitalId: `HOSP-${updated.code}-${updated.id.slice(-4).toUpperCase()}`,
        name: updated.name,
        code: updated.code,
        city: updated.city,
        state: updated.state,
        address: updated.address || '',
        contactPhone: updated.contactPhone || '',
        email: updated.email,
        adminName: updated.adminName,
        adminEmail: updated.adminEmail,
        bedCapacity: updated.bedCapacity,
        activeDoctors: updates.activeDoctors || 0,
        activeNurses: updates.activeNurses || 0,
        activePatients: updates.activePatients || 0,
        activePharmacists: updates.activePharmacists || 0,
        activeCaregivers: updates.activeCaregivers || 0,
        insurancePartnersCount: updates.insurancePartnersCount || 0,
        status: uiStatus,
        establishedYear: updated.createdAt.getFullYear(),
        accreditation: updated.accreditation || 'NABH Accredited',
        departments: depts,
      };
    }

    // If record did not exist in MySQL yet (e.g. legacy name), create it directly
    const name = updates.name || cleanId;
    const code = updates.code || name.slice(0, 3).toUpperCase() + '-' + Math.floor(100 + Math.random() * 900);
    const created = await prisma.hospital.create({
      data: {
        name,
        code,
        city: updates.city || 'Chennai',
        state: updates.state || 'Tamil Nadu',
        address: updates.address || `${name}, Tamil Nadu`,
        contactPhone: updates.contactPhone || '+91 80 0000 0000',
        email: updates.email || updates.adminEmail || `admin@${name.toLowerCase().replace(/[^a-z0-9]/g, '')}.in`,
        adminName: updates.adminName || 'Hospital Administrator',
        adminEmail: updates.adminEmail || updates.email || `director@${name.toLowerCase().replace(/[^a-z0-9]/g, '')}.in`,
        bedCapacity: updates.bedCapacity || 0,
        accreditation: updates.accreditation || 'NABH Accredited',
        status: dbStatus || 'ACTIVE',
        departments: JSON.stringify(updates.departments || ['General OPD', 'Emergency Care', 'In-Patient Ward']),
      },
    });

    return {
      id: created.id,
      hospitalId: `HOSP-${created.code}-${created.id.slice(-4).toUpperCase()}`,
      name: created.name,
      code: created.code,
      city: created.city,
      state: created.state,
      address: created.address || '',
      contactPhone: created.contactPhone || '',
      email: created.email,
      adminName: created.adminName,
      adminEmail: created.adminEmail,
      bedCapacity: created.bedCapacity,
      activeDoctors: 0,
      activeNurses: 0,
      activePatients: 0,
      activePharmacists: 0,
      activeCaregivers: 0,
      insurancePartnersCount: 0,
      status: created.status === 'ACTIVE' ? 'Active' : 'Suspended',
      establishedYear: created.createdAt.getFullYear(),
      accreditation: created.accreditation || 'NABH Accredited',
      departments: updates.departments || ['General OPD', 'Emergency Care', 'In-Patient Ward'],
    };
  }

  static async deleteHospital(id: string, actor?: any) {
    if (actor?.isHospitalAdmin) {
      throw new AppError('Access denied: Hospital administrators cannot remove hospitals from the platform', 403);
    }
    const cleanId = String(id).trim();
    const existing = await prisma.hospital.findFirst({
      where: {
        OR: [
          { id: cleanId },
          { code: cleanId },
          { adminEmail: cleanId.toLowerCase() },
          { email: cleanId.toLowerCase() },
          { name: cleanId },
        ],
      },
    });

    if (existing) {
      await prisma.hospital.delete({ where: { id: existing.id } });
      return { id: existing.id, name: existing.name };
    }

    throw new AppError('Hospital record not found', 404);
  }
}
