-- Add optional model minimum campaign rate for budget-aware matching.
-- Existing profiles remain valid; NULL means the model has not set a rate yet.
ALTER TABLE public.models
  ADD COLUMN IF NOT EXISTS rate_ngn BIGINT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'models_rate_ngn_positive'
      AND conrelid = 'public.models'::regclass
  ) THEN
    ALTER TABLE public.models
      ADD CONSTRAINT models_rate_ngn_positive
      CHECK (rate_ngn IS NULL OR rate_ngn > 0);
  END IF;
END $$;

COMMENT ON COLUMN public.models.rate_ngn IS
  'Optional minimum per-model campaign rate in NGN; NULL means not specified.';
