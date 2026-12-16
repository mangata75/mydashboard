# Harness Dashboard Backend v2

Fastify + Drizzle ORM + PostgreSQL + Redis + BullMQ

## 快速开始

### 1. 启动数据库和 Redis

```bash
docker compose up -d postgres redis
```

### 2. 安装依赖

```bash
npm install
```

### 3. 数据库迁移

```bash
npm run db:migrate
```

### 4. 启动开发服务器

```bash
npm run dev
```

访问：
- API: http://localhost:51015
- 文档: http://localhost:51015/docs
- 健康检查: http://localhost:51015/health

### 5. 启动 Worker（另一个终端）

```bash
npm run worker
```

## 生产部署

```bash
# 完整启动（包含 API + Worker + Postgres + Redis）
docker compose up -d
```

## 目录结构

```
backend/
├── src/
│   ├── app.ts              # Fastify 入口
│   ├── db/
│   │   ├── index.ts        # Drizzle 连接
│   │   ├── schema.ts       # 表定义
│   │   └── migrations/     # 迁移文件
│   ├── plugins/
│   │   ├── swagger.ts      # Swagger 文档
│   │   └── errorHandler.ts # 错误处理
│   ├── routes/
│   │   ├── health.ts       # 健康检查
│   │   └── auth.ts         # 认证
│   ├── services/
│   │   ├── auth.ts         # 认证逻辑
│   │   └── redis.ts        # Redis 连接
│   ├── types/
│   │   └── index.ts        # 类型定义
│   └── workers/
│       └── processor.ts    # BullMQ Worker
├── docker-compose.yml
├── Dockerfile
├── drizzle.config.ts
└── package.json
```
