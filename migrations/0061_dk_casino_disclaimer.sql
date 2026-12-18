-- Denmark's casino welcome offer terms changed (owner, 2026-11-13): adds the
-- max bet with bonus (36 kr.). The market's PSMM disclaimer is that offer's
-- terms on Disclaimers and the text PSMM campaigns use, so it gets a new
-- approved version, keeping its badge, and the old one is retired (by id, the
-- version in use on 2026-11-13; any other is left alone). Additive: previews
-- share this database.
UPDATE disclaimers SET status = 'retired', revision = revision + 1,
	updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), updated_by = 'migration'
	WHERE status = 'approved' AND channel = 'psmm' AND variant = 'default'
	AND market_id = (SELECT id FROM markets WHERE code = 'dk')
	AND id = 'df4cf5d2-0f91-41e1-8f27-a11550e42559';
INSERT INTO disclaimers (id, market_id, channel, variant, body, badge_file_id, ai_label_file_id, version, status, approved_by, approved_at, created_at, updated_at, updated_by)
	SELECT lower(hex(randomblob(16))), m.id, 'psmm', 'default',
		'18+. 100% op til maks. 1.000 kr. i bonus. Kun nye kunder. Min. indbetaling: 100 kr. Gennemspilskrav: 10x indbetaling + bonusbeløb inden 60 dage, fx. (1.000 kr. + 1.000 kr.) x 10 = 20.000 kr. Maks. indsats med bonus: 36 kr. Overskridelse annullerer bonus og gevinster. Visse spil bidrager ikke eller bidrager mindre til gennemspilning. Alle regler & vilkår gælder. Spil ansvarligt. stopspillet.dk. Udeluk dig via ROFUS.',
		(SELECT badge_file_id FROM disclaimers WHERE id = 'df4cf5d2-0f91-41e1-8f27-a11550e42559'),
		(SELECT ai_label_file_id FROM disclaimers WHERE id = 'df4cf5d2-0f91-41e1-8f27-a11550e42559'),
		(SELECT coalesce(max(version), 0) + 1 FROM disclaimers WHERE market_id = m.id AND channel = 'psmm' AND variant = 'default'),
		'approved', 'migration', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
		strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'migration'
	FROM markets m WHERE m.code = 'dk'
	AND NOT EXISTS (SELECT 1 FROM disclaimers WHERE market_id = m.id AND channel = 'psmm' AND variant = 'default' AND status = 'approved');
