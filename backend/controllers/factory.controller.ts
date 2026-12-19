import { requireStaff } from "@backend/middlewares/auth.middleware";
import * as store from "@backend/services/b2b-store.server";
import * as factorySvc from "@backend/services/factory-accounting.server";
import * as pricingSvc from "@backend/services/pricing-logistics.server";
import type { PricingLogisticsConfig } from "@backend/models/pricing";

export const factoryController = {
  // Pricing, Packaging Rates, Transportation & Delivery Rules
  getPricingLogistics: async () => {
    await requireStaff("products.view");
    return pricingSvc.getPricingLogisticsConfig();
  },
  savePricingLogistics: async (config: PricingLogisticsConfig) => {
    const actor = await requireStaff("products.manage");
    return pricingSvc.savePricingLogisticsConfig(actor, config);
  },

  // Catalog, Categories & Packaging
  listCatalog: async () => {
    await requireStaff("products.view");
    return store.listAdminCatalog();
  },
  saveProduct: async (input: Parameters<typeof store.saveAdminProduct>[1]) => {
    const actor = await requireStaff("products.manage");
    return store.saveAdminProduct(actor, input);
  },
  deleteProduct: async (id: string) =>
    store.deleteAdminProduct(await requireStaff("products.manage"), id),
  toggleProduct: async (input: Parameters<typeof store.toggleAdminProduct>[1]) => {
    const actor = await requireStaff("products.manage");
    await store.toggleAdminProduct(actor, input);
    return true;
  },
  saveCategory: async (input: Parameters<typeof store.saveAdminCategory>[1]) => {
    const actor = await requireStaff("products.manage");
    return store.saveAdminCategory(actor, input);
  },
  deleteCategory: async (id: string) => {
    const actor = await requireStaff("products.manage");
    await store.deleteAdminCategory(actor, id);
    return true;
  },
  savePackaging: async (input: Parameters<typeof store.saveAdminPackagingVariant>[1]) => {
    const actor = await requireStaff("products.manage");
    return store.saveAdminPackagingVariant(actor, input);
  },
  deletePackaging: async (id: string) => {
    const actor = await requireStaff("products.manage");
    await store.deleteAdminPackagingVariant(actor, id);
    return true;
  },

  // Stock & Deliveries
  getInventory: async () => {
    await requireStaff("inventory.view");
    return store.getAdminInventory();
  },
  recordStockMovement: async (input: Parameters<typeof store.recordAdminStockMovement>[1]) => {
    const actor = await requireStaff("inventory.manage");
    return store.recordAdminStockMovement(actor, input);
  },
  listDispatches: async () => {
    await requireStaff("dispatch.view");
    return store.listAdminDispatches();
  },
  saveDispatch: async (input: Parameters<typeof store.saveAdminDispatch>[1]) => {
    const actor = await requireStaff("dispatch.manage");
    return store.saveAdminDispatch(actor, input);
  },
  downloadDeliveryChallanPdf: async (dispatchId: string) => {
    const actor = await requireStaff("dispatch.view");
    return factorySvc.generateDeliveryChallanPdf(actor, dispatchId);
  },

  // Suppliers, Purchases & Production Batches
  listSuppliers: async () => {
    await requireStaff("inventory.view");
    return factorySvc.listSuppliers();
  },
  saveSupplier: async (input: Parameters<typeof factorySvc.saveSupplier>[1]) => {
    const actor = await requireStaff("inventory.manage");
    return factorySvc.saveSupplier(actor, input);
  },
  deleteSupplier: async (id: string) => {
    const actor = await requireStaff("inventory.manage");
    return factorySvc.deleteSupplier(actor, id);
  },
  listPurchases: async () => {
    await requireStaff("inventory.view");
    return factorySvc.listPurchases();
  },
  createPurchase: async (input: Parameters<typeof factorySvc.createPurchase>[1]) => {
    const actor = await requireStaff("inventory.manage");
    return factorySvc.createPurchase(actor, input);
  },
  deletePurchase: async (id: string) => {
    const actor = await requireStaff("inventory.manage");
    await factorySvc.deletePurchase(actor, id);
    return true;
  },
  listProductionBatches: async () => {
    await requireStaff("inventory.view");
    return factorySvc.listProductionBatches();
  },
  createProductionBatch: async (input: Parameters<typeof factorySvc.createProductionBatch>[1]) => {
    const actor = await requireStaff("inventory.manage");
    return factorySvc.createProductionBatch(actor, input);
  },
  deleteProductionBatch: async (id: string) => {
    const actor = await requireStaff("inventory.manage");
    await factorySvc.deleteProductionBatch(actor, id);
    return true;
  },
};
