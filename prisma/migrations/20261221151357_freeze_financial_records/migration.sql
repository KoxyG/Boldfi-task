-- Freeze financial records and evidence (design §7). Hand-written; extends integrity_guards.

-- Evidence and financial records are insert-only: no UPDATE, DELETE or TRUNCATE.
-- (financing and settlement already block DELETE and TRUNCATE in integrity_guards.)
CREATE TRIGGER financing_no_update          BEFORE UPDATE ON financing                    FOR EACH ROW EXECUTE FUNCTION raise_immutable();
CREATE TRIGGER settlement_no_update         BEFORE UPDATE ON settlement                   FOR EACH ROW EXECUTE FUNCTION raise_immutable();
CREATE TRIGGER verification_immutable       BEFORE UPDATE OR DELETE ON verification       FOR EACH ROW EXECUTE FUNCTION raise_immutable();
CREATE TRIGGER document_reference_immutable BEFORE UPDATE OR DELETE ON document_reference FOR EACH ROW EXECUTE FUNCTION raise_immutable();
CREATE TRIGGER recovery_action_immutable    BEFORE UPDATE OR DELETE ON recovery_action    FOR EACH ROW EXECUTE FUNCTION raise_immutable();
CREATE TRIGGER verification_no_truncate       BEFORE TRUNCATE ON verification       FOR EACH STATEMENT EXECUTE FUNCTION raise_immutable();
CREATE TRIGGER document_reference_no_truncate BEFORE TRUNCATE ON document_reference FOR EACH STATEMENT EXECUTE FUNCTION raise_immutable();
CREATE TRIGGER recovery_action_no_truncate    BEFORE TRUNCATE ON recovery_action    FOR EACH STATEMENT EXECUTE FUNCTION raise_immutable();

-- Once a receivable leaves DRAFT, its invoice terms are frozen. Status and the duplicate
-- flag may still change through the state machine.
CREATE FUNCTION freeze_receivable_terms() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status <> 'DRAFT' AND (
       NEW.originator_id, NEW.debtor_id, NEW.invoice_number, NEW.invoice_number_normalized,
       NEW.amount, NEW.currency, NEW.issue_date, NEW.due_date
     ) IS DISTINCT FROM (
       OLD.originator_id, OLD.debtor_id, OLD.invoice_number, OLD.invoice_number_normalized,
       OLD.amount, OLD.currency, OLD.issue_date, OLD.due_date
     ) THEN
    RAISE EXCEPTION 'UPDATE of invoice terms on receivable is not allowed after DRAFT (status %)', OLD.status;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER receivable_freeze_terms BEFORE UPDATE ON receivable FOR EACH ROW EXECUTE FUNCTION freeze_receivable_terms();

ALTER TABLE receivable ADD CONSTRAINT receivable_not_duplicate_of_self CHECK (duplicate_of_id IS NULL OR duplicate_of_id <> id);
ALTER TABLE document_reference ADD CONSTRAINT document_reference_sha256_hex CHECK (sha256 ~ '^[0-9a-f]{64}$');
