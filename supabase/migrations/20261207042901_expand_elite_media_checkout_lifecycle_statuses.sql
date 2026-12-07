-- Keep the checkout state constraint aligned with the refundable
-- authorization, refund-confirmation, seven-day trial, and renewal lifecycle.
ALTER TABLE public.elite_media_checkouts
  DROP CONSTRAINT IF EXISTS elite_media_checkouts_status_check;

ALTER TABLE public.elite_media_checkouts
  ADD CONSTRAINT elite_media_checkouts_status_check
  CHECK (status = ANY (ARRAY[
    'pending',
    'paid',
    'active',
    'past_due',
    'cancelled',
    'failed',
    'authorization_pending',
    'authorization_failed',
    'refund_pending',
    'refund_processed',
    'authorization_refund_failed',
    'trialing',
    'non_renewing'
  ]::text[]));
