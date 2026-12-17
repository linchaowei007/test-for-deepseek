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

执行数据库迁移并写入演示数据（演示门店 + 2 个示例商品/SKU）：

```bash
pnpm --filter api db:migrate
pnpm --filter api db:seed
```

## 开发命令

```bash
pnpm --filter api dev          # 启动后端 http://localhost:3001/api/v1/health
pnpm --filter admin dev        # 启动管理后台 http://localhost:5173
pnpm --filter miniprogram dev:weapp  # 监听编译小程序到 apps/miniprogram/dist
```

管理后台本地默认使用 `VITE_ADMIN_TOKEN=dev-admin-token` 访问 `/api/v1/admin/*`（与 `apps/api/.env` 中的 `ADMIN_TOKEN` 对应，生产环境必须替换）。接口细节见 [docs/api.md](docs/api.md)。

## MVP 已实现功能

- 商品与 SKU 管理、门店可售库存管理（最小管理后台页面）
- 服务端购物车计价 `POST /api/v1/cart/quote`
- 下单：幂等键、门店营业与配送围栏校验、服务端重新计价并保存快照、原子预占库存、订单状态机与状态日志
- 取消待支付订单并回补库存
- Mock 微信支付回调（HMAC 验签、交易号幂等、金额校验）

## 检查

```bash
pnpm lint && pnpm typecheck && pnpm test
```

> `pnpm test` 包含库存并发集成测试，需要本地 MySQL 容器已启动并完成迁移。
