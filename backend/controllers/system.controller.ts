import { requireStaff } from "@backend/middlewares/auth.middleware";
import { hasPermission } from "@backend/middlewares/rbac";
import * as store from "@backend/services/b2b-store.server";
import * as uploads from "@backend/services/uploads.server";

export const systemController = {
  // CMS & Website
  getCmsData: async () => {
    await requireStaff("cms.view");
    return store.getAdminCmsData();
  },
  saveHomepage: async (homepage: Parameters<typeof store.saveAdminHomepage>[1]) => {
    const actor = await requireStaff("cms.manage");
    await store.saveAdminHomepage(actor, homepage);
    return true;
  },
  saveWebsitePage: async (input: Parameters<typeof store.saveAdminWebsitePage>[1]) => {
    const actor = await requireStaff("cms.manage");
    await store.saveAdminWebsitePage(actor, input);
    return true;
  },
  uploadMediaFile: async (input: Parameters<typeof uploads.uploadMediaFile>[1]) => {
    const actor = await requireStaff();
    const canUpload =
      hasPermission(actor.permissions, "cms.manage") ||
      (input.folder === "products" && hasPermission(actor.permissions, "products.manage"));
    if (!canUpload) {
      throw new Error("You do not have permission to upload media files.");
    }
    return uploads.uploadMediaFile(actor, input);
  },
  deleteMediaAsset: async (id: string) => {
    const actor = await requireStaff("cms.manage");
    await store.deleteAdminMediaAsset(actor, id);
    return true;
  },
  saveTestimonial: async (input: Parameters<typeof store.saveAdminTestimonial>[1]) => {
    const actor = await requireStaff("cms.manage");
    return store.saveAdminTestimonial(actor, input);
  },
  deleteTestimonial: async (id: string) => {
    const actor = await requireStaff("cms.manage");
    await store.deleteAdminTestimonial(actor, id);
    return true;
  },
  saveFaq: async (input: Parameters<typeof store.saveAdminFaq>[1]) => {
    const actor = await requireStaff("cms.manage");
    return store.saveAdminFaq(actor, input);
  },
  deleteFaq: async (id: string) => {
    const actor = await requireStaff("cms.manage");
    await store.deleteAdminFaq(actor, id);
    return true;
  },

  // Documents & Reports
  listDocuments: async () => {
    await requireStaff("documents.view");
    return store.listAdminDocuments();
  },
  uploadDocument: async (input: Parameters<typeof uploads.uploadComplianceDocument>[1]) => {
    const actor = await requireStaff("documents.manage");
    return uploads.uploadComplianceDocument(actor, input);
  },
  downloadDocument: async (id: string) => {
    const actor = await requireStaff("documents.view");
    return uploads.downloadDocumentPayload(actor, id);
  },
  deleteDocument: async (id: string) => {
    const actor = await requireStaff("documents.manage");
    await store.deleteAdminDocument(actor, id);
    return true;
  },
  getReports: async () => {
    await requireStaff("reports.view");
    return store.getAdminReports();
  },

  // Staff, Roles, Settings & Audit Logs
  listStaffAndRoles: async () => {
    await requireStaff("staff.manage");
    return store.getAdminStaffAndRoles();
  },
  createStaffMember: async (input: Parameters<typeof store.createAdminStaffMember>[1]) => {
    const actor = await requireStaff("staff.manage");
    return store.createAdminStaffMember(actor, input);
  },
  updateStaffMember: async (input: Parameters<typeof store.updateAdminStaffMember>[1]) => {
    const actor = await requireStaff("staff.manage");
    await store.updateAdminStaffMember(actor, input);
    return true;
  },
  resetStaffPassword: async (id: string, newPassword: string) => {
    const actor = await requireStaff("staff.manage");
    await store.resetAdminStaffPassword(actor, id, newPassword);
    return true;
  },
  updateRolePermissions: async (roleId: string, permissionIds: string[]) => {
    const actor = await requireStaff("staff.manage");
    await store.updateAdminRolePermissions(actor, roleId, permissionIds);
    return true;
  },
  getSettings: async () => {
    await requireStaff("settings.manage");
    return store.getAdminSettings();
  },
  saveSettings: async (input: Parameters<typeof store.saveAdminSettings>[1]) => {
    const actor = await requireStaff("settings.manage");
    await store.saveAdminSettings(actor, input);
    return true;
  },
  getAuditLogs: async () => {
    await requireStaff("audit.view");
    return store.getAdminAuditLogs();
  },
};
