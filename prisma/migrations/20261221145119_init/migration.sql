-- CreateEnum
CREATE TYPE "role" AS ENUM ('ORIGINATOR', 'DEBTOR', 'FINANCING_PARTNER', 'ADMIN');

-- CreateEnum
CREATE TYPE "receivable_status" AS ENUM ('DRAFT', 'SUBMITTED', 'UNDER_VERIFICATION', 'VERIFICATION_COMPLETED', 'APPROVED', 'REJECTED', 'FINANCED', 'SETTLED', 'OVERDUE', 'UNDER_RECOVERY');

-- CreateEnum
CREATE TYPE "verification_outcome" AS ENUM ('PASSED', 'FAILED');

-- CreateEnum
CREATE TYPE "document_type" AS ENUM ('INVOICE', 'PURCHASE_ORDER', 'DELIVERY_NOTE', 'OTHER');

-- CreateEnum
CREATE TYPE "security_event_type" AS ENUM ('LOGIN_FAILED', 'TOKEN_INVALID', 'ACCESS_DENIED', 'ROLE_DENIED');

-- CreateEnum
CREATE TYPE "audit_action" AS ENUM ('CREATED', 'UPDATED', 'STATUS_CHANGED', 'VERIFICATION_ADDED', 'DOCUMENT_ADDED', 'FINANCING_RECORDED', 'SETTLEMENT_RECORDED', 'RECOVERY_RECORDED', 'DUPLICATE_REJECTED', 'DUPLICATE_FLAGGED', 'DUPLICATE_ACKNOWLEDGED', 'DUPLICATE_CLEARED');

-- CreateTable
CREATE TABLE "originator" (
    "id" UUID NOT NULL,
    "company_name" TEXT NOT NULL,
    "registration_number" TEXT NOT NULL,
    "country" CHAR(2) NOT NULL,
    "contact_name" TEXT NOT NULL,
    "contact_email" TEXT NOT NULL,
    "contact_phone" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "originator_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "debtor" (
    "id" UUID NOT NULL,
    "company_name" TEXT NOT NULL,
    "registration_number" TEXT NOT NULL,
    "country" CHAR(2) NOT NULL,
    "contact_name" TEXT NOT NULL,
    "contact_email" TEXT NOT NULL,
    "contact_phone" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "debtor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "financing_partner" (
    "id" UUID NOT NULL,
    "company_name" TEXT NOT NULL,
    "registration_number" TEXT NOT NULL,
    "country" CHAR(2) NOT NULL,
    "contact_name" TEXT NOT NULL,
    "contact_email" TEXT NOT NULL,
    "contact_phone" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "financing_partner_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app_user" (
    "id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "password_hash" TEXT NOT NULL,
    "role" "role" NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "originator_id" UUID,
    "debtor_id" UUID,
    "financing_partner_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "app_user_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "receivable" (
    "id" UUID NOT NULL,
    "originator_id" UUID NOT NULL,
    "debtor_id" UUID NOT NULL,
    "invoice_number" TEXT NOT NULL,
    "invoice_number_normalized" TEXT NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "issue_date" DATE NOT NULL,
    "due_date" DATE NOT NULL,
    "status" "receivable_status" NOT NULL DEFAULT 'DRAFT',
    "possible_duplicate" BOOLEAN NOT NULL DEFAULT false,
    "duplicate_of_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "receivable_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "document_reference" (
    "id" UUID NOT NULL,
    "receivable_id" UUID NOT NULL,
    "type" "document_type" NOT NULL,
    "uri" TEXT NOT NULL,
    "sha256" CHAR(64) NOT NULL,
    "uploaded_by_id" UUID NOT NULL,
    "uploaded_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "document_reference_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "verification" (
    "id" UUID NOT NULL,
    "receivable_id" UUID NOT NULL,
    "outcome" "verification_outcome" NOT NULL,
    "findings" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'MANUAL',
    "verified_by_id" UUID NOT NULL,
    "verified_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "verification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "financing" (
    "id" UUID NOT NULL,
    "receivable_id" UUID NOT NULL,
    "financing_partner_id" UUID NOT NULL,
    "advance_amount" DECIMAL(18,2) NOT NULL,
    "fee_rate" DECIMAL(5,4) NOT NULL,
    "reference" TEXT NOT NULL,
    "financed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "recorded_by_id" UUID NOT NULL,

    CONSTRAINT "financing_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "settlement" (
    "id" UUID NOT NULL,
    "receivable_id" UUID NOT NULL,
    "amount_paid" DECIMAL(18,2) NOT NULL,
    "paid_at" TIMESTAMPTZ(6) NOT NULL,
    "payer_reference" TEXT NOT NULL,
    "recorded_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "settlement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "recovery_action" (
    "id" UUID NOT NULL,
    "receivable_id" UUID NOT NULL,
    "action" TEXT NOT NULL,
    "notes" TEXT NOT NULL,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "recovery_action_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_log" (
    "id" UUID NOT NULL,
    "entity" TEXT NOT NULL,
    "entity_id" UUID NOT NULL,
    "action" "audit_action" NOT NULL,
    "changes" JSONB NOT NULL DEFAULT '{}',
    "actor_id" UUID,
    "actor_role" "role",
    "reason" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_log_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "security_event" (
    "id" UUID NOT NULL,
    "type" "security_event_type" NOT NULL,
    "user_id" UUID,
    "email" TEXT,
    "method" TEXT NOT NULL,
    "path" TEXT NOT NULL,
    "ip" TEXT,
    "details" JSONB,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "security_event_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "originator_registration_key" ON "originator"("registration_number", "country");

-- CreateIndex
CREATE UNIQUE INDEX "debtor_registration_key" ON "debtor"("registration_number", "country");

-- CreateIndex
CREATE UNIQUE INDEX "financing_partner_registration_key" ON "financing_partner"("registration_number", "country");

-- CreateIndex
CREATE UNIQUE INDEX "app_user_email_key" ON "app_user"("email");

-- CreateIndex
CREATE INDEX "receivable_originator_id_status_idx" ON "receivable"("originator_id", "status");

-- CreateIndex
CREATE INDEX "receivable_debtor_id_status_idx" ON "receivable"("debtor_id", "status");

-- CreateIndex
CREATE INDEX "receivable_status_idx" ON "receivable"("status");

-- CreateIndex
CREATE INDEX "receivable_debtor_id_amount_issue_date_idx" ON "receivable"("debtor_id", "amount", "issue_date");

-- CreateIndex
CREATE UNIQUE INDEX "receivable_dup_key" ON "receivable"("originator_id", "debtor_id", "invoice_number_normalized");

-- CreateIndex
CREATE INDEX "document_reference_receivable_id_idx" ON "document_reference"("receivable_id");

-- CreateIndex
CREATE INDEX "verification_receivable_id_verified_at_idx" ON "verification"("receivable_id", "verified_at");

-- CreateIndex
CREATE UNIQUE INDEX "financing_receivable_id_key" ON "financing"("receivable_id");

-- CreateIndex
CREATE INDEX "financing_financing_partner_id_idx" ON "financing"("financing_partner_id");

-- CreateIndex
CREATE UNIQUE INDEX "settlement_receivable_id_key" ON "settlement"("receivable_id");

-- CreateIndex
CREATE INDEX "recovery_action_receivable_id_idx" ON "recovery_action"("receivable_id");

-- CreateIndex
CREATE INDEX "audit_log_entity_entity_id_created_at_idx" ON "audit_log"("entity", "entity_id", "created_at");

-- CreateIndex
CREATE INDEX "audit_log_actor_id_created_at_idx" ON "audit_log"("actor_id", "created_at");

-- CreateIndex
CREATE INDEX "audit_log_created_at_idx" ON "audit_log"("created_at");

-- CreateIndex
CREATE INDEX "security_event_type_created_at_idx" ON "security_event"("type", "created_at");

-- CreateIndex
CREATE INDEX "security_event_created_at_idx" ON "security_event"("created_at");

-- AddForeignKey
ALTER TABLE "app_user" ADD CONSTRAINT "app_user_originator_id_fkey" FOREIGN KEY ("originator_id") REFERENCES "originator"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app_user" ADD CONSTRAINT "app_user_debtor_id_fkey" FOREIGN KEY ("debtor_id") REFERENCES "debtor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app_user" ADD CONSTRAINT "app_user_financing_partner_id_fkey" FOREIGN KEY ("financing_partner_id") REFERENCES "financing_partner"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "receivable" ADD CONSTRAINT "receivable_originator_id_fkey" FOREIGN KEY ("originator_id") REFERENCES "originator"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "receivable" ADD CONSTRAINT "receivable_debtor_id_fkey" FOREIGN KEY ("debtor_id") REFERENCES "debtor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "receivable" ADD CONSTRAINT "receivable_duplicate_of_id_fkey" FOREIGN KEY ("duplicate_of_id") REFERENCES "receivable"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_reference" ADD CONSTRAINT "document_reference_receivable_id_fkey" FOREIGN KEY ("receivable_id") REFERENCES "receivable"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_reference" ADD CONSTRAINT "document_reference_uploaded_by_id_fkey" FOREIGN KEY ("uploaded_by_id") REFERENCES "app_user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "verification" ADD CONSTRAINT "verification_receivable_id_fkey" FOREIGN KEY ("receivable_id") REFERENCES "receivable"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "verification" ADD CONSTRAINT "verification_verified_by_id_fkey" FOREIGN KEY ("verified_by_id") REFERENCES "app_user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "financing" ADD CONSTRAINT "financing_receivable_id_fkey" FOREIGN KEY ("receivable_id") REFERENCES "receivable"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "financing" ADD CONSTRAINT "financing_financing_partner_id_fkey" FOREIGN KEY ("financing_partner_id") REFERENCES "financing_partner"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "financing" ADD CONSTRAINT "financing_recorded_by_id_fkey" FOREIGN KEY ("recorded_by_id") REFERENCES "app_user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "settlement" ADD CONSTRAINT "settlement_receivable_id_fkey" FOREIGN KEY ("receivable_id") REFERENCES "receivable"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "settlement" ADD CONSTRAINT "settlement_recorded_by_id_fkey" FOREIGN KEY ("recorded_by_id") REFERENCES "app_user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recovery_action" ADD CONSTRAINT "recovery_action_receivable_id_fkey" FOREIGN KEY ("receivable_id") REFERENCES "receivable"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recovery_action" ADD CONSTRAINT "recovery_action_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "app_user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
