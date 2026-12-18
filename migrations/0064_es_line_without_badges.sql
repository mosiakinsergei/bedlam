-- Spain's line above the warning box, as in the owner's examples (owner,
-- 2026-11-16): the AI label and "Aplican términos y condiciones." only. The
-- market's three badges (18+, AutoProhibicion, JugarBien) go, and the
-- English and Spanish texts give way to one standard text. Data only.
--
-- The badge images stay in R2 (not queued for deletion), so a badge comes
-- back by inserting its row again:
--   18+              compliance/f5220b47-cb82-4d1e-9832-48f4fa7c1cd9/b4be9191-a1ee-4e04-b98f-db709a7ebd43.png (157x156)
--   AutoProhibicion  compliance/f5220b47-cb82-4d1e-9832-48f4fa7c1cd9/9f60c910-999f-4f65-8be4-f266d8074a62.png (270x204)
--   JugarBien        compliance/f5220b47-cb82-4d1e-9832-48f4fa7c1cd9/a9d60ed0-749a-4d89-9f13-f9a5bd14712b.png (673x218)
UPDATE disclaimers SET badge_file_id = NULL
	WHERE market_id = (SELECT id FROM markets WHERE code = 'es')
	AND badge_file_id IN ('eb424470-f5fb-46ea-89f0-be7ea13b2ea1', '626551de-df9c-479a-8455-a498fbc1d587', '9673e92f-0c16-4b5f-954c-764e91dec42d');
DELETE FROM compliance_files
	WHERE market_id = (SELECT id FROM markets WHERE code = 'es') AND kind = 'badge'
	AND id IN ('eb424470-f5fb-46ea-89f0-be7ea13b2ea1', '626551de-df9c-479a-8455-a498fbc1d587', '9673e92f-0c16-4b5f-954c-764e91dec42d');

-- One standard text in place of the two languages (retired by id, the
-- versions in use on 2026-11-16). A campaign that had picked a language
-- falls back to the standard text.
UPDATE disclaimers SET status = 'retired', revision = revision + 1,
	updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), updated_by = 'migration'
	WHERE status = 'approved' AND channel = 'osmm'
	AND market_id = (SELECT id FROM markets WHERE code = 'es')
	AND id IN ('44b6e01c-4f80-4085-8f19-4f8e7c1eb80a', '849e625a-28a0-4157-b1d8-8a60fe7fa8ca');
INSERT INTO disclaimers (id, market_id, channel, variant, body, version, status, approved_by, approved_at, created_at, updated_at, updated_by)
	SELECT lower(hex(randomblob(16))), m.id, 'osmm', 'default',
		'Aplican términos y condiciones.',
		(SELECT coalesce(max(version), 0) + 1 FROM disclaimers WHERE market_id = m.id AND channel = 'osmm' AND variant = 'default'),
		'approved', 'migration', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
		strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'migration'
	FROM markets m WHERE m.code = 'es'
	AND NOT EXISTS (SELECT 1 FROM disclaimers WHERE market_id = m.id AND channel = 'osmm' AND variant = 'default' AND status = 'approved');
