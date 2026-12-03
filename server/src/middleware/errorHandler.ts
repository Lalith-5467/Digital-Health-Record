import { Request, Response, NextFunction } from 'express';

export class AppError extends Error {
  statusCode?: number;
  constructor(message: string, statusCode = 500) {
    super(message);
    this.statusCode = statusCode;
    Object.setPrototypeOf(this, AppError.prototype);
  }
}

export const errorHandler = (
  err: any,
  _req: Request,
  res: Response,
  _next: NextFunction
): void => {
  let statusCode = err.statusCode || 500;
  let message = err.message || 'Internal Server Error';

  // Handle Prisma Known Request Errors accurately by error code
  const isPrismaKnownError =
    err?.name === 'PrismaClientKnownRequestError' ||
    (typeof err?.code === 'string' && /^P\d{4}$/.test(err.code));

  if (isPrismaKnownError) {
    if (err.code === 'P2002') {
      statusCode = 409;
      const rawTarget = err.meta?.target ?? err.meta?.constraint ?? '';
      const targetStr = Array.isArray(rawTarget) ? rawTarget.join(' ') : String(rawTarget || '');
      const modelName = typeof err.meta?.modelName === 'string' ? err.meta.modelName : '';
      const constraintFromMsg =
        !targetStr && typeof err.message === 'string'
          ? err.message.match(/Unique constraint failed on the (?:constraint|fields?):\s*(.+)/i)?.[1] || ''
          : '';
      const fieldSource = targetStr || constraintFromMsg;
      const hint = `${modelName} ${fieldSource}`.toLowerCase();

      if (hint.includes('email')) {
        message = 'An account with this email address already exists.';
      } else if (hint.includes('abhaid') || hint.includes('abha_id')) {
        message = 'This ABHA ID is already linked to another account. Please use a different ABHA ID or leave it empty.';
      } else if (hint.includes('licensenumber') || hint.includes('license_number')) {
        if (hint.includes('pharmacies') || modelName.toLowerCase() === 'pharmacy') {
          message = 'This Drug License (DL Form 20/21) number is already linked to another pharmacy.';
        } else if (hint.includes('pharmacists') || modelName.toLowerCase() === 'pharmacist') {
          message = 'This Pharmacist Personal License ID is already registered to another pharmacist account.';
        } else {
          message = 'This professional license or registration number is already linked to another account.';
        }
      } else if (hint.includes('pharmacyid') || hint.includes('pharmacy_id')) {
        message = 'This Pharmacy Hub ID is already registered to another dispensary.';
      } else if (hint.includes('phonenumber') || hint.includes('phone_number')) {
        message = 'This phone number is already linked to another account.';
      } else if (fieldSource.trim()) {
        message = `A record with this unique value (${fieldSource.trim().replace(/[`()]/g, '')}) already exists. Please review your input.`;
      } else {
        message = 'A record with these unique details already exists. Please review your input.';
      }
    } else if (err.code === 'P2025') {
      statusCode = 404;
      message = 'The requested record could not be found.';
    } else if (err.code === 'P2003') {
      statusCode = 400;
      message = 'A referenced record does not exist or cannot be linked.';
    } else if (err.code === 'P2000') {
      statusCode = 400;
      message = 'One of the entered values exceeds the maximum allowed length.';
    } else if (err.code === 'P2022') {
      statusCode = 500;
      const missingColumn = typeof err.meta?.column === 'string' ? err.meta.column.replace(/`/g, '') : '';
      message = missingColumn
        ? `Database schema out of sync (P2022): missing column "${missingColumn}". Run Prisma schema push/migration.`
        : 'Database schema out of sync (P2022): a required column is missing in MySQL.';
    } else {
      statusCode = 500;
      message = err.code
        ? `Database request error (${err.code}). Please try again.`
        : 'Database request error. Please try again.';
    }
  }

  if (isPrismaKnownError) {
    console.error(
      `[Prisma Error] code=${err.code || 'unknown'} status=${statusCode} meta=${JSON.stringify(err.meta || {})} - ${err.message}`
    );
  } else {
    console.error(`[Error] ${statusCode} - ${message}`);
  }

  res.status(statusCode).json({
    success: false,
    message,
    ...(process.env.NODE_ENV === 'development' && statusCode === 500 ? { stack: err.stack } : {}),
  });
};
