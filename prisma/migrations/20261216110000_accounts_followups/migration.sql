-- Accountant role for accounts-only users.
-- This migration is separate so the new enum value is committed before use.
ALTER TYPE "RoleCode" ADD VALUE IF NOT EXISTS 'ACCOUNTANT';
