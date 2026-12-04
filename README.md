# JavaScript Compress

在 VS Code 中使用 Terser 压缩 JavaScript。处理 `.js`、`.mjs`、`.cjs` 文件，并在源码旁生成独立的输出文件。例如，`app.js` 默认生成 `app.min.js`。

## 使用

- 保存 JavaScript 文件时自动处理，包括手动保存和 VS Code 的 Auto Save。
- 在命令面板运行 **JavaScript Compress: Compress Active File**，处理当前编辑器中的内容。命令也可以读取尚未保存的编辑，但文件须已有路径。
- 再次处理时会更新同名输出。扩展会跳过已有配置后缀的文件。
- 处理成功后，状态栏会短暂显示 `JavaScript Compressed.`。处理失败时，VS Code 会发送错误通知，并在 **输出 → JavaScript Compress** 中记录原因。

## 设置

在设置中搜索 `javascriptCompress`。这些设置可以按工作区或文件夹覆盖。

| Setting | Default | Description |
| --- | --- | --- |
| `javascriptCompress.enabled` | `true` | 启用扩展 |
| `javascriptCompress.enableAutoSave` | `true` | 在文件保存后处理，命令始终可单独触发 |
| `javascriptCompress.enableMinify` | `true` | 启用 JavaScript 压缩 |
| `javascriptCompress.suffix` | `.min` | 插入到原扩展名之前 |
| `javascriptCompress.minifyConfig` | 移除 console 调用和 debugger 语句，启用顶层名称压缩 | 传给 Terser 的选项 |

`minifyConfig.mangle` 控制名称压缩。设为 `false` 可停用名称缩短。需要源映射时，将 `minifyConfig.sourceMap.url` 设为 `inline`。

## 默认配置

在 `settings.json` 中使用以下配置。

```json
{
  "javascriptCompress.enabled": true,
  "javascriptCompress.enableAutoSave": true,
  "javascriptCompress.enableMinify": true,
  "javascriptCompress.suffix": ".min",
  "javascriptCompress.minifyConfig": {
    "compress": {
      "drop_console": true,
      "drop_debugger": true
    },
    "mangle": {
      "toplevel": true
    }
  }
}
```
