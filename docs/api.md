# API 文档

所有接口统一前缀：`/api/v1`。

## 响应格式

```json
{
  "code": "OK",
  "message": "ok",
  "data": {}
}
```

- 错误码定义在 `packages/shared/src/errors.ts` 的 `ErrorCode`。
- 业务异常抛出 `AppError(code, message, httpStatus)`，由全局异常过滤器转换为统一错误响应。
- 入参使用 `zod` 校验；新增或修改接口时必须同步更新本文档。

## 接口列表

### GET /api/v1/health

健康检查。

响应 `data`：

```json
{
  "status": "ok"
}
```
