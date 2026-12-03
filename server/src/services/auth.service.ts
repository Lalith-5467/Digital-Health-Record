import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { performance } from 'perf_hooks';
import { ApprovalStatus, OtpPurpose, Role } from '@prisma/client';
import { prisma } from '../config/prisma';
import { config } from '../config/env';
import { AppError } from '../middleware/errorHandler';
import { EmailService } from './email.service';
import { AuditService } from './audit.service';

export interface RegisterDTO {
  email: string;
  password: string;
  role?: Role;
  fullName?: string;
  phoneNumber?: string;
  abhaId?: string;
  gender?: string;
  dateOfBirth?: string;
  bloodGroup?: string;
  blood_group?: string;
  address?: string;
  emergencyContactName?: string;
  emergencyContactPhone?: string;
  familyPhone?: string;
  heightCm?: number;
  weightKg?: number;
  systolicBp?: number;
  diastolicBp?: number;
  heartRate?: number;
  temperature?: number;
  allergies?: string | string[];
  speciality?: string;
  department?: string;
  qualifications?: string;
  qualification?: string;
  experienceYears?: number | string;
  medicalCouncilRegNo?: string;
  licenseNumber?: string;
  hprAddress?: string;
  teleConsultReady?: boolean;
  hospital?: string;
  nursingCouncilRegNo?: string;
  nursingQualification?: string;
  homeVisitAvailable?: boolean;
  pharmacyName?: string;
  drugLicenseNo?: string;
  pharmacyRegNo?: string;
  pharmacyAddress?: string;
  pincode?: string;
  digitalDispenseReady?: boolean;
  patientRelation?: string;
  relationship?: string;
  caregiverType?: string;
  caregiverGovId?: string;
  patientAbhaId?: string;
  patientName?: string;
  authorizationScope?: string;
  providerName?: string;
  irdaiRegNo?: string;
  officerEmpId?: string;
  officerDesignation?: string;
  claimsClearanceLevel?: string;
}

export interface LoginDTO {
  email: string;
  password: string;
  portal?: 'ADMIN' | 'SUPER_ADMIN' | 'HOSPITAL' | string;
  ipAddress?: string;
  userAgent?: string;
}

export interface SafeUser {
  id: string;
  email: string;
  fullName?: string | null;
  role: Role;
  abhaId?: string | null;
  phoneNumber?: string | null;
  isActive: boolean;
  emailVerified?: boolean;
  approvalStatus?: ApprovalStatus;
  requiresApproval?: boolean;
  department?: string | null;
  designation?: string | null;
  location?: string | null;
  lastLoginAt?: Date | null;
  createdAt: Date;
  isOriginalSuperAdmin?: boolean;
  isViewOnly?: boolean;
  isHospitalAdmin?: boolean;
  managedHospitalId?: string;
  managedHospitalName?: string;
  managedHospitalCode?: string;
  profile?: unknown;
  vitals?: unknown;
}

export interface AuthResponse {
  user: SafeUser;
  token: string;
  requiresApproval?: boolean;
}

const SALT_ROUNDS = 10;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_RESET_ATTEMPTS = 5;
const RESET_ATTEMPT_WINDOW_MS = 15 * 60 * 1000;
const resetFailedAttempts = new Map<string, { count: number; expiresAt: number }>();

const hashSha256 = (raw: string): string =>
  crypto.createHash('sha256').update(raw).digest('hex');

function getActiveResetAttempts(key: string): number {
  const now = Date.now();
  const entry = resetFailedAttempts.get(key);
  if (!entry || entry.expiresAt <= now) {
    if (entry) resetFailedAttempts.delete(key);
    return 0;
  }
  return entry.count;
}

function incrementFailedResetAttempt(key: string): number {
  const now = Date.now();
  if (resetFailedAttempts.size > 1000) {
    for (const [k, v] of resetFailedAttempts.entries()) {
      if (v.expiresAt <= now) resetFailedAttempts.delete(k);
    }
  }
  const current = getActiveResetAttempts(key) + 1;
  resetFailedAttempts.set(key, { count: current, expiresAt: now + RESET_ATTEMPT_WINDOW_MS });
  return current;
}

export class AuthService {
  /**
   * Hash a plain-text password using bcryptjs
   */
  static async hashPassword(password: string): Promise<string> {
    return bcrypt.hash(password, SALT_ROUNDS);
  }

  /**
   * Compare a plain-text password against a bcrypt hash
   */
  static async comparePassword(password: string, hash: string): Promise<boolean> {
    if (!password || !hash) return false;
    return bcrypt.compare(password, hash);
  }

  /**
   * Pre-Phase-1 APPROVED accounts created before deployment cutoff are grandfathered without altering DB rows.
   * All accounts created at/after the cutoff must have completed email OTP verification.
   */
  private static isEmailVerifiedOrGrandfathered(user: {
    emailVerified: boolean;
    createdAt: Date;
    approvalStatus: ApprovalStatus;
  }): boolean {
    return Boolean(
      user.emailVerified ||
      (user.createdAt < config.legacyEmailVerificationCutoff &&
        user.approvalStatus === ApprovalStatus.APPROVED)
    );
  }

  /**
   * Resolve effective approval status across core User record and role-specific profile
   */
  private static resolveEffectiveApprovalStatus(user: {
    role: Role;
    approvalStatus: ApprovalStatus;
    doctor?: { approvalStatus: ApprovalStatus } | null;
    nurse?: { approvalStatus: ApprovalStatus } | null;
    pharmacist?: { approvalStatus: ApprovalStatus } | null;
    insuranceProvider?: { approvalStatus: ApprovalStatus } | null;
  }): ApprovalStatus {
    const candidates: ApprovalStatus[] = [user.approvalStatus];
    if (user.role === Role.DOCTOR && user.doctor?.approvalStatus) {
      candidates.push(user.doctor.approvalStatus);
    } else if (user.role === Role.NURSE && user.nurse?.approvalStatus) {
      candidates.push(user.nurse.approvalStatus);
    } else if (user.role === Role.PHARMACIST && user.pharmacist?.approvalStatus) {
      candidates.push(user.pharmacist.approvalStatus);
    } else if (user.role === Role.INSURANCE_PROVIDER && user.insuranceProvider?.approvalStatus) {
      candidates.push(user.insuranceProvider.approvalStatus);
    }

    if (candidates.includes(ApprovalStatus.SUSPENDED)) return ApprovalStatus.SUSPENDED;
    if (candidates.includes(ApprovalStatus.REJECTED)) return ApprovalStatus.REJECTED;
    if (candidates.includes(ApprovalStatus.PENDING_REVIEW)) return ApprovalStatus.PENDING_REVIEW;
    return ApprovalStatus.APPROVED;
  }

  /**
   * Reject inactive, unverified (post-cutoff), or unapproved accounts prior to issuing any JWT session
   */
  private static assertAccountCanAuthenticate(user: {
    isActive: boolean;
    emailVerified: boolean;
    createdAt: Date;
    approvalStatus: ApprovalStatus;
    role: Role;
    doctor?: { approvalStatus: ApprovalStatus } | null;
    nurse?: { approvalStatus: ApprovalStatus } | null;
    pharmacist?: { approvalStatus: ApprovalStatus } | null;
    insuranceProvider?: { approvalStatus: ApprovalStatus } | null;
  }): void {
    const effectiveApproval = this.resolveEffectiveApprovalStatus(user);

    if (effectiveApproval === ApprovalStatus.PENDING_REVIEW) {
      const err: AppError = new Error(
        'Your account registration is pending administrator approval. You will be able to sign in once approved.'
      );
      err.statusCode = 403;
      throw err;
    }

    if (effectiveApproval === ApprovalStatus.REJECTED) {
      const err: AppError = new Error(
        'Your account application has been rejected by system administration.'
      );
      err.statusCode = 403;
      throw err;
    }

    if (effectiveApproval === ApprovalStatus.SUSPENDED) {
      const err: AppError = new Error(
        'Your account has been suspended. Please contact system administration.'
      );
      err.statusCode = 403;
      throw err;
    }

    if (!user.isActive) {
      const err: AppError = new Error('Account is deactivated. Please contact support.');
      err.statusCode = 403;
      throw err;
    }

    if (!this.isEmailVerifiedOrGrandfathered(user)) {
      const err: AppError = new Error(
        'Please verify your email address via OTP before signing in.'
      );
      err.statusCode = 403;
      throw err;
    }
  }

  /**
   * Generate a signed JWT token (with unique jti for session tracking and optional extra claims)
   */
  static generateToken(
    user: { id: string; email: string; role: Role;[key: string]: any },
    jti?: string,
    extraClaims?: Record<string, any>
  ): string {
    const secret = config.jwtSecret as jwt.Secret;
    return jwt.sign(
      {
        id: user.id,
        email: user.email,
        role: user.role,
        ...(jti ? { jti } : {}),
        ...(extraClaims || {}),
      },
      secret,
      {
        expiresIn: config.jwtExpiresIn as jwt.SignOptions['expiresIn'],
      }
    );
  }

  /**
   * Persist a UserSession row in MySQL and return its jti
   */
  private static async createSession(
    userId: string,
    ipAddress?: string,
    userAgent?: string
  ): Promise<string> {
    const jti = crypto.randomUUID();
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    await prisma.userSession.create({
      data: {
        userId,
        tokenJti: jti,
        ipAddress: ipAddress || null,
        userAgent: userAgent || null,
        deviceInfo: userAgent ? userAgent.slice(0, 120) : 'Web Browser',
        expiresAt,
      },
    });
    return jti;
  }

  /**
   * Send Email Verification OTP persisted in MySQL `otp_verifications`
   */
  static async sendEmailOtp(
    email: string,
    name?: string,
    role?: string,
    purpose: OtpPurpose = OtpPurpose.REGISTER
  ): Promise<{ success: boolean; message: string; emailDelivered?: boolean }> {
    const tTotalStart = performance.now();

    if (!email || !EMAIL_REGEX.test(email)) {
      const err: AppError = new Error('A valid email address is required');
      err.statusCode = 400;
      throw err;
    }

    const normalizedEmail = email.toLowerCase().trim();

    if (purpose === OtpPurpose.REGISTER) {
      const existing = await prisma.user.findUnique({
        where: { email: normalizedEmail },
      });
      if (existing) {
        const err: AppError = new Error('An account with this email already exists');
        err.statusCode = 409;
        throw err;
      }

      if ((role || '').toLowerCase().trim() === 'hospital') {
        const existingHospital = await prisma.hospital.findFirst({
          where: {
            OR: [
              { adminEmail: normalizedEmail },
              { email: normalizedEmail },
            ],
          },
        });
        if (existingHospital) {
          const err: AppError = new Error('A hospital facility or administrator with this email already exists');
          err.statusCode = 409;
          throw err;
        }
      }
    }

    // Enforce 60-second resend cooldown per email + purpose
    const recentOtp = await prisma.otpVerification.findFirst({
      where: {
        email: normalizedEmail,
        purpose,
        verifiedAt: null,
        createdAt: { gt: new Date(Date.now() - 60 * 1000) },
      },
      orderBy: { createdAt: 'desc' },
    });
    if (recentOtp) {
      const waitSeconds = Math.max(
        1,
        Math.ceil((recentOtp.createdAt.getTime() + 60 * 1000 - Date.now()) / 1000)
      );
      const err: AppError = new Error(
        `Please wait ${waitSeconds} seconds before requesting a new verification code.`
      );
      err.statusCode = 429;
      throw err;
    }

    // Generate cryptographically secure 6-digit numeric OTP
    const code = crypto.randomInt(100000, 999999).toString();
    const codeHash = hashSha256(code);
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000); // 5 minutes

    // Remove previous unverified OTPs for this email & purpose and insert new record in MySQL
    await prisma.$transaction([
      prisma.otpVerification.deleteMany({
        where: { email: normalizedEmail, purpose, verifiedAt: null },
      }),
      prisma.otpVerification.create({
        data: {
          email: normalizedEmail,
          codeHash,
          purpose,
          expiresAt,
          attempts: 0,
        },
      }),
    ]);

    // Send OTP via SMTP email with resilient dual-port fallback (587 -> 465 SSL)
    try {
      await EmailService.sendVerificationOtpEmail(normalizedEmail, code, name, role, {
        expiryMinutes: 5,
        purpose: 'register',
      });
    } catch (emailErr: any) {
      const deliveryErrorMsg = emailErr?.message || 'SMTP delivery failed';
      console.error(`[Email Verification OTP] SMTP dispatch failed for ${normalizedEmail}:`, deliveryErrorMsg);
      const err: AppError = new Error(`Failed to deliver verification email to ${normalizedEmail}. Please check that the email address is correct and try again.`);
      err.statusCode = 400;
      throw err;
    }

    const tTotal = performance.now() - tTotalStart;
    console.log(`[OTP] Persisted to MySQL and dispatched to ${normalizedEmail} in ${tTotal.toFixed(1)} ms`);

    return {
      success: true,
      message: `Verification code sent to ${normalizedEmail}. Please check your inbox or spam/junk folder.`,
      emailDelivered: true,
    };
  }

  /**
   * Verify Email OTP against MySQL `otp_verifications`
   */
  static async verifyEmailOtp(
    email: string,
    otp: string,
    purpose: OtpPurpose = OtpPurpose.REGISTER
  ): Promise<{ success: boolean; message: string }> {
    if (!email || !otp) {
      const err: AppError = new Error('Email and verification code are required');
      err.statusCode = 400;
      throw err;
    }

    const normalizedEmail = email.toLowerCase().trim();
    const entry = await prisma.otpVerification.findFirst({
      where: { email: normalizedEmail, purpose, verifiedAt: null },
      orderBy: { createdAt: 'desc' },
    });

    if (!entry) {
      const err: AppError = new Error('No verification code requested for this email or it has expired. Please request a new code.');
      err.statusCode = 400;
      throw err;
    }

    if (new Date() > entry.expiresAt) {
      await prisma.otpVerification.delete({ where: { id: entry.id } });
      const err: AppError = new Error('Verification code has expired. Please request a new code.');
      err.statusCode = 400;
      throw err;
    }

    const providedHash = hashSha256(otp.trim());
    if (entry.codeHash !== providedHash) {
      const nextAttempts = entry.attempts + 1;
      if (nextAttempts >= 5) {
        await prisma.otpVerification.delete({ where: { id: entry.id } });
        const err: AppError = new Error('Too many invalid attempts. Please request a new verification code.');
        err.statusCode = 429;
        throw err;
      }
      await prisma.otpVerification.update({
        where: { id: entry.id },
        data: { attempts: nextAttempts },
      });
      const err: AppError = new Error('Invalid verification code. Please check and try again.');
      err.statusCode = 400;
      throw err;
    }

    // Mark OTP as verified in MySQL so register() can confirm verification
    await prisma.otpVerification.update({
      where: { id: entry.id },
      data: { verifiedAt: new Date() },
    });

    return {
      success: true,
      message: 'Email verified successfully',
    };
  }

  /**
   * Register a new user with atomic transaction safety across User, Profile, Allergies, and Vitals
   */
  static async register(data: RegisterDTO, ipAddress?: string, userAgent?: string): Promise<AuthResponse> {
    const { email, password, role = Role.PATIENT, fullName, phoneNumber, abhaId } = data;

    // 1. Validation
    if (!email || !password) {
      const err: AppError = new Error('Email and password are required');
      err.statusCode = 400;
      throw err;
    }

    if (!EMAIL_REGEX.test(email)) {
      const err: AppError = new Error('Invalid email format');
      err.statusCode = 400;
      throw err;
    }

    if (password.length < 8) {
      const err: AppError = new Error('Password must be at least 8 characters long');
      err.statusCode = 400;
      throw err;
    }

    const PUBLIC_REGISTER_ROLES: Role[] = [
      Role.PATIENT,
      Role.DOCTOR,
      Role.NURSE,
      Role.PHARMACIST,
      Role.CAREGIVER,
      Role.INSURANCE_PROVIDER,
    ];

    if (!PUBLIC_REGISTER_ROLES.includes(role)) {
      const err: AppError = new Error('Self-registration is not allowed for administrative roles.');
      err.statusCode = 403;
      throw err;
    }

    // 2. Prevent duplicate email
    const normalizedEmail = email.toLowerCase().trim();
    const existingUser = await prisma.user.findUnique({
      where: { email: normalizedEmail },
    });

    if (existingUser) {
      const err: AppError = new Error('An account with this email already exists');
      err.statusCode = 409;
      throw err;
    }

    // 2b. Prevent duplicate ABHA ID if provided
    const trimmedAbhaId = abhaId && abhaId.trim().length > 0 ? abhaId.trim() : null;
    if (trimmedAbhaId) {
      const existingAbha = await prisma.user.findUnique({
        where: { abhaId: trimmedAbhaId },
      });

      if (existingAbha) {
        const err: AppError = new Error('This ABHA ID is already linked to another account. Please provide a different ABHA ID or leave it blank.');
        err.statusCode = 409;
        throw err;
      }
    }

    // 2c. Enforce completed, unexpired Email OTP verification prior to creating account
    const recentVerifiedOtp = await prisma.otpVerification.findFirst({
      where: {
        email: normalizedEmail,
        purpose: OtpPurpose.REGISTER,
        verifiedAt: {
          not: null,
          gt: new Date(Date.now() - 30 * 60 * 1000),
        },
      },
      orderBy: { verifiedAt: 'desc' },
    });

    if (!recentVerifiedOtp) {
      const err: AppError = new Error(
        'Email verification via OTP is required before completing registration. Please verify your email and try again.'
      );
      err.statusCode = 400;
      throw err;
    }

    // Validate dateOfBirth if supplied
    let parsedDob: Date | null = null;
    if (data.dateOfBirth && String(data.dateOfBirth).trim()) {
      parsedDob = new Date(data.dateOfBirth);
      if (isNaN(parsedDob.getTime()) || parsedDob > new Date()) {
        const err: AppError = new Error('Please provide a valid date of birth (cannot be in the future).');
        err.statusCode = 400;
        throw err;
      }
    }

    const CLINICAL_REVIEW_ROLES: Role[] = [
      Role.DOCTOR,
      Role.NURSE,
      Role.PHARMACIST,
      Role.INSURANCE_PROVIDER,
    ];
    const requiresAdminApproval = CLINICAL_REVIEW_ROLES.includes(role);
    const initialApprovalStatus = requiresAdminApproval
      ? ApprovalStatus.PENDING_REVIEW
      : ApprovalStatus.APPROVED;

    // 3. Hash password
    const passwordHash = await this.hashPassword(password);
    const name = (fullName || email.split('@')[0]).trim();

    // 4. Atomic Transaction across OTP consumption + User + Role Profile + Allergies + Initial Vitals
    const result = await prisma.$transaction(async (tx) => {
      // Atomically consume the verified OTP inside the transaction to prevent reuse/races
      const consumedOtp = await tx.otpVerification.deleteMany({
        where: {
          id: recentVerifiedOtp.id,
          verifiedAt: { not: null },
        },
      });
      if (consumedOtp.count === 0) {
        const err: AppError = new Error(
          'Your email verification session has already been used or expired. Please verify your email again.'
        );
        err.statusCode = 400;
        throw err;
      }
      await tx.otpVerification.deleteMany({
        where: { email: normalizedEmail, purpose: OtpPurpose.REGISTER },
      });

      const user = await tx.user.create({
        data: {
          email: normalizedEmail,
          passwordHash,
          role,
          fullName: name,
          phoneNumber: phoneNumber?.trim() || null,
          abhaId: trimmedAbhaId,
          isActive: !requiresAdminApproval,
          emailVerified: true,
          approvalStatus: initialApprovalStatus,
        },
      });

      let profileData: any = null;
      let vitalData: any = null;

      switch (role) {
        case Role.PATIENT: {
          const hasWeightKg =
            data.weightKg !== undefined && data.weightKg !== null && String(data.weightKg).trim() !== '';
          const parsedWeightKg = hasWeightKg ? Number(data.weightKg) : null;
          const safeWeightKg = parsedWeightKg !== null && Number.isFinite(parsedWeightKg) ? parsedWeightKg : null;

          const hasHeightCm =
            data.heightCm !== undefined && data.heightCm !== null && String(data.heightCm).trim() !== '';
          const parsedHeightCm = hasHeightCm ? Number(data.heightCm) : null;
          const safeHeightCm = parsedHeightCm !== null && Number.isFinite(parsedHeightCm) ? parsedHeightCm : null;

          profileData = await tx.patient.create({
            data: {
              userId: user.id,
              fullName: name,
              gender: data.gender || null,
              dateOfBirth: parsedDob,
              bloodGroup: data.bloodGroup || (data as any).blood_group || null,
              address: data.address || null,
              emergencyContactName: data.emergencyContactName || null,
              emergencyContactPhone: data.emergencyContactPhone || null,
              familyPhone: data.familyPhone || null,
              heightCm: safeHeightCm,
              weightKg: safeWeightKg,
            },
          });

          // Persist emergency contact record if provided
          if (data.emergencyContactPhone) {
            await tx.emergencyContact.create({
              data: {
                patientId: profileData.id,
                name: data.emergencyContactName || 'Primary Emergency Contact',
                relationship: 'Family',
                phone: data.emergencyContactPhone.trim(),
                priority: 'PRIMARY',
              },
            });
          }

          // Persist initial allergies if provided
          const allergyList = Array.isArray(data.allergies)
            ? data.allergies
            : typeof data.allergies === 'string' && data.allergies.trim()
              ? data.allergies.split(',').map((s) => s.trim()).filter(Boolean)
              : [];

          if (allergyList.length > 0) {
            await tx.patientAllergy.createMany({
              data: allergyList.map((allergen) => ({
                patientId: profileData.id,
                allergen,
                category: 'General',
                severity: 'Moderate',
              })),
            });
          }

          // Create initial Vital record if any health measurements are provided
          const hasVitals =
            safeWeightKg != null ||
            data.systolicBp != null ||
            data.diastolicBp != null ||
            data.heartRate != null ||
            data.temperature != null;

          if (hasVitals) {
            vitalData = await tx.vital.create({
              data: {
                patientId: profileData.id,
                recordedById: user.id,
                weightKg: safeWeightKg,
                systolicBp: data.systolicBp != null && String(data.systolicBp) !== '' ? Math.round(Number(data.systolicBp)) : null,
                diastolicBp: data.diastolicBp != null && String(data.diastolicBp) !== '' ? Math.round(Number(data.diastolicBp)) : null,
                heartRate: data.heartRate != null && String(data.heartRate) !== '' ? Math.round(Number(data.heartRate)) : null,
                temperature: data.temperature != null && String(data.temperature) !== '' ? Number(data.temperature) : null,
                notes: 'Initial registration health vitals',
              },
            });
          }
          break;
        }
        case Role.DOCTOR: {
          const docLicense = (data.medicalCouncilRegNo || data.licenseNumber || '').trim() || null;
          const docHospName = data.hospital?.trim() || null;
          let matchedDoctorHospitalId: string | null = null;
          if (docHospName) {
            const matchedHosp = await tx.hospital.findFirst({
              where: {
                OR: [{ name: docHospName }, { code: docHospName }, { id: docHospName }],
              },
              select: { id: true },
            });
            if (matchedHosp) matchedDoctorHospitalId = matchedHosp.id;
          }
          profileData = await tx.doctor.create({
            data: {
              userId: user.id,
              fullName: name,
              speciality: data.speciality || 'General Medicine',
              department: data.department || data.speciality || 'General Medicine',
              qualification: (data.qualifications || data.qualification || '').trim() || null,
              licenseNumber: docLicense,
              hprAddress: data.hprAddress?.trim() || null,
              hospital: docHospName,
              hospitalId: matchedDoctorHospitalId,
              experienceYears: data.experienceYears ? parseInt(String(data.experienceYears), 10) || 0 : 0,
              teleConsultReady: data.teleConsultReady !== undefined ? Boolean(data.teleConsultReady) : true,
              approvalStatus: ApprovalStatus.PENDING_REVIEW,
            },
          });
          break;
        }
        case Role.NURSE: {
          const nurseLicense = (data.nursingCouncilRegNo || data.licenseNumber || '').trim() || null;
          const nurseHospName = data.hospital?.trim() || null;
          let matchedNurseHospitalId: string | null = null;
          if (nurseHospName) {
            const matchedHosp = await tx.hospital.findFirst({
              where: {
                OR: [{ name: nurseHospName }, { code: nurseHospName }, { id: nurseHospName }],
              },
              select: { id: true },
            });
            if (matchedHosp) matchedNurseHospitalId = matchedHosp.id;
          }
          profileData = await tx.nurse.create({
            data: {
              userId: user.id,
              fullName: name,
              hospital: nurseHospName,
              hospitalId: matchedNurseHospitalId,
              department: (data.department || data.speciality || '').trim() || null,
              qualification: (data.nursingQualification || data.qualification || '').trim() || null,
              licenseNumber: nurseLicense,
              phone: phoneNumber?.trim() || null,
              homeVisitAvailable: data.homeVisitAvailable !== undefined ? Boolean(data.homeVisitAvailable) : true,
              approvalStatus: ApprovalStatus.PENDING_REVIEW,
            },
          });
          break;
        }
        case Role.PHARMACIST: {
          let pharmacy = null;
          const pharmLookup = (data.pharmacyName || data.hospital || '').trim();
          if (pharmLookup) {
            pharmacy = await tx.pharmacy.findFirst({
              where: {
                OR: [
                  { id: pharmLookup },
                  { pharmacyId: pharmLookup },
                  { name: pharmLookup },
                ],
              },
            });
          }

          if (!pharmacy) {
            const rawPharmacyName = (pharmLookup || `${name}'s Pharmacy`).trim();
            const uniquePharmacyCode = `PHARM-${Date.now().toString().slice(-6)}-${crypto.randomInt(100, 999)}`;
            const drugLic = (data.drugLicenseNo || '').trim() || `DL-${Date.now().toString().slice(-6)}`;

            pharmacy = await tx.pharmacy.create({
              data: {
                pharmacyId: uniquePharmacyCode,
                name: rawPharmacyName,
                licenseNumber: drugLic,
                pciNumber: data.pharmacyRegNo?.trim() || null,
                address: (data.pharmacyAddress || data.address || '').trim() || null,
                pincode: data.pincode?.trim() || null,
                phone: phoneNumber?.trim() || null,
                email: normalizedEmail,
                isVerified: false,
                isActive: true,
                tieUpStatus: 'PENDING',
              },
            });
          }

          const pciLic = (data.pharmacyRegNo || data.licenseNumber || '').trim() || `PCI-${Date.now()}`;
          const pharmQual = (data.qualifications || data.qualification || '').trim() || null;
          if (pharmQual) {
            await tx.user.update({ where: { id: user.id }, data: { designation: pharmQual } });
          }
          profileData = await tx.pharmacist.create({
            data: {
              userId: user.id,
              fullName: name,
              pharmacyName: pharmacy.name,
              pharmacyId: pharmacy.id,
              licenseNumber: pciLic,
              pciRegistrationNo: data.pharmacyRegNo?.trim() || null,
              approvalStatus: ApprovalStatus.PENDING_REVIEW,
            },
            include: {
              pharmacy: true,
            },
          });
          break;
        }
        case Role.CAREGIVER: {
          profileData = await tx.caregiver.create({
            data: {
              userId: user.id,
              fullName: name,
              relationship: (data.patientRelation || data.relationship || '').trim() || null,
              phone: phoneNumber?.trim() || null,
              caregiverType: data.caregiverType?.trim() || null,
              govIdNumber: data.caregiverGovId?.trim() || null,
            },
          });

          // If a valid patientAbhaId was provided, create a PENDING caregiver link requiring explicit patient consent
          if (data.patientAbhaId?.trim()) {
            const linkedPatientUser = await tx.user.findUnique({
              where: { abhaId: data.patientAbhaId.trim() },
              include: { patient: true },
            });
            if (linkedPatientUser?.patient) {
              await tx.patientCaregiverLink.create({
                data: {
                  patientId: linkedPatientUser.patient.id,
                  caregiverId: profileData.id,
                  relationship: (data.patientRelation || data.relationship || 'Family Guardian').trim(),
                  accessLevel: (data.authorizationScope || '').trim() || 'View Only',
                  isPrimary: false,
                  consentStatus: 'PENDING',
                },
              });
              await tx.notification.create({
                data: {
                  userId: linkedPatientUser.id,
                  type: 'CAREGIVER_LINK_REQUEST',
                  title: 'Caregiver Access Request',
                  message: `${name} requested to link as your caregiver. Please review and approve in Family Connect.`,
                  isRead: false,
                },
              });
            }
          }
          break;
        }
        case Role.INSURANCE_PROVIDER: {
          profileData = await tx.insuranceProvider.create({
            data: {
              userId: user.id,
              providerName: (data.providerName || name).trim(),
              licenseNumber: (data.irdaiRegNo || data.licenseNumber || '').trim() || null,
              supportPhone: phoneNumber?.trim() || null,
              supportEmail: normalizedEmail,
              contactPerson: name,
              officerEmpId: data.officerEmpId?.trim() || null,
              officerDesignation: data.officerDesignation?.trim() || null,
              claimsClearanceLevel: data.claimsClearanceLevel?.trim() || null,
              approvalStatus: ApprovalStatus.PENDING_REVIEW,
            },
          });
          break;
        }
        default:
          break;
      }

      return { user, profileData, vitalData };
    });

    // 5. Mint UserSession ONLY if account is already APPROVED (pending roles must await approval before signing in)
    let token = '';
    if (!requiresAdminApproval) {
      const jti = await this.createSession(result.user.id, ipAddress, userAgent);
      token = this.generateToken(
        { id: result.user.id, email: result.user.email, role: result.user.role },
        jti
      );
    }

    await AuditService.log({
      userId: result.user.id,
      action: requiresAdminApproval ? 'USER_REGISTERED_PENDING_APPROVAL' : 'USER_REGISTERED',
      entityType: 'users',
      entityId: result.user.id,
      ipAddress,
      userAgent,
      details: {
        email: result.user.email,
        role: result.user.role,
        approvalStatus: result.user.approvalStatus,
        ...(role === Role.CAREGIVER && (data.patientName || data.authorizationScope)
          ? {
            requestedPatientName: data.patientName?.trim() || null,
            authorizationScope: data.authorizationScope?.trim() || null,
          }
          : {}),
      },
    });

    return {
      user: {
        id: result.user.id,
        email: result.user.email,
        fullName: result.user.fullName,
        role: result.user.role,
        abhaId: result.user.abhaId,
        phoneNumber: result.user.phoneNumber,
        isActive: result.user.isActive,
        emailVerified: result.user.emailVerified,
        approvalStatus: result.user.approvalStatus,
        requiresApproval: requiresAdminApproval,
        createdAt: result.user.createdAt,
        profile: result.profileData,
        vitals: result.vitalData,
      },
      token,
      requiresApproval: requiresAdminApproval,
    };
  }

  /**
   * Authenticate a hospital facility administrator against MySQL User & Hospital models
   */
  static async loginHospital(data: { email: string; password?: string; ipAddress?: string; userAgent?: string }) {
    const { email } = data;
    if (!email || !email.trim()) {
      const err: AppError = new Error('Hospital administrator email is required');
      err.statusCode = 400;
      throw err;
    }

    if (!data.password || !data.password.trim()) {
      const err: AppError = new Error('Administrator password is required');
      err.statusCode = 400;
      throw err;
    }

    const normEmail = email.trim().toLowerCase();

    // 1. Authenticate against MySQL user account first (verify principal identity)
    const user = await prisma.user.findUnique({
      where: { email: normEmail },
      include: {
        managedHospitals: true,
      },
    });

    if (!user) {
      await AuditService.log({
        action: 'HOSPITAL_LOGIN_FAILED',
        entityType: 'users',
        details: { email: normEmail, reason: 'User account not found' },
        ipAddress: data.ipAddress,
        userAgent: data.userAgent,
      });
      const err: AppError = new Error('Invalid administrator email or password');
      err.statusCode = 401;
      throw err;
    }

    // 2. Enforce password strictly against stored bcrypt hash FIRST (prevents leaking account/facility status on unauthenticated probes)
    const isPasswordValid = await this.comparePassword(data.password, user.passwordHash);

    if (!isPasswordValid) {
      await AuditService.log({
        userId: user.id,
        action: 'HOSPITAL_LOGIN_FAILED',
        entityType: 'users',
        entityId: user.id,
        details: { email: normEmail, reason: 'Invalid password' },
        ipAddress: data.ipAddress,
        userAgent: data.userAgent,
      });
      const err: AppError = new Error('Invalid administrator email or password');
      err.statusCode = 401;
      throw err;
    }

    // 3. Verify administrative role for the Hospital Management Portal
    if (user.role !== Role.ADMIN && user.role !== Role.SUPER_ADMIN) {
      await AuditService.log({
        userId: user.id,
        action: 'HOSPITAL_LOGIN_REJECTED_ROLE',
        entityType: 'users',
        entityId: user.id,
        details: { email: normEmail, role: user.role, reason: 'Non-administrative role attempted hospital login' },
        ipAddress: data.ipAddress,
        userAgent: data.userAgent,
      });
      const err: AppError = new Error('Access denied: Only authorized Hospital Administrators can sign in to the Hospital Management Portal.');
      err.statusCode = 403;
      throw err;
    }

    // 4. Verify account is linked to an authorized healthcare facility (never hijack another user's hospital)
    const hospital = await prisma.hospital.findFirst({
      where: {
        OR: [
          { adminUserId: user.id },
          { adminUserId: null, adminEmail: normEmail },
        ],
      },
    });

    if (!hospital) {
      await AuditService.log({
        userId: user.id,
        action: 'HOSPITAL_LOGIN_REJECTED_UNLINKED',
        entityType: 'users',
        entityId: user.id,
        details: { email: normEmail, reason: 'No healthcare facility linked to user account' },
        ipAddress: data.ipAddress,
        userAgent: data.userAgent,
      });
      const err: AppError = new Error('Access denied: No active healthcare facility is linked to this administrator account.');
      err.statusCode = 403;
      throw err;
    }

    // 5. Enforce hospital facility status access control before generic user inactive check
    if (hospital.status === 'UNDER_REVIEW') {
      const err: AppError = new Error('Your facility registration is pending verification by the Super Admin Directorate. Please check back after approval.');
      err.statusCode = 403;
      throw err;
    }

    if (hospital.status === 'SUSPENDED' || hospital.status === 'REJECTED') {
      const reasonMsg = hospital.rejectionReason ? ` Reason: ${hospital.rejectionReason}` : '';
      const err: AppError = new Error(`This hospital account registration has been rejected or temporarily suspended by regulatory administration.${reasonMsg}`);
      err.statusCode = 403;
      throw err;
    }

    if (hospital.status !== 'ACTIVE') {
      const err: AppError = new Error('Your facility registration is not active. Please contact system administration.');
      err.statusCode = 403;
      throw err;
    }

    // 5b. Enforce user email verification (with deployment cutoff), approval status & active flag
    this.assertAccountCanAuthenticate(user);

    // 6. Bind adminUserId ONLY when previously unassigned and email matches adminEmail
    if (!hospital.adminUserId && hospital.adminEmail?.toLowerCase() === normEmail) {
      await prisma.hospital.update({
        where: { id: hospital.id },
        data: { adminUserId: user.id },
      }).catch(() => { });
      hospital.adminUserId = user.id;
    }

    // 7. Update lastLoginAt
    await prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    }).catch(() => { });

    // 8. Establish authenticated session with explicit hospital identity and scope
    const jti = await this.createSession(user.id, data.ipAddress, data.userAgent);
    const token = this.generateToken(
      { id: user.id, email: user.email, role: user.role },
      jti,
      {
        hospitalId: hospital.id,
        hospitalCode: hospital.code,
        hospitalName: hospital.name,
        isHospitalAdmin: true,
      }
    );

    // 9. Log successful hospital login
    await AuditService.log({
      userId: user.id,
      action: 'HOSPITAL_LOGIN_SUCCESS',
      entityType: 'hospitals',
      entityId: hospital.id,
      details: {
        hospitalName: hospital.name,
        hospitalCode: hospital.code,
        email: user.email,
        adminName: hospital.adminName,
      },
      ipAddress: data.ipAddress,
      userAgent: data.userAgent,
    });

    // 10. Construct hospital payload
    let depts = ['General OPD', 'Emergency Care', 'In-Patient Ward'];
    if (hospital.departments) {
      try {
        depts = JSON.parse(hospital.departments);
      } catch { }
    }

    const hospitalPayload = {
      id: hospital.id,
      hospitalId: `HOSP-${hospital.code}-${hospital.id.slice(-4).toUpperCase()}`,
      name: hospital.name,
      code: hospital.code,
      city: hospital.city,
      state: hospital.state,
      address: hospital.address || '',
      contactPhone: hospital.contactPhone || '',
      email: hospital.email,
      adminName: hospital.adminName,
      adminEmail: hospital.adminEmail,
      bedCapacity: hospital.bedCapacity,
      activeDoctors: 0,
      activeNurses: 0,
      activePatients: 0,
      activePharmacists: 0,
      activeCaregivers: 0,
      insurancePartnersCount: 0,
      status: 'Active' as const,
      establishedYear: hospital.createdAt.getFullYear(),
      accreditation: hospital.accreditation || 'NABH Accredited',
      departments: depts,
    };

    return {
      token,
      user: {
        id: user.id,
        email: user.email,
        role: user.role,
        isActive: user.isActive,
        hospitalId: hospital.id,
        hospitalCode: hospital.code,
        hospitalName: hospital.name,
        isHospitalAdmin: true,
      },
      hospital: hospitalPayload,
    };
  }

  /**
   * Public self-registration for hospitals (saves to MySQL with status UNDER_REVIEW)
   */
  static async registerHospital(data: any) {
    const {
      name,
      code,
      city = 'Chennai',
      state = 'Tamil Nadu',
      address,
      contactPhone = '+91 80 0000 0000',
      adminName = 'Medical Director',
      adminEmail,
      email,
      bedCapacity = 0,
      accreditation = 'NABH & JCI Accredited',
    } = data;

    if (!name || !name.trim()) {
      const err: AppError = new Error('Hospital or Medical Center Name is required');
      err.statusCode = 400;
      throw err;
    }

    if (!adminEmail || !adminEmail.trim()) {
      const err: AppError = new Error('Administrator Email is required');
      err.statusCode = 400;
      throw err;
    }

    if (!EMAIL_REGEX.test(adminEmail.trim())) {
      const err: AppError = new Error('Please enter a valid administrator email address');
      err.statusCode = 400;
      throw err;
    }

    if (!data.adminPassword || String(data.adminPassword).trim().length < 8) {
      const err: AppError = new Error('Administrator password must be at least 8 characters long');
      err.statusCode = 400;
      throw err;
    }

    const normName = name.trim();
    const normAdminEmail = adminEmail.trim().toLowerCase();
    const normEmail = (email?.trim() || normAdminEmail).toLowerCase();
    const finalCode = (code?.trim() || normName.slice(0, 3).toUpperCase() + '-' + Math.floor(100 + Math.random() * 900)).toUpperCase();

    // Check existing hospital
    const existing = await prisma.hospital.findFirst({
      where: {
        OR: [
          { email: normEmail },
          { adminEmail: normAdminEmail },
          { code: finalCode },
          { name: normName },
        ],
      },
    });

    if (existing) {
      const err: AppError = new Error(`Facility "${existing.name}" is already registered in the national health database.`);
      err.statusCode = 409;
      throw err;
    }

    // Prevent linking or hijacking an existing user account during public hospital registration
    const existingAdminUser = await prisma.user.findUnique({ where: { email: normAdminEmail } });
    if (existingAdminUser) {
      const err: AppError = new Error(
        'An account with this administrator email already exists. Please use a unique administrator email or contact platform support.'
      );
      err.statusCode = 409;
      throw err;
    }

    // Enforce completed, unexpired Email OTP verification for the administrator email
    const recentVerifiedOtp = await prisma.otpVerification.findFirst({
      where: {
        email: normAdminEmail,
        purpose: OtpPurpose.REGISTER,
        verifiedAt: {
          not: null,
          gt: new Date(Date.now() - 30 * 60 * 1000),
        },
      },
      orderBy: { verifiedAt: 'desc' },
    });

    if (!recentVerifiedOtp) {
      const err: AppError = new Error(
        'Administrator email verification via OTP is required before completing hospital registration.'
      );
      err.statusCode = 400;
      throw err;
    }

    const adminPasswordHash = await this.hashPassword(String(data.adminPassword));

    const created = await prisma.$transaction(async (tx) => {
      // Atomically consume the verified OTP inside transaction so it cannot be reused
      const consumedOtp = await tx.otpVerification.deleteMany({
        where: {
          id: recentVerifiedOtp.id,
          verifiedAt: { not: null },
        },
      });
      if (consumedOtp.count === 0) {
        const err: AppError = new Error(
          'Your email verification session has already been used or expired. Please verify your email again.'
        );
        err.statusCode = 400;
        throw err;
      }
      await tx.otpVerification.deleteMany({
        where: { email: normAdminEmail, purpose: OtpPurpose.REGISTER },
      });

      const adminUser = await tx.user.create({
        data: {
          email: normAdminEmail,
          fullName: adminName.trim(),
          passwordHash: adminPasswordHash,
          role: Role.ADMIN,
          isActive: false,
          emailVerified: true,
          approvalStatus: ApprovalStatus.PENDING_REVIEW,
          department: normName,
          designation: 'Hospital Administrator',
        },
      });

      const hosp = await tx.hospital.create({
        data: {
          name: normName,
          code: finalCode,
          city: city.trim(),
          state: state.trim(),
          address: address?.trim() || `${normName}, ${city.trim()}`,
          contactPhone: contactPhone.trim(),
          email: normEmail,
          adminName: adminName.trim(),
          adminEmail: normAdminEmail,
          adminUserId: adminUser.id,
          bedCapacity: Number(bedCapacity) || 0,
          bedsAvailable: Number(bedCapacity) || 0,
          accreditation: accreditation.trim(),
          status: 'UNDER_REVIEW',
          departments: JSON.stringify(['General OPD', 'Emergency Care', 'In-Patient Ward', 'Diagnostic Lab']),
        },
      });

      return hosp;
    });

    await AuditService.log({
      userId: created.adminUserId || undefined,
      action: 'HOSPITAL_REGISTERED',
      entityType: 'hospitals',
      entityId: created.id,
      details: { name: created.name, code: created.code, adminEmail: created.adminEmail },
    });

    return {
      id: created.id,
      hospitalId: `HOSP-${created.code}-${created.id.slice(-4).toUpperCase()}`,
      name: created.name,
      code: created.code,
      city: created.city,
      state: created.state,
      address: created.address,
      contactPhone: created.contactPhone,
      email: created.email,
      adminName: created.adminName,
      adminEmail: created.adminEmail,
      bedCapacity: created.bedCapacity,
      status: 'Under Review',
      accreditation: created.accreditation,
    };
  }

  /**
   * Get public status of a hospital by email or id
   */
  static async getHospitalStatus(identifier: string) {
    const clean = identifier.trim().toLowerCase();
    const hosp = await prisma.hospital.findFirst({
      where: {
        OR: [
          { id: clean },
          { code: clean.toUpperCase() },
          { adminEmail: clean },
          { email: clean },
        ],
      },
    });

    if (!hosp) {
      const err: AppError = new Error('Hospital not found');
      err.statusCode = 404;
      throw err;
    }

    let uiStatus = 'Under Review';
    if (hosp.status === 'ACTIVE') uiStatus = 'Active';
    else if (hosp.status === 'SUSPENDED' || hosp.status === 'REJECTED') uiStatus = 'Suspended';

    return {
      id: hosp.id,
      code: hosp.code,
      name: hosp.name,
      adminEmail: hosp.adminEmail,
      status: hosp.status,
      uiStatus,
      rejectionReason: hosp.rejectionReason,
    };
  }

  /**
   * Authenticate a user by email & password and return a JWT
   */
  static async login(data: LoginDTO & { identifier?: string }): Promise<AuthResponse> {
    const rawEmail = data.email || data.identifier;
    const { password } = data;

    if (!rawEmail || !password) {
      const err: AppError = new Error('Email/ID and password are required');
      err.statusCode = 400;
      throw err;
    }

    const cleanIdentifier = rawEmail.trim();
    const normalizedIdentifier = cleanIdentifier.toLowerCase();

    // 1. Find user by exact email, abhaId, or phone
    const userInclude = {
      patient: true,
      doctor: true,
      nurse: true,
      pharmacist: {
        include: {
          pharmacy: true,
        },
      },
      caregiver: true,
      insuranceProvider: true,
      managedHospitals: {
        select: {
          id: true,
          code: true,
          name: true,
          status: true,
        },
      },
    };

    let user = await prisma.user.findFirst({
      where: {
        OR: [
          { email: normalizedIdentifier },
          { abhaId: cleanIdentifier },
          { phoneNumber: cleanIdentifier },
        ],
      },
      include: userInclude,
    });

    // Fallback alias resolution only if no distinct account exists for this exact identifier
    if (!user && (normalizedIdentifier.endsWith('@dhr-medicare.com') || normalizedIdentifier.endsWith('@dhr-medicare.in'))) {
      const alias = normalizedIdentifier.endsWith('@dhr-medicare.com')
        ? normalizedIdentifier.replace('@dhr-medicare.com', '@dhr-medicare.in')
        : normalizedIdentifier.replace('@dhr-medicare.in', '@dhr-medicare.com');
      user = await prisma.user.findFirst({
        where: { email: alias },
        include: userInclude,
      });
    }

    if (!user) {
      const err: AppError = new Error('Invalid email or password');
      err.statusCode = 401;
      throw err;
    }

    // 2. Verify password strictly against stored bcrypt hash (zero fallback passwords)
    const isPasswordValid = await this.comparePassword(password, user.passwordHash);

    if (!isPasswordValid) {
      await AuditService.log({
        userId: user.id,
        action: 'LOGIN_FAILED',
        entityType: 'users',
        entityId: user.id,
        ipAddress: data.ipAddress,
        userAgent: data.userAgent,
        details: { identifier: cleanIdentifier, reason: 'Invalid password' },
      });
      const err: AppError = new Error('Invalid email or password');
      err.statusCode = 401;
      throw err;
    }

    // 3. Enforce strict separation across System Admin, Super Admin, and Hospital Admin portals
    const managedHospital = user.managedHospitals && user.managedHospitals.length > 0 ? user.managedHospitals[0] : null;
    const isHospitalAdmin = Boolean(user.role === Role.ADMIN && managedHospital);
    const requestedPortal = data.portal ? String(data.portal).trim().toUpperCase() : undefined;

    if (requestedPortal === 'SUPER_ADMIN') {
      if (user.role !== Role.SUPER_ADMIN) {
        const err: AppError = new Error(
          'Access denied: This account does not have Super Admin clearance. Please select the appropriate portal.'
        );
        err.statusCode = 403;
        throw err;
      }
    } else if (requestedPortal === 'ADMIN') {
      if (isHospitalAdmin) {
        const err: AppError = new Error(
          'Access denied: Hospital Administrators must sign in through the Hospital Portal (/hospital/login).'
        );
        err.statusCode = 403;
        throw err;
      }
      if (user.role === Role.SUPER_ADMIN) {
        const err: AppError = new Error(
          "Access denied: Please select the 'Super Admin' option to sign in with a Super Admin account."
        );
        err.statusCode = 403;
        throw err;
      }
      if (user.role !== Role.ADMIN) {
        const err: AppError = new Error(
          'Access denied: Only authorized System Administrators can sign in via the Admin portal.'
        );
        err.statusCode = 403;
        throw err;
      }
    } else if (requestedPortal === 'HOSPITAL') {
      if (!isHospitalAdmin) {
        const err: AppError = new Error(
          'Access denied: Only Hospital Administrators can sign in via the Hospital portal.'
        );
        err.statusCode = 403;
        throw err;
      }
    }

    // 4. Enforce account approval status, active flag, and email verification (with deployment cutoff)
    this.assertAccountCanAuthenticate(user);

    // 5. Update lastLoginAt, persist UserSession, generate JWT & log AuditLog
    await prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });

    const jti = await this.createSession(user.id, data.ipAddress, data.userAgent);
    const token = this.generateToken(
      { id: user.id, email: user.email, role: user.role },
      jti,
      isHospitalAdmin && managedHospital
        ? {
          hospitalId: managedHospital.id,
          hospitalCode: managedHospital.code,
          hospitalName: managedHospital.name,
          isHospitalAdmin: true,
        }
        : undefined
    );

    await AuditService.log({
      userId: user.id,
      action: 'LOGIN_SUCCESS',
      entityType: 'users',
      entityId: user.id,
      ipAddress: data.ipAddress,
      userAgent: data.userAgent,
      details: { role: user.role, email: user.email, portal: requestedPortal || 'STANDARD' },
    });

    // Determine relevant profile strictly based on user role
    const getProfileByRole = (u: typeof user) => {
      switch (u.role) {
        case Role.DOCTOR: return u.doctor;
        case Role.PATIENT: return u.patient;
        case Role.NURSE: return u.nurse;
        case Role.PHARMACIST: return u.pharmacist;
        case Role.CAREGIVER: return u.caregiver;
        case Role.INSURANCE_PROVIDER: return u.insuranceProvider;
        default: return u.patient || u.doctor || u.nurse || u.pharmacist || u.caregiver || u.insuranceProvider || null;
      }
    };

    const profile = getProfileByRole(user);
    const isOriginalSuperAdmin = Boolean(user.isOriginalSuperAdmin);
    const isViewOnly = Boolean(user.isViewOnly || (user.role === Role.SUPER_ADMIN && !isOriginalSuperAdmin));

    return {
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        role: user.role,
        abhaId: user.abhaId,
        phoneNumber: user.phoneNumber,
        isActive: user.isActive,
        emailVerified: user.emailVerified,
        approvalStatus: user.approvalStatus,
        department: user.department,
        designation: user.designation,
        location: user.location,
        lastLoginAt: new Date(),
        createdAt: user.createdAt,
        isOriginalSuperAdmin,
        isViewOnly,
        isHospitalAdmin,
        managedHospitalId: managedHospital?.id,
        managedHospitalName: managedHospital?.name,
        managedHospitalCode: managedHospital?.code,
        profile,
      },
      token,
    };
  }

  /**
   * Request a password reset token stored in MySQL `password_reset_tokens`
   */
  static async requestPasswordReset(email: string, ipAddress?: string) {
    if (!email || !EMAIL_REGEX.test(email)) {
      const err: AppError = new Error('A valid email address is required');
      err.statusCode = 400;
      throw err;
    }

    const normalizedEmail = email.toLowerCase().trim();
    const user = await prisma.user.findUnique({
      where: { email: normalizedEmail },
      include: {
        patient: { select: { fullName: true } },
        doctor: { select: { fullName: true } },
        nurse: { select: { fullName: true } },
        pharmacist: { select: { fullName: true } },
        caregiver: { select: { fullName: true } },
        insuranceProvider: { select: { providerName: true } },
      },
    });

    // Always return generic success message to prevent user enumeration
    if (!user) {
      return {
        success: true,
        message: 'If an account exists for this email, a password reset code has been sent.',
      };
    }

    // Rate limiting: 60-second cooldown between requests for the same user
    const recentToken = await prisma.passwordResetToken.findFirst({
      where: {
        userId: user.id,
        createdAt: { gt: new Date(Date.now() - 60 * 1000) },
      },
      orderBy: { createdAt: 'desc' },
    });

    if (recentToken) {
      const waitSeconds = Math.max(1, Math.ceil((recentToken.createdAt.getTime() + 60 * 1000 - Date.now()) / 1000));
      const err: AppError = new Error(`Please wait ${waitSeconds} seconds before requesting a new password reset code.`);
      err.statusCode = 429;
      throw err;
    }

    const rawToken = crypto.randomInt(100000, 999999).toString();
    const tokenHash = hashSha256(rawToken);
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000);

    const createdReset = await prisma.$transaction(async (tx) => {
      await tx.passwordResetToken.deleteMany({ where: { userId: user.id, usedAt: null } });
      return tx.passwordResetToken.create({
        data: { userId: user.id, tokenHash, expiresAt },
      });
    });

    const recipientName =
      user.fullName ||
      user.patient?.fullName ||
      user.doctor?.fullName ||
      user.nurse?.fullName ||
      user.pharmacist?.fullName ||
      user.caregiver?.fullName ||
      user.insuranceProvider?.providerName ||
      undefined;

    try {
      await EmailService.sendVerificationOtpEmail(normalizedEmail, rawToken, recipientName, user.role.toLowerCase(), {
        expiryMinutes: 15,
        purpose: 'reset',
      });
    } catch (emailErr: any) {
      await prisma.passwordResetToken.delete({ where: { id: createdReset.id } }).catch(() => {});
      console.error(`[Password Reset] SMTP delivery failed for ${normalizedEmail}:`, emailErr?.message || emailErr);
      const err: AppError = new Error(
        `Unable to send the password reset email to ${normalizedEmail}. Please verify SMTP settings or try again in a moment.`
      );
      err.statusCode = 502;
      throw err;
    }

    await AuditService.log({
      userId: user.id,
      action: 'PASSWORD_RESET_REQUESTED',
      entityType: 'users',
      entityId: user.id,
      ipAddress,
      details: { email: normalizedEmail },
    });

    // Plain, secure response — never expose plaintext OTP or resetCodePreview
    return {
      success: true,
      message: 'A 6-digit password reset code has been sent to your registered email.',
    };
  }

  /**
   * Verify password reset code without consuming it
   */
  static async verifyResetCode(email: string, resetCode: string): Promise<{ success: boolean; message: string }> {
    if (!email || !resetCode) {
      const err: AppError = new Error('Email and verification code are required');
      err.statusCode = 400;
      throw err;
    }

    const normalizedEmail = email.toLowerCase().trim();
    if (getActiveResetAttempts(normalizedEmail) >= MAX_RESET_ATTEMPTS) {
      const err: AppError = new Error('Too many invalid verification attempts. Please request a new password reset code.');
      err.statusCode = 429;
      throw err;
    }

    const user = await prisma.user.findUnique({ where: { email: normalizedEmail } });
    if (!user) {
      incrementFailedResetAttempt(normalizedEmail);
      const err: AppError = new Error('Invalid or expired verification code');
      err.statusCode = 400;
      throw err;
    }

    const tokenHash = hashSha256(resetCode.trim());
    const resetRecord = await prisma.passwordResetToken.findFirst({
      where: {
        userId: user.id,
        tokenHash,
        usedAt: null,
        expiresAt: { gt: new Date() },
      },
    });

    if (!resetRecord) {
      const attempts = incrementFailedResetAttempt(normalizedEmail);
      if (attempts >= MAX_RESET_ATTEMPTS) {
        await prisma.passwordResetToken.updateMany({
          where: { userId: user.id, usedAt: null },
          data: { usedAt: new Date() },
        });
        const err: AppError = new Error('Too many invalid verification attempts. Active reset codes were invalidated; please request a new one.');
        err.statusCode = 429;
        throw err;
      }
      const err: AppError = new Error('Invalid or expired verification code. Please check your code or request a new one.');
      err.statusCode = 400;
      throw err;
    }

    return {
      success: true,
      message: 'Verification code verified successfully',
    };
  }

  /**
   * Complete password reset using token persisted in MySQL `password_reset_tokens`
   */
  static async confirmPasswordReset(email: string, resetCode: string, newPassword: string, ipAddress?: string) {
    if (!email || !resetCode || !newPassword) {
      const err: AppError = new Error('Email, reset code, and new password are required');
      err.statusCode = 400;
      throw err;
    }
    if (newPassword.length < 8) {
      const err: AppError = new Error('New password must be at least 8 characters long');
      err.statusCode = 400;
      throw err;
    }

    const normalizedEmail = email.toLowerCase().trim();
    if (getActiveResetAttempts(normalizedEmail) >= MAX_RESET_ATTEMPTS) {
      const err: AppError = new Error('Too many invalid verification attempts. Please request a new password reset code.');
      err.statusCode = 429;
      throw err;
    }

    const user = await prisma.user.findUnique({ where: { email: normalizedEmail } });
    if (!user) {
      incrementFailedResetAttempt(normalizedEmail);
      const err: AppError = new Error('Invalid or expired password reset code');
      err.statusCode = 400;
      throw err;
    }

    const tokenHash = hashSha256(resetCode.trim());
    const resetRecord = await prisma.passwordResetToken.findFirst({
      where: {
        userId: user.id,
        tokenHash,
        usedAt: null,
        expiresAt: { gt: new Date() },
      },
    });

    if (!resetRecord) {
      const attempts = incrementFailedResetAttempt(normalizedEmail);
      if (attempts >= MAX_RESET_ATTEMPTS) {
        await prisma.passwordResetToken.updateMany({
          where: { userId: user.id, usedAt: null },
          data: { usedAt: new Date() },
        });
        const err: AppError = new Error('Too many invalid password reset attempts. Please request a new code.');
        err.statusCode = 429;
        throw err;
      }
      const err: AppError = new Error('Invalid or expired password reset code');
      err.statusCode = 400;
      throw err;
    }

    const passwordHash = await this.hashPassword(newPassword);
    await prisma.$transaction([
      prisma.user.update({ where: { id: user.id }, data: { passwordHash } }),
      prisma.passwordResetToken.update({ where: { id: resetRecord.id }, data: { usedAt: new Date() } }),
      prisma.userSession.updateMany({ where: { userId: user.id, isRevoked: false }, data: { isRevoked: true } }),
    ]);
    resetFailedAttempts.delete(normalizedEmail);

    await AuditService.log({
      userId: user.id,
      action: 'PASSWORD_RESET_COMPLETED',
      entityType: 'users',
      entityId: user.id,
      ipAddress,
      details: { email: normalizedEmail },
    });

    return { success: true, message: 'Password updated successfully. You may now sign in.' };
  }

  /**
   * Change password for an authenticated user (verifies currentPassword and revokes other active sessions)
   */
  static async changePassword(
    userId: string,
    currentPassword: string,
    newPassword: string,
    ipAddress?: string,
    currentJti?: string
  ) {
    if (!currentPassword || !newPassword) {
      const err: AppError = new Error('Current password and new password are required');
      err.statusCode = 400;
      throw err;
    }
    if (newPassword.length < 8) {
      const err: AppError = new Error('New password must be at least 8 characters long');
      err.statusCode = 400;
      throw err;
    }

    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      const err: AppError = new Error('User not found');
      err.statusCode = 404;
      throw err;
    }

    const valid = await this.comparePassword(currentPassword, user.passwordHash);
    if (!valid) {
      const err: AppError = new Error('Current password is incorrect');
      err.statusCode = 401;
      throw err;
    }

    const passwordHash = await this.hashPassword(newPassword);
    await prisma.$transaction([
      prisma.user.update({ where: { id: userId }, data: { passwordHash } }),
      prisma.userSession.updateMany({
        where: {
          userId,
          isRevoked: false,
          ...(currentJti ? { tokenJti: { not: currentJti } } : {}),
        },
        data: { isRevoked: true },
      }),
    ]);

    await AuditService.log({
      userId,
      action: 'PASSWORD_CHANGED',
      entityType: 'users',
      entityId: userId,
      ipAddress,
    });

    return { success: true, message: 'Password changed successfully' };
  }

  /**
   * List active & recent UserSessions from MySQL
   */
  static async getUserSessions(userId: string) {
    return prisma.userSession.findMany({
      where: { userId, isRevoked: false, expiresAt: { gt: new Date() } },
      orderBy: { lastActiveAt: 'desc' },
      take: 20,
    });
  }

  /**
   * Logout current authenticated session by revoking its UserSession in MySQL
   */
  static async logout(userId: string, jti?: string, ipAddress?: string) {
    if (jti) {
      await prisma.userSession.updateMany({
        where: { userId, tokenJti: jti, isRevoked: false },
        data: { isRevoked: true },
      });
    } else {
      await prisma.userSession.updateMany({
        where: { userId, isRevoked: false },
        data: { isRevoked: true },
      });
    }

    await AuditService.log({
      userId,
      action: 'LOGOUT',
      entityType: 'user_sessions',
      entityId: jti || userId,
      ipAddress,
    });

    return { success: true, message: 'Logged out successfully' };
  }

  /**
   * Revoke a specific session or all other sessions in MySQL
   */
  static async revokeSession(userId: string, sessionId: string, currentJti?: string) {
    if (sessionId === 'others') {
      await prisma.userSession.updateMany({
        where: {
          userId,
          isRevoked: false,
          ...(currentJti ? { tokenJti: { not: currentJti } } : {}),
        },
        data: { isRevoked: true },
      });
      return { success: true, message: 'Other sessions revoked successfully' };
    }
    if (sessionId === 'all') {
      await prisma.userSession.updateMany({
        where: { userId, isRevoked: false },
        data: { isRevoked: true },
      });
      return { success: true, message: 'All sessions revoked successfully' };
    }

    const session = await prisma.userSession.findFirst({ where: { id: sessionId, userId } });
    if (!session) {
      const err: AppError = new Error('Session not found');
      err.statusCode = 404;
      throw err;
    }
    await prisma.userSession.update({ where: { id: session.id }, data: { isRevoked: true } });
    return { success: true, message: 'Session revoked successfully' };
  }

  /**
   * Deactivate current authenticated user account in MySQL
   */
  static async deactivateAccount(userId: string, ipAddress?: string) {
    await prisma.$transaction([
      prisma.user.update({ where: { id: userId }, data: { isActive: false } }),
      prisma.userSession.updateMany({ where: { userId, isRevoked: false }, data: { isRevoked: true } }),
    ]);

    await AuditService.log({
      userId,
      action: 'ACCOUNT_DEACTIVATED',
      entityType: 'users',
      entityId: userId,
      ipAddress,
    });

    return { success: true, message: 'Account deactivated successfully' };
  }

  /**
   * Get safe profile of currently authenticated user
   */
  static async getCurrentUser(userId: string): Promise<SafeUser> {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: {
        patient: true,
        doctor: true,
        nurse: true,
        pharmacist: {
          include: {
            pharmacy: true,
          },
        },
        caregiver: true,
        insuranceProvider: true,
        managedHospitals: {
          select: {
            id: true,
            code: true,
            name: true,
          },
        },
      },
    });

    if (!user) {
      const err: AppError = new Error('User not found');
      err.statusCode = 404;
      throw err;
    }

    const managedHospital = user.managedHospitals && user.managedHospitals.length > 0 ? user.managedHospitals[0] : null;
    const isHospitalAdmin = Boolean(user.role === Role.ADMIN && managedHospital);

    const profile =
      user.role === Role.DOCTOR ? user.doctor :
        user.role === Role.PATIENT ? user.patient :
          user.role === Role.NURSE ? user.nurse :
            user.role === Role.PHARMACIST ? user.pharmacist :
              user.role === Role.CAREGIVER ? user.caregiver :
                user.role === Role.INSURANCE_PROVIDER ? user.insuranceProvider :
                  (user.patient || user.doctor || user.nurse || user.pharmacist || user.caregiver || user.insuranceProvider || null);

    return {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      role: user.role,
      abhaId: user.abhaId,
      phoneNumber: user.phoneNumber,
      isActive: user.isActive,
      emailVerified: user.emailVerified,
      approvalStatus: user.approvalStatus,
      department: user.department,
      designation: user.designation,
      location: user.location,
      lastLoginAt: user.lastLoginAt,
      createdAt: user.createdAt,
      isOriginalSuperAdmin: user.isOriginalSuperAdmin,
      isViewOnly: user.isViewOnly,
      isHospitalAdmin,
      managedHospitalId: managedHospital?.id,
      managedHospitalName: managedHospital?.name,
      managedHospitalCode: managedHospital?.code,
      profile,
    };
  }
}
