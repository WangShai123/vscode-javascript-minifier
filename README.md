# JavaScript Compress

在 VS Code 中使用 `Terser` 压缩 JavaScript，再使用 `javascript-obfuscator` 混淆。处理 `.js`、`.mjs`、`.cjs` 文件，并在源码旁生成独立的输出文件。例如，`app.js` 默认生成 `app.min.js`。

## 使用

- 保存 JavaScript 文件时自动处理，包括手动保存和 VS Code 的 Auto Save。
- 在命令面板运行 **JavaScript Compress: Compress Active File**，处理当前编辑器中的内容。命令也可以读取尚未保存的编辑，但文件须已有路径。
- 再次处理时会更新同名输出。扩展会跳过已有配置后缀的文件。
- 处理成功后，状态栏会短暂显示 `JavaScript Compressed.`。处理失败时，VS Code 会发送错误通知，并在 **输出 → JavaScript Compress** 中记录原因。

## 依赖

- `terser`
- `javascript-obfuscator`

## 设置

在设置中搜索 `javascriptCompress`。这些设置可以按工作区或文件夹覆盖。

| Setting | Default | Description |
| --- | --- | --- |
| `javascriptCompress.enabled` | `true` | 启用扩展 |
| `javascriptCompress.enableAutoSave` | `true` | 在文件保存后处理，命令始终可单独触发 |
| `javascriptCompress.enableMinify` | `true` | 使用 Terser |
| `javascriptCompress.suffix` | `.min` | 插入到原扩展名之前 |
| `javascriptCompress.minifyConfig` | 移除 console 调用和 debugger 语句，启用顶层名称压缩 | 传给 Terser 的选项 |
| `javascriptCompress.enableObfuscator` | `true` | 使用 javascript-obfuscator |
| `javascriptCompress.obfuscatorLevel` | `default` | 可选 `default`、`low`、`medium`、`high`、`custom` |
| `javascriptCompress.customObfuscatorConfig` | 见 VS Code 设置中的默认对象 | 选择 `custom` 时使用 |

需要源映射时，启用单个处理阶段并配置内联源映射。Terser 设置 `sourceMap.url` 为 `inline`，混淆器选择 `custom` 并设置 `sourceMap: true` 和 `sourceMapMode: "inline"`。

## 默认配置

settings.json:

```json
  "javascriptCompress.enabled": true,
  "javascriptCompress.enableAutoSave": true,
  "javascriptCompress.enableMinify": true,
  "javascriptCompress.suffix": ".min",
  "javascriptCompress.minifyConfig": { // terser 配置项
    "compress": {
      "drop_console": true,
      "drop_debugger": true
    },
    "mangle": {
      "toplevel": true
    }
  },
  "javascriptCompress.enableObfuscator": true,
  "javascriptCompress.obfuscatorLevel": "default", // default/low/medium/high/custom
  "javascriptCompress.customObfuscatorConfig": { // custom 配置项
    "compact": true,
    "controlFlowFlattening": false,
    "deadCodeInjection": false,
    "debugProtection": false,
    "stringArray": false,
    "identifierNamesGenerator": "mangled",
    "renameGlobals": true
  },
```
