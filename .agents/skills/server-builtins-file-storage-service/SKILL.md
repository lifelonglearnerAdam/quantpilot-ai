---
name: server-builtins-file-storage-service
description: "Use when server-side code needs to upload or download files programmatically, such as file format conversion, automated report generation, or background tasks that produce files. NOT for frontend file operations. 触发词：服务端文件上传, 服务端文件下载, FileService, nestjs file, 后端文件处理, 文件格式转换, 生成文件上传"
steering: true
steering-topic: server_builtins_file_storage_service
match-template-name: nestjs-react-fullstack
---

# NestJS File Service SDK

在 NestJS 服务端代码中使用 `FileService` 进行文件上传、下载、删除和管理。

> **使用注意**: 仅用于服务端文件处理场景，非必要文件上传下载场景请使用前端 `client-builtins-file-storage-service` skill。
> CLI 调试场景请参考 `file-storage` skill。

## 使用场景

| 场景 | 说明 |
|------|------|
| 服务端文件处理 | 下载文件到本地处理后重新上传，如图片格式转换、docx 格式转换等 |
| 自动化任务生成文件 | 定时任务或事件触发后，根据数据库/插件内容生成文件并上传，如定时生成 PDF 报告、图片海报等 |

## Quick Reference

| 方法 | 说明 | 返回值 |
|------|------|--------|
| `upload(file, options?)` | 上传文件 | `FileMeta` |
| `download(path)` | 下载文件（≤50MB） | `FileDownloadBuilder` |
| `remove(filePaths)` | 删除文件 | `RemoveResponse` |
| `getFileMetadata(filePath)` | 获取文件元信息 | `FileMeta` |

## 注入 FileService

```typescript
import { FileService } from '@lark-apaas/fullstack-nestjs-core';

@Injectable()
export class MyService {
  constructor(private readonly fileService: FileService) {}
}
```

## 公共类型

```typescript
interface FileMeta {
  id: string;
  name: string;
  filePath: string;
  metadata: { contentLength: string; mimeType: string };
  downloadURL: string;
  createdAt: string;
  updatedAt: string;
  bucketID: string;
}
```

## 核心操作

### 1. 上传文件

**入参：**

| 参数 | 类型 | 必需 | 说明 |
|------|------|------|------|
| `file` | `FileBody` | 是 | 文件内容（支持 `Buffer`、`ReadableStream`、`ArrayBuffer`、`Blob`、`string` 等） |
| `options` | `UploadOptions` | 否 | 上传选项 |

**UploadOptions：**

| 字段 | 类型 | 必需 | 说明 |
|------|------|------|------|
| `fileName` | `string` | 否 | 文件名称 |
| `contentType` | `string` | 否 | MIME 类型 |
| `cacheControl` | `string \| number` | 否 | 缓存控制 |
| `upsert` | `boolean` | 否 | 是否覆盖已有文件 |

**返回值：** `FileMeta`

**示例：**

```typescript
// 基本上传
const result = await this.fileService.upload(buffer);

// 带选项上传
const result = await this.fileService.upload(fileBody, {
  fileName: 'report.pdf',
  contentType: 'application/pdf',
  upsert: false,
});
```

### 2. 下载文件

**入参：**

| 参数 | 类型 | 必需 | 说明 |
|------|------|------|------|
| `path` | `string` | 是 | downloadURL 或文件存储路径 |

**返回值 `DownloadResult`：**

| 字段 | 类型 | 说明 |
|------|------|------|
| `content` | `Blob`（默认）/ `ReadableStream`（流式） | 文件内容 |
| `metadata` | `FileMeta` | 文件元信息 |

> **推荐始终使用 `.asStream()`**，避免大文件导致内存溢出。直接 `await download()` 有 50MB 限制。

**示例：**

```typescript
// 推荐：使用 downloadURL + 流式下载
const downloadURL = fileMeta.downloadURL; // 从上传返回值或数据库获取
const { content, metadata } = await this.fileService
  .download(downloadURL)
  .asStream();

// 也可以使用文件存储路径
const { content, metadata } = await this.fileService
  .download('file.pdf')
  .asStream();

// 不推荐：Blob 下载（限制 50MB，会将整个文件加载到内存）
const { content, metadata } = await this.fileService.download(downloadURL);
```

### 3. 删除文件

**入参：**

| 参数 | 类型 | 必需 | 说明 |
|------|------|------|------|
| `filePaths` | `string[]` | 是 | downloadURL 或文件存储路径数组 |

**返回值：** `FileMeta[]` - 删除成功的文件元信息数组

**示例：**

```typescript
// 推荐：使用 downloadURL
const result = await this.fileService.remove([fileMeta.downloadURL]);

// 也可以使用文件存储路径
const result = await this.fileService.remove(['file1.pdf', 'file2.png']);
```

### 4. 获取文件元信息

**入参：**

| 参数 | 类型 | 必需 | 说明 |
|------|------|------|------|
| `filePath` | `string` | 是 | downloadURL 或文件存储路径 |

**返回值：** `FileMeta | null` - 文件元信息或 `null` 表示文件不存在或删除失败

**示例：**

```typescript
// 推荐：使用 downloadURL
const meta = await this.fileService.getFileMetadata(fileMeta.downloadURL);

// 也可以使用文件存储路径
const meta = await this.fileService.getFileMetadata('file.pdf');
```

## Common Mistakes

| 错误 | 正确做法 |
|------|----------|
| 直接 `await download()` 导致内存溢出 | 始终使用 `.asStream()` 流式下载 |
| 忘记设置 `contentType` 导致浏览器无法预览 | 上传时明确指定 `contentType` |
| 直接 `new FileService()` 手动实例化 | 通过 NestJS DI 注入 `FileService` |
| 在异步回调中调用 `download()` 导致上下文丢失 | 在请求处理函数中立即调用，SDK 内部已处理上下文捕获 |
| 删除时传单个字符串 | `remove()` 参数为 `string[]` 数组 |
