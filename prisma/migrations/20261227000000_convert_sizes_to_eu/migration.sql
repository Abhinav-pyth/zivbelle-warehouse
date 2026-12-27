-- Convert UK shoe size labels to EU sizes (EU = UK + 33).
-- Existing rows are updated in place. Nothing is deleted. If an EU label already
-- exists for the same size, the old row is left unchanged.
DO $$
DECLARE
    size_row RECORD;
    uk_size INTEGER;
    eu_size INTEGER;
BEGIN
    FOR size_row IN
        SELECT id, label FROM "Size" WHERE label ~* '^UK\s*[0-9]+$'
    LOOP
        uk_size := substring(size_row.label from '[0-9]+')::INTEGER;
        eu_size := uk_size + 33;
        IF NOT EXISTS (SELECT 1 FROM "Size" WHERE label = eu_size::TEXT) THEN
            UPDATE "Size"
            SET label = eu_size::TEXT, "sortOrder" = eu_size * 10
            WHERE id = size_row.id;
        END IF;
    END LOOP;
END $$;
