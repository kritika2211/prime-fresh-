-- Prime Fresh Oil Mills — Seed 002: Actual Vendor Products, Ex-Factory Base Rates & Packaging Templates
-- Non-destructive & idempotent. Does NOT invent GST rates, packaging prices, or transportation rates.
--
-- Confirmed Vendor Ex-Factory Base Rates (editable in Admin -> Pricing & Delivery):
--   EDIBLE OILS — per litre (MOQ: 100 litres):
--     1. Yellow Mustard Oil      — ₹240 / litre
--     2. Black Mustard Oil       — ₹210 / litre
--     3. Groundnut Oil           — ₹230 / litre
--     4. White Sesame Seed Oil   — ₹355 / litre
--   RAW SEEDS — per kg (no 100L MOQ; configurable separately):
--     1. Yellow Mustard Seeds    — ₹107 / kg
--     2. Black Mustard Seeds     — ₹96 / kg
--     3. Groundnut Seeds         — ₹115 / kg
--     4. White Sesame Seeds      — ₹170 / kg
--     5. Black Sesame Seeds      — ₹160 / kg
--   DE-OILED CAKES — per kg:
--     1. Yellow Mustard Cake     — ₹55 / kg
--     2. Black Mustard Cake      — ₹55 / kg
--   (GST, packaging and transportation charges are additional on all products.)

-- 1. Align existing Sesame Oil / Sesame Seeds labels without breaking product UUIDs or foreign keys
UPDATE public.products
SET name = 'White Sesame Seed Oil',
    moq = '100 litres',
    main_image_url = COALESCE(NULLIF(main_image_url, ''), '/images/white-sesame-seed-oil.jpg'),
    updated_at = now()
WHERE slug = 'sesame-oil';

UPDATE public.products
SET name = 'White Sesame Seeds', updated_at = now()
WHERE slug = 'sesame-seeds' AND name = 'Sesame Seeds';

UPDATE public.products
SET moq = COALESCE(NULLIF(moq, ''), '100 litres'),
    main_image_url = COALESCE(NULLIF(main_image_url, ''), '/images/yellow-mustard-oil.jpg'),
    updated_at = now()
WHERE slug = 'yellow-mustard-oil';

UPDATE public.products
SET main_image_url = COALESCE(NULLIF(main_image_url, ''), '/images/black-mustard-oil.jpg'),
    updated_at = now()
WHERE slug = 'black-mustard-oil';

UPDATE public.products
SET main_image_url = COALESCE(NULLIF(main_image_url, ''), '/images/groundnut-oil.jpg'),
    updated_at = now()
WHERE slug = 'groundnut-oil';

-- 2. Add missing Edible Oil products from vendor rate sheet
INSERT INTO public.products (
  slug, name, category_id, short_description, description, main_image_url, moq, is_active, is_featured
)
SELECT
  'black-mustard-oil',
  'Black Mustard Oil',
  c.id,
  'Cold-pressed & expeller black mustard oil for wholesale buyers.',
  'Cold-pressed & expeller black mustard oil supplied ex-factory for edible-oil brands, distributors and commercial kitchens.',
  '/images/black-mustard-oil.jpg',
  '100 litres',
  TRUE,
  FALSE
FROM public.product_categories c
WHERE c.slug = 'edible-oils'
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.products (
  slug, name, category_id, short_description, description, main_image_url, moq, is_active, is_featured
)
SELECT
  'groundnut-oil',
  'Groundnut Oil',
  c.id,
  'Pure groundnut oil for food brands and bulk distributors.',
  'Pure groundnut oil supplied ex-factory for food processors, FMCG brands and wholesale distributors.',
  '/images/groundnut-oil.jpg',
  '100 litres',
  TRUE,
  FALSE
FROM public.product_categories c
WHERE c.slug = 'edible-oils'
ON CONFLICT (slug) DO NOTHING;

-- 3. Seed configurable packaging templates (prices intentionally NOT invented — editable in Admin)
INSERT INTO public.packaging_variants (product_id, name, pack_size, unit, material, notes, is_active)
SELECT p.id, v.name, v.pack_size, v.unit, v.material, '', TRUE
FROM public.products p
JOIN public.product_categories c ON c.id = p.category_id AND c.slug = 'edible-oils'
CROSS JOIN (
  VALUES
    ('1 Litre Bottle', '1', 'litres', 'PET / HDPE Bottle'),
    ('5 Litre Jar', '5', 'litres', 'HDPE Jar'),
    ('15 Litre Tin', '15', 'litres', 'Sealed Tin'),
    ('Bulk Container (200 L Drum)', '200', 'litres', 'HDPE / Steel Drum')
) AS v(name, pack_size, unit, material)
WHERE NOT EXISTS (
  SELECT 1 FROM public.packaging_variants pv
  WHERE pv.product_id = p.id AND pv.name = v.name
);

INSERT INTO public.packaging_variants (product_id, name, pack_size, unit, material, notes, is_active)
SELECT p.id, v.name, v.pack_size, v.unit, v.material, '', TRUE
FROM public.products p
JOIN public.product_categories c ON c.id = p.category_id AND c.slug = 'edible-seeds'
CROSS JOIN (
  VALUES
    ('25 kg Bag', '25', 'kg', 'PP Woven Bag'),
    ('50 kg Bag', '50', 'kg', 'PP / Jute Bulk Bag')
) AS v(name, pack_size, unit, material)
WHERE NOT EXISTS (
  SELECT 1 FROM public.packaging_variants pv
  WHERE pv.product_id = p.id AND pv.name = v.name
);
