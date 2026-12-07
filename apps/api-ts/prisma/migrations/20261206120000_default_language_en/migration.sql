-- The default interface language for new users is English (pt-BR stays selectable).
ALTER TABLE "users" ALTER COLUMN "language" SET DEFAULT 'en';
