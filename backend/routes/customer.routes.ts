import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  bulkOrderItemSchema,
  buyerLoginOtpVerifySchema,
  buyerOtpRequestSchema,
  buyerSignUpOtpVerifySchema,
  customerAddressSchema,
  customerProfileUpdateSchema,
  customerSignInSchema,
  customerSignUpSchema,
  guestLinkOtpRequestSchema,
  guestLinkOtpVerifySchema,
  guestOtpRequestSchema,
  guestOtpVerifySchema,
  orderMessageSchema,
  publicBulkOrderSchema,
  respondOrderQuotationSchema,
} from "@backend/models/types";

async function wrap<T>(
  fn: () => Promise<T>,
): Promise<{ ok: true; data: T } | { ok: false; message: string }> {
  try {
    const data = await fn();
    return { ok: true, data };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : "Action failed. Please try again.",
    };
  }
}

export const getCustomerAuthStateFn = createServerFn({ method: "GET" }).handler(async () => {
  const { customerController } = await import("@backend/controllers/customer.controller");
  return customerController.authState();
});

export const requestBuyerAuthOtpFn = createServerFn({ method: "POST" })
  .validator(buyerOtpRequestSchema)
  .handler(async ({ data }) =>
    wrap(async () => {
      const [{ customerController }, { enforceRateLimit }] = await Promise.all([
        import("@backend/controllers/customer.controller"),
        import("@backend/middlewares/rate-limit.server"),
      ]);
      enforceRateLimit({
        scope: "buyer_email_otp_request",
        maxRequests: 8,
        windowMs: 15 * 60_000,
        message: "Too many verification code requests. Please wait 15 minutes and try again.",
      });
      return customerController.requestAuthOtp(data);
    }),
  );

export const verifyBuyerSignUpOtpFn = createServerFn({ method: "POST" })
  .validator(buyerSignUpOtpVerifySchema)
  .handler(async ({ data }) =>
    wrap(async () => {
      const [{ customerController }, { enforceRateLimit }] = await Promise.all([
        import("@backend/controllers/customer.controller"),
        import("@backend/middlewares/rate-limit.server"),
      ]);
      enforceRateLimit({
        scope: "buyer_email_otp_signup",
        maxRequests: 10,
        windowMs: 15 * 60_000,
        message: "Too many verification attempts. Please wait a few minutes and try again.",
      });
      return customerController.verifySignUpOtp(data);
    }),
  );

export const verifyBuyerLoginOtpFn = createServerFn({ method: "POST" })
  .validator(buyerLoginOtpVerifySchema)
  .handler(async ({ data }) =>
    wrap(async () => {
      const [{ customerController }, { enforceRateLimit }] = await Promise.all([
        import("@backend/controllers/customer.controller"),
        import("@backend/middlewares/rate-limit.server"),
      ]);
      enforceRateLimit({
        scope: "buyer_email_otp_login",
        maxRequests: 12,
        windowMs: 15 * 60_000,
        message: "Too many sign-in attempts. Please wait 15 minutes and try again.",
      });
      return customerController.verifyLoginOtp(data);
    }),
  );

export const customerSignUpFn = createServerFn({ method: "POST" })
  .validator(customerSignUpSchema)
  .handler(async ({ data }) =>
    wrap(async () => {
      const [{ customerController }, { enforceRateLimit }] = await Promise.all([
        import("@backend/controllers/customer.controller"),
        import("@backend/middlewares/rate-limit.server"),
      ]);
      enforceRateLimit({
        scope: "customer_sign_up",
        maxRequests: 8,
        windowMs: 15 * 60_000,
        message: "Too many account registrations from this device. Please wait a few minutes and try again.",
      });
      return customerController.signUp(data);
    }),
  );

export const customerSignInFn = createServerFn({ method: "POST" })
  .validator(customerSignInSchema)
  .handler(async ({ data }) =>
    wrap(async () => {
      const [{ customerController }, { enforceRateLimit }] = await Promise.all([
        import("@backend/controllers/customer.controller"),
        import("@backend/middlewares/rate-limit.server"),
      ]);
      enforceRateLimit({
        scope: "customer_sign_in",
        maxRequests: 12,
        windowMs: 15 * 60_000,
        message: "Too many sign-in attempts. Please wait 15 minutes and try again.",
      });
      return customerController.signIn(data);
    }),
  );

export const customerSignOutFn = createServerFn({ method: "POST" }).handler(async () =>
  wrap(async () => {
    const { customerController } = await import("@backend/controllers/customer.controller");
    return customerController.signOut();
  }),
);

export const syncCustomerCartFn = createServerFn({ method: "POST" })
  .validator(
    z.object({
      items: z
        .array(z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])))
        .max(50),
    }),
  )
  .handler(async ({ data }) =>
    wrap(async () => {
      const { customerController } = await import("@backend/controllers/customer.controller");
      return customerController.syncCart(data.items);
    }),
  );

export const estimatePublicOrderPricingFn = createServerFn({ method: "POST" })
  .validator(
    z.object({
      items: z.array(bulkOrderItemSchema).min(1).max(50),
      location: z
        .object({
          state: z.string().trim().max(80).optional(),
          pincode: z.string().trim().max(12).optional(),
          address: z.string().trim().max(500).optional(),
        })
        .optional(),
    }),
  )
  .handler(async ({ data }) =>
    wrap(async () => {
      const { customerController } = await import("@backend/controllers/customer.controller");
      return customerController.estimateOrderPricing(data);
    }),
  );

export const submitPublicBulkOrderFn = createServerFn({ method: "POST" })
  .validator(publicBulkOrderSchema)
  .handler(async ({ data }) =>
    wrap(async () => {
      const [{ customerController }, { enforceRateLimit }] = await Promise.all([
        import("@backend/controllers/customer.controller"),
        import("@backend/middlewares/rate-limit.server"),
      ]);
      enforceRateLimit({
        scope: "public_bulk_order",
        maxRequests: 12,
        windowMs: 10 * 60_000,
        message: "Too many order submissions in a short time. Please wait a few minutes and try again.",
      });
      return customerController.submitBulkOrder(data);
    }),
  );

// ============================================================================
// OPTIONAL BUYER ACCOUNT ROUTES
// ============================================================================

export const fetchMyOrdersFn = createServerFn({ method: "POST" }).handler(async () =>
  wrap(async () => {
    const { customerController } = await import("@backend/controllers/customer.controller");
    return customerController.listMyOrders();
  }),
);

export const confirmMyOrderFn = createServerFn({ method: "POST" })
  .validator(z.object({ orderId: z.string().uuid() }))
  .handler(async ({ data }) =>
    wrap(async () => {
      const { customerController } = await import("@backend/controllers/customer.controller");
      return customerController.confirmMyOrder(data.orderId);
    }),
  );

export const respondMyOrderQuotationFn = createServerFn({ method: "POST" })
  .validator(respondOrderQuotationSchema)
  .handler(async ({ data }) =>
    wrap(async () => {
      const { customerController } = await import("@backend/controllers/customer.controller");
      return customerController.respondMyOrderQuotation(data);
    }),
  );

export const addMyOrderMessageFn = createServerFn({ method: "POST" })
  .validator(orderMessageSchema)
  .handler(async ({ data }) =>
    wrap(async () => {
      const { customerController } = await import("@backend/controllers/customer.controller");
      return customerController.addMyOrderMessage(data);
    }),
  );

export const updateMyProfileFn = createServerFn({ method: "POST" })
  .validator(customerProfileUpdateSchema)
  .handler(async ({ data }) =>
    wrap(async () => {
      const { customerController } = await import("@backend/controllers/customer.controller");
      return customerController.updateMyProfile(data);
    }),
  );

export const fetchMyAddressesFn = createServerFn({ method: "POST" }).handler(async () =>
  wrap(async () => {
    const { customerController } = await import("@backend/controllers/customer.controller");
    return customerController.listMyAddresses();
  }),
);

export const saveMyAddressFn = createServerFn({ method: "POST" })
  .validator(customerAddressSchema)
  .handler(async ({ data }) =>
    wrap(async () => {
      const { customerController } = await import("@backend/controllers/customer.controller");
      return customerController.saveMyAddress(data);
    }),
  );

export const deleteMyAddressFn = createServerFn({ method: "POST" })
  .validator(z.object({ addressId: z.string().uuid() }))
  .handler(async ({ data }) =>
    wrap(async () => {
      const { customerController } = await import("@backend/controllers/customer.controller");
      return customerController.deleteMyAddress(data.addressId);
    }),
  );

export const requestLinkGuestOrdersOtpFn = createServerFn({ method: "POST" })
  .validator(guestLinkOtpRequestSchema)
  .handler(async ({ data }) =>
    wrap(async () => {
      const { customerController } = await import("@backend/controllers/customer.controller");
      return customerController.requestLinkMyGuestOrdersOtp(data);
    }),
  );

export const verifyAndLinkGuestOrdersFn = createServerFn({ method: "POST" })
  .validator(guestLinkOtpVerifySchema)
  .handler(async ({ data }) =>
    wrap(async () => {
      const { customerController } = await import("@backend/controllers/customer.controller");
      return customerController.verifyAndLinkMyGuestOrders(data);
    }),
  );

export const linkCurrentGuestSessionFn = createServerFn({ method: "POST" }).handler(async () =>
  wrap(async () => {
    const { customerController } = await import("@backend/controllers/customer.controller");
    return customerController.linkCurrentGuestSessionToMyAccount();
  }),
);

// ============================================================================
// GUEST ORDER TRACKING ROUTES (OTP-VERIFIED, NO ACCOUNT REQUIRED)
// ============================================================================

export const requestGuestOrderOtpFn = createServerFn({ method: "POST" })
  .validator(guestOtpRequestSchema)
  .handler(async ({ data }) =>
    wrap(async () => {
      const [{ customerController }, { enforceRateLimit }] = await Promise.all([
        import("@backend/controllers/customer.controller"),
        import("@backend/middlewares/rate-limit.server"),
      ]);
      enforceRateLimit({
        scope: "guest_otp_request",
        maxRequests: 6,
        windowMs: 10 * 60_000,
        message: "Too many OTP requests. Please wait 10 minutes before requesting another code.",
      });
      return customerController.requestGuestOrderOtp(data);
    }),
  );

export const verifyGuestOrderOtpFn = createServerFn({ method: "POST" })
  .validator(guestOtpVerifySchema)
  .handler(async ({ data }) =>
    wrap(async () => {
      const [{ customerController }, { enforceRateLimit }] = await Promise.all([
        import("@backend/controllers/customer.controller"),
        import("@backend/middlewares/rate-limit.server"),
      ]);
      enforceRateLimit({
        scope: "guest_otp_verify",
        maxRequests: 10,
        windowMs: 10 * 60_000,
        message: "Too many OTP verification attempts. Please wait a few minutes and request a new OTP.",
      });
      return customerController.verifyGuestOrderOtp(data);
    }),
  );

export const getGuestTrackedOrdersFn = createServerFn({ method: "POST" }).handler(async () =>
  wrap(async () => {
    const { customerController } = await import("@backend/controllers/customer.controller");
    return customerController.getGuestTrackedOrders();
  }),
);

export const clearGuestTrackingSessionFn = createServerFn({ method: "POST" }).handler(async () =>
  wrap(async () => {
    const { customerController } = await import("@backend/controllers/customer.controller");
    return customerController.clearGuestTrackingSession();
  }),
);

export const respondGuestOrderQuotationFn = createServerFn({ method: "POST" })
  .validator(respondOrderQuotationSchema)
  .handler(async ({ data }) =>
    wrap(async () => {
      const { customerController } = await import("@backend/controllers/customer.controller");
      return customerController.respondGuestOrderQuotation(data);
    }),
  );

export const addGuestOrderMessageFn = createServerFn({ method: "POST" })
  .validator(orderMessageSchema)
  .handler(async ({ data }) =>
    wrap(async () => {
      const { customerController } = await import("@backend/controllers/customer.controller");
      return customerController.addGuestOrderMessage(data);
    }),
  );

export const downloadGuestOrderPdfFn = createServerFn({ method: "POST" })
  .validator(z.object({ orderId: z.string().uuid() }))
  .handler(async ({ data }) =>
    wrap(async () => {
      const { customerController } = await import("@backend/controllers/customer.controller");
      return customerController.downloadGuestOrderPdf(data.orderId);
    }),
  );

// ============================================================================
// CUSTOMER IN-APP NOTIFICATION CENTRE ROUTES
// ============================================================================

export const fetchMyNotificationsFn = createServerFn({ method: "POST" }).handler(async () =>
  wrap(async () => {
    const { customerController } = await import("@backend/controllers/customer.controller");
    return customerController.getMyNotifications();
  }),
);

export const markMyNotificationsReadFn = createServerFn({ method: "POST" })
  .validator(z.object({ notificationId: z.string().uuid().optional() }).optional())
  .handler(async ({ data }) =>
    wrap(async () => {
      const { customerController } = await import("@backend/controllers/customer.controller");
      return customerController.markMyNotificationsRead(data?.notificationId);
    }),
  );
