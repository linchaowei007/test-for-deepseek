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

- **小程序顾客端**：请求头 `Authorization: Bearer <token>`，token 来自 `POST /api/v1/auth/dev-login`（仅 `WECHAT_LOGIN_MOCK=true` 时可用），有效期 7 天。
- **管理后台**：请求头 `Authorization: Bearer <admin-token>`，token 来自 `POST /api/v1/admin/auth/login`，有效期 12 小时。
- 两类 token 使用独立 HMAC 密钥（顾客 `AUTH_SECRET`、管理员 `ADMIN_AUTH_SECRET`）且载荷 `role` 分别为 `customer` / `admin`，不可互换：顾客 token 访问管理接口、管理员 token 访问顾客接口均返回 `401 UNAUTHORIZED`。
- 管理后台已移除静态 `ADMIN_TOKEN`，所有 `/api/v1/admin/*` 业务接口均校验管理员登录态；账号被禁用或软删除后已签发 token 立即失效。
- 小程序与后台登录态分离；订单查询校验订单归属。

### 限流与缓存（Redis）

- 后端通过 `REDIS_URL`（本地默认 `redis://localhost:6379`）连接 Redis，限流计数与缓存均在 Redis 中维护，支持多实例部署。
- 管理员登录失败锁定、售后凭证上传配额、下单、Mock 支付均使用 Redis 原子限流；超出限制返回 `429 TOO_MANY_REQUESTS`。
- 公开门店列表/门店详情、门店分类列表、门店商品列表使用 60 秒 TTL 缓存；管理端修改门店、分类、商品、SKU、库存以及下单预占/取消/超时回补库存时主动使对应缓存失效。营业状态 `effectiveOpen` 每次读取时按当前时间实时计算，不使用缓存值。

## 接口列表

### GET /api/v1/health

健康检查，实时探测 Redis 连通性并执行 MySQL `SELECT 1`。全部正常时响应 `data`：`{ "status": "ok", "redis": "ok", "database": "ok" }`；Redis 不可用时返回 `503`，消息为「Redis 不可用」；MySQL 不可用时返回 `503`，消息为「数据库不可用」。生产部署应将此接口作为存活/就绪探针。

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

查询门店信息（名称、地址、坐标、配送半径、营业时间与营业状态）。返回字段包括 `isOpen`（管理员手动营业开关）、`openTime` / `closeTime`（`HH:mm`，均为 `null` 表示全天营业，支持跨午夜时段）与 `effectiveOpen`（`isOpen && 当前 Asia/Shanghai 时间处于营业时段内`）。`effectiveOpen=false` 时下单返回 `409 STORE_CLOSED`。门店基础信息使用 Redis 缓存（60 秒 TTL），管理端修改门店后缓存主动失效；`effectiveOpen` 实时计算。

### GET /api/v1/stores

公开门店列表（小程序选择默认门店使用），返回非删除门店的基础信息（使用 Redis 缓存，管理端修改门店后失效）：

```json
[
  {
    "id": "cuid",
    "name": "本地超市演示店",
    "address": "演示路 1 号",
    "latitude": 39.9087,
    "longitude": 116.3975,
    "deliveryRadiusKm": 3,
    "isOpen": true,
    "openTime": "08:00",
    "closeTime": "22:00",
    "effectiveOpen": true
  }
]
```

### GET /api/v1/stores/:storeId/categories

查询门店可用的启用分类，按 `sortOrder` 升序返回；已停用或软删除的分类不返回。`productCount` 为分类下在售商品数（商品在售且有至少一个在售 SKU，停用分类下商品不计入）。门店不存在返回 `404 NOT_FOUND`。结果使用 Redis 缓存（60 秒 TTL），管理端分类/商品/SKU/库存写操作及库存预占变化后失效。

响应 `data`：

```json
[
  { "id": "cat-cuid", "name": "新鲜水果", "sortOrder": 20, "productCount": 12 }
]
```

### GET /api/v1/stores/:storeId/products

查询门店在售商品（仅返回在售商品与在售 SKU，以及当前可售库存）。停用或软删除分类下的商品不会展示；未分类商品在“全部”（不传 `categoryId`）中可见。结果按门店与查询条件使用 Redis 缓存（60 秒 TTL），管理端门店/分类/商品/SKU/库存写操作及下单、取消、超时回补库存后失效。

查询参数（均可选）：

| 参数 | 说明 |
| --- | --- |
| `categoryId` | 按启用分类筛选；传入停用/不存在分类返回空列表 |
| `keyword` | 按商品名称或描述模糊搜索，`%`、`_`、`\` 按字面量匹配，不当作 LIKE 通配符 |
| `page` | 页码，从 1 开始；与 `pageSize` 均不传时保持旧行为一次性返回全部商品 |
| `pageSize` | 每页数量，1–100，默认 20（只要传了 `page` 或 `pageSize` 即启用分页） |

响应 `data`（`pagination` 为新增字段，原有 `store`、`products` 字段保持兼容）：

```json
{
  "store": {
    "id": "cuid",
    "name": "本地超市演示店",
    "address": "...",
    "latitude": 39.9087,
    "longitude": 116.3975,
    "isOpen": true,
    "openTime": "08:00",
    "closeTime": "22:00",
    "effectiveOpen": true,
    "deliveryRadiusKm": 3
  },
  "products": [
    {
      "id": "cuid",
      "name": "农夫山泉 550ml",
      "description": "天然饮用水",
      "categoryId": "cat-cuid",
      "images": [
        {
          "id": "img-cuid",
          "objectKey": "products/xxxx.png",
          "url": "/api/v1/uploads/products/xxxx.png",
          "sortOrder": 0
        }
      ],
      "skus": [
        {
          "id": "cuid",
          "name": "550ml/瓶",
          "priceCents": 200,
          "pricingMode": "PIECE",
          "availableStock": 100
        },
        {
          "id": "cuid2",
          "name": "散装称重",
          "priceCents": 599,
          "pricingMode": "WEIGHT",
          "availableStock": 20
        }
      ]
    }
  ],
  "pagination": {
    "page": 1,
    "pageSize": 10,
    "total": 1,
    "totalPages": 1,
    "hasMore": false
  }
}
```

### POST /api/v1/cart/quote

需要顾客登录态。由服务端按数据库价格重新计价，返回展示用的报价明细。

请求体：

```json
{
  "storeId": "cuid",
  "items": [
    { "skuId": "cuid", "quantity": 2 },
    { "skuId": "cuid2", "quantity": 1, "estimatedWeightGrams": 650 }
  ],
  "customerCouponId": "customer-coupon-cuid"
}
```

`customerCouponId` 可选；传入时由 `CouponService` 校验归属、状态、有效期与门槛，返回优惠预览（不锁定优惠券）。不传时 `discountCents` 为 `0`、`payableCents` 等于 `totalCents`。

称重计价规则：`pricingMode = "WEIGHT"` 的 SKU 以 `priceCents` 表示每 500g 的单价（分），下单时必须传 `estimatedWeightGrams`（整数克，1-100000）且 `quantity` 必须为 `1`；金额按 `round(priceCents × estimatedWeightGrams / 500)` 计算为整数分。计件 SKU 不允许传 `estimatedWeightGrams`。

响应 `data`：

```json
{
  "storeId": "cuid",
  "lines": [
    {
      "skuId": "cuid",
      "productName": "农夫山泉 550ml",
      "skuName": "550ml/瓶",
      "productImageUrl": "/api/v1/uploads/products/xxxx.png",
      "unitPriceCents": 200,
      "pricingMode": "PIECE",
      "estimatedWeightGrams": null,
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

### 收货地址接口（顾客端）

均需要顾客登录态，仅操作当前顾客自己的地址；访问他人地址或已软删除地址统一返回 `404 NOT_FOUND`。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/v1/addresses` | 我的地址列表，默认地址优先，其次按更新时间倒序 |
| POST | `/api/v1/addresses` | 新增地址；首个地址自动设为默认，显式 `isDefault: true` 会取消其他默认地址 |
| GET | `/api/v1/addresses/:addressId` | 地址详情 |
| PATCH | `/api/v1/addresses/:addressId` | 修改地址字段（至少传一个字段）；`isDefault: true` 时保证默认地址唯一；默认地址不能传 `isDefault: false` 直接取消（返回 `400 VALIDATION_ERROR`） |
| DELETE | `/api/v1/addresses/:addressId` | 软删除地址（写入 `deletedAt` 并取消默认标记）；删除默认地址时自动将剩余地址中最近更新的一条设为默认 |
| POST | `/api/v1/addresses/:addressId/default` | 设为默认地址，同一顾客始终最多一个默认地址 |

新增/修改请求体字段：

```json
{
  "receiverName": "张三",
  "receiverPhone": "13800138000",
  "province": "北京市",
  "city": "北京市",
  "district": "东城区",
  "detail": "演示路 2 号 1 单元 101",
  "latitude": 39.9097,
  "longitude": 116.3975,
  "isDefault": true
}
```

响应地址包含 `id`、`customerId`、收件人信息、省市区、`detail`、完整地址 `fullAddress`、坐标、`isDefault`、`createdAt`、`updatedAt`。默认地址切换在事务内锁定顾客并在设置新默认前取消旧默认，避免同一顾客出现多个默认地址；默认地址只能通过设置其他地址为默认或删除当前默认地址来变更，不能直接取消。

### POST /api/v1/geo/reverse

需要顾客登录态，调用腾讯位置服务逆地址解析，入参 `{ "latitude": 39.9097, "longitude": 116.3975 }`，返回 `{ province, city, district, detail, formattedAddress, latitude, longitude }`。

本地开发设置 `TENCENT_MAP_MOCK=true` 或未配置 `TENCENT_MAP_KEY` 时走 Mock，固定返回 `北京市 / 北京市 / 东城区 / 演示路 2 号`（`formattedAddress = 北京市东城区演示路 2 号`）并回显传入坐标。真实调用封装在 `apps/api/src/integrations/tencent-map/`，配置 `TENCENT_MAP_KEY` 且关闭 Mock 后请求腾讯地图逆地址解析接口；第三方失败返回 `502 INTERNAL_ERROR`。

### POST /api/v1/orders

需要顾客登录态，且必须携带请求头 `Idempotency-Key`（同一顾客下幂等，重复提交返回同一订单）。同一顾客下单接口按 1 分钟 10 次限流（Redis 固定窗口），超限返回 `429 TOO_MANY_REQUESTS`，消息为「下单过于频繁，请稍后再试」。幂等命中（含并发重复提交）不消耗下单配额，仅新建订单计数。

请求体：

```json
{
  "storeId": "cuid",
  "items": [
    { "skuId": "cuid", "quantity": 2 },
    { "skuId": "cuid2", "quantity": 1, "estimatedWeightGrams": 650 }
  ],
  "addressId": "address-cuid",
  "remark": "可选备注",
  "customerCouponId": "customer-coupon-cuid"
}
```

收货地址支持两种方式二选一（同时提供或都不提供返回 `400 VALIDATION_ERROR`）：

- `addressId`（推荐）：服务端校验地址归属、未删除，读取地址信息并保存为订单收货快照（`receiverName`、`receiverPhone`、完整地址 `addressDetail`、`latitude`、`longitude`）；地址不存在、属于他人或已软删除返回 `404 NOT_FOUND`。
- 内联 `address`（兼容旧客户端）：`{ receiverName, receiverPhone, detail, latitude, longitude }`。

`customerCouponId` 可选，单订单最多使用一张优惠券。

服务端校验与处理：

1. 门店存在且营业中（`isOpen=true` 且当前 Asia/Shanghai 时间在 `openTime`–`closeTime` 营业时段内；`openTime`/`closeTime` 为空表示全天营业），否则返回 `409 STORE_CLOSED`；
2. 解析并校验收货地址归属，收货地址在门店配送半径内（越界返回 `400 OUT_OF_DELIVERY_RANGE`）；
3. 服务端重新计价并保存商品快照（名称、规格、单价）；
4. 传入 `customerCouponId` 时由 `CouponService` 校验归属、`AVAILABLE` 状态、有效期与使用门槛，计算 `discountCents`，并在订单创建后原子锁定为 `LOCKED`；
5. `InventoryService.reserve` 原子预占库存，库存不足返回 `INSUFFICIENT_STOCK`；
6. 创建 `PENDING_PAYMENT` 订单并写入 `order_status_log`，同时按 `ORDER_PAYMENT_TIMEOUT_MINUTES`（默认 15 分钟）写入支付截止时间 `payExpireAt`。

金额与快照字段：`totalCents` 为商品合计，`discountCents` 为实际优惠金额（不超过商品合计），应付金额为 `totalCents - discountCents`；使用优惠券时订单保存 `customerCouponId`、`couponTitle`、`couponThresholdCents`、`couponDiscountCents` 快照。优惠券规则错误码包括 `COUPON_NOT_FOUND`、`COUPON_NOT_OWNED`、`COUPON_UNAVAILABLE`、`COUPON_EXPIRED`、`COUPON_THRESHOLD_NOT_MET`；并发重复占用同一张券时仅一个订单成功，另一个事务回滚。

响应 `data` 为订单详情（包含 `items`、`statusLogs`、`payments`、`refundOrders`、`supplements` 以及 `payExpireAt` 支付截止时间）。`items` 保存 `pricingMode`、`estimatedWeightGrams`、`productImageUrl`（下单时商品主图快照，后续商品换图或删除图片不影响历史订单展示）以及拣货后的 `actualWeightGrams`、`actualSubtotalCents` 快照。

### GET /api/v1/orders

需要顾客登录态。返回当前顾客自己的订单列表（含商品明细）。

### GET /api/v1/orders/:orderId

需要顾客登录态，仅可查询自己的订单。订单详情在发货后会返回配送信息：`deliveryProvider`、`deliveryOrderId`、`waybillNo`、`courierName`、`courierPhone`、`deliveryRequestedAt`；同时返回拣货单打印记录 `pickingSlipPrintedAt`、`pickingSlipReprintCount` 与订阅消息记录 `subscribeMessages`（按创建时间升序）。`subscribeMessages` 仅返回面向顾客的公开视图字段 `template`、`title`、`content`、`status`、`sentAt`、`createdAt`，不暴露 `openid`、`provider`、`providerMessageId`、`errorMessage`、`idempotencyKey`、`templateId`、`page`、`data`、重试次数等内部字段。小程序订单详情在存在配送信息时展示骑手、运单号、配送方式与发货时间，并在存在消息记录时展示“消息通知”卡片（标题、内容、发送中/已发送/发送失败状态与时间）。

### POST /api/v1/orders/:orderId/confirm-receipt

需要顾客登录态，仅可确认自己的订单（他人订单返回 `404 NOT_FOUND`）。`DELIVERING` 状态订单会校验 `OrderStateMachine` 后条件更新为 `COMPLETED` 并写入 `order_status_log`（备注“用户确认收货”）。重复或并发请求幂等返回同一订单详情（HTTP 200），仅首次请求流转状态并写一条状态日志；订单存在待处理退款单（`PENDING`）时返回 `409 CONFLICT`；其他非 `DELIVERING` / `COMPLETED` 状态返回 `409 INVALID_ORDER_STATUS`。响应 `data` 为订单详情。

### POST /api/v1/orders/:orderId/cancel

需要顾客登录态。仅 `PENDING_PAYMENT` 订单可取消：状态机流转到 `CANCELLED`，写状态日志，调用 `InventoryService.release` 回补库存，并调用 `CouponService.releaseForOrder` 将订单锁定的优惠券从 `LOCKED` 释放回 `AVAILABLE`（清空 `lockedOrderId` / `lockedAt`）。

### 订单支付超时自动取消

`OrderExpiryService` 每 30 秒轮询一次（启动时也会立即扫描），查找 `status = PENDING_PAYMENT` 且 `payExpireAt <= now` 的订单并执行与用户取消相同的取消流程：在事务内条件更新 `PENDING_PAYMENT → CANCELLED`，写 `order_status_log`（备注“超时未支付自动取消”），调用 `InventoryService.release` 回补库存并调用 `CouponService.releaseForOrder` 释放优惠券。状态条件更新保证与支付回调、用户取消及重复扫描并发时仅有一次状态流转成功，不会重复释放库存或优惠券。支付截止时间由环境变量 `ORDER_PAYMENT_TIMEOUT_MINUTES` 配置（默认 15 分钟）。

### 配送中超时自动确认收货

`OrderExpiryService` 在每轮 30 秒扫描中同时处理配送中超时订单（与支付超时扫描相互独立，一项失败不影响另一项），查找 `status = DELIVERING`、发货时间超过 `ORDER_AUTO_COMPLETE_HOURS`（默认 24 小时；设为 `0` 关闭）且不存在 `PENDING` 退款单的订单：以 `deliveryRequestedAt` 为起算时间（历史订单缺失该字段时回退到 `updatedAt`），在事务内加锁并通过 `OrderStateMachine` 条件更新 `DELIVERING → COMPLETED`，写入 `order_status_log`（备注“系统超时自动确认收货”）。扫描查询直接排除存在 `PENDING` 退款单的订单，避免待处理退款长期占用批次或反复命中，待退款处理完成后再由后续扫描自动完成；管理端“售后退款”列表会对超过 24 小时未处理的待处理退款显示超时提醒与“超时未处理”标签。与用户确认收货并发时仅有一次状态流转成功并只写一条 `COMPLETED` 日志，重复扫描不会重复写日志。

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

处理规则：验签失败返回 `PAYMENT_FAILED`；交易号唯一且幂等（重复回调返回原结果 `idempotent: true`）；校验支付金额与订单应付金额一致（`totalCents - discountCents`）；`PENDING_PAYMENT` 可流转为 `PAID`，并写入 `order_status_log`；支付成功后调用 `CouponService.redeemForOrder` 将锁定优惠券核销为 `USED` 并记录 `usedOrderId` / `usedAt`，核销失败则整个支付事务回滚。

迟到支付兜底：微信回调到达时若订单已因取消或超时变为 `CANCELLED`，不能拒绝已到账的支付；服务端会记录 `Payment` 与状态日志（备注“订单取消后支付到账，自动发起退款”），并创建 `type = LATE_PAYMENT` 的退款单自动走退款流程，订单保持 `CANCELLED`，响应额外返回 `autoRefundNo`。退款单通过 `sourceTransactionId` 关联来源支付交易号：同一交易号重复回调仍幂等返回 `idempotent: true`，不会重复生成退款单；同一已取消订单收到多笔不同交易号的迟到支付时，每笔分别生成对应的自动退款单。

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

需要顾客登录态，仅 `WECHAT_PAY_MOCK=true` 时可用。小程序模拟支付入口：服务端校验订单归属后，以订单应付金额 `totalCents - discountCents` 构造支付载荷，使用 Mock 密钥签名并复用支付回调逻辑完成支付（同时核销优惠券）；同一订单重复调用幂等返回原交易结果。同一顾客按 1 分钟 10 次限流，超限返回 `429 TOO_MANY_REQUESTS`，消息为「支付请求过于频繁，请稍后再试」。

请求体：

```json
{ "orderId": "cuid" }
```

响应 `data` 与支付回调一致：`{ orderNo, status, transactionId, idempotent }`。订单不存在返回 `NOT_FOUND`，非待支付状态返回 `INVALID_ORDER_STATUS`。

### 售后退款接口（顾客端）

需要顾客登录态，仅可操作自己的订单。

#### POST /api/v1/refunds/evidence-images

上传售后凭证图片。需要顾客登录态，请求体为 base64 JSON（不支持 multipart）：

```json
{ "data": "data:image/png;base64,..." }
```

服务端复用对象存储抽象，将图片保存到 `refunds/<uuid>.<ext>`；按文件头魔数校验仅支持 JPEG / PNG / WebP，单张不超过 2MB，其他类型或超限返回 `400 VALIDATION_ERROR`。按顾客限流：同一顾客 1 分钟内最多 10 次、24 小时内最多 50 次，由 Redis 原子计数（分钟/日窗口）执行，超限返回 `429 TOO_MANY_REQUESTS`（图片校验失败不消耗配额，存储写入失败会回滚配额），被拒绝的请求不会写入存储。`refund_evidence_uploads` 继续记录上传历史用于审计与过期清理。响应 `data`：`{ objectKey, url, contentType, size }`。

#### POST /api/v1/orders/:orderId/refunds

申请退款或取消并退款。

请求体（字段均可选）：

```json
{
  "cancelAndRefund": true,
  "amountCents": 500,
  "reason": "商品破损",
  "evidenceObjectKeys": ["refunds/xxxx.png"]
}
```

规则：

- 可退款订单状态：`PAID`、`PICKING`、`DELIVERING`、`COMPLETED`；`PENDING_PAYMENT`、`CANCELLED`、`REFUNDING`、`REFUNDED` 返回 `409 INVALID_ORDER_STATUS`。
- `cancelAndRefund: true`：仅 `PAID`（已支付且未拣货）可直接退款，金额必须等于剩余可退金额（未传时默认全额），创建 `CUSTOMER_CANCEL` 退款单并立即退款；若订单已拣货返回 `INVALID_ORDER_STATUS`。
- 普通售后申请：创建 `AFTER_SALE`、`PENDING` 状态的退款单，订单状态暂不变更，由管理端审核；`amountCents` 未传时默认剩余可退金额。
- 金额上限：同一订单所有 `PENDING` + `SUCCESS` 退款单累计不得超过实付金额 `totalCents - discountCents`，超出返回 `400 REFUND_AMOUNT_EXCEEDED`。订单存在待处理退款申请时再次申请返回 `409 CONFLICT`。
- 售后凭证 `evidenceObjectKeys` 最多 6 张、不可重复，每项必须以 `refunds/` 开头且指向已上传存在的对象，否则返回 `400 VALIDATION_ERROR`；凭证按数组顺序保存到 `refund_evidence_images`，退款单响应返回 `evidenceImages: [{ id, objectKey, url, sortOrder }]`。

响应 `data` 为退款单（含 `refundNo`、`type`、`status`、`amountCents`、`providerRefundNo`、`orderStatus` 等）。

#### GET /api/v1/refunds/mine

返回当前顾客的退款单列表（含订单号、订单状态及凭证图片 `evidenceImages`）。

#### POST /api/v1/refunds/wechat/callback

Mock 微信退款回调（`WECHAT_PAY_MOCK=true` 时启用）。

请求头：`x-wechatpay-signature: <hex hmac-sha256>`

签名算法（仅本地 Mock）：

```text
hex(HMAC_SHA256(WECHAT_PAY_MOCK_SECRET, `${refundNo}|${providerRefundNo}|${amountCents}|${status}`))
```

请求体：

```json
{
  "refundNo": "RF20261217120000000001",
  "providerRefundNo": "mock-refund-RF20261217120000000001",
  "amountCents": 500,
  "status": "SUCCESS"
}
```

处理规则：验签失败返回 `401 PAYMENT_FAILED`；校验退款金额；`providerRefundNo` 唯一；重复回调返回 `idempotent: true` 且不重复变更订单状态或写状态日志。退款成功时按累计成功退款金额判断：累计等于实付金额则 `REFUNDING → REFUNDED`；部分退款则按退款单在进入 `REFUNDING` 时记录的实际前态 `fromStatus` 恢复订单状态（如 `PAID` / `PICKING` / `DELIVERING` / `COMPLETED`）以便后续履约或继续退款；退款失败时同样恢复该实际前态。`LATE_PAYMENT` 退款不改变已取消订单的状态。

### 称重商品多退少补

- SKU 通过 `pricingMode` 区分 `PIECE`（计件）与 `WEIGHT`（称重，`priceCents` 为每 500g 单价，分）。
- 下单按 `estimatedWeightGrams` 预估重量计价，订单项保存预估重量与预估小计；库存按 1 份预占。
- 管理端在订单 `PICKING` 状态录入实际重量后按 `round(unitPriceCents × actualWeightGrams / 500)` 计算实际小计：
  - 实际小计低于预估：生成 `WEIGHT_DIFFERENCE` 退差退款单，自动走退款流程；退差金额按 `min(-差价, 剩余可退金额)` 封顶（使用优惠券等导致原价高于实付时不会超过实付余额），剩余可退为 0 时跳过退款单但仍记录实称重量。
  - 实际小计高于预估：生成 `supplement_charges` 补差单（`PENDING_PAYMENT`），本地可通过 Mock 收款接口完成收款。
  - 实际小计相等：仅记录实称重量。
- 每个称重订单项只允许录入一次实际重量，重复录入返回 `409 CONFLICT`，不会重复生成退款单或补差单。
- 订单从 `PICKING → DELIVERING` 前必须完成所有称重商品的实际重量录入且补差单已收款，否则返回 `409 INVALID_WEIGHT_RECORD`。

## 管理后台接口

### POST /api/v1/admin/auth/login

管理员登录。请求体：

```json
{ "username": "admin", "password": "dev-admin-password" }
```

登录成功返回 `data`：

```json
{
  "token": "<admin-token>",
  "admin": { "id": "cuid", "username": "admin", "role": "ADMIN" },
  "expiresAt": "2026-12-18T03:35:00.000Z"
}
```

用户名不存在、密码错误、账号被禁用或已软删除统一返回 `401 UNAUTHORIZED`，消息均为「用户名或密码错误」，避免枚举账号；用户名不存在时也会执行一次固定的 scrypt 假哈希校验，避免通过响应耗时枚举账号。连续登录失败 5 次（按用户名 + 来源 IP 计数，15 分钟窗口）后返回 `429 TOO_MANY_REQUESTS`，消息为「登录失败次数过多，请稍后再试」，成功登录会清空失败计数。失败计数与锁定状态保存在 Redis，多实例共享。角色取值为 `ADMIN` / `STAFF`。初始管理员由 `pnpm --filter api db:seed` 根据环境变量 `ADMIN_SEED_USERNAME`、`ADMIN_SEED_PASSWORD` 幂等创建（开发环境默认 `admin` / `dev-admin-password`，生产环境必须显式配置且首次登录后修改密码）。

### GET /api/v1/admin/auth/me

需要管理员登录态，返回当前管理员 `{ "id": "cuid", "username": "admin", "role": "ADMIN" }`。

### POST /api/v1/admin/auth/change-password

需要管理员登录态（`ADMIN` / `STAFF` 均可修改自己的密码）。请求体：

```json
{ "currentPassword": "dev-admin-password", "newPassword": "NewPassword123!" }
```

新密码至少 8 位且不能与当前密码相同；当前密码错误返回 `400 VALIDATION_ERROR`。成功返回 `{ "updated": true }`。

### 管理员账号管理（仅 ADMIN）

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/v1/admin/accounts` | 管理员账号列表（不返回密码哈希，已软删除账号不展示） |
| POST | `/api/v1/admin/accounts` | 创建管理员账号：`{ username, password, role? }`，`password` 至少 8 位，`role` 默认 `STAFF`；用户名重复返回 `409 CONFLICT` |
| PATCH | `/api/v1/admin/accounts/:accountId` | 修改角色或启停状态：`{ role?, isActive? }`；不能停用自己或修改自己的角色 |
| POST | `/api/v1/admin/accounts/:accountId/reset-password` | 重置指定账号密码：`{ newPassword }`，至少 8 位 |

角色权限：`ADMIN` 可访问全部管理接口；`STAFF` 可查看门店与商品、查看和履约订单（开始拣货/配送/完成）、录入称重、收取称重补差，以及修改自己的密码。商品/SKU 新增修改、商品图片上传与丢弃、商品分类管理、库存调整、优惠券管理与发券、退款查看与处理、门店配置、顾客列表和管理员账号管理仅 `ADMIN` 可用；越权调用返回 `403 FORBIDDEN`。

以下接口均需要管理员登录态 `Authorization: Bearer <admin-token>`（`POST /api/v1/admin/auth/login` 除外），角色限制见上。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/v1/admin/stores` | 门店列表 |
| PATCH | `/api/v1/admin/stores/:storeId` | 修改营业状态 `isOpen` / 配送半径 `deliveryRadiusKm` / 营业时间 `openTime`、`closeTime`（`HH:mm`，必须同时提交；均为 `null` 表示全天营业；支持跨午夜且两者不能相同；格式非法返回 `400 VALIDATION_ERROR`） |
| GET | `/api/v1/admin/categories` | 商品分类列表（仅 `ADMIN`，含停用分类、排序 `sortOrder`、启用状态 `enabled`、未删除商品数 `productCount`） |
| POST | `/api/v1/admin/categories` | 新增分类（仅 `ADMIN`）：`{ name, sortOrder?, enabled? }`，`sortOrder` 默认 0、`enabled` 默认 true；启用中的分类名称不可重复（忽略首尾空格与大小写），重名返回 `409 CONFLICT` |
| PATCH | `/api/v1/admin/categories/:categoryId` | 修改分类名称、排序或启停状态（仅 `ADMIN`）：`{ name?, sortOrder?, enabled? }`；改名与其他启用分类重名返回 `409 CONFLICT` |
| DELETE | `/api/v1/admin/categories/:categoryId` | 删除分类（仅 `ADMIN`，软删除）：保留商品并将其 `categoryId` 置空（改为未分类），返回 `{ id, name, uncategorizedProductCount }` |
| GET | `/api/v1/admin/products?storeId=xxx` | 商品与 SKU 列表（含 `images` 图片列表、`categoryId` / `category` 分类信息、`pricingMode`、可售库存 `stock`、已预占 `reserved`） |
| POST | `/api/v1/admin/products` | 新增商品及 SKU（`name`、`description?`、`categoryId?`、`imageObjectKeys?`、`skus[{name, priceCents, pricingMode?, stock}]`），`categoryId` 可为 `null` 表示未分类；`imageObjectKeys` 按数组顺序作为图片排序，第一张为封面，键必须以 `products/` 开头 |
| PATCH | `/api/v1/admin/products/:productId` | 修改商品名称、描述、分类、上下架状态或图片列表（`name?`、`description?`、`categoryId?`、`status?`、`imageObjectKeys?`）；`categoryId: null` 清空分类；`imageObjectKeys` 传空数组表示清空图片，传新顺序表示重排；键必须以 `products/` 开头，并发更新按商品行锁串行执行 |
| POST | `/api/v1/admin/uploads/images` | 上传商品图片（仅 `ADMIN`）：请求体 `{ "data": "<base64 或 data URL>" }`，按文件头校验 JPEG/PNG/WebP 且不超过 2MB，返回 `{ objectKey, url, contentType, size }` |
| DELETE | `/api/v1/admin/uploads/images` | 丢弃未保存的上传图片（仅 `ADMIN`）：请求体 `{ "objectKeys": ["products/xxx.png"] }`，最多 20 个、不可重复；仅删除未被 `product_images` 或历史订单 `order_items.product_image_url` 引用的对象，返回 `{ deleted, retained }` |
| PATCH | `/api/v1/admin/skus/:skuId` | 修改 SKU 名称、价格（分）、计价方式（`PIECE` / `WEIGHT`）或状态（`ON_SALE` / `OFF_SALE`） |
| PUT | `/api/v1/admin/inventories` | 调整可售库存（`storeId`、`skuId`、`stock`），不可低于已预占库存 |
| GET | `/api/v1/admin/orders?status=PAID` | 订单列表（`status` 可选） |
| GET | `/api/v1/admin/orders/:orderId` | 订单详情（含商品、状态日志、支付记录、优惠券快照） |
| POST | `/api/v1/admin/orders/:orderId/transition` | 订单履约流转，请求体 `{ "toStatus": "PICKING" \| "DELIVERING" \| "COMPLETED" }`；`DELIVERING` 等价发货，会调用同城配送适配层下单并生成 `waybillNo`、`deliveryOrderId`、`courierName`、`courierPhone`、`deliveryRequestedAt` |
| POST | `/api/v1/admin/orders/:orderId/picking-slip/print` | 打印/重打拣货单（仅 `PICKING` 状态），调用云打印适配层并记录 `pickingSlipPrintedAt` 与 `pickingSlipReprintCount`，返回 `{ order, slip, print }` |
| POST | `/api/v1/admin/orders/:orderId/items/:itemId/weight` | 拣货中录入称重商品实际重量，请求体 `{ "actualWeightGrams": 400 }`，返回预估/实际小计、差价、退差退款单或补差单 |
| POST | `/api/v1/admin/supplements/:chargeId/mock-pay` | 本地 Mock 收取称重补差（`WECHAT_PAY_MOCK=true`），幂等返回补差单；同一补差单按 1 分钟 10 次限流，超限返回 `429 TOO_MANY_REQUESTS` |
| GET | `/api/v1/admin/refunds?status=PENDING` | 退款单列表（`status` 可选 `PENDING` / `SUCCESS` / `FAILED`），含订单号、订单状态及凭证图片 `evidenceImages`（含 `url`） |
| GET | `/api/v1/admin/refunds/:refundId` | 退款单详情（含订单摘要与凭证图片 `evidenceImages`），不存在返回 `404 NOT_FOUND` |
| POST | `/api/v1/admin/refunds` | 管理端发起并立即处理退款：`{ orderId, amountCents, reason? }` |
| POST | `/api/v1/admin/refunds/:refundId/approve` | 审核通过待处理退款单并调用退款（幂等） |
| POST | `/api/v1/admin/refunds/:refundId/reject` | 驳回待处理退款单：`{ reason? }`，状态置为 `FAILED`；`LATE_PAYMENT` 自动退款不可驳回 |
| GET | `/api/v1/admin/coupons` | 优惠券列表（含已领取数 `claimedCount`、已核销数 `usedCount`） |
| POST | `/api/v1/admin/coupons` | 创建满减券：`{ title, thresholdCents, discountCents, totalQuantity, validFrom, validUntil }`，要求 `0 < discountCents < thresholdCents` 且 `validUntil > validFrom` |
| PATCH | `/api/v1/admin/coupons/:couponId` | 启用/停用优惠券：`{ "status": "ACTIVE" \| "INACTIVE" }` |
| POST | `/api/v1/admin/coupons/:couponId/issue` | 向指定顾客发放优惠券：`{ "customerId": "cuid" }`，遵循每人每券限领一张与库存约束 |
| GET | `/api/v1/admin/customers` | 顾客列表（管理端发券选择顾客使用） |

## 商品图片与对象存储

- 存储驱动由 `STORAGE_DRIVER` 选择，默认 `local`：文件保存在 `apps/api/var/uploads`（已加入 `.gitignore`），通过 `GET /api/v1/uploads/:folder/:filename` 只读访问，接口仅允许真实存在于上传目录内的图片对象并防路径穿越；设置 `STORAGE_DRIVER=cos` 及 `COS_SECRET_ID`、`COS_SECRET_KEY`、`COS_BUCKET`、`COS_REGION`（可选 `COS_PUBLIC_BASE_URL`）后切换到腾讯云 COS。
- 图片元数据保存在 `product_images`（`product_id`、`object_key`、`sort_order`）；商品列表/门店商品列表按 `sortOrder` 升序返回 `images`，`url` 为本地相对路径或 COS 完整 URL。售后凭证图片以相同方式保存到 `refund_evidence_images`（`refund_order_id`、`object_key`、`sort_order`），退款接口返回 `url`；小程序申请售后时最多上传 6 张、单张不超过 2MB，管理端退款列表、订单详情退款记录和退款详情弹窗可查看缩略图并预览。`GET /api/v1/uploads/:folder/:filename` 同样只读提供 `refunds/` 下的凭证图片。
- 管理端上传使用 base64 JSON（`POST /api/v1/admin/uploads/images`），服务端按文件头识别 JPEG/PNG/WebP，拒绝其他类型和超过 2MB 的文件；不引入 multipart 依赖。`imageObjectKeys` 最多 9 张、不可重复，必须以 `products/` 开头且指向已上传存在的对象；`DELETE /api/v1/admin/uploads/images` 同样只接受 `products/` 开头的键。
- 管理后台取消新增/编辑商品弹窗或移除尚未保存的新上传图片时，会调用 `DELETE /api/v1/admin/uploads/images` 立即丢弃未被引用的对象；若对象已被商品或历史订单引用则保留并在 `retained` 返回。服务中断等原因遗留的孤儿文件可用 `pnpm --filter api storage:cleanup-orphans -- --dry-run` 预览、再用 `pnpm --filter api storage:cleanup-orphans` 清理：仅删除早于保留时长（默认 1440 分钟，可用 `--min-age-minutes=60` 或环境变量 `ORPHAN_UPLOAD_MIN_AGE_MINUTES` 覆盖）且未被 `product_images`、历史订单快照或 `refund_evidence_images` 引用的本地图片文件。
- 商品图片更新在事务内先对商品行加 `SELECT ... FOR UPDATE` 锁并重新读取当前图片，再做删除/重建，并发更新会串行执行，避免唯一约束冲突；被移除图片的孤儿对象清理在事务提交后执行。
- 售后凭证上传配额由 Redis 原子计数（1 分钟/24 小时窗口）执行，`refund_evidence_uploads` 保留上传历史用于审计：每次上传会清理该顾客早于 1 天的历史记录，也可用 `pnpm --filter api refunds:cleanup-evidence-uploads -- --dry-run` 预览并清理全局过期记录（默认保留 24 小时，可用 `--retention-hours=24` 调整）。分类名称因软删除不建唯一索引，改为应用层事务内串行校验；已软删除分类的名称可以重新使用。
- 下单时 `OrderItem.productImageUrl` 保存商品主图快照。商品移除或更换图片时，若对象仍被任一历史订单引用则保留对象文件，历史订单图片继续可访问；未被引用的对象文件会被清理。
- 从本地存储切换到 COS：先配置 `STORAGE_DRIVER=cos` 及 `COS_*`（建议先备份数据库与 `STORAGE_LOCAL_DIR` 目录），执行 `pnpm --filter api storage:migrate -- --dry-run` 预览，再执行 `pnpm --filter api storage:migrate` 完成一次性迁移。脚本会把本地 `STORAGE_LOCAL_DIR`（默认 `apps/api/var/uploads`）中的图片上传到 COS（已存在对象跳过），并把订单明细中仍指向 `/api/v1/uploads/...` 的快照 URL 回填为 COS 公开 URL；`product_images` 只保存 `objectKey`，切换驱动后自动使用新 URL。脚本可重复执行（幂等）；本地缺失文件会列入 `missingObjects`、对应订单快照保持原 URL 不变，并以非零退出码提示。

履约流转仅允许 `PAID → PICKING → DELIVERING → COMPLETED`（管理端专用固定流转表，`REFUNDING` 等非履约状态一律拒绝），复用 `OrderStateMachine` 校验并写入 `order_status_log`（备注分别为“开始拣货”“开始配送”“订单完成”）。非法流转返回 `409 INVALID_ORDER_STATUS`；订单存在 `PENDING` 退款单时返回 `409 CONFLICT`。存在未录入实称的称重商品或未收款的补差单时，`PICKING → DELIVERING` 返回 `409 INVALID_WEIGHT_RECORD`。

### 云打印拣货单与同城配送 Mock

- 适配层位于 `apps/api/src/integrations/cloud-print/` 与 `apps/api/src/integrations/delivery/`，分别由 `CLOUD_PRINT_MOCK=true`、`DELIVERY_MOCK=true` 开启本地 Mock；未开启时调用返回 `501 CLOUD_PRINT_FAILED` / `501 DELIVERY_FAILED`，本地开发在 `.env` 中默认开启。
- `POST /api/v1/admin/orders/:orderId/picking-slip/print`（`ADMIN` / `STAFF`）：仅 `PICKING` 状态订单可打印，其他状态返回 `409 INVALID_ORDER_STATUS`。首次打印将 `pickingSlipPrintedAt` 记为打印时间、`pickingSlipReprintCount` 保持 `0`；之后每次打印更新时间并递增重打次数。返回的 `print` 包含 `provider`、`jobId`、`printedAt`、`isReprint`、`printCount`（第几次打印）与 `reprintCount`，`slip` 为门店、订单、收货人与商品明细快照。云打印适配层调用在数据库事务外执行，以 `picking-slip:<orderNo>:<printCount>` 作为幂等键；事务内仅对订单行加锁并用 `pickingSlipPrintedAt`、`pickingSlipReprintCount` 条件更新，并发打印冲突时自动重试，保证重打次数不丢失。云打印失败时不会写入打印时间或重打次数。
- 管理端点击“发货”即调用 `POST /api/v1/admin/orders/:orderId/transition`（`toStatus = DELIVERING`）：先校验状态、待处理退款与称重记录，再在事务外调用配送适配层（以订单号 `orderNo` 作为幂等键，超时重试复用同一配送单，避免遗留重复配送单）；随后在短事务内对订单行加锁并复核状态，写入 `deliveryProvider`（Mock 为 `DELIVERY_MOCK`）、`deliveryOrderId`、`waybillNo`（Mock 形如 `MOCK` + 幂等键哈希前 16 位）、`courierName`、`courierPhone`、`deliveryRequestedAt` 以及状态日志。并发重复发货仅一次成功，其余返回 `409 INVALID_ORDER_STATUS`；配送下单失败时订单保持 `PICKING` 且不产生运单号，管理端提示「发货失败：<原因>」。
- Mock 适配层使用注入的 `StoreClock` 生成打印/下单时间，并按幂等键缓存结果：相同幂等键重复调用返回同一任务号/运单号与时间。Mock 幂等缓存为进程内有界缓存（最多 1000 条、24 小时过期，超限时淘汰最早条目），避免长期运行内存持续增长；进程重启或条目过期后幂等缓存失效。管理端订单列表与详情展示打印时间/重打次数、运单号与骑手信息；拣货单打印后弹窗展示云打印任务号与拣货单内容。顾客端 `GET /api/v1/orders/:orderId` 返回同一组配送字段，小程序订单详情展示骑手、运单号、配送方式与发货时间。

### 微信订阅消息 Mock

- 适配层位于 `apps/api/src/integrations/wechat-subscribe/`，由 `WECHAT_SUBSCRIBE_MOCK=true` 开启本地 Mock；driver 只负责发送，`WechatSubscribeService` 负责模板内容、落库、日志与幂等去重。后续切换真实接口时替换 driver 实现即可，业务节点无需改动。
- 触发节点：支付成功（`PAYMENT_SUCCESS`）、管理端发货（`DELIVERY_SHIPPED`，含运单号、骑手与骑手电话）、配送超时自动确认收货（`ORDER_AUTO_COMPLETED`）、退款成功（`REFUND_COMPLETED`，覆盖取消退款、售后退款、称重退差与取消后到账自动退款）。手动确认收货不发送。
- 模板类型 `PAYMENT_SUCCESS` / `DELIVERY_SHIPPED` / `ORDER_AUTO_COMPLETED` / `REFUND_COMPLETED` 的模板 ID 可分别通过 `WECHAT_SUBSCRIBE_TEMPLATE_*` 配置，未配置时 Mock 使用 `MOCK_TPL_<模板类型>`。
- 每次发送写入 `wechat_subscribe_messages`：包含订单、顾客、模板类型、标题、摘要内容、跳转页面、模板字段 `data`、状态（`PENDING` / `SENT` / `FAILED`）、服务商、第三方消息 ID、`openid`、失败原因、尝试次数 `attempts`、最近尝试时间 `lastAttemptAt`、下次重试时间 `nextAttemptAt` 与发送时间。幂等键分别为 `PAYMENT_SUCCESS:<orderId>`、`DELIVERY_SHIPPED:<orderId>`、`ORDER_AUTO_COMPLETED:<orderId>`、`REFUND_COMPLETED:<refundNo>`，重复触发或并发回调不会重复发送。
- 通知在订单/退款事务提交后发送，属于 best-effort：driver 或消息落库失败只记录 `FAILED` 或错误日志，不影响支付、发货、自动收货与退款主流程。Mock 开关关闭时 Mock driver 返回未配置错误，消息记录为 `FAILED`（失败原因「微信订阅消息服务未配置」）。
- 失败消息自动重试：`WechatSubscribeRetryService` 复用订单超时扫描的轮询模式，启动时立即扫描并按 `WECHAT_SUBSCRIBE_RETRY_INTERVAL_SECONDS`（默认 30 秒，设为 `0` 关闭）轮询 `FAILED` 且 `attempts < WECHAT_SUBSCRIBE_MAX_ATTEMPTS`（默认 3）且在 `nextAttemptAt` 到期的消息。重试在事务内对消息行加 `FOR UPDATE` 锁并原子更新为 `PENDING`、递增 `attempts`，避免多实例重复发送；发送成功更新为 `SENT` 并清空失败原因与下次重试时间，仍失败则恢复 `FAILED` 并按 `WECHAT_SUBSCRIBE_RETRY_DELAY_SECONDS`（默认 30 秒）做指数退避（上限 30 分钟），达到最大次数后 `nextAttemptAt` 置空不再重试。重试只读取 `FAILED` 记录，幂等键保持不变，已发送消息不会被再次发送。
- 支付回调、发货、自动确认收货与退款接口响应结构不变；顾客端订单详情 `subscribeMessages` 只返回公开视图字段（`template`、`title`、`content`、`status`、`sentAt`、`createdAt`），内部字段仅保存在数据库，小程序展示“消息通知”卡片。

订单状态机同时支持退款恢复流转：`PAID/PICKING/DELIVERING/COMPLETED → REFUNDING → REFUNDED`（全额退款完成）；部分退款成功或退款失败时允许 `REFUNDING` 恢复到进入退款前的实际订单状态。退款单创建后进入 `REFUNDING` 时，会把 `fromStatus` 更新为当时的实际前态，后续驳回或部分退款只恢复到这个状态，避免把已完成订单回退到更早状态。`PENDING_PAYMENT`、`CANCELLED` 等状态不允许发起退款流转。部分退款、驳回退款、退款失败回调恢复订单状态时，订单进度日志备注使用中文状态名（如「拣货中」「已支付」），不展示英文状态枚举。
