-- Keep recorded stock as total stock. Outstanding loans are reservations.
CREATE TRIGGER IF NOT EXISTS custody_items_guard
BEFORE UPDATE OF quantity, is_archived ON items
WHEN (NEW.quantity < OLD.quantity OR (NEW.is_archived <> 0 AND OLD.is_archived = 0))
 AND EXISTS (SELECT 1 FROM loans WHERE item_id = OLD.id AND returned_at IS NULL)
 AND (NEW.is_archived <> 0 OR NEW.quantity < (
   SELECT sum(quantity) FROM loans WHERE item_id = OLD.id AND returned_at IS NULL
 ))
BEGIN
  SELECT RAISE(ABORT, 'لا يمكن تخفيض الكمية دون عدد الوحدات المعارة أو أرشفة المادة قبل إرجاعها.');
END;

CREATE TRIGGER IF NOT EXISTS custody_loan_guard
BEFORE INSERT ON loans WHEN NEW.returned_at IS NULL AND (NEW.quantity > coalesce((
  SELECT i.quantity - coalesce((
    SELECT sum(l.quantity) FROM loans l WHERE l.item_id = i.id AND l.returned_at IS NULL
  ), 0) FROM items i WHERE i.id = NEW.item_id AND i.is_archived = 0 AND i.status = 'working'
), 0))
BEGIN
  SELECT RAISE(ABORT, 'الكمية المطلوبة أكبر من المتاح للإعارة.');
END;

-- Returned loans stay immutable through ordinary runtime mutations.
CREATE TRIGGER IF NOT EXISTS custody_loan_return_guard
BEFORE UPDATE ON loans
WHEN OLD.returned_at IS NOT NULL OR NEW.returned_at IS NULL OR NEW.return_condition IS NULL
 OR NEW.item_id IS NOT OLD.item_id OR NEW.quantity IS NOT OLD.quantity
 OR NEW.borrower_name IS NOT OLD.borrower_name OR NEW.destination IS NOT OLD.destination
 OR NEW.checked_out_at IS NOT OLD.checked_out_at OR NEW.expected_return IS NOT OLD.expected_return
 OR NEW.notes IS NOT OLD.notes OR NEW.id IS NOT OLD.id OR NEW.created_by IS NOT OLD.created_by
BEGIN
  SELECT RAISE(ABORT, 'يمكن تسجيل إرجاع العهدة مرة واحدة فقط.');
END;

CREATE INDEX IF NOT EXISTS idx_audit_recent ON audit_logs(julianday(created_at) DESC);

CREATE TRIGGER IF NOT EXISTS custody_audit_loan_create AFTER INSERT ON loans
BEGIN
  INSERT INTO audit_logs(id, user_id, entity_type, entity_id, action, diff_json)
  VALUES(lower(hex(randomblob(16))), inventory_actor(), 'loan', NEW.id, 'checkout',
    json_object('quantity',NEW.quantity));
END;

CREATE TRIGGER IF NOT EXISTS custody_audit_loan_return AFTER UPDATE ON loans
BEGIN
  INSERT INTO audit_logs(id, user_id, entity_type, entity_id, action, diff_json)
  VALUES(lower(hex(randomblob(16))), inventory_actor(), 'loan', NEW.id, 'return',
    json_object('quantity',NEW.quantity,'returnCondition',NEW.return_condition));
END;

CREATE TRIGGER IF NOT EXISTS custody_audit_item_create AFTER INSERT ON items
BEGIN
  INSERT INTO audit_logs(id, user_id, entity_type, entity_id, action, diff_json)
  VALUES(lower(hex(randomblob(16))), inventory_actor(), 'item', NEW.id, 'create',
    json_object('quantity',NEW.quantity,'status',NEW.status));
END;

CREATE TRIGGER IF NOT EXISTS custody_audit_item_edit AFTER UPDATE ON items
BEGIN
  INSERT INTO audit_logs(id, user_id, entity_type, entity_id, action, diff_json)
  VALUES(lower(hex(randomblob(16))), inventory_actor(), 'item', NEW.id,
    CASE WHEN NEW.is_archived <> 0 AND OLD.is_archived = 0 THEN 'archive' ELSE 'update' END,
    json_object('previousQuantity',OLD.quantity,'quantity',NEW.quantity,'previousStatus',OLD.status,'status',NEW.status));
END;

CREATE TRIGGER IF NOT EXISTS custody_audit_connector_create AFTER INSERT ON connectors WHEN NEW.is_custom = 1
BEGIN
  INSERT INTO audit_logs(id, user_id, entity_type, entity_id, action)
  VALUES(lower(hex(randomblob(16))), inventory_actor(), 'connector', NEW.id, 'create');
END;
