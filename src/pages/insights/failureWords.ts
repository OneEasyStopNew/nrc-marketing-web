/**
 * Plain words for the codes image and video jobs fail with (API GET /dashboards, top_failure_codes),
 * so "Why jobs failed" reads "The provider gave no price for it" and not ESTIMATE_NOT_PRICED.
 * Codes from the API's providers and job worker; a code not listed yet is turned into words
 * ("SOME_NEW_CODE" → "Some new code") rather than shown raw.
 */
export const FAILURE_WORD: Record<string, string> = {
  ESTIMATE_NOT_PRICED: 'The provider gave no price for it',
  ESTIMATE_RATE_CHANGED: 'The provider changed its price',
  COST_ABOVE_LIMIT: 'It would cost more than the limit',
  INSUFFICIENT_BALANCE: 'Not enough credit with the provider',
  PROVIDER_ERROR: 'The provider returned an error',
  PROVIDER_FAILED: 'The provider could not make it',
  PROVIDER_REJECTED: 'The provider refused the brief',
  PROVIDER_PROCESSING_FAILED: 'The provider failed while making it',
  PROVIDER_CANCELED: 'The provider cancelled it',
  PROVIDER_DAILY_LIMIT: 'The provider\'s daily limit was reached',
  PROVIDER_RETRIES_EXHAUSTED: 'Still failing after several tries',
  PROVIDER_OUTCOME_UNKNOWN: 'The provider did not say what happened',
  PROVIDER_IDEMPOTENCY_CONFLICT: 'Sent twice with different details',
  PROVIDER_NOT_CONFIGURED: 'The provider is not set up',
  PROVIDER_UPLOAD_INCOMPLETE: 'The file did not finish uploading',
  PROCESSING_TIMEOUT: 'It took too long',
  DEADLINE_EXCEEDED: 'It took too long',
  SUBMIT_INTERRUPTED: 'Sending was interrupted',
  STORAGE_UNAVAILABLE: 'The file store was not reachable',
  STORAGE_NOT_CONFIGURED: 'The file store is not set up',
  OUTPUT_UNAVAILABLE: 'The finished file could not be fetched',
  PROMPT_TEMPLATE_UNAVAILABLE: 'The brief template was missing',
  MODEL_CHANGED: 'The model changed after it was chosen',
  STUDY_CLOSED: 'The study closed',
  LANGUAGE_NOT_ALLOWED: 'Language not allowed',
  FORMAT_NOT_ALLOWED: 'Format not allowed',
  JOB_CONTENT_MISSING: 'The job had nothing to make',
  CANCELLED: 'Cancelled',
  UNKNOWN: 'Not known',
};

export function failureWord(code: string | null | undefined): string {
  if (!code) return 'No reason given';
  const known = FAILURE_WORD[code];
  if (known) return known;
  const words = code.toLowerCase().replace(/_/g, ' ').trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : code;
}
