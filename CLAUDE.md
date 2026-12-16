# CLAUDE.md

## 项目概览
- 自营本地超市微信小程序，单门店/前置仓起步，3 km 即时配送。
- 链路：浏览 → 加购 → 下单（预占库存）→ 微信支付 → 拣货 → 配送 → 收货/售后。
- 目录：`apps/miniprogram` 小程序，`apps/admin` 管理后台，`apps/api` 后端，`packages/shared` 共享类型与常量。

## 技术栈
- 小程序：<Taro 4 + React + TDesign>
- 后台：<Vue 3 + Element Plus>
- 后端：<NestJS + Prisma>，MySQL 8，Redis 7，对象存储 <COS>
- 工具：pnpm、TypeScript 严格模式、ESLint、Vitest

## 常用命令
- 安装依赖：`pnpm install`
- 启动后端：`pnpm --filter api dev`
- 启动小程序：`pnpm --filter miniprogram dev:weapp`
- 检查：`pnpm lint && pnpm typecheck && pnpm test`
- 数据库迁移：`pnpm --filter api db:migrate`
- 生成接口客户端：`pnpm gen:api`
提交前必须通过 `pnpm lint && pnpm typecheck && pnpm test`。

## 领域规则
- 金额一律用整数“分”，禁止浮点数，展示层用 `formatPrice` 转换。
- 库存按“门店 + SKU”管理：下单调用 `InventoryService.reserve` 预扣，取消/超时调用 `release` 回补；禁止在业务代码里直接更新库存表。
- 订单状态只能通过 `OrderStateMachine` 流转，并写 `order_status_log`。状态：PENDING_PAYMENT、PAID、PICKING、DELIVERING、COMPLETED、CANCELLED、REFUNDING、REFUNDED。
- 价格以服务端为准：前端展示 `POST /api/v1/cart/quote` 结果，下单时服务端重新计价并保存商品快照。
- 称重商品按预估重量收款，出库按实际重量多退少补，差价生成退款单。
- 提交订单必须带 `Idempotency-Key`；支付回调必须验签且幂等（微信交易号唯一约束）。
- 优惠券：下单锁定，支付核销，取消或超时释放；规则集中在 `CouponService`。
- 下单前服务端校验：门店营业中、地址在配送围栏内、商品在售且有库存。
- 小程序与后台登录态分离；所有资源查询校验归属，不信任客户端传入的价格和身份。
- 软删除用 `deleted_at`；时间存 UTC，展示按 Asia/Shanghai。

## 代码与接口约定
- controller 只做参数校验和响应封装，业务逻辑放 service，禁止 controller 直接访问数据库。
- API 前缀 `/api/v1`，响应统一 `{ code, message, data }`，错误码在 `packages/shared/src/errors.ts`。
- 入参用 zod 校验；跨应用类型从共享包导入。
- 命名：数据库 snake_case，TS 变量 camelCase，类型 PascalCase。
- 新增或修改接口同步更新 `docs/api.md`。

## 第三方集成
- 微信：登录、手机号快速验证、支付 API v3、退款、订阅消息、发货信息录入。
- 腾讯位置服务：逆地址解析与配送围栏；同城配送：<服务商>；云打印：<服务商>。
- 回调接口必须验签并幂等；第三方调用统一封装在 `apps/api/src/integrations/`。
- 本地开发设置 `WECHAT_PAY_MOCK=true`，不连真实支付。

## 环境与密钥
- 环境变量模板见 `.env.example`，禁止提交任何密钥、证书、AppSecret。
- 未经确认不要修改生产配置和部署脚本。

## 测试与完成标准
- 计价、优惠券、订单状态机、库存预占必须有单元测试；并发扣库存要有集成测试。
- 修复 bug 先补复现测试。
- 任务完成的定义：相关测试、类型检查、lint 全部通过后再汇报。

## 红线
- 每次改动完成后，都必须创建一个对应的Git commit,以便后续追踪和回滚
- 数据库 schema 变更一律通过迁移文件，不直接改库。
- 不绕过 service 层操作库存、订单、支付数据。
- 不删除或跳过测试来让 CI 通过，不提交 TODO 占位实现。
- 不碰 `.generated/` 下的生成代码。
- 新增依赖前先说明必要性。
