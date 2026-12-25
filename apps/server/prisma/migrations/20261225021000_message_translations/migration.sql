-- AlterTable
ALTER TABLE "users" ADD COLUMN "preferred_languages" TEXT[] DEFAULT ARRAY['en']::TEXT[];
ALTER TABLE "users" ADD COLUMN "active_language" TEXT NOT NULL DEFAULT 'en';

-- AlterTable
ALTER TABLE "messages" ADD COLUMN "source_language" TEXT NOT NULL DEFAULT 'en';
ALTER TABLE "messages" ADD COLUMN "translations" JSONB NOT NULL DEFAULT '{}';
