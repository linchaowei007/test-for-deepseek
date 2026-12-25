# test-for-deepseek

自营本地超市微信小程序项目（单门店/前置仓起步，3 km 即时配送）。项目规范见 [CLAUDE.md](CLAUDE.md)。

## 目录结构

- `apps/miniprogram`：微信小程序（Taro 4 + React + TDesign）
- `apps/admin`：管理后台（Vue 3 + Vite + Element Plus）
- `apps/api`：后端服务（NestJS + Prisma）
- `packages/shared`：共享类型、常量与工具（错误码、`formatPrice`、订单状态）
- `docs/api.md`：接口文档

## 环境要求

- Node.js >= 20、pnpm 12
- Docker Desktop（用于本地 MySQL 8 与 Redis 7）

## 初始化

```bash
pnpm install
pnpm --filter @supermarket/shared build
cp .env.example apps/api/.env
pnpm --filter api db:generate
```

启动本地基础设施（需先启动 Docker Desktop）：

```bash
docker compose up -d
```

执行数据库迁移并写入演示数据（演示门店 + 2 个示例商品/SKU + 默认管理员）：

```bash
pnpm --filter api db:migrate
pnpm --filter api db:seed
```

种子脚本会按 `ADMIN_SEED_USERNAME`、`ADMIN_SEED_PASSWORD` 幂等创建默认管理员（开发环境默认 `admin` / `dev-admin-password`，生产环境必须显式配置并在首次登录后修改密码）。

## 开发命令

```bash
pnpm --filter api dev          # 启动后端 http://localhost:3001/api/v1/health
pnpm --filter admin dev        # 启动管理后台 http://localhost:5173
pnpm --filter miniprogram dev:weapp  # 监听编译小程序到 apps/miniprogram/dist
```

管理后台使用独立的账号密码登录（`POST /api/v1/admin/auth/login`），登录 token 保存在浏览器 `localStorage`，有效期 12 小时，与小程序顾客 token 使用不同密钥且不可互换；已移除打包进前端的静态 `VITE_ADMIN_TOKEN` / `ADMIN_TOKEN`。管理后台支持 `ADMIN` / `STAFF` 角色权限、修改自己的密码、管理员账号管理（新建、启停、改角色、重置密码），登录接口带失败频控与计时旁路防护。管理接口细节见 [docs/api.md](docs/api.md)。

## MVP 已实现功能

- 商品与 SKU 管理、门店可售库存管理（最小管理后台页面）
- 商品分类与搜索：`Category` 模型（名称、排序、启停、软删除）与商品可选分类；启用分类名称应用层去重（事务内串行校验，软删除后可复用名称）；管理端分类 CRUD、商品创建/编辑选择分类，删除分类保留商品并改为未分类；顾客端 `GET /stores/:storeId/categories` 返回启用分类及商品数，`GET /stores/:storeId/products` 支持 `categoryId`、`keyword`（转义 `%/_/\`）、`page/pageSize` 分页，停用分类商品不展示、未分类商品在“全部”中可见；小程序首页横向分类 tab、搜索框、分页加载与“没有找到相关商品”空状态
- 商品图片：本地对象存储驱动（`STORAGE_DRIVER=local` 存至 `apps/api/var/uploads`，预留 `STORAGE_DRIVER=cos` + `COS_*` 切换）、管理端 base64 上传/预览/删除/排序、商品与门店接口返回图片、下单保存商品图片快照；小程序首页、商品详情头图、购物车/结算缩略图、订单列表与详情展示图片；取消弹窗自动丢弃未保存上传图片，提供孤儿文件清理与本地到 COS 的一次性迁移/订单快照回填脚本
- 管理后台订单列表、订单详情（商品/状态日志/支付记录/优惠券快照）与履约流转（开始拣货 → 发货 → 完成）
- 云打印拣货单与同城配送 Mock：`apps/api/src/integrations/cloud-print/` 与 `delivery/` 适配层分别由 `CLOUD_PRINT_MOCK`、`DELIVERY_MOCK` 控制；订单进入 `PICKING` 后管理端可打印/重打拣货单并记录打印时间与重打次数，点击发货调用配送下单生成运单号、骑手与发货时间；外部调用在数据库事务外执行并携带幂等键（拣货单 `orderNo + 打印序号`，配送 `orderNo`），失败时管理端明确提示；Mock 幂等缓存有界（最多 1000 条、24 小时过期）避免内存增长；小程序订单详情展示骑手与运单信息；Mock 关闭时返回 `501` 且不写入状态
- 微信订阅消息 Mock：`apps/api/src/integrations/wechat-subscribe/` 适配层由 `WECHAT_SUBSCRIBE_MOCK` 控制，driver 仅负责发送、service 负责模板与落库；在支付成功、发货（运单/骑手）、配送超时自动确认收货、退款完成节点于事务提交后 best-effort 发送并写入 `wechat_subscribe_messages`（幂等键去重，失败记录 `FAILED` 且不影响主流程）；失败消息由 `WechatSubscribeRetryService` 轮询重试，带最大次数与指数退避（`WECHAT_SUBSCRIBE_MAX_ATTEMPTS`、`WECHAT_SUBSCRIBE_RETRY_DELAY_SECONDS`、`WECHAT_SUBSCRIBE_RETRY_INTERVAL_SECONDS`）；顾客端订单详情仅返回订阅消息公开字段 `template/title/content/status/sentAt/createdAt`，不暴露 `openid`、服务商、错误信息、幂等键等内部字段；小程序展示“消息通知”卡片
- 顾客确认收货：`POST /api/v1/orders/:orderId/confirm-receipt` 仅本人可调用，`DELIVERING` 订单经状态机流转 `COMPLETED` 并写状态日志，重复/并发请求幂等返回同一订单；小程序订单详情在配送中展示“确认收货”按钮
- 配送中超时自动确认收货：`OrderExpiryService` 每 30 秒扫描发货超过 `ORDER_AUTO_COMPLETE_HOURS`（默认 24 小时，`0` 关闭）的 `DELIVERING` 订单，经状态机自动流转为 `COMPLETED` 并写状态日志（备注“系统超时自动确认收货”）；扫描直接排除存在待处理退款的订单，管理端售后退款列表对超过 24 小时未处理的待处理退款显示超时提醒与“超时未处理”标签
- 售后凭证图片：复用对象存储抽象新增顾客端上传接口 `POST /api/v1/refunds/evidence-images`（登录校验、魔数校验、单张 2MB、按顾客限流 10 次/分钟与 50 次/24 小时、售后单最多 6 张），小程序申请售后可上传并展示凭证，管理端退款列表/订单详情/退款详情弹窗展示缩略图
- 管理后台优惠券管理：创建满减券、向顾客发放、启用/停用、查看领取与核销数量
- 小程序购物闭环：门店商品列表/详情 → 加购 → 购物车服务端计价 → 领券中心领券 → 结算选券抵扣 → 填写地址下单 → 模拟支付 → 订单列表/详情与取消
- 服务端购物车计价 `POST /api/v1/cart/quote`（可选优惠券预览）
- 下单：幂等键、门店营业与配送围栏校验、服务端重新计价并保存商品与优惠券快照、优惠券锁定、原子预占库存、订单状态机与状态日志
- 优惠券生命周期由 `CouponService` 集中管理：下单锁定、支付核销、取消释放，并防护并发重复使用
- 取消待支付订单并回补库存、释放优惠券
- Mock 微信支付回调（HMAC 验签、交易号幂等、应付金额校验与优惠券核销）及顾客端模拟支付接口
- 售后退款：退款单模型与迁移、`RefundService` 累计可退金额校验、Mock 微信退款回调验签与幂等、部分退款恢复原订单状态、顾客取消并退款/售后申请、管理端退款列表/审核/发起退款
- 迟到的微信支付回调：订单已取消/超时后到账时自动记录支付并生成 `LATE_PAYMENT` 退款单
- 称重商品多退少补：SKU 计价方式（计件/称重，元/500g）、预估重量下单、管理端拣货录入实称、整数分差价计算、自动退差退款单与 Mock 补差收款
- 订单详情与管理后台展示支付截止时间 `payExpireAt` 及剩余支付时间提示
- Redis 限流与缓存：管理员登录失败锁定、售后凭证上传配额改为 Redis 原子计数，多实例共享；下单（10 次/分钟/顾客，幂等命中不计数）、顾客 Mock 支付（10 次/分钟/顾客）、称重补差 Mock 收款（10 次/分钟/补差单）增加基础限流；公开门店、门店分类、门店商品列表使用 60 秒 Redis 缓存，管理端门店/分类/商品/SKU/库存写操作以及订单预占/取消/超时回补库存后主动失效；`GET /api/v1/health` 实时探测 Redis 与 MySQL（`SELECT 1`），任一不可用时返回 503

## 对象存储维护

售后凭证上传配额历史记录清理（表中记录仅用于最近 1 分钟/ 1 天限流，默认清理超过 24 小时的记录；每次上传也会自动清理当前顾客的过期记录）：

```bash
pnpm --filter api refunds:cleanup-evidence-uploads -- --dry-run
pnpm --filter api refunds:cleanup-evidence-uploads
pnpm --filter api refunds:cleanup-evidence-uploads -- --retention-hours=48
```

本地存储遗留孤儿图片清理（默认只清理超过 24 小时且未被商品或历史订单引用的图片）：

```bash
pnpm --filter api storage:cleanup-orphans -- --dry-run
pnpm --filter api storage:cleanup-orphans
pnpm --filter api storage:cleanup-orphans -- --min-age-minutes=60
```

从本地存储切换到 COS 后执行一次性迁移（上传本地图片并回填历史订单快照 URL，支持 `--dry-run` 预览，可重复执行）：

```bash
pnpm --filter api storage:migrate -- --dry-run
pnpm --filter api storage:migrate
```

迁移前请先配置 `STORAGE_DRIVER=cos` 与 `COS_*`，并备份数据库和 `STORAGE_LOCAL_DIR` 目录；本地缺失的对象会被报告并保持原快照 URL 不变。

## 小程序本地调试

先用微信开发者工具导入 `apps/miniprogram`（`project.config.json` 已开启 `urlCheck: false`），再执行：

```bash
pnpm --filter miniprogram dev:weapp
```

小程序默认请求 `http://localhost:3001/api/v1`，可通过环境变量 `TARO_APP_API_BASE_URL` 覆盖。购物车与登录态保存在小程序本地存储中；开发环境使用 `WECHAT_LOGIN_MOCK=true` 自动调用开发登录。当前 `project.config.json` 使用微信开发者工具生成的测试号 AppID，正式发布前请替换为正式 AppID；`project.private.config.json` 为本机 IDE 配置，已加入 `.gitignore`。

## 检查

```bash
pnpm lint && pnpm typecheck && pnpm test
```

> `pnpm test` 包含库存并发与缓存集成测试，需要本地 MySQL 和 Redis 容器均已启动并完成迁移。
