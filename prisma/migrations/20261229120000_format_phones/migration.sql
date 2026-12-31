-- Rewrites valid phone numbers as "+16145551234". The pattern is the one in lib/phone.ts.
-- Anything else is left alone, and the app asks a manager to fix it.
UPDATE "Tenant" SET "phone" = '+1' || right(regexp_replace("phone", '\D', '', 'g'), 10)
WHERE "phone" ~ '^\s*(?:\+?1[\s.\-]*)?(?:\([2-9]\d{2}\)|[2-9]\d{2})[\s.\-]*[2-9]\d{2}[\s.\-]*\d{4}\s*$';

UPDATE "Contractor" SET "phone" = '+1' || right(regexp_replace("phone", '\D', '', 'g'), 10)
WHERE "phone" ~ '^\s*(?:\+?1[\s.\-]*)?(?:\([2-9]\d{2}\)|[2-9]\d{2})[\s.\-]*[2-9]\d{2}[\s.\-]*\d{4}\s*$';
