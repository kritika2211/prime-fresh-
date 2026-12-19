import * as portal from "@backend/services/customer-portal.server";
import * as pricingSvc from "@backend/services/pricing-logistics.server";
import * as workflow from "@backend/services/order-workflow.server";
import type { DeliveryLocationInput } from "@backend/models/pricing";
import type {
  BulkOrderItemInput,
  BuyerLoginOtpVerifyInput,
  BuyerOtpRequestInput,
  BuyerSignUpOtpVerifyInput,
  CustomerAddressInput,
  CustomerProfileUpdateInput,
  CustomerSignInInput,
  CustomerSignUpInput,
  GuestLinkOtpRequestInput,
  GuestLinkOtpVerifyInput,
  GuestOtpRequestInput,
  GuestOtpVerifyInput,
  OrderMessageInput,
  PublicBulkOrderInput,
  RespondOrderQuotationInput,
} from "@backend/models/types";

export const customerController = {
  authState: () => portal.getCustomerAuthState(),
  requestAuthOtp: (input: BuyerOtpRequestInput) => portal.requestBuyerAuthOtp(input),
  verifySignUpOtp: async (input: BuyerSignUpOtpVerifyInput) => {
    const res = await portal.verifyBuyerSignUpOtp(input);
    return {
      customer: res.customer,
      linkedGuestOrdersCount: res.linkedGuestOrdersCount,
      linkedOrderNumbers: res.linkedOrderNumbers,
    };
  },
  verifyLoginOtp: async (input: BuyerLoginOtpVerifyInput) => {
    const res = await portal.verifyBuyerLoginOtp(input);
    return {
      customer: res.customer,
      linkedGuestOrdersCount: res.linkedGuestOrdersCount,
      linkedOrderNumbers: res.linkedOrderNumbers,
    };
  },
  signUp: async (input: CustomerSignUpInput) => {
    const res = await portal.customerSignUp(input);
    return res.customer;
  },
  signIn: async (input: CustomerSignInInput) => {
    const res = await portal.customerSignIn(input);
    return res.customer;
  },
  signOut: async () => {
    await portal.customerSignOut();
    return true;
  },
  syncCart: (items: unknown[]) => portal.syncCustomerCart(items),
  estimateOrderPricing: (input: {
    items: BulkOrderItemInput[];
    location?: DeliveryLocationInput | undefined;
  }) => pricingSvc.estimatePublicOrderPricing(input),
  submitBulkOrder: (input: PublicBulkOrderInput) => portal.submitPublicBulkOrder(input),

  // Registered buyer portal (optional account)
  listMyOrders: () => portal.listMyOrders(),
  confirmMyOrder: (orderId: string) => portal.confirmMyOrder(orderId),
  cancelMyOrder: (orderId: string, reason?: string) => portal.cancelMyOrder(orderId, reason),
  respondMyOrderQuotation: (input: RespondOrderQuotationInput) =>
    portal.respondMyOrderQuotation(input),
  addMyOrderMessage: (input: OrderMessageInput) => portal.addMyOrderMessage(input),
  updateMyProfile: (input: CustomerProfileUpdateInput) => portal.updateMyProfile(input),
  listMyAddresses: () => portal.listMyAddresses(),
  saveMyAddress: (input: CustomerAddressInput) => portal.saveMyAddress(input),
  deleteMyAddress: (addressId: string) => portal.deleteMyAddress(addressId),
  requestLinkMyGuestOrdersOtp: (input: GuestLinkOtpRequestInput) =>
    portal.requestLinkMyGuestOrdersOtp({ email: input.email, phone: input.phone }),
  verifyAndLinkMyGuestOrders: (input: GuestLinkOtpVerifyInput) =>
    portal.verifyAndLinkMyGuestOrders({ email: input.email, phone: input.phone }, input.otp),
  linkCurrentGuestSessionToMyAccount: () => portal.linkCurrentGuestSessionToMyAccount(),

  // Guest Order Tracking (OTP-verified, no account required)
  requestGuestOrderOtp: (input: GuestOtpRequestInput) => workflow.requestGuestOrderOtp(input),
  verifyGuestOrderOtp: (input: GuestOtpVerifyInput) => workflow.verifyGuestOrderOtp(input),
  getGuestTrackedOrders: () => workflow.getGuestTrackedOrders(),
  clearGuestTrackingSession: async () => {
    workflow.clearGuestTrackingSession();
    return true;
  },
  respondGuestOrderQuotation: (input: RespondOrderQuotationInput) =>
    workflow.respondToGuestOrderQuotation(input),
  addGuestOrderMessage: (input: OrderMessageInput) => workflow.addGuestOrderMessage(input),
  downloadGuestOrderPdf: (orderId: string) => workflow.downloadGuestOrderPdf(orderId),

  // Customer Notification Centre (works for both verified guest sessions and optional buyer accounts)
  getMyNotifications: () => portal.getMyCustomerNotifications(),
  markMyNotificationsRead: (notificationId?: string) =>
    portal.markMyCustomerNotificationsRead(notificationId),
};
