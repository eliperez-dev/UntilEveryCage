import { describe, expect, it } from 'vitest';
import { buildIntakePayload, createIntakeDrafts, emptyIntakeDraft, readTrackingLink, trackingHref, validateIntakeDraft } from '../../src/app/contributions/contributionForm';
const id = '18c6ef3a-28cd-4c8e-a9bb-3951f45f210d', second = '27d7ef4b-39de-4d9f-bacc-4062f560321e';
describe('contribution intake model', () => {
  it('follows a public post only with email, enabled delivery, and the separate checked choice', () => {
    const draft={...emptyIntakeDraft(),title:'Synthetic post',description:'Synthetic discussion',consent:true,contactEmail:'synthetic@example.test'};
    expect(buildIntakePayload('general',draft,true,true,'fr')).toMatchObject({thread_updates:true,email_locale:'fr',email_updates:true,email_consent_version:'until-opt-out-v1'});
    for(const value of [buildIntakePayload('general',{...draft,threadUpdates:false},true,true),buildIntakePayload('general',{...draft,contactEmail:''},true,true),buildIntakePayload('general',draft,true,false),buildIntakePayload('general',draft,false,true)]) expect(value).not.toHaveProperty('thread_updates');
    expect(buildIntakePayload('evidence',{...draft,targetReference:id,publicationConsent:false},true,true)).not.toHaveProperty('thread_updates');
  });
  it('keeps task drafts independent and emits a minimal facility without invented location', () => {
    const drafts = createIntakeDrafts();
    drafts.facility.label = 'Synthetic name'; drafts.facility.claimedActivity = 'unclassified'; drafts.facility.consent = true;
    drafts.evidence.description = 'Synthetic evidence';
    expect(drafts.correction.description).toBe('');
    expect(buildIntakePayload('facility', drafts.facility)).toEqual({ kind: 'facility', consent: true, publication_consent: true, label: 'Synthetic name', claimed_activity: 'unclassified', claimed_precision: 'unknown' });
    expect(buildIntakePayload('facility', drafts.facility, true)).not.toHaveProperty('email_updates');
    expect(() => buildIntakePayload('facility', emptyIntakeDraft())).toThrow();
  });
  it('requires a primary activity and allows an omitted observation date', () => {
    const draft = { ...emptyIntakeDraft(), label: 'Synthetic facility', consent: true };
    expect(validateIntakeDraft('facility', draft)).toEqual({ claimedActivity: 'This is a required field.' });
    expect(() => buildIntakePayload('facility', draft)).toThrow('Choose a primary activity.');
    draft.claimedActivity = 'unclassified';
    expect(validateIntakeDraft('facility', draft)).toEqual({});
    expect(buildIntakePayload('facility', draft)).not.toHaveProperty('observed_on');
  });
  it('preserves structured facility fields and assigns country and locality separately', () => {
    const draft = { ...emptyIntakeDraft(), label: ' Synthetic place ', consent: true, countryCode: 'dk', locality: 'Synthetic locality', claimedActivity: 'slaughter', locationText: 'Synthetic broad area', latitude: 55, longitude: 12, precision: 'coarse' as const, locationInputMethod: 'manual_pin' as const, sourceUrl: 'https://example.test/source', observedOn: '2026-10-01', description: 'Synthetic note', contactEmail: 'synthetic@example.test' };
    expect(buildIntakePayload('facility', draft)).toMatchObject({ label: 'Synthetic place', country_code: 'DK', locality: 'Synthetic locality', claimed_activity: 'slaughter', location_text: 'Synthetic broad area', claimed_latitude: 55, claimed_longitude: 12, claimed_precision: 'coarse', location_input_method: 'manual_pin', source_url: draft.sourceUrl, observed_on: draft.observedOn, description: draft.description, contact_email: draft.contactEmail });
    expect(buildIntakePayload('facility', { ...draft, precision: 'unmapped' })).not.toHaveProperty('claimed_latitude');
    expect(buildIntakePayload('facility', draft)).not.toHaveProperty('email_updates');
    expect(buildIntakePayload('facility', draft, true)).toHaveProperty('email_updates', true);
  });
  it.each(['evidence', 'correction', 'duplicate', 'privacy_removal'] as const)('accepts a pasted target for %s without requiring public lookup', kind => {
    const draft = { ...emptyIntakeDraft(), consent: true, publicationConsent: false, targetReference: `https://example.test/#/records/${id}`, duplicateReference: `#/locations/${second}`, description: 'Synthetic explanation' };
    expect(validateIntakeDraft(kind, draft)).toEqual({});
    expect(buildIntakePayload(kind, draft)).toMatchObject({ kind, target_record_id: id, description: draft.description });
    if (kind === 'duplicate') expect(buildIntakePayload(kind, draft).duplicate_record_id).toBe(second);
  });
  it('retains typed bug fields without admitting unrelated structured facility fields', () => {
    const draft = { ...emptyIntakeDraft(), label: 'Ignored facility field', countryCode: 'DK', description: 'Synthetic bug', reproductionSteps: 'Synthetic steps', expectedBehavior: 'Synthetic expected', pageUrl: 'https://example.test/page' };
    expect(buildIntakePayload('bug', draft)).toEqual({ kind: 'bug', consent: true, description: draft.description, reproduction_steps: draft.reproductionSteps, expected_behavior: draft.expectedBehavior, page_url: draft.pageUrl });
  });
  it('identifies actionable errors without echoing raw values', () => {
    expect(validateIntakeDraft('evidence', emptyIntakeDraft())).toMatchObject({ targetReference: expect.any(String), description: expect.any(String), consent: expect.any(String) });
    const draft = { ...emptyIntakeDraft(), consent: true, label: 'Synthetic', sourceUrl: 'https://name:private@example.test', latitude: 91, longitude: 12 };
    expect(validateIntakeDraft('facility', draft)).toMatchObject({ sourceUrl: expect.any(String), latitude: expect.any(String) });
    expect(JSON.stringify(validateIntakeDraft('facility', draft))).not.toContain('private');
    expect(validateIntakeDraft('duplicate', { ...draft, targetReference: id, duplicateReference: id })).toHaveProperty('duplicateReference');
  });
  it('keeps capability credentials inside the router fragment and preserves map context', () => {
    const receipt = { submission_id: id, receipt_secret: 'synthetic-secret', status: 'received' as const };
    const map = '#/map?lat=44.5&lon=8.1&z=5';
    const href = trackingHref(receipt, map);
    const url = new URL(href, 'https://example.test/');
    expect(url.search).toBe('');
    expect(readTrackingLink(url.href)).toEqual({ submissionId: id, secret: receipt.receipt_secret });
    expect(new URLSearchParams(url.hash.split('?')[1]).get('map')).toBe(map);
    expect(readTrackingLink(`https://example.test/?submission_id=${id}&receipt_secret=synthetic-secret`)).toBeNull();
    expect(readTrackingLink(`#/other?submission_id=${id}&receipt_secret=synthetic-secret`)).toBeNull();
    expect(readTrackingLink(`#/contribution-status?submission_id=${id}`)).toBeNull();
  });
});

it('publishes a trimmed username only with public posting permission', () => {
  const draft={...emptyIntakeDraft(),label:'Synthetic facility',claimedActivity:'unclassified',consent:true,publicUsername:'  Fieldnotes  '};
  expect(buildIntakePayload('facility',draft)).toHaveProperty('public_username','Fieldnotes');
  expect(buildIntakePayload('facility',{...draft,publicationConsent:false})).not.toHaveProperty('public_username');
  expect(buildIntakePayload('facility',{...draft,publicUsername:'   '})).not.toHaveProperty('public_username');
  expect(validateIntakeDraft('facility',{...draft,publicUsername:'x'.repeat(41)})).toHaveProperty('publicUsername');
});

describe('general community posts',()=>{
 it('requires a title/message, keeps optional country and links, and excludes facility context',()=>{
  const draft={...emptyIntakeDraft(),title:'Synthetic question',description:'Synthetic community idea',countryCode:'FR',consent:true,targetReference:id,sourceUrl:'https://example.test/context'};
  expect(validateIntakeDraft('general',draft)).toEqual({});
  const post=buildIntakePayload('general',draft);
  expect(post).toMatchObject({kind:'general',title:draft.title,description:draft.description,country_code:'FR',publication_consent:true});
  expect(post).not.toHaveProperty('target_record_id');expect(post).not.toHaveProperty('claimed_activity');expect(post).not.toHaveProperty('observed_on');
  expect(validateIntakeDraft('general',{...draft,title:''})).toHaveProperty('title');
  expect(validateIntakeDraft('general',{...draft,description:'',publicationConsent:false})).toHaveProperty('description');
 });
});
