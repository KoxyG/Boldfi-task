-- Integrity guards (design §7, §14.3). Hand-written: Prisma does not model CHECKs or triggers.

-- ── Value checks ─────────────────────────────────────────────────────────────
ALTER TABLE receivable
  ADD CONSTRAINT receivable_amount_positive   CHECK (amount > 0),
  ADD CONSTRAINT receivable_due_after_issue   CHECK (due_date >= issue_date),
  ADD CONSTRAINT receivable_currency_format   CHECK (currency ~ '^[A-Z]{3}$');

ALTER TABLE financing
  ADD CONSTRAINT financing_advance_positive   CHECK (advance_amount > 0),
  ADD CONSTRAINT financing_fee_rate_range     CHECK (fee_rate >= 0 AND fee_rate <= 1);

ALTER TABLE settlement
  ADD CONSTRAINT settlement_amount_positive   CHECK (amount_paid > 0);

ALTER TABLE originator        ADD CONSTRAINT originator_country_format        CHECK (country ~ '^[A-Z]{2}$');
ALTER TABLE debtor            ADD CONSTRAINT debtor_country_format            CHECK (country ~ '^[A-Z]{2}$');
ALTER TABLE financing_partner ADD CONSTRAINT financing_partner_country_format CHECK (country ~ '^[A-Z]{2}$');

-- A user is linked to exactly the organisation its role needs; ADMIN to none.
ALTER TABLE app_user
  ADD CONSTRAINT app_user_email_lowercase CHECK (email = lower(email)),
  ADD CONSTRAINT app_user_role_link CHECK (
       (role = 'ADMIN'             AND originator_id IS NULL     AND debtor_id IS NULL     AND financing_partner_id IS NULL)
    OR (role = 'ORIGINATOR'        AND originator_id IS NOT NULL AND debtor_id IS NULL     AND financing_partner_id IS NULL)
    OR (role = 'DEBTOR'            AND originator_id IS NULL     AND debtor_id IS NOT NULL AND financing_partner_id IS NULL)
    OR (role = 'FINANCING_PARTNER' AND originator_id IS NULL     AND debtor_id IS NULL     AND financing_partner_id IS NOT NULL)
  );

-- ── Immutability triggers ────────────────────────────────────────────────────
CREATE FUNCTION raise_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% on % is not allowed', TG_OP, TG_TABLE_NAME;
END;
$$;

-- Append-only logs: no UPDATE or DELETE of any row.
CREATE TRIGGER audit_log_append_only      BEFORE UPDATE OR DELETE ON audit_log      FOR EACH ROW EXECUTE FUNCTION raise_immutable();
CREATE TRIGGER security_event_append_only BEFORE UPDATE OR DELETE ON security_event FOR EACH ROW EXECUTE FUNCTION raise_immutable();

-- Financial records are never hard-deleted.
CREATE TRIGGER receivable_no_delete BEFORE DELETE ON receivable FOR EACH ROW EXECUTE FUNCTION raise_immutable();
CREATE TRIGGER financing_no_delete  BEFORE DELETE ON financing  FOR EACH ROW EXECUTE FUNCTION raise_immutable();
CREATE TRIGGER settlement_no_delete BEFORE DELETE ON settlement FOR EACH ROW EXECUTE FUNCTION raise_immutable();

-- Row-level DELETE triggers do not fire on TRUNCATE, so block it per statement.
CREATE TRIGGER audit_log_no_truncate      BEFORE TRUNCATE ON audit_log      FOR EACH STATEMENT EXECUTE FUNCTION raise_immutable();
CREATE TRIGGER security_event_no_truncate BEFORE TRUNCATE ON security_event FOR EACH STATEMENT EXECUTE FUNCTION raise_immutable();
CREATE TRIGGER receivable_no_truncate     BEFORE TRUNCATE ON receivable     FOR EACH STATEMENT EXECUTE FUNCTION raise_immutable();
CREATE TRIGGER financing_no_truncate      BEFORE TRUNCATE ON financing      FOR EACH STATEMENT EXECUTE FUNCTION raise_immutable();
CREATE TRIGGER settlement_no_truncate     BEFORE TRUNCATE ON settlement     FOR EACH STATEMENT EXECUTE FUNCTION raise_immutable();
