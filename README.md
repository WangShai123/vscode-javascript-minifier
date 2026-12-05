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

Relative paths resolve from the workspace folder containing the source file. Folder mappings apply when a file is saved or when the command processes the active file. Output directories are created as needed. Files that already have the configured output suffix are skipped.

相对路径以源文件所在的工作区文件夹为基准。保存文件或对当前文件运行命令时，会按规则自动创建输出目录。已有配置后缀的文件会被跳过。

#### 1. Default configuration 默认配置

```json
 "JavaScriptMinifier.folders": [],
```

With the default empty array, each processed file generates a separate output file next to its source, such as `src/app.js` → `src/app.min.js`.

默认为空数组。每个被处理的文件都会在源码所在目录生成独立的输出文件，例如 `src/app.js` → `src/app.min.js`。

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

Each explicit mapping preserves paths relative to its input directory. Unmatched files are skipped, and the most specific input takes precedence when inputs overlap. For example, `src/lib/app.js` generates `dist/lib/app.min.js`, and `src2/app.js` generates `dist2/app.min.js`.

每条显式映射都保留文件相对于输入目录的路径。未匹配的文件会被跳过，输入目录重叠时优先使用最具体的规则。例如，`src/lib/app.js` 生成 `dist/lib/app.min.js`，`src2/app.js` 生成 `dist2/app.min.js`。

#### 3. All directories configuration 所有目录配置

```json
 "JavaScriptMinifier.folders": [
    {
      "input": "*",
      "output": "dist"
    }
  ],
```

Use a single mapping with `"input": "*"`. Files from any directory in the workspace go directly into the configured output folder. For example, `src/app.js` generates `dist/app.min.js`, and `lib/utils.js` generates `dist/utils.min.js`. When two source files produce the same output filename, the latest successful write replaces the shared output file.

数组中仅配置一条映射，且 `"input": "*"`。工作区内任意目录的文件都直接输出到指定目录。例如，`src/app.js` 生成 `dist/app.min.js`，`lib/utils.js` 生成 `dist/utils.min.js`。如果两个源文件生成相同的输出文件名，后一次成功写入会覆盖该输出文件。

## License

**ISC**

## Repository

[GitHub](https://github.com/WangShai123/vscode-javascript-minifier)
