# 技术设计文档

> 项目: {project-name}
> 生成时间: {timestamp}
> 生成阶段: Plan

---

## 1. 架构概述

{architecture-overview}

---

## 2. 系统架构图

```
{architecture-diagram}
```

---

## 3. 模块设计

### 3.1 {module-name}

**职责**: {responsibility}

**接口**:
```typescript
{interface-definition}
```

**依赖**: {dependencies}

---

## 4. 数据模型

### 4.1 {entity-name}

```typescript
interface {EntityName} {
  {field}: {type};
}
```

---

## 5. API 设计

### 5.1 {endpoint}

**方法**: {HTTP-METHOD}

**路径**: `{path}`

**请求**:
```json
{request-body}
```

**响应**:
```json
{response-body}
```

---

## 6. 技术选型

| 层级 | 技术 | 版本 | 原因 |
|------|------|------|------|
| {layer} | {tech} | {version} | {reason} |

---

## 7. 依赖清单

### 7.1 生产依赖

| 包名 | 版本 | 用途 |
|------|------|------|
| {package} | {version} | {purpose} |

### 7.2 开发依赖

| 包名 | 版本 | 用途 |
|------|------|------|
| {package} | {version} | {purpose} |

---

## 8. 目录结构

```
src/
├── {module}/
│   ├── index.ts
│   ├── {file}.ts
│   └── __tests__/
│       └── {file}.test.ts
```

---

## 9. 安全考虑

- {security-consideration}

---

## 10. 性能优化

- {optimization}

---

*由 Planner Agent 生成*
