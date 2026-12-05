# JavaScript Minifier

Minify JavaScript files and generate independent output files. Such as `app.min.js` for `app.js`.

压缩 JavaScript 文件，并生成独立的输出文件。例如，`app.js` 默认生成 `app.min.js`。

## Supported File Types

- `.js`
- `.mjs`
- `.cjs`

## Input and Output Files

- Default output path is the same as the input path. 默认在源码文件旁，生成独立的输出文件。
- Custom input and output folders can be configured in `settings.json`. 可配置自定义输入和输出的文件夹集。

## Usage

- Auto process files on save or only command trigger. （保存文件时自动处理，也可以通过命令触发。）
- Run **JavaScript Minifier: Minify Active File** to process the current editor content. （在命令面板运行 **JavaScript Minifier: Minify Active File**，处理当前编辑器中的内容。）
- After processing, the status bar will briefly show `JavaScript minified.`. If processing fails, VS Code will send an error notification and record the reason in **Output → JavaScript Minifier**. （处理成功后，状态栏会短暂显示 `JavaScript minified.`。处理失败时，VS Code 会发送错误通知，并在 **输出 → JavaScript Minifier** 中记录原因。）

## Config

Default Settings in `settings.json`:

```jsonc
{
  "JavaScriptMinifier.enabled": true,         // Enable extension
  "JavaScriptMinifier.enableAutoSave": true,  // Process files on save or only command trigger
  "JavaScriptMinifier.suffix": ".min",        // Insert suffix before original extension
  "JavaScriptMinifier.config": {              // Custom Terser options
    "compress": {
      "drop_console": true,                   // Drop console.log statements
      "drop_debugger": true                   // Drop debugger statements
    },
    "mangle": {
      "toplevel": true
    }
  },
  "JavaScriptMinifier.folders": []            // Custom input and output folders
}
```

`JavaScriptMinifier.config` accepts Terser options in `settings.json`, including `compress`, `mangle`, `format`, `ecma`, and `keep_fnames`. For a source map, set `"sourceMap": { "url": "inline" }`.

`JavaScriptMinifier.config` 可在 `settings.json` 中自定义 Terser 选项，例如 `compress`、`mangle`、`format`、`ecma` 和 `keep_fnames`。如需源映射，请设置 `"sourceMap": { "url": "inline" }`。

### Folder Configuration

Relative paths resolve from the workspace folder containing the source file. Folder mappings apply when a file is saved or when the command processes the active file. Output directories are created as needed, and each output retains its path relative to the matching input directory. With a non-empty list, files outside the configured inputs are skipped. When inputs overlap, the most specific input takes precedence, with `*` as a fallback.

相对路径以源文件所在的工作区文件夹为基准。保存文件或对当前文件运行命令时，会按规则自动创建输出目录，并保留文件相对于匹配输入目录的路径。配置列表非空时会跳过未匹配的文件。输入目录重叠时优先使用最具体的规则，`*` 用作兜底。

#### 1. Default configuration 默认配置

Default empty array, no folder relationship configuration. All files will be processed, and the input and output paths will be the same.

默认空数组，不配置任何文件夹关系。即所有文件都会被处理，输入和输出路径相同。

```json
 "JavaScriptMinifier.folders": [],
```

#### 2. Multi-directory relationship configuration 多目录关系配置

```json
 "JavaScriptMinifier.folders": [
    {
      "input": "src",
      "output": "dist"
    },
    {
      "input": "src2",
      "output": "dist2"
    }
  ],
```

For example, `src/lib/app.js` generates `dist/lib/app.min.js`, and `src2/app.js` generates `dist2/app.min.js`.

例如，`src/lib/app.js` 生成 `dist/lib/app.min.js`，`src2/app.js` 生成 `dist2/app.min.js`。

#### 3. All directories configuration 所有目录配置

```json
 "JavaScriptMinifier.folders": [
    {
      "input": "*",
      "output": "dist"
    }
  ],
```

For example, `src/app.js` generates `dist/src/app.min.js`, and a workspace-root `app.js` generates `dist/app.min.js`. Files that already have the configured output suffix are skipped.

例如，`src/app.js` 生成 `dist/src/app.min.js`，工作区根目录下的 `app.js` 生成 `dist/app.min.js`。已有配置后缀的文件会被跳过。
