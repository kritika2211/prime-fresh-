-- Keep the mill's intake decision independent of buyer approval and fulfillment.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '120s';
SELECT pg_catalog.pg_advisory_xact_lock(804200008);
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS intake_decision text;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS reviewed_at timestamptz;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS reviewed_by text;

-- Refuse incompatible columns left by a partial or unrelated migration.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM (VALUES
      ('intake_decision', 'text'::regtype),
      ('reviewed_at', 'timestamptz'::regtype),
      ('reviewed_by', 'text'::regtype)
    ) AS expected(name, data_type)
    JOIN pg_catalog.pg_attribute attribute
      ON attribute.attrelid = 'public.orders'::regclass
      AND attribute.attname = expected.name AND NOT attribute.attisdropped
    WHERE attribute.atttypid <> expected.data_type
  ) THEN
    RAISE EXCEPTION 'Incompatible order review columns. Inspect the production schema before migrating.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conrelid = 'public.orders'::regclass AND conname = 'orders_intake_decision_valid_v008'
  ) THEN
    ALTER TABLE public.orders ADD CONSTRAINT orders_intake_decision_valid_v008
      CHECK (intake_decision IN ('Accepted', 'Ignored')) NOT VALID;
  END IF;
END;
$$;
ALTER TABLE public.orders VALIDATE CONSTRAINT orders_intake_decision_valid_v008;

-- Serialize the initial FAQ import against concurrent FAQ writes.
LOCK TABLE public.faqs IN SHARE ROW EXCLUSIVE MODE;

-- Import the original storefront copy once, preserving edits and deletions on reruns.
WITH first_run AS (
  INSERT INTO public.business_settings (setting_key, value_json)
  VALUES ('storefront_faq_import_v1', 'true'::jsonb)
  ON CONFLICT (setting_key) DO NOTHING RETURNING 1
)
INSERT INTO public.faqs (question, answer, category, sort_order)
SELECT seed.question, seed.answer, 'Bulk Ordering', seed.position
FROM (VALUES
  ('Do I need to create an account to place a bulk order?', 'No. You can browse products, add items to your cart, and submit an order or bulk quotation request directly as a guest. After submission, you receive an order reference that you can track anytime on our Track Order page using mobile OTP verification.', 1),
  ('What is the minimum order quantity (MOQ)?', 'For edible oils (Yellow Mustard Oil, Black Mustard Oil, Groundnut Oil, and White Sesame Seed Oil), the minimum wholesale order quantity is 100 litres. Raw seeds and de-oiled cakes do not carry the 100-litre oil restriction.', 2),
  ('Are the listed product rates inclusive of GST, packaging, and transport?', 'All product rates listed on the website are ex-factory base rates from our Jaipur mill. Applicable GST, packaging charges, and transportation charges are calculated separately and confirmed in your formal quotation before order confirmation.', 3),
  ('How does quotation approval and order confirmation work?', 'Once you submit an order or bulk quote request, our mill team reviews your quantities, packaging, and delivery location and issues a formal quotation. Your order is confirmed only after you review and accept the latest quotation.', 4),
  ('What is the estimated delivery timeline?', 'Confirmed orders are targeted for delivery within 7 days, subject to stock availability, packaging readiness, delivery location, and transporter scheduling. Dispatch details including vehicle and LR number are shared once dispatched.', 5)
) AS seed(question, answer, position)
WHERE EXISTS (SELECT 1 FROM first_run)
  AND NOT EXISTS (SELECT 1 FROM public.faqs f WHERE f.question = seed.question);
-- One transaction updates the parent and all editable product details.
CREATE OR REPLACE FUNCTION public.save_catalog_product(payload jsonb, product_slug text)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  product_key uuid;
  array_name text;
BEGIN
  -- This is a complete editor save. Omitted arrays must never erase child rows.
  IF jsonb_typeof(payload) IS DISTINCT FROM 'object'
     OR NOT payload ?& ARRAY['name','categoryId','shortDescription','description',
       'mainImageUrl','moq','applications','datasheetUrl','isActive','isFeatured',
       'additionalImages','specifications','packagingVariants'] THEN
    RAISE EXCEPTION 'A complete product payload is required.' USING ERRCODE = '22023';
  END IF;
  IF NULLIF(btrim(payload->>'name'), '') IS NULL
     OR NULLIF(btrim(product_slug), '') IS NULL
     OR NULLIF(payload->>'categoryId', '') IS NULL
     OR jsonb_typeof(payload->'isActive') IS DISTINCT FROM 'boolean'
     OR jsonb_typeof(payload->'isFeatured') IS DISTINCT FROM 'boolean' THEN
    RAISE EXCEPTION 'Invalid product name, slug, category, or visibility.' USING ERRCODE = '22023';
  END IF;
  FOREACH array_name IN ARRAY ARRAY['applications','additionalImages','specifications','packagingVariants'] LOOP
    IF jsonb_typeof(payload->array_name) IS DISTINCT FROM 'array' THEN
      RAISE EXCEPTION '% must be an array.', array_name USING ERRCODE = '22023';
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(payload->'applications') AS element
             WHERE jsonb_typeof(element) IS DISTINCT FROM 'string') THEN
    RAISE EXCEPTION 'Applications must contain strings.' USING ERRCODE = '22023';
  END IF;
  FOREACH array_name IN ARRAY ARRAY['additionalImages','specifications','packagingVariants'] LOOP
    IF EXISTS (SELECT 1 FROM jsonb_array_elements(payload->array_name) AS element
               WHERE jsonb_typeof(element) IS DISTINCT FROM 'object') THEN
      RAISE EXCEPTION '% must contain objects.', array_name USING ERRCODE = '22023';
    END IF;
  END LOOP;
  product_key := COALESCE((payload->>'id')::uuid, gen_random_uuid());
  IF payload->>'id' IS NULL THEN
    INSERT INTO public.products(id, slug, name, category_id)
    VALUES (product_key, product_slug, btrim(payload->>'name'), (payload->>'categoryId')::uuid);
  END IF;
  UPDATE public.products SET slug=product_slug, name=btrim(payload->>'name'), category_id=(payload->>'categoryId')::uuid,
    short_description=payload->>'shortDescription', description=payload->>'description',
    main_image_url=payload->>'mainImageUrl', moq=payload->>'moq', applications=payload->'applications',
    datasheet_url=payload->>'datasheetUrl', is_active=(payload->>'isActive')::boolean,
    is_featured=(payload->>'isFeatured')::boolean, updated_at=now()
    WHERE id=product_key;
  IF NOT FOUND THEN RAISE EXCEPTION 'Product no longer exists.'; END IF;

  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(payload->'packagingVariants') AS item
    JOIN public.packaging_variants variant ON variant.id = (item->>'id')::uuid
    WHERE variant.product_id <> product_key
  ) THEN
    RAISE EXCEPTION 'Packaging variant belongs to another product.' USING ERRCODE = '22023';
  END IF;

  DELETE FROM public.product_images WHERE product_id=product_key;
  INSERT INTO public.product_images(product_id,image_url,alt_text,sort_order)
    SELECT product_key, btrim(item->>'imageUrl'), COALESCE(btrim(item->>'altText'), ''), position-1
    FROM jsonb_array_elements(payload->'additionalImages') WITH ORDINALITY AS t(item,position)
    WHERE btrim(item->>'imageUrl') <> '';
  DELETE FROM public.product_specifications WHERE product_id=product_key;
  INSERT INTO public.product_specifications(product_id,spec_key,spec_value,unit,sort_order)
    SELECT product_key,btrim(item->>'specKey'),btrim(item->>'specValue'),btrim(item->>'unit'),position-1
    FROM jsonb_array_elements(payload->'specifications') WITH ORDINALITY AS t(item,position)
    WHERE btrim(item->>'specKey') <> '' AND btrim(item->>'specValue') <> '';
  DELETE FROM public.packaging_variants WHERE product_id=product_key;
  INSERT INTO public.packaging_variants(id,product_id,name,pack_size,unit,material,notes,is_active)
    SELECT COALESCE((item->>'id')::uuid, gen_random_uuid()), product_key, btrim(item->>'name'),
      btrim(item->>'packSize'), btrim(item->>'unit'), btrim(item->>'material'), btrim(item->>'notes'),
      COALESCE((item->>'isActive')::boolean, true)
    FROM jsonb_array_elements(payload->'packagingVariants') AS item WHERE btrim(item->>'name') <> '';
  RETURN product_key;
END;
$$;
REVOKE ALL ON FUNCTION public.save_catalog_product(jsonb,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_catalog_product(jsonb,text) TO service_role;

-- Recheck visibility under a row lock when finalizing a website order.
CREATE OR REPLACE FUNCTION public.check_catalog_order_item() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.orders WHERE id=NEW.order_id AND source IN ('Guest Website Order','Website Bulk Order')) THEN
    PERFORM 1 FROM public.products WHERE id=NEW.product_id AND is_active AND archived_at IS NULL FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Product is no longer available.'; END IF;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.check_catalog_order_item() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.check_catalog_order_item() TO service_role;
DROP TRIGGER IF EXISTS check_catalog_order_item ON public.order_items;
CREATE TRIGGER check_catalog_order_item BEFORE INSERT ON public.order_items
  FOR EACH ROW EXECUTE FUNCTION public.check_catalog_order_item();
NOTIFY pgrst, 'reload schema';
COMMIT;
