-- Migration 0623 (next above main's 0622; no held branch in docs/HELD.md
-- holds a migration). Local Contexts' Collections Care Notices (S-610, D-600):
-- the eight Notices (Authorization, Belonging, Caring, Gender Aware, Leave
-- Undisturbed, Safety, Viewing, Withholding) become codes a record may carry
-- in record_cultural_labels, beside 0572's Labels and Notices. Like every
-- Notice they may name no community. The list is core's
-- `CULTURAL_LABEL_CODES`, in its order (checked by cultural-labels.test.ts).

ALTER TABLE public.record_cultural_labels
  DROP CONSTRAINT record_cultural_labels_code_check;

ALTER TABLE public.record_cultural_labels
  ADD CONSTRAINT record_cultural_labels_code_check CHECK (code IN (
    'tk_attribution', 'tk_clan', 'tk_family', 'tk_multiple_communities',
    'tk_community_voice', 'tk_creative', 'tk_verified', 'tk_non_verified',
    'tk_seasonal', 'tk_women_general', 'tk_men_general', 'tk_men_restricted',
    'tk_women_restricted', 'tk_culturally_sensitive', 'tk_secret_sacred',
    'tk_open_to_commercialization', 'tk_non_commercial', 'tk_community_use_only',
    'tk_outreach', 'tk_open_to_collaboration',
    'bc_provenance', 'bc_multiple_communities', 'bc_clan', 'bc_consent_verified',
    'bc_consent_non_verified', 'bc_research_use', 'bc_non_commercial', 'bc_outreach',
    'bc_open_to_collaboration', 'bc_open_to_commercialization',
    'notice_tk', 'notice_bc', 'notice_attribution_incomplete',
    'notice_open_to_collaboration',
    'notice_cc_authorization', 'notice_cc_belonging', 'notice_cc_caring', 'notice_cc_gender_aware',
    'notice_cc_leave_undisturbed', 'notice_cc_safety', 'notice_cc_viewing', 'notice_cc_withholding'));
