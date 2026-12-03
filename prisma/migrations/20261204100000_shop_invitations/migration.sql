-- Invitation-only registration: invitations to open a shop, their emails, the platform's admins and their log (docs/tenancy.md, "The platform operator").

-- CreateTable
CREATE TABLE "shop_invitations" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "email" TEXT NOT NULL,
    "person_name" TEXT NOT NULL,
    "shop_name" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "pilot_request_id" UUID,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(6) NOT NULL DEFAULT (CURRENT_TIMESTAMP + '14 days'::interval),
    "used_at" TIMESTAMPTZ(6),
    "used_by" UUID,
    "opened_shop_id" UUID,
    "revoked_at" TIMESTAMPTZ(6),
    "revoked_by" UUID,

    CONSTRAINT "shop_invitations_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "shop_invitations_email_shape"
      CHECK ("email" = lower("email") AND char_length("email") <= 254 AND "email" ~ '^[^@[:space:]]+@[^@[:space:]]+$'),
    CONSTRAINT "shop_invitations_person_name"
      CHECK (char_length("person_name") BETWEEN 1 AND 120 AND "person_name" = btrim("person_name", E' \t\r\n')),
    CONSTRAINT "shop_invitations_shop_name"
      CHECK (char_length("shop_name") BETWEEN 1 AND 120 AND "shop_name" = btrim("shop_name", E' \t\r\n')),
    CONSTRAINT "shop_invitations_token_hash_shape" CHECK ("token_hash" ~ '^[0-9a-f]{64}$'),
    CONSTRAINT "shop_invitations_expires_after_created" CHECK ("expires_at" > "created_at"),
    CONSTRAINT "shop_invitations_used_pair"
      CHECK (("used_at" IS NULL) = ("used_by" IS NULL) AND ("used_at" IS NULL) = ("opened_shop_id" IS NULL)),
    CONSTRAINT "shop_invitations_revoked_pair" CHECK (("revoked_at" IS NULL) = ("revoked_by" IS NULL)),
    CONSTRAINT "shop_invitations_used_or_revoked" CHECK ("used_at" IS NULL OR "revoked_at" IS NULL)
);

-- CreateTable
CREATE TABLE "shop_invitation_emails" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "invitation_id" UUID NOT NULL,
    "sent_at" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
    "token_hash" TEXT NOT NULL,
    "status" "invitation_email_status" NOT NULL DEFAULT 'pending',
    "sent_by" UUID,

    CONSTRAINT "shop_invitation_emails_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "shop_invitation_emails_token_hash_shape" CHECK ("token_hash" ~ '^[0-9a-f]{64}$')
);

-- CreateTable
CREATE TABLE "platform_admins" (
    "profile_id" UUID NOT NULL,
    "granted_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "note" TEXT,

    CONSTRAINT "platform_admins_pkey" PRIMARY KEY ("profile_id")
);

-- CreateTable
CREATE TABLE "admin_events" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "seq" SERIAL NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actor_id" UUID,
    "action" TEXT NOT NULL,
    "invitation_id" UUID,
    "shop_name" TEXT,
    "email_masked" TEXT,

    CONSTRAINT "admin_events_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "admin_events_action" CHECK ("action" IN (
      'invitation.created', 'invitation.sent', 'invitation.resent', 'invitation.revoked', 'invitation.used'))
);

-- CreateIndex
CREATE UNIQUE INDEX "shop_invitations_token_hash_key" ON "shop_invitations"("token_hash");

-- CreateIndex
CREATE UNIQUE INDEX "shop_invitations_opened_shop_id_key" ON "shop_invitations"("opened_shop_id");

-- CreateIndex
CREATE INDEX "shop_invitations_email_idx" ON "shop_invitations"("email");

-- CreateIndex
CREATE INDEX "shop_invitations_created_at_idx" ON "shop_invitations"("created_at");

-- CreateIndex
CREATE INDEX "shop_invitations_pilot_request_id_idx" ON "shop_invitations"("pilot_request_id");

-- CreateIndex
CREATE UNIQUE INDEX "shop_invitation_emails_token_hash_key" ON "shop_invitation_emails"("token_hash");

-- CreateIndex
CREATE INDEX "shop_invitation_emails_invitation_id_idx" ON "shop_invitation_emails"("invitation_id");

-- CreateIndex
CREATE INDEX "shop_invitation_emails_sent_at_idx" ON "shop_invitation_emails"("sent_at");

-- CreateIndex
CREATE UNIQUE INDEX "admin_events_seq_key" ON "admin_events"("seq");

-- CreateIndex
CREATE INDEX "membership_events_subject_id_seq_idx" ON "membership_events"("subject_id", "seq");

-- AddForeignKey
ALTER TABLE "shop_invitations" ADD CONSTRAINT "shop_invitations_pilot_request_id_fkey" FOREIGN KEY ("pilot_request_id") REFERENCES "pilot_requests"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shop_invitations" ADD CONSTRAINT "shop_invitations_opened_shop_id_fkey" FOREIGN KEY ("opened_shop_id") REFERENCES "shops"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shop_invitation_emails" ADD CONSTRAINT "shop_invitation_emails_invitation_id_fkey" FOREIGN KEY ("invitation_id") REFERENCES "shop_invitations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_admins" ADD CONSTRAINT "platform_admins_profile_id_fkey" FOREIGN KEY ("profile_id") REFERENCES "profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Supabase's API roles see nothing; the bootstrap grants each context what it uses, and forces RLS on the admin's tables.
ALTER TABLE "shop_invitations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "shop_invitation_emails" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "platform_admins" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "admin_events" ENABLE ROW LEVEL SECURITY;
