-- All inventory writes run through an application connection with arabic_normalize registered.
CREATE VIEW inventory_search_source AS
SELECT
  items.id AS item_id,
  arabic_normalize(items.inventory_code) AS inventory_code,
  arabic_normalize(items.name) AS normalized_name,
  arabic_normalize(concat_ws(' ', items.notes, items.description, items.brand, items.model,
    items.version_gen, items.serial_number, items.asset_number, items.form_factor,
    items.standard, items.max_spec, items.signal_note)) AS normalized_notes,
  arabic_normalize(coalesce((
    SELECT group_concat(concat_ws(' ', connectors.name_ar, connectors.name_en, connectors.aliases_text), ' ')
    FROM item_connectors
    JOIN connectors ON connectors.id = item_connectors.connector_id
    WHERE item_connectors.item_id = items.id
  ), '')) AS connector_keywords
FROM items
WHERE items.is_archived = 0;

DELETE FROM items_fts;
INSERT INTO items_fts SELECT * FROM inventory_search_source;

CREATE TRIGGER inventory_search_item_insert AFTER INSERT ON items BEGIN
  INSERT INTO items_fts SELECT * FROM inventory_search_source WHERE item_id = NEW.id;
END;

CREATE TRIGGER inventory_search_item_update
AFTER UPDATE OF id, inventory_code, name, notes, description, brand, model, version_gen,
  serial_number, asset_number, form_factor, standard, max_spec, signal_note, is_archived ON items
BEGIN
  DELETE FROM items_fts WHERE item_id IN (OLD.id, NEW.id);
  INSERT INTO items_fts SELECT * FROM inventory_search_source WHERE item_id = NEW.id;
END;

CREATE TRIGGER inventory_search_item_delete AFTER DELETE ON items BEGIN
  DELETE FROM items_fts WHERE item_id = OLD.id;
END;

CREATE TRIGGER inventory_search_end_insert AFTER INSERT ON item_connectors BEGIN
  DELETE FROM items_fts WHERE item_id = NEW.item_id;
  INSERT INTO items_fts SELECT * FROM inventory_search_source WHERE item_id = NEW.item_id;
END;

CREATE TRIGGER inventory_search_end_update AFTER UPDATE OF item_id, connector_id ON item_connectors
BEGIN
  DELETE FROM items_fts WHERE item_id IN (OLD.item_id, NEW.item_id);
  INSERT INTO items_fts SELECT * FROM inventory_search_source
  WHERE item_id IN (OLD.item_id, NEW.item_id);
END;

CREATE TRIGGER inventory_search_end_delete AFTER DELETE ON item_connectors BEGIN
  DELETE FROM items_fts WHERE item_id = OLD.item_id;
  INSERT INTO items_fts SELECT * FROM inventory_search_source WHERE item_id = OLD.item_id;
END;

CREATE TRIGGER inventory_search_connector_update
AFTER UPDATE OF name_ar, name_en, aliases_text ON connectors
BEGIN
  DELETE FROM items_fts WHERE item_id IN (
    SELECT item_id FROM item_connectors WHERE connector_id = NEW.id
  );
  INSERT INTO items_fts SELECT * FROM inventory_search_source WHERE item_id IN (
    SELECT item_id FROM item_connectors WHERE connector_id = NEW.id
  );
END;
