-- CreateEnum: how a person's role reads, their own choice.
CREATE TYPE "role_form" AS ENUM ('masculine', 'feminine');

-- AlterTable
ALTER TABLE "profiles" ADD COLUMN "role_form" "role_form";
