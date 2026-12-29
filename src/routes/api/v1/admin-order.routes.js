import { Router } from "express";
import * as AdminOrderController from "../../../controllers/api/v1/admin-order.controller.js";
import { validateOrderId, validateOrderCancel, validateOrderReturn, validateOrderItemsReturn, validateOrderContactUpdate, validateManualOrderCreate } from "../../../middlewares/validators/order.validator.js";
import { validatePaymentCreate, validatePaymentId, validatePaymentVoid } from "../../../middlewares/validators/payment.validator.js";
import { handleApiValidationErrors } from "../../../middlewares/api-validation.middleware.js";
import { apiAuthMiddleware } from "../../../middlewares/auth.middleware.js";
import { requirePermission } from "../../../middlewares/permission.middleware.js";
import { PERMISSION } from "../../../models/role.model.js";

const router = Router();
// samo /orders: ovaj router je montiran na /admin, pa je router.use bez putanje tražio MANAGE_ORDERS za SVAKU admin rutu posle njega (blog, katalog, materijali...)
router.use(["/orders", "/temporary-orders"], apiAuthMiddleware, requirePermission(PERMISSION.MANAGE_ORDERS));

router.get("/orders", AdminOrderController.listOrders);
router.post("/orders/manual", AdminOrderController.normalizeManualOrderBody, validateManualOrderCreate, handleApiValidationErrors, AdminOrderController.createManualOrder);
router.get("/orders/:orderId", validateOrderId, handleApiValidationErrors, AdminOrderController.getOrder);
router.put("/orders/:orderId/process", validateOrderId, handleApiValidationErrors, AdminOrderController.markProcessing);
router.put("/orders/:orderId/ship", validateOrderId, handleApiValidationErrors, AdminOrderController.markShipped);
router.put("/orders/:orderId/deliver", validateOrderId, handleApiValidationErrors, AdminOrderController.markDelivered);
router.put("/orders/:orderId/complete", validateOrderId, handleApiValidationErrors, AdminOrderController.markCompleted);
router.put("/orders/:orderId/return", validateOrderId, validateOrderReturn, handleApiValidationErrors, AdminOrderController.markReturned);
router.put("/orders/:orderId/return-items", validateOrderId, validateOrderItemsReturn, handleApiValidationErrors, AdminOrderController.returnOrderItems);
router.put("/orders/:orderId/refund", validateOrderId, handleApiValidationErrors, AdminOrderController.markRefunded);
router.put("/orders/:orderId/cancel", validateOrderId, validateOrderCancel, handleApiValidationErrors, AdminOrderController.cancelOrder);
router.put("/orders/:orderId/reopen", validateOrderId, handleApiValidationErrors, AdminOrderController.reopenOrder);
router.get("/orders/:orderId/payments", validateOrderId, handleApiValidationErrors, AdminOrderController.listPayments);
router.post("/orders/:orderId/payments", validateOrderId, validatePaymentCreate, handleApiValidationErrors, AdminOrderController.recordPayment);
router.put("/orders/:orderId/payments/:paymentId/void", validateOrderId, validatePaymentId, validatePaymentVoid, handleApiValidationErrors, AdminOrderController.voidPayment);
router.put("/orders/:orderId/contact", validateOrderId, validateOrderContactUpdate, handleApiValidationErrors, AdminOrderController.updateOrderContact);

router.get("/temporary-orders", AdminOrderController.listTemporaryOrders);
router.get("/temporary-orders/:orderId", validateOrderId, handleApiValidationErrors, AdminOrderController.getTemporaryOrder);
router.put("/temporary-orders/:orderId/confirm", validateOrderId, handleApiValidationErrors, AdminOrderController.confirmTemporaryOrder);
router.put("/temporary-orders/:orderId/shipping", validateOrderId, handleApiValidationErrors, AdminOrderController.setTemporaryOrderShipping);

export default router;
