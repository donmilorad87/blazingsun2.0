-- The home banner is only its title and buttons now: its description and small info line (with the green dot) are
-- gone from the page and the portal, so their texts in every language are removed too.
-- Every migration must be idempotent: they all run on every deploy.

DELETE FROM content_values WHERE scope = 'section:hero' AND field IN ('description', 'info');
