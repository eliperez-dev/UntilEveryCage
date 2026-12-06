import { createReviewedContributionsRepository, type ContributionPage } from '../api/ReviewedContributionsRepository';

export type InitialFacilityContributions = { page: ContributionPage } | { error: true };

export async function loadInitialFacilityContributions(facilityId: string, releaseId: string, signal: AbortSignal): Promise<InitialFacilityContributions> {
  if (signal.aborted) return { error: true };
  const controller = new AbortController();
  const cancel = () => controller.abort();
  signal.addEventListener('abort', cancel, { once: true });
  const timeout = setTimeout(cancel, 5_000);
  try {
    const page = await createReviewedContributionsRepository().list({ facilityId, releaseId, signal: controller.signal });
    return { page };
  } catch {
    return { error: true };
  } finally {
    clearTimeout(timeout);
    signal.removeEventListener('abort', cancel);
  }
}
