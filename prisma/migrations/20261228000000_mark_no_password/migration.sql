-- Managers who joined by invitation before that asked for a password got a
-- random one that nobody knows. An empty one says so, and matches nothing.
-- Anyone with a "PasswordChange" may have chosen a password, so is left alone.
UPDATE "User" u SET "passwordHash" = ''
WHERE u."role" = 'MANAGER'
  AND EXISTS (SELECT 1 FROM "AccountEvent" e WHERE e."userId" = u."id" AND e."action" = 'JOINED')
  AND NOT EXISTS (SELECT 1 FROM "PasswordChange" p WHERE p."userId" = u."id");
