-- CreateEnum
CREATE TYPE "QrApprovalStatus" AS ENUM ('DRAFT', 'PENDING', 'APPROVED', 'REJECTED');

-- AlterTable
ALTER TABLE "QrCode" ADD COLUMN "approvalStatus" "QrApprovalStatus" NOT NULL DEFAULT 'APPROVED';
