import {
  authStatus,
  bootstrapSuperAdmin,
  signInStaff,
  signInWithOwnerKey,
  signOutStaff,
} from "@backend/middlewares/auth.middleware";

export const authController = {
  getState: () => authStatus(),
  bootstrap: async (data: {
    fullName: string;
    email: string;
    phone: string;
    password: string;
    setupKey?: string;
  }) => {
    await bootstrapSuperAdmin(data);
    return true;
  },
  signIn: async (data: { email: string; password: string }) => {
    const res = await signInStaff(data);
    return res.principal;
  },
  ownerKeySignIn: async (key: string) => {
    await signInWithOwnerKey(key);
    return true;
  },
  signOut: async () => {
    await signOutStaff();
    return true;
  },
};
