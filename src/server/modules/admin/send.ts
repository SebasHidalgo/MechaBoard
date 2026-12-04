import "server-only";
import { appUrl } from "@/lib/app-url";
import type { OperatorContext } from "@/server/db";
import {
  sendShopInvitationEmail,
  sendShopInvitationNotice,
} from "@/server/email/shop-invitation";
import { logFailure } from "@/server/log";
import { deliverShopInvitation } from "./invitations";

type Made = {
  emailId: string;
  token: string;
  email: string;
  personName: string | null;
  shopName: string;
  expiresAt: Date;
};

// The invitation's email, then the notice to the admin who sent it (answer 5); false when the invitation's did not go out.
export async function emailShopInvitation(
  ctx: OperatorContext,
  adminEmail: string | undefined,
  made: Made,
  resent: boolean,
) {
  try {
    await deliverShopInvitation(ctx, made.emailId, () =>
      sendShopInvitationEmail({
        to: made.email,
        personName: made.personName,
        shopName: made.shopName,
        link: `${appUrl()}/registro/${made.token}`,
        expiresAt: made.expiresAt,
      }),
    );
  } catch (e) {
    logFailure("shop_invitation_email.failed", {
      error: e instanceof Error ? e.name : "unknown",
    });
    return false;
  }
  if (adminEmail)
    await sendShopInvitationNotice({
      to: adminEmail,
      invitee: made.email,
      shopName: made.shopName,
      resent,
    }).catch((e: unknown) =>
      logFailure("shop_invitation_notice.failed", {
        error: e instanceof Error ? e.name : "unknown",
      }),
    );
  return true;
}
