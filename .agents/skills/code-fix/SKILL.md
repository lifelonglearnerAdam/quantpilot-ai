---
name: code-fix
description: Use when encountering code errors such as import failures, TypeScript/Dto type mismatches, JSX syntax issues, API call exceptions (traceid troubleshooting), production log troubleshooting that should route through miaoda-cli, route 404 errors, **lucide-react icon not found / duplicate identifier / barrel-export naming conflicts**, duplicate route components, npm script not defined errors, or **database connection/auth errors**. 触发词：导入错误, 模块解析失败, 类型错误, Dto不匹配, JSX语法, API异常, traceid, 线上日志, 线上日志查询, 查询线上日志, 路由404, code fix, debugging, lucide-react import error, icon not found, 图标不存在, Cannot find name, 标识符重复, no-redeclare, export 冲突, 桶导出冲突, dual export, 路由组件复用, npm报错, package.json, 脚本未定义, "请修复错误" 通用排错, 数据库连接失败, get db connection failed, ECONNREFUSED
steering: true
steering-topic: code_fix
match-template-name: nestjs-react-fullstack
---


# 代码问题诊断与修复指南

## 概述

本文档提供开发过程中常见问题的诊断与修复流程，涵盖导入错误、语法问题、API 调用异常、路由配置等。规范性内容请参考 `coding-guide`，React Hook 相关问题请参考 `react-hook-best-practices`。

## 导入和模块错误

### 缺少导入声明

**问题描述**：使用组件或图标时没有正确导入

**解决方案**：

- 使用前务必验证技术栈中组件的可用性
- 添加正确的导入语句
- 检查组件是否在当前技术栈中可用

**代码示例**：

```typescript
// 正确的导入方式
import { Button } from '@client/src/components/ui/button';
import { Input } from "@client/src/components/ui/input"
import { ListPlus, Cake, Home, Building, Twitter } from "lucide-react";
```

### 导入路径错误诊断

**问题描述**：错误的导入路径导致模块解析失败

**诊断步骤**：

1. 检查是否使用了项目别名（`@client/`、`@server/`、`@shared/`），而非相对路径 `../`
2. 确认别名对应的实际路径是否正确（如 `@client/` 对应 `client/`）
3. 验证目标文件是否存在于指定路径

> 路径别名的完整定义请参考 `coding-guide` 的"全局编码约定"部分。

### 组件可用性验证

**问题描述**：使用不存在的组件或错误的导入路径

**解决方案**：

- 严格遵循技术栈文档中的可用组件列表
- 验证组件是否存在于指定路径
- 检查组件参数是否匹配

**检查清单**：

- [ ] 导入路径是否正确
- [ ] 组件是否存在
- [ ] 组件参数是否匹配

### lucide-react 图标存在性核查

**问题描述**：从 `lucide-react` 导入的图标名拼错或臆造，渲染时得到 `undefined`，触发 React "type is invalid" 或 LSP "Cannot find name"。

**预防规则（写 import 时主动核查，而非事后救援）**：

1. **不确定就查**：图标名不在你已知列表里 → 先 `Read packages/client/lucide-react/iconMappings.json`（或 lucide-react 包的 d.ts 导出列表）确认存在，再写 import
2. **替换图标必须连同 import 列表一起检查**：把旧图标替换成新图标时，**必须先 grep 当前文件 import 列表**确认新名未已 import，避免触发 LSP "标识符重复" / `no-redeclare`
3. **LSP 警告是硬约束**：multi_edit / 写代码后看到 LSP 任意 "Cannot find name" / "标识符重复" → **必须先修完警告才能 commit**，禁止带 LSP 错误跑 `commit_task`

### 同名 export 重复（修复 SOP）

**症状**：LSP 报 "标识符 X 重复" / `no-redeclare`。

**修复步骤**：

1. 整个项目 `grep "export.*\bX\b"` 找所有同名 export 一并处理，**不能只改单点**——首次出 bug 时同类常已在多处复制粘贴
2. 预防规则（跨子组件常量前缀化、行内/桶导出二选一）见 `coding-guide` 的「TypeScript 规范 · 命名约定」与「文件命名约定 · 导入导出」

### 前端 Dto 类型使用错误
**问题描述**：代码中使用的 Dto 类型属性与实际定义不一致，导致 TypeScript 类型检查报错

**核心原则**：遇到类型错误，先查 `@client/src/api/gen/types.gen.ts` 确认定义，再修改代码

**错误示例**：
- 示例1： 赋值时缺失必需属性
```
Property 'dueDate' is missing in type {...} but required in type 'CreateBorrowRecordDto'
```

- 示例2：访问不存在的属性
```
Property 'avatar' does not exist on type 'LotteryParticipantResponseDto'
```

- 示例3：导入不存在的类型
```
Module '"@client/src/api/gen"' has no exported member named 'DiscrepancyResponseDto'
```
**解决步骤**：
1. 在 `@client/src/api/gen/types.gen.ts` 中搜索目标Dto实际定义
2. 确认类型名称是否正确，明确完整定义

**检查清单**：
- [ ] 已查看 `@client/src/api/gen/types.gen.ts` 中的类型定义
- [ ] 已对比代码使用与实际定义的差异
- [ ] 已根据实际定义修正代码
- [ ] 已验证修改后类型使用正确

## JSX 和语法错误

### 特殊字符转义处理

**问题描述**：JSX 中未转义的特殊字符导致渲染错误

**常见字符**：`<`, `>`, `{`, `}`, `&`, `"`, `` ` ``

**解决方案**：

| 字符 | HTML 实体 | 使用场景 |
|------|-----------|----------|
| `<` | `<` | 显示小于号 |
| `>` | `>` | 显示大于号 |
| `&` | `&` | 显示与符号 |
| `"` | `"` | 显示双引号 |
| `'` | `'` | 显示单引号 |

**代码示例**：

```jsx
// ✅ 正确的特殊字符处理
<div>
  <p>价格: &lt; 100元</p>
  <p>公司: A &amp; B 科技</p>
  <p>标题: &quot;Hello World&quot;</p>
</div>

// ❌ 错误的写法
<div>
  <p>价格: < 100元</p>  {/* 会被解析为标签 */}
  <p>公司: A & B 科技</p>  {/* 可能导致解析错误 */}
</div>
```

## API 生成错误

### 调用 API 客户端时参数与预期不符

**问题描述**：调用 API 客户端时发现传参与后端定义不相同

**解决方案**：检查后端 Swagger 注解中是否对 DTO 对象正确做了注解

## 调用生成的 API 异常

### 需要查询线上日志时使用 miaoda-cli

**适用场景**：仅当用户提供 traceid、logid、线上报错、发布错误日志、线上运行日志、线上链路追踪，或排查必须依赖线上前端/后端日志。

**处理要求**：引导并使用 `miaoda-cli` skill 查询线上日志。优先通过 `miaoda observability log/trace` 查询线上运行日志与链路追踪；排查发布错误时使用 `miaoda deploy error-log`。本地开发日志、构建日志、测试日志、浏览器控制台日志不在此范围内，按当前技能或对应工具排查。拿到线上日志后再回到本技能继续定位与修复代码问题。

### 用户提供了 traceid，排查错误

**解决方案**：使用 `miaoda-cli` skill 读取线上前端与后端日志，获取详细错误

**排查示例**：

用户输入：8ae6724e-277e-4d51-afbf-b524b654f27f 看看这个 trace 为什么报错了
排查路径：
1. 使用 `miaoda-cli` skill 查询线上服务端与 trace 日志
2. 根据服务端日志中对应的日志内容修复对应代码逻辑

### 调用 API 客户端时后端返回异常

**解决方案**：检查并修复后端的实现，请勿修改 API 客户端相关代码

**排查示例**：

异常报错如下

```json
[ERROR]{"type":"HTTP Response","url":"/spark/p/app_4hnezxn4uy49c/api/hello/config","method":"GET","status":500,"statusText":"Internal Server Error","message":"Request failed with status code 500","responseData":{"code":"INTERNAL_ERROR","message":"服务器内部错误","success":false,"data":null,"timestamp":1761048452289,"httpStatus":500,"error":{"code":"INTERNAL_ERROR","message":"服务器内部错误","stack":"Error: 这是测试异常：HelloController.getConfig方法故意抛出的错误\n    at HelloController.getConfig (/home/gem/workspace/dist/server/modules/hello/hello.controller.js:17:15)\n    at /home/gem/workspace/node_modules/@nestjs/core/router/router-execution-context.js:38:29\n    at process.processTicksAndRejections (node:internal/process/task_queues:105:5)"}},"responseTime":283}
```

排查步骤：

1. 分析错误信息

根据 ERROR 可以得知如下关键信息：
请求的 URL：/spark/p/app_4hnezxn4uy49c/api/hello/config
请求 METHOD：GET
错误信息：服务内部错误
错误堆栈（可选）：Error: 这是测试异常：HelloController.getConfig方法故意抛出的错误\n    at HelloController.getConfig (/home/gem/workspace/dist/server/modules/hello/hello.controller.js:17:15)\n    at /home/gem/workspace/node_modules/@nestjs/core/router/router-execution-context.js:38:29\n    at process.processTicksAndRejections (node:internal/process/task_queues:105:5)

2. 如果错误堆栈存在，优先按照错误堆栈中的相关文件与行列号找到对应文件，读取内容并启发式分析
3. 如果错误堆栈不存在，按照请求的 URL 找到对应的 controller，检查其中的逻辑，启发式的分析依赖。如发现问题可以直接处理。若仍未发现问题，可以在 controller 抛出的错误对象上增加 `message` 属性，改变 message 内容方便 debug。你可以在增加完之后让用户重新请求触发问题。

```typescript
try {
	// some logic
} catch (err) {
        // 后端异常必须在后端打印日志
	this.logger.error('...')
   	// 后端异常同时需要抛出到前端，方便修复
	// 构造为 http-errors compatible 的对象
   	err.statusCode = 500;
   	err.message = err.stack; // 抛出 stack 信息，保障有足够的错误内容透出
   	throw err;
}
```

注意：优先让错误信息中包含堆栈信息，以更精确的定位错误发生位置。

## 路由和导航问题

### 路由 404 错误诊断

**问题描述**：新页面无法访问或出现 404 错误

**诊断步骤**：

1. 确认页面组件已在 `client/src/app.tsx` 中注册路由
2. 验证路由路径拼写正确（注意大小写敏感）
3. 检查导航链接路径与路由定义是否完全匹配
4. 确认动态路由参数正确传递

> 路由配置规范和导航开发详见 `coding-guide` 的"页面与路由开发规范"部分。

### 路由组件复用问题

**问题描述**：多个 Route 的 `element` 复用了同一个组件实例，lark-apaas 规范不允许此用法

**核心原则**：修复点在路由配置（拆 wrapper），而非被复用组件本身

**错误示例**：
```
Component <Navigate /> is already used in another Route's element
```
（lint 规则 `@lark-apaas/no-duplicate-route-component`）

**解决方案**：为每个 Route 创建独立的 wrapper component，不要复用同一个组件

**代码示例**：

```tsx
// ❌ 错误：复用同一组件
<Route path="/a" element={<DetailPage />} />
<Route path="/b" element={<DetailPage />} />

// ✅ 正确：拆 wrapper
const DetailPageA = () => <DetailPage type="a" />;
const DetailPageB = () => <DetailPage type="b" />;
<Route path="/a" element={<DetailPageA />} />
<Route path="/b" element={<DetailPageB />} />
```

## 依赖和构建错误

### npm 脚本未定义

**问题描述**：执行命令时调用了 `package.json` 中未定义的脚本

**核心原则**：修复点通常在 `package.json` 的 `scripts` 字段，而非业务代码

**错误示例**：
```
npm error Missing script: "stylelint"
npm error Missing script: "test:ci"
```

**解决方案**：

1. 读取 `package.json` 的 `scripts` 字段，确认是否缺少对应脚本
2. 根据上下文（错误信息、被调用工具）在 `scripts` 字段添加缺失的脚本
3. 如对应工具未安装，运行 `npm install` 补装依赖

## 性能优化

### React Hook 相关问题

useEffect 无限循环、依赖数组管理、useMemo/useCallback 记忆化等问题，请参考 `react-hook-best-practices` 技能，该技能涵盖 React 19 新特性、派生状态、事件 vs Effect 等完整内容。

## 数据库连接错误诊断

### 触发条件

当 server 日志或用户消息显示以下类型的数据库错误时，进入本诊断流程：
- 连接失败 / 拒绝 / 超时（如 `get db connection failed`、`ECONNREFUSED`、`connection timeout`）
- 认证失败（如 `password authentication failed`）
- 数据库不存在（如 `database "xxx" does not exist`）

### 诊断流程

先按日志轻量分流，再决定是否改代码：

1. **有明确代码信号**（SQL 语法错误、表/列不存在、堆栈指向具体 query/schema 文件）→ 只读确认 `server/database/schema.ts`、近期 DB 改动或相关 ORM 查询；DB schema / SQL 细节按 `miaoda-sql` 技能处理。
2. **只有连接、认证、数据库不存在、超时等环境信号，且没有代码信号** → 判定为**平台基建问题**，告知用户：

> 当前数据库连接错误不是应用代码的问题，可能是平台数据库连接配置异常。建议联系平台客服排查解决。

判定为平台基建问题后不要再尝试修改代码。

### 关键知识

- 应用数据库连接通过 `SUDA_DATABASE_URL` 环境变量配置，由**平台自动注入**，应用代码无法修改
- 连接串错误、数据库服务不可用、沙箱环境异常等基建问题不是代码 bug，修改代码只会引入新问题

## 错误处理快速参考

| 场景 | 做法 | 注意事项 |
|------|------|----------|
| 用户反馈 | 使用 `toast` (sonner) 显示友好消息 | 消息简洁、可操作，避免暴露技术细节 |
| 前端日志 | 使用 `logger` (`@lark-apaas/client-toolkit/logger`) | 禁止 console；参数为 string，对象需 `JSON.stringify` |
| 后端日志 | 使用 `@nestjs/common` 的 Logger | 禁止 console；参数为 string，对象需 `JSON.stringify` |
| 业务错误 | 区分预期错误与意外错误 | 预期错误用 `logger.warn`，意外错误用 `logger.error` |
| 异常处理 | 禁止静默处理异常 | 必须显示明确的错误信息，参考 `coding-guide` 相关规范 |
