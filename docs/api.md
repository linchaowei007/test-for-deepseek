# API 文档

所有接口统一前缀：`/api/v1`。

## 通用约定

- 响应统一格式：

```json
{
  "code": "OK",
  "message": "ok",
  "data": {}
}
```

- 错误码定义在 `packages/shared/src/errors.ts` 的 `ErrorCode`。
- 业务异常抛出 `AppError(code, message, httpStatus)`，由全局异常过滤器转换为统一错误响应。
- 入参使用 `zod` 校验；金额字段全部为整数“分”。
- 新增或修改接口时必须同步更新本文档。

### 登录态

- **小程序顾客端**：请求头 `Authorization: Bearer <token>`，token 来自 `POST /api/v1/auth/dev-login`（仅 `WECHAT_LOGIN_MOCK=true` 时可用）。
- **管理后台**：请求头 `Authorization: Bearer <ADMIN_TOKEN>`，本地默认 `dev-admin-token`。
- 小程序与后台登录态分离；订单查询校验订单归属。

## 接口列表

### GET /api/v1/health

健康检查。响应 `data`：`{ "status": "ok" }`。

### POST /api/v1/auth/dev-login

开发环境模拟登录，创建顾客并返回 token。

请求体（可选）：

```json
{ "nickname": "测试用户" }
```

响应 `data`：

```json
{
  "token": "<customer-token>",
  "customer": { "id": "cuid", "nickname": "测试用户" }
}
```

### GET /api/v1/stores/:storeId

查询门店信息（名称、地址、坐标、配送半径、是否营业）。

### GET /api/v1/stores

公开门店列表（小程序选择默认门店使用），返回非删除门店的基础信息：

```json
[
  {
    "id": "cuid",
    "name": "本地超市演示店",
    "address": "演示路 1 号",
    "latitude": 39.9087,
    "longitude": 116.3975,
    "deliveryRadiusKm": 3,
    "isOpen": true
  }
]
```

### GET /api/v1/stores/:storeId/products

查询门店在售商品（仅返回在售商品与在售 SKU，以及当前可售库存）。

响应 `data`：

```json
{
  "store": {
    "id": "cuid",
    "name": "本地超市演示店",
    "address": "...",
    "latitude": 39.9087,
    "longitude": 116.3975,
    "isOpen": true,
    "deliveryRadiusKm": 3
  },
  "products": [
    {
      "id": "cuid",
      "name": "农夫山泉 550ml",
      "description": "天然饮用水",
      "skus": [
        { "id": "cuid", "name": "550ml/瓶", "priceCents": 200, "availableStock": 100 }
      ]
    }
  ]
}
```

### POST /api/v1/cart/quote

需要顾客登录态。由服务端按数据库价格重新计价，返回展示用的报价明细。

请求体：

```json
{
  "storeId": "cuid",
  "items": [{ "skuId": "cuid", "quantity": 2 }],
  "customerCouponId": "customer-coupon-cuid"
}
```

`customerCouponId` 可选；传入时由 `CouponService` 校验归属、状态、有效期与门槛，返回优惠预览（不锁定优惠券）。不传时 `discountCents` 为 `0`、`payableCents` 等于 `totalCents`。

响应 `data`：

```json
{
  "storeId": "cuid",
  "lines": [
    {
      "skuId": "cuid",
      "productName": "农夫山泉 550ml",
      "skuName": "550ml/瓶",
      "unitPriceCents": 200,
      "quantity": 2,
      "subtotalCents": 400
    }
  ],
  "totalCents": 400,
  "discountCents": 0,
  "payableCents": 400,
  "coupon": null
}
```

使用优惠券时 `coupon` 返回 `{ customerCouponId, couponId, title, thresholdCents, couponDiscountCents, discountCents }`，`payableCents = totalCents - discountCents`。

### POST /api/v1/orders

需要顾客登录态，且必须携带请求头 `Idempotency-Key`（同一顾客下幂等，重复提交返回同一订单）。

请求体：

```json
{
  "storeId": "cuid",
  "items": [{ "skuId": "cuid", "quantity": 2 }],
  "address": {
    "receiverName": "张三",
    "receiverPhone": "13800138000",
    "detail": "演示路 2 号",
    "latitude": 39.9097,
    "longitude": 116.3975
  },
  "remark": "可选备注",
  "customerCouponId": "customer-coupon-cuid"
}
```

`customerCouponId` 可选，单订单最多使用一张优惠券。

服务端校验与处理：

1. 门店存在且营业中；
2. 收货地址在门店配送半径内；
3. 服务端重新计价并保存商品快照（名称、规格、单价）；
4. 传入 `customerCouponId` 时由 `CouponService` 校验归属、`AVAILABLE` 状态、有效期与使用门槛，计算 `discountCents`，并在订单创建后原子锁定为 `LOCKED`；
5. `InventoryService.reserve` 原子预占库存，库存不足返回 `INSUFFICIENT_STOCK`；
6. 创建 `PENDING_PAYMENT` 订单并写入 `order_status_log`，同时按 `ORDER_PAYMENT_TIMEOUT_MINUTES`（默认 15 分钟）写入支付截止时间 `payExpireAt`。

金额与快照字段：`totalCents` 为商品合计，`discountCents` 为实际优惠金额（不超过商品合计），应付金额为 `totalCents - discountCents`；使用优惠券时订单保存 `customerCouponId`、`couponTitle`、`couponThresholdCents`、`couponDiscountCents` 快照。优惠券规则错误码包括 `COUPON_NOT_FOUND`、`COUPON_NOT_OWNED`、`COUPON_UNAVAILABLE`、`COUPON_EXPIRED`、`COUPON_THRESHOLD_NOT_MET`；并发重复占用同一张券时仅一个订单成功，另一个事务回滚。

响应 `data` 为订单详情（包含 `items`、`statusLogs`、`payments` 以及 `payExpireAt` 支付截止时间）。

### GET /api/v1/orders

需要顾客登录态。返回当前顾客自己的订单列表（含商品明细）。

### GET /api/v1/orders/:orderId

需要顾客登录态，仅可查询自己的订单。

### POST /api/v1/orders/:orderId/cancel

需要顾客登录态。仅 `PENDING_PAYMENT` 订单可取消：状态机流转到 `CANCELLED`，写状态日志，调用 `InventoryService.release` 回补库存，并调用 `CouponService.releaseForOrder` 将订单锁定的优惠券从 `LOCKED` 释放回 `AVAILABLE`（清空 `lockedOrderId` / `lockedAt`）。

### 订单支付超时自动取消

`OrderExpiryService` 每 30 秒轮询一次（启动时也会立即扫描），查找 `status = PENDING_PAYMENT` 且 `payExpireAt <= now` 的订单并执行与用户取消相同的取消流程：在事务内条件更新 `PENDING_PAYMENT → CANCELLED`，写 `order_status_log`（备注“超时未支付自动取消”），调用 `InventoryService.release` 回补库存并调用 `CouponService.releaseForOrder` 释放优惠券。状态条件更新保证与支付回调、用户取消及重复扫描并发时仅有一次状态流转成功，不会重复释放库存或优惠券。支付截止时间由环境变量 `ORDER_PAYMENT_TIMEOUT_MINUTES` 配置（默认 15 分钟）。

### 优惠券接口（顾客端）

均需要顾客登录态，仅操作当前顾客自己的优惠券。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/v1/coupons/available` | 当前可领取的启用中优惠券（含 `remainingQuantity`、`claimedByMe`） |
| GET | `/api/v1/coupons/mine` | 我的优惠券列表（含券面信息与 `status`、`expired`、`notStarted`） |
| POST | `/api/v1/coupons/:couponId/claim` | 领取一张优惠券，每人每券限领一张 |

优惠券状态流转：`AVAILABLE`（可使用）→ `LOCKED`（下单锁定）→ `USED`（支付核销）；订单取消时 `LOCKED` → `AVAILABLE`。`expired` / `notStarted` 由有效期实时计算，不落库。

领取规则：优惠券启用且处于有效期内、库存未领完；重复领取返回 `409 COUPON_ALREADY_CLAIMED`，领完返回 `409 COUPON_SOLD_OUT`，并发领取由库存原子扣减与 `(coupon_id, customer_id)` 唯一约束防护。

### POST /api/v1/payments/wechat/callback

Mock 微信支付回调（`WECHAT_PAY_MOCK=true` 时启用）。

请求头：`x-wechatpay-signature: <hex hmac-sha256>`

签名算法（仅本地 Mock）：

```text
hex(HMAC_SHA256(WECHAT_PAY_MOCK_SECRET, `${orderNo}|${transactionId}|${amountCents}`))
```

请求体：

```json
{
  "orderNo": "20261217120000000001",
  "transactionId": "mock-tx-0001",
  "amountCents": 400
}
```

处理规则：验签失败返回 `PAYMENT_FAILED`；交易号唯一且幂等（重复回调返回原结果 `idempotent: true`）；校验支付金额与订单应付金额一致（`totalCents - discountCents`）；仅 `PENDING_PAYMENT` 可流转为 `PAID`，并写入 `order_status_log`；支付成功后调用 `CouponService.redeemForOrder` 将锁定优惠券核销为 `USED` 并记录 `usedOrderId` / `usedAt`，核销失败则整个支付事务回滚。

响应 `data`：

```json
{
  "orderNo": "20261217120000000001",
  "status": "PAID",
  "transactionId": "mock-tx-0001",
  "idempotent": false
}
```

### POST /api/v1/payments/wechat/mock-pay

需要顾客登录态，仅 `WECHAT_PAY_MOCK=true` 时可用。小程序模拟支付入口：服务端校验订单归属后，以订单应付金额 `totalCents - discountCents` 构造支付载荷，使用 Mock 密钥签名并复用支付回调逻辑完成支付（同时核销优惠券）；同一订单重复调用幂等返回原交易结果。

请求体：

```json
{ "orderId": "cuid" }
```

响应 `data` 与支付回调一致：`{ orderNo, status, transactionId, idempotent }`。订单不存在返回 `NOT_FOUND`，非待支付状态返回 `INVALID_ORDER_STATUS`。

## 管理后台接口

以下接口均需要 `Authorization: Bearer <ADMIN_TOKEN>`。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/v1/admin/stores` | 门店列表 |
| PATCH | `/api/v1/admin/stores/:storeId` | 修改营业状态 `isOpen` / 配送半径 `deliveryRadiusKm` |
| GET | `/api/v1/admin/products?storeId=xxx` | 商品与 SKU 列表（含可售库存 `stock`、已预占 `reserved`） |
| POST | `/api/v1/admin/products` | 新增商品及 SKU（`name`、`description?`、`skus[{name, priceCents, stock}]`） |
| PATCH | `/api/v1/admin/skus/:skuId` | 修改 SKU 名称、价格（分）或状态（`ON_SALE` / `OFF_SALE`） |
| PUT | `/api/v1/admin/inventories` | 调整可售库存（`storeId`、`skuId`、`stock`），不可低于已预占库存 |
| GET | `/api/v1/admin/orders?status=PAID` | 订单列表（`status` 可选） |
| GET | `/api/v1/admin/orders/:orderId` | 订单详情（含商品、状态日志、支付记录、优惠券快照） |
| POST | `/api/v1/admin/orders/:orderId/transition` | 订单履约流转，请求体 `{ "toStatus": "PICKING" \| "DELIVERING" \| "COMPLETED" }` |
| GET | `/api/v1/admin/coupons` | 优惠券列表（含已领取数 `claimedCount`、已核销数 `usedCount`） |
| POST | `/api/v1/admin/coupons` | 创建满减券：`{ title, thresholdCents, discountCents, totalQuantity, validFrom, validUntil }`，要求 `0 < discountCents < thresholdCents` 且 `validUntil > validFrom` |
| PATCH | `/api/v1/admin/coupons/:couponId` | 启用/停用优惠券：`{ "status": "ACTIVE" \| "INACTIVE" }` |
| POST | `/api/v1/admin/coupons/:couponId/issue` | 向指定顾客发放优惠券：`{ "customerId": "cuid" }`，遵循每人每券限领一张与库存约束 |
| GET | `/api/v1/admin/customers` | 顾客列表（管理端发券选择顾客使用） |

履约流转仅允许 `PAID → PICKING → DELIVERING → COMPLETED`，复用 `OrderStateMachine` 校验并写入 `order_status_log`（备注分别为“开始拣货”“开始配送”“订单完成”）。非法流转返回 `409 INVALID_ORDER_STATUS`。
