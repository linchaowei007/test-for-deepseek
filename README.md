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

首次接入数据库时执行迁移：

```bash
pnpm --filter api db:migrate
```

## 开发命令

```bash
pnpm --filter api dev          # 启动后端 http://localhost:3000/api/v1/health
pnpm --filter admin dev        # 启动管理后台 http://localhost:5173
pnpm --filter miniprogram dev:weapp  # 监听编译小程序到 apps/miniprogram/dist
```

小程序编译后用微信开发者工具导入 `apps/miniprogram` 目录。

## 检查

```bash
pnpm lint && pnpm typecheck && pnpm test
```
